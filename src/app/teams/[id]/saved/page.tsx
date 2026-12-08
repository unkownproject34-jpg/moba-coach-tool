import { Suspense } from "react";
import { SavedList } from "@/components/comp/SavedList";

export default function Page() {
  return (
    <Suspense>
      <SavedList />
    </Suspense>
  );
}
