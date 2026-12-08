import { Suspense } from "react";
import { TeamDashboard } from "@/components/TeamDashboard";

export default function TeamPage() {
  return (
    <Suspense>
      <TeamDashboard />
    </Suspense>
  );
}
