import { Suspense } from "react";
import { DraftBoard } from "@/components/comp/DraftBoard";

export default function Page() {
  return (
    <Suspense>
      <DraftBoard />
    </Suspense>
  );
}
