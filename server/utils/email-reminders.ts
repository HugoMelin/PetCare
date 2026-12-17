import { isFeatureEnabled } from "./featureEnabled";

export async function isEmailRemindersEnabled() {
  try {
    return (await isFeatureEnabled("email-notifications")).enabled;
  } catch {
    console.error(
      "Impossible de vérifier la fonctionnalité email-notifications ; rappels e-mail désactivés.",
    );
    return false;
  }
}

export async function requireEmailRemindersEnabled() {
  if (!(await isEmailRemindersEnabled()))
    throw createError({
      statusCode: 503,
      message: "Les rappels par e-mail sont temporairement désactivés.",
      data: { code: "EMAIL_NOTIFICATIONS_DISABLED" },
    });
}
