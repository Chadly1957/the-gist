import { facebookShareUrl } from "@/lib/share";

// "Share on Facebook" for article pages. A plain link to Facebook's
// sharer with the article's canonical URL: no SDK, no tracking script.
// Opens in a new tab so the reader keeps the article. Server component,
// works with JavaScript off and on mobile (Facebook's own share sheet
// takes it from there).
export default function FacebookShareButton({
  url,
  headline,
}: {
  url: string;
  headline: string;
}) {
  return (
    <a
      href={facebookShareUrl(url)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Share "${headline}" on Facebook (opens in a new tab)`}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#1877F2] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1466d6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2] focus-visible:ring-offset-2"
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        className="h-4 w-4 shrink-0 fill-current"
      >
        <path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2.1-.1-2.1 0-3.6 1.3-3.6 3.7V11H8.3v3h2.4v7h2.8Z" />
      </svg>
      Share on Facebook
    </a>
  );
}
