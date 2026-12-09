import { Suspense } from "react";
import { Playbook } from "@/components/comp/Playbook";

export default function PlaybookPage() {
  return (
    <Suspense>
      <Playbook />
    </Suspense>
  );
}
