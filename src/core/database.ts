// Which database the app runs on, decided by the DATABASE_URL scheme (pure).
// postgres:// and postgresql:// run on Postgres; anything else (file:..., unset) stays on SQLite for local development.

export type DatabaseKind = "sqlite" | "postgres";

export function databaseKind(url: string | undefined): DatabaseKind {
  return /^postgres(ql)?:\/\//i.test((url ?? "").trim()) ? "postgres" : "sqlite";
}
