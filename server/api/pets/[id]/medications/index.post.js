import { DEFAULT_MEDICATION_REMINDER_DAYS } from "~~/shared/constants/medication";
import { requireMedicationReminderCustomizationEnabled } from "~~/server/utils/medication-reminder-customization";
import { prisma } from "~~/server/utils/prisma";
import { requirePetOwner } from "~~/server/utils/pets";
import { requireAuth } from "~~/server/utils/auth";
import {
  addMedicationEntry,
  updateMedicationEntry,
} from "~~/server/utils/medications";

export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const { id } = event.context.params;
  const body = await readBody(event);
  const {
    medication,
    frequencyDays,
    lastDoseDate = new Date(),
    entryId,
    reminderDaysBefore: rawReminderDays,
  } = body;

  if (!id) return { error: "Pet ID is required" };

  await requirePetOwner(event.context.session.user.id, id);
  if (!medication || !frequencyDays) {
    return { error: "Medication and frequencyDays are required" };
  }

  let reminderDaysBefore;
  if (rawReminderDays !== undefined) {
    await requireMedicationReminderCustomizationEnabled();
    if (
      !Array.isArray(rawReminderDays) ||
      rawReminderDays.some((day) => !Number.isSafeInteger(day) || day < 0)
    ) {
      throw createError({
        statusCode: 400,
        message:
          "Les alertes doivent être des nombres entiers de jours positifs ou nuls.",
      });
    }
    reminderDaysBefore = [...new Set(rawReminderDays)].sort((a, b) => b - a);
  }
  const userId = event.context.session.user.id;

  const nextDoseDate = new Date(
    new Date(lastDoseDate).getTime() + frequencyDays * 24 * 60 * 60 * 1000,
  );

  let result;
  if (entryId) {
    const entry = await prisma.medication.findFirst({
      where: { id: parseInt(entryId), petId: Number(id) },
      select: { id: true },
    });
    if (!entry) {
      throw createError({ statusCode: 404, message: "Médicament introuvable" });
    }

    result = await updateMedicationEntry(
      entryId,
      medication,
      frequencyDays,
      nextDoseDate,
      lastDoseDate,
      userId,
      reminderDaysBefore,
    );
  } else {
    result = await addMedicationEntry(
      id,
      medication,
      frequencyDays,
      nextDoseDate,
      lastDoseDate,
      userId,
      reminderDaysBefore,
    );
  }

  const preference = await prisma.medicationReminderPreference.findUnique({
    where: { userId_medicationId: { userId, medicationId: result.id } },
  });
  return {
    ...result,
    reminderDaysBefore:
      preference?.daysBefore ?? DEFAULT_MEDICATION_REMINDER_DAYS,
  };
});
