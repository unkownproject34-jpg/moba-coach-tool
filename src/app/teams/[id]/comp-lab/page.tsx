import { Suspense } from "react";
import { CompLab } from "@/components/comp/CompLab";

export default function CompLabPage() {
  return (
    <Suspense>
      <CompLab />
    </Suspense>
  );
}
