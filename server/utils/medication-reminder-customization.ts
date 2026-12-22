import { isFeatureEnabled } from "./featureEnabled";

export async function isMedicationReminderCustomizationEnabled() {
  try {
    return (await isFeatureEnabled("medication-reminder-customization"))
      .enabled;
  } catch {
    console.error(
      "Impossible de vérifier la personnalisation des alertes ; utilisation des rappels par défaut.",
    );
    return false;
  }
}

export async function requireMedicationReminderCustomizationEnabled() {
  if (!(await isMedicationReminderCustomizationEnabled())) {
    throw createError({
      statusCode: 503,
      message: "La personnalisation des alertes est temporairement désactivée.",
      data: { code: "MEDICATION_REMINDER_CUSTOMIZATION_DISABLED" },
    });
  }
}
