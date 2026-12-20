import { isMedicationReminderCustomizationEnabled } from "./medication-reminder-customization";
import { prisma } from "./prisma";

// Calendar dates avoid elapsed-hour errors across Paris daylight-saving changes.
export const parisCalendarDay = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(value("year"), value("month") - 1, value("day")) / 86400000;
};

export const isMedicationReminderDue = (
  nextDoseDate: Date,
  daysBefore: number[],
  now = new Date(),
) => {
  const remaining = parisCalendarDay(nextDoseDate) - parisCalendarDay(now);
  return remaining < 0 || daysBefore.includes(remaining);
};

export const getAllMedicationsNotifications = async (now = new Date()) => {
  const customizationEnabled = await isMedicationReminderCustomizationEnabled();
  const pets = await prisma.pet.findMany({
    where: { medications: { some: {} } },
    include: {
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          wantsRemindersMails: true,
          pushSubscriptions: true,
        },
      },
      medications: { include: { reminderPreferences: true } },
    },
  });

  // Each owner's selection is independent, while senders still group by animal.
  return pets.flatMap((pet) =>
    pet.owner.flatMap((owner) => {
      const medications = pet.medications
        .filter((medication) => {
          const preference = medication.reminderPreferences.find(
            (entry) => entry.userId === owner.id,
          );
          const daysBefore =
            customizationEnabled && preference
              ? (preference.daysBefore as number[])
              : [7];
          return isMedicationReminderDue(
            medication.nextDoseDate,
            daysBefore,
            now,
          );
        })
        .map((medication) => ({
          id: medication.id,
          medication: medication.medication,
          nextDoseDate: medication.nextDoseDate,
          frequencyDays: medication.frequencyDays,
        }));
      return medications.length
        ? [{ ...pet, owner: [owner], medications }]
        : [];
    }),
  );
};

export const getUserMedicationNotifications = async (userId: string) => {
  return await prisma.user.findUnique({
    where: { id: userId },
    select: {
      wantsRemindersMails: true,
    },
  });
};

export const createMedicationNotificationLogs = async (
  medications: Array<{ id: number; medication: string; nextDoseDate: Date }>,
  recipientEmail: string,
  petName: string,
  status: "sent" | "failed" = "sent",
  errorMessage?: string,
) => {
  if (medications.length === 0) {
    return { count: 0 };
  }

  const isFailure = status === "failed";

  return await prisma.medicationNotification.createMany({
    data: medications.map((medication) => ({
      type: isFailure ? "EMAIL_REMINDER_FAILED" : "EMAIL_REMINDER_SENT",
      message: isFailure
        ? `Echec d'envoi du rappel a ${recipientEmail} pour ${petName} - ${medication.medication} (${medication.nextDoseDate.toISOString()}) : ${errorMessage || "Erreur inconnue"}`
        : `Email de rappel envoye a ${recipientEmail} pour ${petName} - ${medication.medication} (${medication.nextDoseDate.toISOString()})`,
      medicationId: medication.id,
    })),
  });
};

export const updateUserReminderStatus = async (
  userId: string,
  status: boolean,
) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new Error("User not found");
  }

  return await prisma.user.update({
    where: { id: userId },
    data: { wantsRemindersMails: status },
  });
};
