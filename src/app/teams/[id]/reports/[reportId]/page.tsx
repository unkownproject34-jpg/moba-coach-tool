import { Suspense } from "react";
import { ReportView } from "@/components/Reports";

export default function Page() {
  return (
    <Suspense>
      <ReportView />
    </Suspense>
  );
}
