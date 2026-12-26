import { processReminders } from "../utils/reminders/worker";

export default defineNitroPlugin((nitro) => {
  if (process.env.REMINDERS_WORKER_ENABLED === "false") return;
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = processReminders()
      .catch((error: unknown) => {
        console.error("Impossible de traiter les rappels personnels.", error);
      })
      .finally(() => {
        running = undefined;
      });
  };
  tick();
  const interval = setInterval(tick, 30000);
  interval.unref();
  nitro.hooks.hook("close", async () => {
    clearInterval(interval);
    await running;
  });
});
