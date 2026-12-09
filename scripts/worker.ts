// Standalone scheduler: automatic soloQ sync, inactivity alerts and weekly reports, outside the web server.
// Run with `npm run worker` (tsx --conditions=react-server, so the server-only guard is satisfied).
// Set EMBEDDED_SCHEDULER=off on the web process when this runs, so the work is not done twice.
import "dotenv/config";
import { runTick } from "../src/server/scheduler";
import { analysisConfig } from "../src/core/config";

if (!analysisConfig.autoSync.enabled) {
  console.log("[worker] AUTO_SYNC=off: nothing to schedule, exiting.");
  process.exit(0);
}

const intervalMs = analysisConfig.autoSync.tickSeconds * 1000;
console.log(`[worker] tick every ${analysisConfig.autoSync.tickSeconds}s; sync every ${analysisConfig.autoSync.intervalMinutes} min`);

// One log line per tick, so the host's log shows the worker is alive.
const tick = () => {
  console.log(`[worker] tick ${new Date().toISOString()}`);
  void runTick();
};
const timer = setInterval(tick, intervalMs);
tick();

function stop(signal: string) {
  clearInterval(timer);
  console.log(`[worker] ${signal} received, stopping`);
  process.exit(0);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
