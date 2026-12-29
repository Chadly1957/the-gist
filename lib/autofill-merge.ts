// Blank-only merge for listing auto-fill results (2026-12-29, Chad):
// the admin Add business form runs the same website auto-fill as the
// reader signup (/api/sponsor/listing-autofill, script extraction +
// Qwen polish in lib/listing-autofill.ts). This pure helper decides
// what lands in the form: a field Chad already typed is never
// overwritten, only blanks fill, and the caller can say plainly what
// filled and what was kept. No server imports, safe in client code.

export interface AutofillFormState {
  businessName: string;
  description: string;
  category: string;
  logoUrl: string;
  phone: string;
}

export interface AutofillRichState {
  slug: string;
  aboutLong: string;
  offerings: string;
  hours: string;
  address: string;
  publicPhone: string;
  facebookUrl: string;
  instagramUrl: string;
  badges: string;
  currentOffer: string;
  coverUrl: string;
}

export const EMPTY_AUTOFILL_RICH: AutofillRichState = {
  slug: "",
  aboutLong: "",
  offerings: "",
  hours: "",
  address: "",
  publicPhone: "",
  facebookUrl: "",
  instagramUrl: "",
  badges: "",
  currentOffer: "",
  coverUrl: "",
};

const LABELS: Record<string, string> = {
  businessName: "business name",
  description: "description",
  category: "category",
  logoUrl: "logo",
  phone: "phone",
  slug: "listing URL",
  aboutLong: "long about",
  offerings: "offerings",
  hours: "hours",
  address: "address",
  publicPhone: "public phone",
  facebookUrl: "Facebook",
  instagramUrl: "Instagram",
  badges: "badges",
  currentOffer: "current offer",
  coverUrl: "cover photo",
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function mergeAutofillFields(
  form: AutofillFormState,
  rich: AutofillRichState,
  fields: Record<string, unknown>,
  slugify: (name: string) => string
): {
  form: AutofillFormState;
  rich: AutofillRichState;
  filled: string[];
  kept: string[];
} {
  const nextForm = { ...form };
  const nextRich = { ...rich };
  const filled: string[] = [];
  const kept: string[] = [];

  const apply = (
    target: Record<string, string>,
    key: string,
    value: string
  ) => {
    if (!value) return;
    if (!target[key].trim()) {
      target[key] = value;
      filled.push(LABELS[key] || key);
    } else if (target[key].trim() !== value) {
      kept.push(LABELS[key] || key);
    }
  };

  const formTarget = nextForm as unknown as Record<string, string>;
  const richTarget = nextRich as unknown as Record<string, string>;

  apply(formTarget, "businessName", str(fields.businessName));
  apply(formTarget, "description", str(fields.description).slice(0, 300));
  apply(formTarget, "category", str(fields.category));
  apply(formTarget, "logoUrl", str(fields.logoUrl));
  // The site's public phone fills both the contact phone (if blank)
  // and the directory public phone (if blank); typed values win.
  apply(formTarget, "phone", str(fields.publicPhone));

  for (const key of [
    "aboutLong",
    "offerings",
    "hours",
    "address",
    "publicPhone",
    "facebookUrl",
    "instagramUrl",
    "badges",
    "currentOffer",
    "coverUrl",
  ] as const) {
    apply(richTarget, key, str(fields[key]));
  }

  // Listing URL slug follows the business name, same as the reader
  // signup, but only when Chad has not typed one himself.
  if (!nextRich.slug.trim() && nextForm.businessName.trim()) {
    const slug = slugify(nextForm.businessName.trim());
    if (slug) {
      nextRich.slug = slug;
      filled.push(LABELS.slug);
    }
  }

  return { form: nextForm, rich: nextRich, filled, kept };
}
