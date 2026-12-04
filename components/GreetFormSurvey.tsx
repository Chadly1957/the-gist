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
// email is passed through as data-greetform-email when known, which the
// embed script forwards to the survey so GreetForm identifies the
// subscriber and the lead cards can use that email instead of asking for
// it again. The form grows naturally: it lives on its own /welcome page,
// not inside a hero card, so there is nothing for it to stretch.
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

  if (workspaceSlug !== "decatur") return null;

  return (
    // GreetForm's embed script injects its own stylesheet that draws a
    // 1px #d8d3c4 border around the [data-greetform-inline] container,
    // which shows as a faint outline inside our white card. The inline
    // style below overrides it (inline styles beat stylesheet rules),
    // so the embed blends into the card. The iframe itself has no border.
    <div
      className="mt-4"
      style={{ border: "none" }}
      data-greetform-inline
      data-greetform-brand="the-gist-decatur"
      data-greetform-form="the-gist-decatur"
      data-greetform-email={email || undefined}
    />
  );
}
