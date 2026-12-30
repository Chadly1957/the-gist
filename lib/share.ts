// Facebook share link for an article. Plain sharer URL only: no Facebook
// SDK, no tracking script, nothing loaded from facebook.com until the
// reader clicks. The shared URL is the article's canonical URL (the same
// one in the page's canonical tag and og:url), so Facebook reads the
// headline, description, and hero image from the Open Graph tags already
// on the page, and the click lands on the right city's domain.
export function facebookShareUrl(canonicalUrl: string): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(canonicalUrl)}`;
}
