"use client";

import { useEffect } from "react";

const GREETFORM_SCRIPT_SRC = "https://app.greetform.com/embed/greetform.js";

// Inline GreetForm onboarding survey, shown in the subscribe success state
// right after a reader subscribes. The survey asks a few questions and shows
// the reader offers that fit the answers (media kit for business owners,
// Dinner Club for people who want to meet folks).
//
// Only the Decatur workspace has a GreetForm publication (the free plan
// covers one publication), so other cities render nothing. The reader's
// email is passed through as data-greetform-email, which the embed script
// forwards to the survey so GreetForm identifies the subscriber and the
// lead cards can use that email instead of asking for it again. The height
// is pinned at 600px and the form scrolls inside it, so the survey never
// stretches the page section it sits in.
export default function GreetFormSurvey({ email, workspaceSlug }: { email: string; workspaceSlug: string }) {
  useEffect(() => {
    if (workspaceSlug !== "decatur") return;
    if (!document.querySelector(`script[src="${GREETFORM_SCRIPT_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = GREETFORM_SCRIPT_SRC;
      script.async = true;
      document.body.appendChild(script);
    }
  }, [workspaceSlug]);

  if (workspaceSlug !== "decatur" || !email) return null;

  return (
    <div
      className="mt-4"
      data-greetform-inline
      data-greetform-brand="the-gist-decatur"
      data-greetform-form="the-gist-decatur"
      data-greetform-email={email}
      data-greetform-height="600"
    />
  );
}
