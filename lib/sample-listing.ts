// Code-level demo data for /partners/sample-listing. This is the
// gold-standard example businesses see before filling in their own
// profile. It is never written to the database and never appears in
// the directory grid or sitemap.
import type { PartnerListing } from "./partners-directory";

export const SAMPLE_LISTING_SLUG = "sample-listing";

export const SAMPLE_LISTING: PartnerListing = {
  id: "sample-listing",
  businessName: "Prairie Street Bakery & Cafe (Sample)",
  logoUrl: "/the-gist-logo.png",
  description: "Fresh bread, pastries, and coffee in downtown Decatur, baked in-house every morning.",
  ctaLabel: "Visit Website",
  ctaUrl: "https://thegistdecatur.com/partners/sample-listing",
  category: "food-drink",
  createdAt: new Date("2026-12-09T00:00:00Z"),
  approvedAt: new Date("2026-12-09T00:00:00Z"),
  slug: SAMPLE_LISTING_SLUG,
  coverUrl: "/sample-listing/cover.jpg",
  gallery: ["/sample-listing/bread.jpg", "/sample-listing/coffee.jpg", "/sample-listing/cakes.jpg", "/sample-listing/cover.jpg"],
  aboutLong: [
    "Prairie Street Bakery & Cafe is a family-run bakery serving Decatur, Mt. Zion, Forsyth, and Maroa. We bake everything in-house each morning, from sourdough loaves and cinnamon rolls to custom cakes for birthdays, weddings, and office gatherings.",
    "Stop in for coffee and a pastry, order ahead for pickup, or let us cater your next event. This sample listing shows everything a business can add to its free Community Partner profile: photos, hours, offerings, badges, and a current offer.",
  ].join("\n\n"),
  offerings: [
    "Fresh sourdough and sandwich breads",
    "Pastries, cinnamon rolls, and muffins",
    "Custom cakes and cupcakes",
    "Coffee, espresso, and seasonal drinks",
    "Catering for offices and events",
    "Day-old bread rack, half price after 4 PM",
  ].join("\n"),
  hours: [
    "Monday: 6:30 AM - 3:00 PM",
    "Tuesday: 6:30 AM - 3:00 PM",
    "Wednesday: 6:30 AM - 3:00 PM",
    "Thursday: 6:30 AM - 3:00 PM",
    "Friday: 6:30 AM - 5:00 PM",
    "Saturday: 7:00 AM - 2:00 PM",
    "Sunday: Closed",
  ].join("\n"),
  address: "123 Prairie Street, Decatur, IL 62523",
  publicPhone: "217-555-0142",
  facebookUrl: "https://www.facebook.com/",
  instagramUrl: "https://www.instagram.com/",
  badges: "family-owned,woman-owned,locally-owned",
  currentOffer: "Free coffee with any pastry before 9 AM, Monday through Friday. Mention The Gist.",
};
