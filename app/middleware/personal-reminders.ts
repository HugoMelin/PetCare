export default defineNuxtRouteMiddleware(async () => {
  let enabled = false;
  try {
    const feature = await useRequestFetch()<{ enabled: boolean }>(
      "/api/public/features/personal-reminders",
    );
    enabled = feature.enabled;
  } catch {
    // A missing flag or unavailable feature service keeps the page inaccessible.
  }
  if (!enabled) return navigateTo("/", { replace: true });
});
