import { getWorkspaceUrl, withWorkspace } from "@/lib/workspace";
import { escapeHtml } from "@/lib/html";
import { prisma } from "@/lib/db";
import { basePrisma } from "@/lib/db-base";
import { getEmailClient } from "@/lib/email";
import { getDinnerCode } from "@/lib/plus-server";
import { nextPlusDrop } from "@/lib/plus";

// Welcome email for a new Gist Plus member: member link, current Dinner
// Club code, first goodie drop, and the address reminder. Sent by the
// Stripe webhook on fulfillment only, never on a re-delivered event.
export async function sendPlusWelcomeEmail(opts: {
  workspaceId: string;
  to: string;
  magicToken: string;
  joinedAt: Date;
}): Promise<void> {
  const workspace = await basePrisma.workspace.findUnique({ where: { id: opts.workspaceId } });
  if (!workspace) throw new Error(`Unknown workspace ${opts.workspaceId}`);
  await withWorkspace(workspace, async () => {
    const workspaceUrl = await getWorkspaceUrl();
    const manageUrl = `${workspaceUrl}/plus/manage?token=${opts.magicToken}`;
    const bookUrl = `${workspaceUrl}/deals?token=${opts.magicToken}`;
    const rows = await prisma.setting.findMany();
    const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const client = await getEmailClient(settings);
    if (!client) throw new Error("No email provider configured for this workspace");
    const dinner = await getDinnerCode(opts.workspaceId);
    const drop = nextPlusDrop(opts.joinedAt);
    const codeHtml = dinner.code
      ? `<p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
          <strong>Your Dinner Club code</strong> for half-price registration ($7.50) is
          <strong>${escapeHtml(dinner.code)}</strong>. It rotates each month, and Chad emails
          members the new one. Your member page always shows the current code too.
        </p>`
      : `<p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
          <strong>Dinner Club:</strong> your half-price registration code ($7.50) rotates each
          month. Chad emails members the new one, and your member page always shows the current code.
        </p>`;
    await client.sendEmail({
      to: opts.to,
      subject: "Welcome to Gist Plus",
      htmlBody: `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px;">
      <h2 style="color: #111827; margin: 0 0 12px;">Welcome to Gist Plus</h2>
      <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
        You are in. Half-price Dinner Club, Deals included, a quarterly goodie drop from local
        makers, and your name in the newsletter as a supporter.
      </p>
      ${codeHtml}
      <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
        <strong>Your first goodie drop</strong> is the ${escapeHtml(drop.label)} drop. Add your
        mailing address on your member page so it can find you.
      </p>
      <p style="margin: 24px 0;">
        <a href="${manageUrl}" style="background: #24726f; color: #ffffff; padding: 12px 22px; border-radius: 10px; text-decoration: none; font-weight: 600; font-size: 14px; display: inline-block;">
          Open My Plus Member Page
        </a>
      </p>
      <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
        Your Deals book is here too: <a href="${bookUrl}" style="color: #24726f; font-weight: 600;">open your Deals book</a>.
      </p>
      <p style="color: #9ca3af; font-size: 12px; word-break: break-all;">Or copy this link: ${manageUrl}</p>
      <p style="color: #9ca3af; font-size: 12px;">This link is unique to you. If you did not join Gist Plus, you can ignore this email.</p>
    </div>
  `,
    });
  });
}
