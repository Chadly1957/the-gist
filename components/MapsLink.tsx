"use client";

import { useEffect, useState } from "react";

// Clickable address that opens the reader's maps app: Apple Maps on
// Apple platforms, Google Maps everywhere else. Renders the Google
// Maps URL on the server, then swaps after mount on Apple devices.
export default function MapsLink({
  address,
  businessName,
  className,
}: {
  address: string;
  businessName?: string;
  className?: string;
}) {
  const query = encodeURIComponent(
    businessName ? `${businessName}, ${address}` : address
  );
  const [href, setHref] = useState(
    `https://www.google.com/maps/search/?api=1&query=${query}`
  );
  useEffect(() => {
    const ua = navigator.userAgent || "";
    const platform = navigator.platform || "";
    if (/iPhone|iPad|iPod|Mac/i.test(ua) || /Mac|iPhone|iPad/i.test(platform)) {
      setHref(`https://maps.apple.com/?q=${query}`);
    }
  }, [query]);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title="Open in Maps"
    >
      {address}
    </a>
  );
}
