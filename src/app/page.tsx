import { Suspense } from "react";
import { connection } from "next/server";
import { headers } from "next/headers";
import { HomeClient } from "@/components/HomeClient";
import { Landing } from "@/components/Landing";
import { auth } from "@/server/auth/config";

// Logged-out visitors see the landing page; signed-in users see their teams. The session check is dynamic,
// so it lives in a child wrapped in Suspense (the page itself stays a thin shell).
export default function Home() {
  return (
    <Suspense>
      <HomeGate />
    </Suspense>
  );
}

async function HomeGate() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return <Landing contact={process.env.CONTACT_EMAIL?.trim() ?? ""} />;
  return <HomeClient />;
}
