// Private personal cell + texting consent (2026-12-10, Chad).
//
// personalCell is the contact person's own cell, collected so Chad can
// text Community Partners their results. It is private: never rendered
// on the public directory or listing pages, and distinct from
// publicPhone (the phone the business chose to publish). textingOptInAt
// is the consent timestamp and is set only when the business explicitly
// checked the texting opt-in box.
//
// Every surface that creates or edits a SponsorProfile and accepts these
// fields must go through personalCellData so validation and consent
// rules stay identical: /sponsor signup (community + inquiry routes),
// the legacy apply route, and the sponsor portal profile edit. Surfaces
// that do not collect the field (week checkout, admin partnerships,
// spotlight listing edit) never touch these columns, so they can neither
// wipe a saved number nor fabricate consent.

export function normalizePersonalCell(
  raw: unknown
): { value: string | null } | { error: string } {
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== "string") {
    return { error: "That personal cell number doesn't look right." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  // Letters mean an extension or plain garbage; reject rather than guess.
  if (/[a-zA-Z]/.test(trimmed)) {
    return { error: "That personal cell number doesn't look right." };
  }
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+") && !(digits.length === 11 && digits.startsWith("1"))) {
    return { error: "Please use a US cell number, like (217) 555-0123." };
  }
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) {
    return { error: "Please use a US cell number, like (217) 555-0123." };
  }
  // Loose NANP sanity: area code and exchange cannot start with 0 or 1,
  // and obvious placeholders are not real numbers.
  if (digits[0] < "2" || digits[3] < "2" || /^(\d)\1{9}$/.test(digits) || digits === "1234567890") {
    return { error: "That personal cell number doesn't look right." };
  }
  return { value: `+1${digits}` };
}

type ExistingCell = {
  personalCell?: string | null;
  textingOptInAt?: Date | string | null;
} | null | undefined;

// Build the SponsorProfile data fragment for personalCell/textingOptIn
// from a request body. Only fields actually sent are returned, so flows
// that do not know about the field can never wipe it.
//
// Consent rules:
// - textingOptIn === true requires a number (new or already saved) and
//   stamps textingOptInAt, keeping the original timestamp when the same
//   number re-confirms.
// - textingOptIn === false clears the consent timestamp.
// - Changing or clearing the number without a fresh opt-in clears the
//   timestamp: consent was given for the old number, not the new one.
// - preserveBlank (signup surfaces): a blank field is "not provided",
//   never an erase, and an unchecked box on a re-submit does not revoke
//   a prior opt-in. The portal edit omits it so clearing/unchecking
//   there is an explicit edit that takes effect.
export function personalCellData(
  body: Record<string, unknown>,
  existing?: ExistingCell,
  opts?: { preserveBlank?: boolean }
): {
  data?: { personalCell?: string | null; textingOptInAt?: Date | null };
  error?: string;
} {
  const hasCell = body.personalCell !== undefined;
  const hasOptIn = body.textingOptIn !== undefined;
  if (!hasCell && !hasOptIn) return { data: {} };
  if (hasOptIn && typeof body.textingOptIn !== "boolean") {
    return { error: "Texting opt-in must be checked or unchecked." };
  }
  const optIn = body.textingOptIn === true;
  const existingCell = existing?.personalCell ?? null;
  const existingOptInAt = existing?.textingOptInAt
    ? new Date(existing.textingOptInAt)
    : null;

  const blank =
    !hasCell ||
    body.personalCell === null ||
    (typeof body.personalCell === "string" && !body.personalCell.trim());
  if (opts?.preserveBlank && blank) {
    if (!optIn) return { data: {} };
    if (!existingCell) {
      return { error: "Add your personal cell number to opt in to text updates." };
    }
    return { data: { textingOptInAt: existingOptInAt ?? new Date() } };
  }

  const normalized = normalizePersonalCell(body.personalCell);
  if ("error" in normalized) return { error: normalized.error };
  const value = normalized.value;
  if (optIn && !value) {
    return { error: "Add your personal cell number to opt in to text updates." };
  }

  const data: { personalCell?: string | null; textingOptInAt?: Date | null } = {
    personalCell: value,
  };
  if (!value) {
    data.textingOptInAt = null;
  } else if (optIn) {
    data.textingOptInAt =
      existingCell === value && existingOptInAt ? existingOptInAt : new Date();
  } else if (hasOptIn || existingCell !== value) {
    data.textingOptInAt = null;
  }
  return { data };
}
