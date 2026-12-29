import { workspaceEnv, getWorkspace } from "@/lib/workspace";
import nodemailer from "nodemailer";
import {
  classifyHttpFailure,
  classifySmtpFailure,
  classifyTransportFailure,
  paceDelayMs,
  type SendFailureInfo,
} from "@/lib/send-pacing";

export interface EmailAttachment {
  filename: string;
  content: Buffer;
}

interface EmailPayload {
  to: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
}

export class ResendClient {
  private apiKey: string;
  private from: string;

  constructor(opts: { apiKey: string; fromEmail: string; fromName: string }) {
    this.apiKey = opts.apiKey;
    this.from = opts.fromName ? `${opts.fromName} <${opts.fromEmail}>` : opts.fromEmail;
  }

  private authHeaders() {
    return { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" };
  }

  async sendEmail(payload: EmailPayload): Promise<{ success: boolean; error?: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify({
          from: this.from,
          to: [payload.to],
          subject: payload.subject,
          html: payload.htmlBody,
          ...(payload.textBody ? { text: payload.textBody } : {}),
          ...(payload.headers ? { headers: payload.headers } : {}),
          ...(payload.attachments?.length
            ? {
                attachments: payload.attachments.map((a) => ({
                  filename: a.filename,
                  content: a.content.toString("base64"),
                })),
              }
            : {}),
        }),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText);
        const msg = `Resend HTTP ${res.status}: ${text}`;
        console.error("[resend] send failed:", msg);
        return { success: false, error: msg };
      }
      return { success: true };
    } catch (err) {
      const msg = String(err);
      console.error("[resend] send error:", msg);
      return { success: false, error: msg };
    } finally {
      clearTimeout(timeout);
    }
  }

  async sendBatch(emails: EmailPayload[]): Promise<SendResult> {
    const results: Array<{ id?: string; error?: SendFailureInfo }> = [];
    let failures = 0;

    // Resend batch endpoint accepts up to 100 per request
    for (let i = 0; i < emails.length; i += 100) {
      const chunk = emails.slice(i, i + 100);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const res = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: this.authHeaders(),
          body: JSON.stringify(
            chunk.map((e) => ({
              from: this.from,
              to: [e.to],
              subject: e.subject,
              html: e.htmlBody,
              ...(e.textBody ? { text: e.textBody } : {}),
              ...(e.headers ? { headers: e.headers } : {}),
            }))
          ),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) {
          const text = await res.text().catch(() => res.statusText);
          console.error(`[resend] batch failed HTTP ${res.status}:`, text);
          failures += chunk.length;
          const failure = classifyHttpFailure(res.status, text);
          results.push(...chunk.map(() => ({ id: undefined, error: failure })));
        } else {
          const data = await res.json();
          const ids: Array<{ id?: string }> = (data.data || []).map((d: { id?: string }) => ({ id: d.id }));
          results.push(...ids);
        }
      } catch (err) {
        console.error("[resend] batch error:", String(err));
        failures += chunk.length;
        const failure = classifyTransportFailure(err);
        results.push(...chunk.map(() => ({ id: undefined, error: failure })));
      } finally {
        clearTimeout(timeout);
      }
      // Small pause between chunks
      if (i + 100 < emails.length) {
        await new Promise((res) => setTimeout(res, 200));
      }
    }

    if (failures > 0) {
      console.error(`[resend] sendBatch: ${failures}/${emails.length} sends failed`);
    }
    return { success: true, data: results };
  }

  async testConnection(): Promise<{ success: boolean; error?: string }> {
    if (!this.apiKey) return { success: false, error: "No API key set." };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch("https://api.resend.com/domains", {
        headers: this.authHeaders(),
        signal: controller.signal,
        cache: "no-store",
      });
      if (res.status === 401) return { success: false, error: "Invalid API key." };
      if (!res.ok) return { success: false, error: `HTTP ${res.status}` };
      return { success: true };
    } catch (err) {
      return { success: false, error: String(err) };
    } finally {
      clearTimeout(timeout);
    }
  }
}



interface SendResult {
  success: boolean;
  // Per-recipient outcome, same order as input. A missing id ALWAYS
  // carries the failure reason (Dec 29, 2026: discarded SMTP errors
  // turned SES throttling into 337 unexplained unknowns).
  data?: Array<{ id?: string; error?: SendFailureInfo }>;
  error?: string;
}

export class UnosendClient {
  private apiKey: string;
  private from: string;

  constructor(opts: { apiKey: string; fromEmail: string; fromName: string }) {
    this.apiKey = opts.apiKey;
    this.from = opts.fromName
      ? `${opts.fromName} <${opts.fromEmail}>`
      : opts.fromEmail;
  }

