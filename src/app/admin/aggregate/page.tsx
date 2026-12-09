import { Suspense } from "react";
import { AggregateAdmin } from "@/components/admin/AggregateAdmin";

export default function AggregateAdminPage() {
  return (
    <main className="mx-auto max-w-4xl p-6">
      <Suspense>
        <AggregateAdmin />
      </Suspense>
    </main>
  );
}
