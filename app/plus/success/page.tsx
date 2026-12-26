"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import PlusMemberPanel from "@/components/PlusMemberPanel";

function Inner() {
  const params = useSearchParams();
  return (
    <div className="min-h-screen bg-[#fffaf2] flex flex-col">
      <SiteHeader />
      <main className="flex-1 w-full max-w-2xl mx-auto px-5 py-10">
        <PlusMemberPanel sessionId={params.get("session_id") || undefined} welcome />
      </main>
    </div>
  );
}

export default function PlusSuccessPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
