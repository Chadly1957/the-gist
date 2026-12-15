// Creative intake validation for package clients (Dec 2026), shared by
// the client token form and the admin intake editor. Word limits come
// from the placement formats: featured variations up to 70 words, the
// Local Visibility solo spotlight message up to 30 words.
import { COMPACT_WORD_LIMIT, FEATURED_WORD_LIMIT, packageByKey, wordCount } from "./packages";

export interface IntakeFields {
  goal: string;
  offer: string;
  destinationUrl: string;
  actionCode: string;
  imageUrl: string;
  offerWallText: string;
  variationAHeadline: string;
  variationABody: string;
  variationBHeadline: string;
  variationBBody: string;
  variationCHeadline: string;
  variationCBody: string;
  variationDHeadline: string;
  variationDBody: string;
}

export const INTAKE_KEYS: (keyof IntakeFields)[] = [
  "goal",
  "offer",
  "destinationUrl",
  "actionCode",
  "imageUrl",
  "offerWallText",
  "variationAHeadline",
  "variationABody",
  "variationBHeadline",
  "variationBBody",
  "variationCHeadline",
  "variationCBody",
  "variationDHeadline",
  "variationDBody",
];

const MAX_LENGTHS: Record<keyof IntakeFields, number> = {
  goal: 500,
  offer: 500,
  destinationUrl: 500,
  actionCode: 60,
  imageUrl: 500,
  offerWallText: 300,
  variationAHeadline: 120,
  variationABody: 2000,
  variationBHeadline: 120,
  variationBBody: 2000,
  variationCHeadline: 120,
  variationCBody: 2000,
  variationDHeadline: 120,
  variationDBody: 2000,
};

export function readIntakeFields(body: Record<string, unknown>): IntakeFields {
  const out = {} as IntakeFields;
  for (const key of INTAKE_KEYS) {
    const v = body[key];
    out[key] = typeof v === "string" ? v.trim().slice(0, MAX_LENGTHS[key]) : "";
  }
  return out;
}

// Which variation bodies a tier uses, and the word limit for each.
// Local Visibility has one solo spotlight message (30 words). Customer
// Action has one campaign with two featured variations (70 each).
// Presenting Partner has up to two campaigns, two variations each.
export function variationSlots(packageKey: string): { bodyKey: keyof IntakeFields; headlineKey: keyof IntakeFields; label: string; wordLimit: number }[] {
  const def = packageByKey(packageKey);
  if (!def) return [];
  if (def.key === "local_visibility") {
    return [{ bodyKey: "variationABody", headlineKey: "variationAHeadline", label: "Solo spotlight message", wordLimit: COMPACT_WORD_LIMIT }];
  }
  const slots = [
    { bodyKey: "variationABody" as keyof IntakeFields, headlineKey: "variationAHeadline" as keyof IntakeFields, label: "Campaign 1, variation A", wordLimit: FEATURED_WORD_LIMIT },
    { bodyKey: "variationBBody" as keyof IntakeFields, headlineKey: "variationBHeadline" as keyof IntakeFields, label: "Campaign 1, variation B", wordLimit: FEATURED_WORD_LIMIT },
  ];
  if (def.campaignCount >= 2) {
    slots.push(
      { bodyKey: "variationCBody", headlineKey: "variationCHeadline", label: "Campaign 2, variation A", wordLimit: FEATURED_WORD_LIMIT },
      { bodyKey: "variationDBody", headlineKey: "variationDHeadline", label: "Campaign 2, variation B", wordLimit: FEATURED_WORD_LIMIT }
    );
  }
  return slots;
}

export function validateIntake(packageKey: string, fields: IntakeFields): string | null {
  if (fields.destinationUrl && !/^https?:\/\//i.test(fields.destinationUrl)) {
    return "The destination link must start with http:// or https://";
  }
  if (fields.imageUrl && !/^https?:\/\//i.test(fields.imageUrl)) {
    return "The image link must start with http:// or https://";
  }
  for (const slot of variationSlots(packageKey)) {
    const words = wordCount(fields[slot.bodyKey]);
    if (words > slot.wordLimit) {
      return `${slot.label} is up to ${slot.wordLimit} words. This copy is ${words} words.`;
    }
  }
  return null;
}

// Copy for one scheduled placement, drawn from the intake variations in
// rotation. Featured placements rotate through the campaign variations;
// solo spotlights use the solo message (Local) or a short form of the
// offer. Returns null when the client has not supplied usable copy yet,
// so the scheduler can flag the proposal instead of inventing copy.
export function placementCopyFor(
  packageKey: string,
  format: "featured" | "compact",
  index: number,
  fields: IntakeFields,
  businessName: string
): { headline: string | null; body: string } | null {
  const slots = variationSlots(packageKey).filter((s) => fields[s.bodyKey]);
  if (format === "featured") {
    if (slots.length === 0) return null;
    const slot = slots[index % slots.length];
    return {
      headline: fields[slot.headlineKey] || businessName,
      body: fields[slot.bodyKey],
    };
  }
  // Solo spotlight: 30 words max. Local uses its message directly.
  // Other tiers reuse the offer text when it fits, else the first
  // variation trimmed is NOT safe to auto-shorten, so flag it missing.
  if (packageKey === "local_visibility") {
    if (!fields.variationABody) return null;
    return { headline: fields.variationAHeadline || null, body: fields.variationABody };
  }
  const candidate = fields.offer || "";
  if (candidate && wordCount(candidate) <= COMPACT_WORD_LIMIT) {
    return { headline: null, body: candidate };
  }
  return null;
}

export const COPY_PENDING_BODY = "Copy pending from the client. Add approved copy before accepting this placement.";
