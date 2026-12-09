import { Suspense } from "react";
import { AdminHome } from "@/components/admin/AdminHome";

export default function AdminPage() {
  return (
    <main className="mx-auto max-w-4xl p-6">
      <Suspense>
        <AdminHome />
      </Suspense>
    </main>
  );
}
