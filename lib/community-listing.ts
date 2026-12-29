import { prisma } from "@/lib/db";
import { richProfileData } from "@/lib/canonical-profile";
import { personalCellData } from "@/lib/personal-cell";
import {
  validateCommunityListingInput,
  type CommunityListingStatus,
} from "@/lib/community-listing-input";

export {
  validateCommunityListingInput,
  type CommunityListingInput,
  type CommunityListingStatus,
} from "@/lib/community-listing-input";

// Create or update the PROFILE (single source of truth for the
// business's public info) and its SpotlightListing together, in the
// current workspace (the workspace-scoped prisma client handles the
// city; admin adds land in whichever workspace Chad has switched to).
//
// Duplicate handling matches the reader signup: one person can own
// several businesses, so the match is email + business name
// (case-insensitive). A match reuses that profile and its existing
// listing instead of stacking a duplicate in the directory; the
// caller learns via profileCreated/listingCreated so the admin UI can
// say "already existed, updated" instead of pretending it is new.
export async function createOrUpdateCommunityListing(
  body: Record<string, unknown>,
  opts?: { status?: CommunityListingStatus }
) {
  const validated = validateCommunityListingInput(body);
  if ("error" in validated) return validated;
  const input = validated.input;
  const status = opts?.status ?? input.status;

  // Rich directory fields carried through signup (e.g. from the magic
  // auto-fill): they land on the canonical profile record, never lost.
  // nonEmptyOnly so a plain re-submit can never erase page content.
  const rich = richProfileData(body, { nonEmptyOnly: true });
  if (rich.error) return { error: rich.error };

  let profile = await prisma.sponsorProfile.findFirst({
    where: {
      email: input.email,
      businessName: { equals: input.businessName, mode: "insensitive" },
    },
    orderBy: { createdAt: "asc" },
  });
  // Private personal cell + texting consent. preserveBlank: a re-submit
  // with the optional field left blank never erases a saved number or a
  // prior opt-in. The admin form does not collect it, so it is a no-op
  // there and can neither wipe a number nor fabricate consent.
  const cell = personalCellData(body, profile, { preserveBlank: true });
  if (cell.error) return { error: cell.error };
  // Slug chosen at signup: never let a collision fail the signup.
  // Suffix until free (excluding this business's own profile).
  if (rich.data && typeof rich.data.slug === "string" && rich.data.slug) {
    const base = rich.data.slug;
    let candidate = base;
    for (let n = 2; n < 50; n++) {
      const taken = await prisma.sponsorProfile.findFirst({
        where: { slug: candidate, ...(profile ? { id: { not: profile.id } } : {}) },
        select: { id: true },
      });
      if (!taken) break;
      candidate = `${base}-${n}`;
    }
    rich.data.slug = candidate;
  }

  const profileCreated = !profile;
  if (!profile) {
    profile = await prisma.sponsorProfile.create({
      data: {
        businessName: input.businessName,
        contactName: input.contactName,
        email: input.email,
        phone: input.phone,
        website: input.website,
        description: input.description,
        category: input.category,
        logoUrl: input.logoUrl,
        ...rich.data,
        ...cell.data,
      },
    });
  } else {
    profile = await prisma.sponsorProfile.update({
      where: { id: profile.id },
      data: {
        description: input.description,
        category: input.category,
        website: input.website,
        ...(input.phone ? { phone: input.phone } : {}),
        ...(input.logoUrl ? { logoUrl: input.logoUrl } : {}),
        ...rich.data,
        ...cell.data,
      },
    });
  }

  // A returning business reuses its existing listing instead of
  // stacking a duplicate in the directory. The listing keeps a
  // snapshot of the profile fields (legacy columns, see schema),
  // updated here so it never drifts from the profile.
  const existingListing = await prisma.spotlightListing.findFirst({
    where: { sponsorId: profile.id },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  const listingData = {
    businessName: profile.businessName,
    description: input.description,
    ctaUrl: input.website,
    // Only overwrite the button label when the caller sent one, so a
    // reader re-submit (which never sends it) cannot reset a custom
    // label back to the default.
    ...(typeof body.ctaLabel === "string" && body.ctaLabel.trim()
      ? { ctaLabel: input.ctaLabel }
      : {}),
    category: input.category,
    ...(profile.logoUrl ? { logoUrl: profile.logoUrl } : {}),
  };
  const listingCreated = !existingListing;
  const listing = existingListing
    ? await prisma.spotlightListing.update({
        where: { id: existingListing.id },
        data: {
          ...listingData,
          // Only an explicit admin status choice moves an existing
          // listing (e.g. reviving an expired one to active). The
          // reader re-submit passes none and never changes status.
          ...(status
            ? { status, approvedAt: status === "active" ? new Date() : undefined }
            : {}),
        },
      })
    : await prisma.spotlightListing.create({
        data: {
          sponsorId: profile.id,
          ctaLabel: input.ctaLabel,
          ...listingData,
          status: status ?? "active",
          approvedAt: (status ?? "active") === "active" ? new Date() : null,
        },
      });

  return { profile, listing, profileCreated, listingCreated };
}
