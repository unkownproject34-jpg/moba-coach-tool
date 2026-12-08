import { Suspense } from "react";
import { ChampionAdmin } from "@/components/comp/ChampionAdmin";

export default function ChampionsPage() {
  return (
    <Suspense>
      <ChampionAdmin />
    </Suspense>
  );
}