  private async post(payload: { from: string; to: string[]; subject: string; html: string; text?: string; headers?: Record<string, string>; attachments?: Array<{ filename: string; content: string }> }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      return await fetch("https://api.unosend.co/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  async sendEmail(payload: EmailPayload): Promise<{ success: boolean; error?: string; failure?: SendFailureInfo }> {
    try {
      const res = await this.post({
        from: this.from,
        to: [payload.to],
        subject: payload.subject,
        html: payload.htmlBody,
        ...(payload.textBody ? { text: payload.textBody } : {}),
        ...(payload.headers ? { headers: payload.headers } : {}),
        ...(payload.attachments?.length
          ? {
              attachments: payload.attachments.map((a) => ({
                filename: a.filename,
                content: a.content.toString("base64"),
              })),
            }
          : {}),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText);
        const msg = `Unosend HTTP ${res.status}: ${text}`;
        console.error("[unosend] send failed:", msg);
        return { success: false, error: msg, failure: classifyHttpFailure(res.status, text) };
      }
      return { success: true };
    } catch (err) {
      const msg = String(err);
      console.error("[unosend] send error:", msg);
      return { success: false, error: msg, failure: classifyTransportFailure(err) };
    }
  }

  async sendBatch(emails: EmailPayload[]): Promise<SendResult> {
    const results: Array<{ id?: string; error?: SendFailureInfo }> = [];
    let failures = 0;

    for (let i = 0; i < emails.length; i += 5) {
      const chunk = emails.slice(i, i + 5);
      const chunkResults = await Promise.all(
        chunk.map(async (e) => {
          const r = await this.sendEmail(e);
          if (!r.success) failures++;
          return r.success ? { id: "sent" } : { id: undefined, error: r.failure };
        })
      );
      results.push(...chunkResults);
      // Pace sends to stay under Unosend rate limits
      if (i + 5 < emails.length) {
        await new Promise((res) => setTimeout(res, 200));
      }
    }

    if (failures > 0) {
      console.error(`[unosend] sendBatch: ${failures}/${emails.length} sends failed`);
    }
    return { success: true, data: results };
  }

  async testConnection(): Promise<{ success: boolean; error?: string }> {
    if (!this.apiKey) return { success: false, error: "No API key set." };
    if (!this.apiKey.startsWith("un_")) {
      return { success: false, error: "Unosend API keys start with 'un_'." };
    }
    return { success: true };
  }
}

export class SmtpEmailClient {
  private transportOpts: {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
  };
  private from: string;

  constructor(opts: {
    host: string;
    port: number;
    user: string;
    pass: string;
    fromEmail: string;
    fromName: string;
  }) {
    this.transportOpts = {
      host: opts.host,
      port: opts.port,
      secure: opts.port === 465,
      auth: { user: opts.user, pass: opts.pass },
    };
    this.from = opts.fromName
      ? `${opts.fromName} <${opts.fromEmail}>`
      : opts.fromEmail;
  }

  private createTransport(pool = false) {
    return nodemailer.createTransport({
      ...this.transportOpts,
      // rateLimit: max messages per second across all pooled connections.
      // AWS SES SMTP allows 14/s; we target 10/s to leave headroom.
      ...(pool ? { pool: true, maxConnections: 5, rateLimit: 10 } : {}),
    });
  }

  async sendEmail(payload: EmailPayload): Promise<{ success: boolean; error?: string }> {
    const t = this.createTransport();
    try {
      await t.sendMail({
        from: this.from,
        to: payload.to,
        subject: payload.subject,
        html: payload.htmlBody,
        text: payload.textBody,
        headers: payload.headers,
        ...(payload.attachments?.length
          ? {
              attachments: payload.attachments.map((a) => ({
                filename: a.filename,
                content: a.content,
              })),
            }
          : {}),
      });
      return { success: true };
    } catch (err) {
      return { success: false, error: String(err) };
    } finally {
      t.close();
    }
  }

