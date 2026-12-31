import { DEFAULT_MEDICATION_REMINDER_DAYS } from "../../shared/constants/medication";
import { prisma } from "./prisma";

export const getAllMedicationsByPetId = async (petId, userId) => {
  if (!userId)
    throw new Error(
      "Un utilisateur est requis pour lire les alertes personnelles",
    );
  const medications = await prisma.medication.findMany({
    where: {
      petId: parseInt(petId),
    },
    include: { reminderPreferences: { where: { userId } } },
    orderBy: { medication: "asc" },
  });
  return medications.map(({ reminderPreferences, ...medication }) => ({
    ...medication,
    reminderDaysBefore:
      reminderPreferences[0]?.daysBefore ?? DEFAULT_MEDICATION_REMINDER_DAYS,
  }));
};

export const addMedicationEntry = async (
  petId,
  medication,
  frequencyDays,
  nextDoseDate,
  date = new Date(),
  userId,
  reminderDaysBefore,
) => {
  return await prisma.medication.create({
    data: {
      petId: parseInt(petId),
      medication: medication,
      lastDoseDate: new Date(date),
      frequencyDays: parseInt(frequencyDays),
      nextDoseDate: new Date(nextDoseDate),
      ...(reminderDaysBefore !== undefined && {
        reminderPreferences: {
          create: { userId, daysBefore: reminderDaysBefore },
        },
      }),
    },
  });
};

export const updateMedicationEntry = async (
  id,
  medication,
  frequencyDays,
  nextDoseDate,
  date = new Date(),
  userId,
  reminderDaysBefore,
) => {
  return await prisma.medication.update({
    where: { id: parseInt(id) },
    data: {
      medication: medication,
      lastDoseDate: new Date(date),
      frequencyDays: parseInt(frequencyDays),
      nextDoseDate: new Date(nextDoseDate),
      ...(reminderDaysBefore !== undefined && {
        reminderPreferences: {
          upsert: {
            where: {
              userId_medicationId: { userId, medicationId: parseInt(id) },
            },
            create: { userId, daysBefore: reminderDaysBefore },
            update: { daysBefore: reminderDaysBefore },
          },
        },
      }),
    },
  });
};

export const deleteMedicationEntry = async (id) => {
  return await prisma.medication.delete({
    where: { id: parseInt(id) },
  });
};
