import type { Metadata } from "next";
import { Suspense } from "react";
import { ShareView } from "@/components/ShareView";

// Share links are for people without an account: keep them out of search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <ShareView />
    </Suspense>
  );
}
