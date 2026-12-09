import { Suspense } from "react";
import { CompBuilder } from "@/components/comp/CompBuilder";

export default function CompBuilderPage() {
  return (
    <Suspense>
      <CompBuilder />
    </Suspense>
  );
}
