import { Suspense } from "react";
import { ReportsList } from "@/components/Reports";

export default function Page() {
  return (
    <Suspense>
      <ReportsList />
    </Suspense>
  );
}