  async sendBatch(emails: EmailPayload[]): Promise<SendResult> {
    const t = this.createTransport(true);
    const results: Array<{ id?: string; error?: SendFailureInfo }> = [];
    let failures = 0;
    try {
      // Process in chunks of 10, chunk STARTS at least
      // SEND_CHUNK_INTERVAL_MS (1.1s) apart: max ~9.09 messages/second
      // even if sends return instantly, safely under SES's 14/s
      // ceiling. The pause must be start-to-start, not a fixed sleep
      // after each chunk, and it must live here AND in the queue loop:
      // Dec 28, 2026 the queue called sendBatch once per 10-email
      // chunk, the old after-chunk pause never fired, each call's
      // fresh pool reset rateLimit, and sends ran ~24-26/s into SES
      // throttling. See lib/send-pacing.ts.
      let lastChunkStartedAt: number | null = null;
      for (let i = 0; i < emails.length; i += 10) {
        const wait = paceDelayMs(lastChunkStartedAt, Date.now());
        if (wait > 0) await new Promise((res) => setTimeout(res, wait));
        lastChunkStartedAt = Date.now();
        const chunk = emails.slice(i, i + 10);
        const chunkResults = await Promise.all(
          chunk.map(({ to, subject, htmlBody, textBody, headers }) =>
            t
              .sendMail({ from: this.from, to, subject, html: htmlBody, text: textBody, headers })
              .then((info) => ({ id: info.messageId as string | undefined }))
              .catch((err) => {
                failures++;
                // Never discard the reason: an SMTP reply code is a
                // definite refusal (safe to retry), a dropped
                // connection is ambiguous (never auto-resent).
                return { id: undefined as string | undefined, error: classifySmtpFailure(err) };
              })
          )
        );
        results.push(...chunkResults);
      }
      if (failures > 0) {
        console.error(`[smtp] sendBatch: ${failures}/${emails.length} sends failed`);
      }
      return { success: true, data: results };
    } catch (err) {
      return { success: false, error: String(err) };
    } finally {
      t.close();
    }
  }

  async testConnection(): Promise<{ success: boolean; error?: string }> {
    // Non-pooled transporter — verify() hangs on pool transporters in serverless
    const t = this.createTransport(false);
    try {
      await t.verify();
      return { success: true };
    } catch (err) {
      return { success: false, error: String(err) };
    } finally {
      t.close();
    }
  }
}

export async function getEmailClient(
  settings: Record<string, string>
): Promise<ResendClient | UnosendClient | SmtpEmailClient | null> {
  const workspace = await getWorkspace();
  const provider = settings["email_provider"] || (await workspaceEnv("EMAIL_PROVIDER")) || "";

  if (provider === "resend" || (!provider && (settings["resend_api_key"] || (await workspaceEnv("RESEND_API_KEY"))))) {
    const apiKey = settings["resend_api_key"] || (await workspaceEnv("RESEND_API_KEY")) || "";
    if (workspace.id !== "decatur" && !settings["resend_from_email"]) return null;
    if (apiKey) {
      return new ResendClient({
        apiKey,
        fromEmail: settings["resend_from_email"] || (await workspaceEnv("RESEND_FROM_EMAIL")) || "newsletter@thegistdecatur.com",
        fromName: settings["resend_from_name"] || (await workspaceEnv("RESEND_FROM_NAME")) || workspace.name,
      });
    }
  }

  if (provider === "unosend" || (!provider && (settings["unosend_api_key"] || (await workspaceEnv("UNOSEND_API_KEY"))))) {
    const apiKey = settings["unosend_api_key"] || (await workspaceEnv("UNOSEND_API_KEY")) || "";
    if (workspace.id !== "decatur" && !settings["unosend_from_email"]) return null;
    if (apiKey) {
      return new UnosendClient({
        apiKey,
        fromEmail: settings["unosend_from_email"] || (await workspaceEnv("UNOSEND_FROM_EMAIL")) || "newsletter@thegistdecatur.com",
        fromName: settings["unosend_from_name"] || (await workspaceEnv("UNOSEND_FROM_NAME")) || workspace.name,
      });
    }
  }

  if (workspace.id !== "decatur" && !settings["smtp_from"]) return null;
  // SMTP fallback
  const host = settings["smtp_host"] || (await workspaceEnv("SMTP_HOST")) || "";
  const port = parseInt(settings["smtp_port"] || (await workspaceEnv("SMTP_PORT")) || "587");
  const user = settings["smtp_user"] || (await workspaceEnv("SMTP_USER")) || "";
  const pass = settings["smtp_pass"] || (await workspaceEnv("SMTP_PASS")) || "";
  const fromEmail = settings["smtp_from"] || (await workspaceEnv("SMTP_FROM")) || "newsletter@thegistdecatur.com";
  const fromName = settings["smtp_from_name"] || (await workspaceEnv("SMTP_FROM_NAME")) || workspace.name;

  if (!host || !user || !pass) return null;
  return new SmtpEmailClient({ host, port, user, pass, fromEmail, fromName });
}

// Strips HTML to produce a plain-text fallback. Gives Gmail's classifier
// a multipart/alternative signal that reduces Promotions tab placement.
export function htmlToText(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/td>/gi, "  ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
