import { processCommunications } from "../utils/admin/communication-worker";

export default defineNitroPlugin((nitro) => {
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = processCommunications()
      .catch((error: unknown) => {
        console.error(
          "Impossible de traiter la file des communications.",
          error,
        );
      })
      .finally(() => {
        running = undefined;
      });
  };
  tick();
  const interval = setInterval(tick, 15000);
  interval.unref();
  nitro.hooks.hook("close", async () => {
    clearInterval(interval);
    await running;
  });
});
