// Creates the first account of an invite-only install. Nobody can create invite codes before a platform admin
// exists, so this is the bootstrap. Run it once against the production database, with the host's variables:
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... npm run admin:create
// Then put the same email in PLATFORM_ADMIN_EMAILS on the host and redeploy. The password is never printed.
import "dotenv/config";
import { createMember } from "../src/server/auth/members";
import { MIN_PASSWORD_LENGTH } from "../src/core/auth/signup";
import { isPlatformAdmin, parseAdminEmails } from "../src/core/auth/platform";

async function main() {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const name = (process.env.ADMIN_NAME ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set ADMIN_EMAIL to a valid email address.");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Set ADMIN_PASSWORD (at least ${MIN_PASSWORD_LENGTH} characters).`);
  const res = await createMember({ email, name, password });
  console.log(res.created ? `Created the account ${email}.` : `The account ${email} already exists; its password was not changed.`);
  console.log(
    isPlatformAdmin(email, parseAdminEmails(process.env.PLATFORM_ADMIN_EMAILS))
      ? "PLATFORM_ADMIN_EMAILS already lists this email."
      : "Next: add this email to PLATFORM_ADMIN_EMAILS on the host and redeploy.",
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
