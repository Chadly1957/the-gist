import { normalizeUrl } from "@/lib/url";
import { isPartnerCategory } from "@/lib/partner-categories";

// Shared free Community Partner listing creation (2026-12-29, Chad):
// the reader-facing signup (/api/sponsor/community) and the admin
// "Add business" form (Admin > Sponsors > Spotlights) both go through
// here so validation, duplicate handling, and the profile/listing
// writes can never diverge. Side effects that belong to a surface
// (confirmation email, newsletter opt-in) stay in that surface's route.

export type CommunityListingStatus = "active" | "pending";

export interface CommunityListingInput {
  businessName: string;
  contactName: string;
  email: string;
  phone: string | null;
  website: string;
  description: string;
  category: string | null;
  ctaLabel: string;
  logoUrl: string | null;
  status: CommunityListingStatus | null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

// Pure validation/normalization, shared by both surfaces and unit
// tested. Messages match what the reader signup has always returned.
export function validateCommunityListingInput(
  body: Record<string, unknown>
): { input: CommunityListingInput } | { error: string } {
  const businessName = str(body.businessName);
  const contactName = str(body.contactName);
  const email = str(body.email).toLowerCase();
  const description = str(body.description);
  if (!businessName || !contactName || !email || !email.includes("@")) {
    return { error: "Business name, contact name, and a valid email are required." };
  }
  let website: string | null = null;
  try {
    website = body.website ? normalizeUrl(String(body.website)) : null;
  } catch {
    return { error: "That website URL doesn't look right." };
  }
  if (!website) {
    return { error: "A website or link is required." };
  }
  if (!description) {
    return { error: "Please add a one-line description." };
  }
  if (description.length > 300) {
    return { error: "Keep your description to 300 characters or less." };
  }
  // Directory category: optional at the API, required by the signup
  // form. Anything unrecognized is stored as null rather than
  // rejected, so an old client can never lose a signup over it.
  const category = isPartnerCategory(body.category) ? body.category : null;
  const logoRaw = str(body.logoUrl);
  const logoUrl = /^https?:\/\//.test(logoRaw) ? logoRaw : null;
  // Status is admin-only input: the reader route never forwards it, so
  // a public signup cannot pick its own status. When present it must
  // be a real choice, never silently coerced.
  let status: CommunityListingStatus | null = null;
  if (body.status !== undefined && body.status !== null && body.status !== "") {
    if (body.status !== "active" && body.status !== "pending") {
      return { error: "Status must be active or pending." };
    }
    status = body.status;
  }
  return {
    input: {
      businessName,
      contactName,
      email,
      phone: str(body.phone) || null,
      website,
      description,
      category,
      ctaLabel: str(body.ctaLabel) || "Visit Website",
      logoUrl,
      status,
    },
  };
}

