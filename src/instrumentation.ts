// Runs once per server start. Starts the automatic soloQ sync scheduler on the Node.js runtime.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startScheduler } = await import("./server/scheduler");
  startScheduler();
}
