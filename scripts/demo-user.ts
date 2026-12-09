// Dev only: a seeded demo user that a browser can sign in with (screenshots, manual checks).
// `npm run demo:seed` first, then `npm run demo:user`. Creates or resets demo@moba.test, gives it an
// organization and attaches the FIXTURE team. The password is kept in .env as DEMO_PASSWORD (git-ignored).
// Refuses to run when NODE_ENV is production.
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { db } from "../src/server/db";
import { createMember, resetPassword } from "../src/server/auth/members";

const EMAIL = "demo@moba.test";
const NAME = "Demo Koç";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("demo:user is for development only");

  let password = process.env.DEMO_PASSWORD;
  if (!password) {
    password = randomBytes(18).toString("base64url");
    const needsBreak = existsSync(".env") && !readFileSync(".env", "utf8").endsWith("\n");
    appendFileSync(".env", `${needsBreak ? "\n" : ""}DEMO_PASSWORD=${password}\n`);
    console.log("DEMO_PASSWORD was missing: a new one was written to .env (git-ignored).");
  }

  const user = await createMember({ email: EMAIL, name: NAME, password });
  if (!user.created) await resetPassword(user.userId, password);

  const membership = await db.membership.findFirst({ where: { userId: user.userId, role: "owner" } });
  const orgId =
    membership?.organizationId ??
    (await db.organization.create({ data: { name: "Demo Organizasyon", memberships: { create: { userId: user.userId, role: "owner" } } } })).id;

  const fixture = await db.team.findFirst({ where: { name: "FIXTURE" } });
  if (!fixture) console.log('No FIXTURE team yet: run "npm run demo:seed" and then this script again.');
  else if (fixture.organizationId !== orgId) await db.team.update({ where: { id: fixture.id }, data: { organizationId: orgId } });

  console.log(`Demo user ready: ${EMAIL}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
