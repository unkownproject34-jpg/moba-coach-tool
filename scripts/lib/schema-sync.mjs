// Keeps the Postgres copy of the Prisma schema in step with the SQLite schema (prisma/schema.prisma).
// The models must be identical text; the header (generator and datasource) may differ. Every model must also
// have a CREATE TABLE in the Postgres migrations.

/** The part of a schema file from its first model or enum declaration on (generator/datasource excluded). */
export function modelRegion(src) {
  const text = src.replace(/\r\n/g, "\n");
  const m = /^(model|enum) /m.exec(text);
  if (!m) throw new Error("schema has no models");
  return text.slice(m.index).replace(/\s*$/, "\n");
}

export function modelNames(src) {
  return [...src.replace(/\r\n/g, "\n").matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
}

/** Problems as readable strings; an empty list means the schemas are in sync. */
export function syncProblems({ sqlite, postgres, migrationSql }) {
  const problems = [];
  if (modelRegion(sqlite) !== modelRegion(postgres)) {
    const a = new Set(modelRegion(sqlite).split("\n"));
    const b = new Set(modelRegion(postgres).split("\n"));
    const onlySqlite = [...a].filter((l) => !b.has(l)).slice(0, 5);
    const onlyPg = [...b].filter((l) => !a.has(l)).slice(0, 5);
    problems.push(`models differ (sqlite only: ${JSON.stringify(onlySqlite)}; postgres only: ${JSON.stringify(onlyPg)})`);
  }
  const created = new Set([...migrationSql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]));
  for (const name of modelNames(postgres)) {
    if (!created.has(name)) problems.push(`no CREATE TABLE "${name}" in the Postgres migrations`);
  }
  return problems;
}

/** Model names in an order where a model comes after every model its foreign keys point to. */
export function dependencyOrder(src) {
  const text = src.replace(/\r\n/g, "\n");
  const models = new Map();
  for (const block of text.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const deps = new Set();
    for (const line of block[2].split("\n")) {
      if (!/@relation\(/.test(line) || !/fields:/.test(line)) continue;
      const type = /^\s*\w+\s+(\w+)/.exec(line)?.[1];
      if (type && type !== block[1]) deps.add(type);
    }
    models.set(block[1], deps);
  }
  const order = [];
  const done = new Set();
  while (order.length < models.size) {
    let progressed = false;
    for (const [name, deps] of models) {
      if (done.has(name)) continue;
      if ([...deps].every((d) => done.has(d) || !models.has(d))) {
        order.push(name);
        done.add(name);
        progressed = true;
      }
    }
    if (!progressed) throw new Error("cyclic model dependencies: " + [...models.keys()].filter((n) => !done.has(n)).join(", "));
  }
  return order;
}
