// Scans staged changes (or the whole tree with --all) for things that look like secrets.
// Exit code 1 when something suspicious is found. Never prints the matched value in full.
import { execSync } from "node:child_process";

const all = process.argv.includes("--all");
const patterns = [
  { name: "Riot API key", re: /RGAPI-[0-9a-f-]{20,}/i },
  { name: "GitHub token", re: /gh[pousr]_[A-Za-z0-9]{30,}/ },
  { name: "Anthropic API key", re: /sk-ant-[A-Za-z0-9_\-]{20,}/ },
  { name: "Private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: "Assigned secret", re: /(api[_-]?key|secret|token|password)\s*[:=]\s*["']?[A-Za-z0-9_\-]{16,}/i },
];

let text;
if (all) {
  text = execSync("git grep -I -n -e .", { encoding: "utf8", maxBuffer: 1 << 28 });
} else {
  const names = execSync("git diff --cached --name-only", { encoding: "utf8" }).split("\n").filter(Boolean);
  const forbidden = names.filter((n) => /(^|\/)\.env($|\.(?!example$))/.test(n) || /\.db$/.test(n));
  if (forbidden.length) {
    console.error("Refusing: staged files must not be committed:", forbidden.join(", "));
    process.exit(1);
  }
  text = execSync("git diff --cached -U0", { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .join("\n");
}

const hits = [];
for (const line of text.split("\n")) {
  for (const p of patterns) {
    const m = line.match(p.re);
    if (m) hits.push(`${p.name}: ${line.slice(0, 60).replace(m[0], m[0].slice(0, 6) + "…")}`);
  }
}
if (hits.length) {
  console.error("Possible secrets found:\n" + hits.join("\n"));
  process.exit(1);
}
console.log(all ? "No secrets found in tracked files." : "No secrets found in staged diff.");
