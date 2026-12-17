import {
  createMedicationNotificationLogs,
  getAllMedicationsNotifications,
} from "~~/server/utils/medicationsNotfications";
import { medicationsReminderEmail } from "~~/server/mails/medications-reminder";
import { sendMedicationPushReminders } from "~~/server/utils/push-reminders";
import { isEmailRemindersEnabled } from "~~/server/utils/email-reminders";
import { sendEmail } from "~~/server/utils/resend";

const assertEmailSent = (emailResult) => {
  if (!emailResult?.error) {
    return;
  }

  const error = emailResult.error;
  const statusCode = error.statusCode ? ` (${error.statusCode})` : "";

  throw new Error(
    error.message
      ? `Erreur Resend${statusCode}: ${error.message}`
      : "Erreur Resend inconnue",
  );
};

export default defineEventHandler(async (event) => {
  const secret = getHeader(event, "x-cron-secret");

  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    throw createError({ statusCode: 401, message: "Unauthorized" });
  }

  const data = [{ date: new Date().toISOString() }];
  const result = await getAllMedicationsNotifications();
  const medicationsUrl = `${process.env.CLIENT_URL}/medicaments`;
  const pets = result.map((pet) => pet);

  const pushResults = await sendMedicationPushReminders(pets);
  data.push(...pushResults);

  for (const pet of pets) {
    if (pet.medications.length > 0) {
      for (const owner of pet.owner) {
        if (!owner.wantsRemindersMails) continue;
        // Recheck each recipient so disabling the feature also stops an ongoing batch.
        if (!(await isEmailRemindersEnabled())) {
          data.push({ channel: "email", status: "disabled" });
          return data;
        }
        try {
          const emailResult = await sendEmail(
            "Notifications PetCare <contact@petcare.torefi.fr>",
            owner.email,
            `Rappel médicament pour ${pet.name} - Ne pas répondre`,
            medicationsReminderEmail({
              clientName: owner.name,
              petName: pet.name,
              medications: pet.medications.map((medication) => ({
                name: medication.medication,
                nextDoseDate: medication.nextDoseDate,
                frequencyDays: medication.frequencyDays,
              })),
              medicationsUrl,
            }),
          );

          assertEmailSent(emailResult);

          const emailLog = {
            to: owner.email,
            petId: pet.id,
            emailSent: true,
            emailResult,
          };

          data.push(emailLog);

          try {
            const notificationLogsResult =
              await createMedicationNotificationLogs(
                pet.medications,
                owner.email,
                pet.name,
              );

            emailLog.notificationLogsCreated = notificationLogsResult.count;
          } catch (logError) {
            emailLog.notificationLogsCreated = 0;
            emailLog.notificationLogError =
              logError instanceof Error ? logError.message : "Erreur inconnue";
          }
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : "Erreur inconnue";
          const emailLog = {
            to: owner.email,
            petId: pet.id,
            emailSent: false,
            error: errorMessage,
          };

          data.push(emailLog);

          try {
            const notificationLogsResult =
              await createMedicationNotificationLogs(
                pet.medications,
                owner.email,
                pet.name,
                "failed",
                errorMessage,
              );

            emailLog.notificationLogsCreated = notificationLogsResult.count;
          } catch (logError) {
            emailLog.notificationLogsCreated = 0;
            emailLog.notificationLogError =
              logError instanceof Error ? logError.message : "Erreur inconnue";
          }
        }
      }
    }
  }

  return data;

  /* return medicationsReminderEmail({
    clientName: "Hugo",
    petName: "Oslo",
    medications: [
      {
        name: "Bravecto",
        nextDoseDate: new Date("2026-04-22T00:00:00.000Z"),
        frequencyDays: 30,
      },
    ],
    medicationsUrl,
  }); */
});
