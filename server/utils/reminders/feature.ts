import { createError } from "h3";
import { isFeatureEnabled } from "../featureEnabled";

export async function isPersonalRemindersEnabled() {
  try {
    return (await isFeatureEnabled("personal-reminders")).enabled;
  } catch {
    console.error(
      "Impossible de vérifier personal-reminders ; rappels personnels désactivés.",
    );
    return false;
  }
}

export async function requirePersonalRemindersEnabled() {
  if (!(await isPersonalRemindersEnabled())) {
    throw createError({
      statusCode: 503,
      message: "Les rappels personnels sont temporairement désactivés.",
      data: { code: "PERSONAL_REMINDERS_DISABLED" },
    });
  }
}
