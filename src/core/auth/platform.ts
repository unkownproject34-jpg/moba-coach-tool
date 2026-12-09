// Platform admins: a role separate from organization roles. It is not stored in the database; it comes from the
// PLATFORM_ADMIN_EMAILS environment variable (comma-separated). Nobody is a platform admin when it is unset.
// Organization owners are NOT platform admins: owning an organization grants nothing platform-wide.

/** Parses the env value into lower-case, trimmed emails. Empty entries are dropped. */
export function parseAdminEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
}

/** True when the email is on the platform admin list. An empty list means no platform admins. */
export function isPlatformAdmin(email: string, adminEmails: readonly string[]): boolean {
  const e = email.trim().toLowerCase();
  return e.length > 0 && adminEmails.includes(e);
}
