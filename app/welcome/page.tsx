import type { Metadata } from "next";
import { Suspense } from "react";
import { getWorkspace } from "@/lib/workspace";
import WelcomeContent from "@/components/WelcomeContent";

export async function generateMetadata(): Promise<Metadata> {
  const ws = await getWorkspace();
  return {
    title: `Welcome to ${ws.name}`,
    robots: { index: false, follow: false },
  };
}

// Post-signup landing page for the GreetForm onboarding survey. The survey
// itself lives in WelcomeContent (client) because it reads the email from
// the search params; this wrapper only carries the metadata and the
// Suspense boundary useSearchParams requires.
export default function WelcomePage() {
  return (
    <Suspense>
      <WelcomeContent />
    </Suspense>
  );
}
