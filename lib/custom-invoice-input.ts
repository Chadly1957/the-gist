// Validation for admin custom invoices (Admin > Sponsors > Send Invoice
// > Custom invoice). Pure and shared by the API route and tests so the
// rules Chad sees in the form are the rules the server enforces.
//
// A custom invoice is a one-off USD Stripe invoice with Chad's own
// title, amount, and wording. Nothing here grants a tier or turns
// anything on when paid; it is billing only.

export const CUSTOM_INVOICE_MAX_CENTS = 10_000_000; // $100,000 sanity cap
export const CUSTOM_INVOICE_TITLE_MAX = 200;
export const CUSTOM_INVOICE_DETAILS_MAX = 2000;
export const CUSTOM_INVOICE_DAYS_MIN = 1;
export const CUSTOM_INVOICE_DAYS_MAX = 90;
export const CUSTOM_INVOICE_DAYS_DEFAULT = 7;

export interface CustomInvoiceInput {
  title: string;
  amountCents: number;
  details: string | null;
  daysUntilDue: number;
  idempotencyKey: string | null;
}

export type CustomInvoiceParse =
  | { ok: true; value: CustomInvoiceInput }
  | { ok: false; error: string };

// Amount arrives as dollars from the form ("300", "300.00", "$1,250.50")
// or as a number. Parse by string so cents are exact, never float math.
export function parseAmountToCents(raw: unknown): number | null {
  let s: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    s = String(raw);
  } else if (typeof raw === "string") {
    s = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  } else {
    return null;
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return cents;
}

export function parseCustomInvoiceInput(body: unknown): CustomInvoiceParse {
  const b = (body ?? {}) as Record<string, unknown>;

  const title = typeof b.title === "string" ? b.title.trim() : "";
  if (!title) return { ok: false, error: "Give the invoice a title, like \"Outdoor Living Expo sponsorship\"." };
  if (title.length > CUSTOM_INVOICE_TITLE_MAX) {
    return { ok: false, error: `Title is too long (${CUSTOM_INVOICE_TITLE_MAX} characters max).` };
  }

  const amountCents = parseAmountToCents(b.amount);
  if (amountCents === null) {
    return { ok: false, error: "Enter an amount in dollars, like 300 or 1250.50." };
  }
  if (amountCents <= 0) return { ok: false, error: "Amount must be more than $0." };
  if (amountCents > CUSTOM_INVOICE_MAX_CENTS) {
    return { ok: false, error: "Amount is over the $100,000 sanity cap. Double-check it." };
  }

  let details: string | null = null;
  if (b.details !== undefined && b.details !== null && b.details !== "") {
    if (typeof b.details !== "string") return { ok: false, error: "Details must be text." };
    details = b.details.trim() || null;
    if (details && details.length > CUSTOM_INVOICE_DETAILS_MAX) {
      return { ok: false, error: `Details are too long (${CUSTOM_INVOICE_DETAILS_MAX} characters max).` };
    }
  }

  let daysUntilDue = CUSTOM_INVOICE_DAYS_DEFAULT;
  if (b.daysUntilDue !== undefined && b.daysUntilDue !== null && b.daysUntilDue !== "") {
    const n = typeof b.daysUntilDue === "string" ? Number(b.daysUntilDue) : b.daysUntilDue;
    if (typeof n !== "number" || !Number.isInteger(n) || n < CUSTOM_INVOICE_DAYS_MIN || n > CUSTOM_INVOICE_DAYS_MAX) {
      return {
        ok: false,
        error: `Days to pay must be a whole number from ${CUSTOM_INVOICE_DAYS_MIN} to ${CUSTOM_INVOICE_DAYS_MAX}.`,
      };
    }
    daysUntilDue = n;
  }

  // Client-generated per modal open: a double-click or a retried submit
  // reuses it, so Stripe returns the same invoice instead of sending a
  // second one. Optional; absent means no idempotency protection.
  let idempotencyKey: string | null = null;
  if (b.idempotencyKey !== undefined && b.idempotencyKey !== null && b.idempotencyKey !== "") {
    if (typeof b.idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(b.idempotencyKey)) {
      return { ok: false, error: "Invalid idempotency key." };
    }
    idempotencyKey = b.idempotencyKey;
  }

  return { ok: true, value: { title, amountCents, details, daysUntilDue, idempotencyKey } };
}
