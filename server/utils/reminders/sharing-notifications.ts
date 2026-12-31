import { prisma } from "../prisma";
import { sendEmail } from "../resend";
import { sendUserPush, isPushEnabled } from "../push";
import { isEmailRemindersEnabled } from "../email-reminders";
import { personalReminderEmail } from "../../mails/personal-reminder";
import { isPersonalRemindersEnabled } from "./feature";

type ShareKey = { reminderId: string; userId: string };

async function canSend(key: ShareKey) {
  if (await isPersonalRemindersEnabled()) return true;
  await prisma.reminderRecipient.updateMany({
    where: { ...key, notificationStatus: "sending" },
    data: {
      notificationStatus: "pending",
      notificationChannel: null,
      notificationError: null,
    },
  });
  return false;
}

/** The recipient row is also an outbox entry, created atomically with the share.
 * Removing and explicitly re-adding a recipient creates a new notification;
 * ordinary reminder edits leave the existing notification state unchanged.
 */
export async function processReminderSharingNotifications() {
  if (!(await isPersonalRemindersEnabled())) return;
  // An interrupted provider call is ambiguous. Never retry and risk duplicates.
  await prisma.reminderRecipient.updateMany({
    where: {
      notificationStatus: "sending",
      notificationUpdatedAt: { lt: new Date(Date.now() - 15 * 60000) },
    },
    data: {
      notificationStatus: "unknown",
      notificationError: "Envoi interrompu, résultat inconnu.",
    },
  });
  const candidates = await prisma.reminderRecipient.findMany({
    where: { notificationStatus: "pending" },
    orderBy: [
      { notificationUpdatedAt: "asc" },
      { reminderId: "asc" },
      { userId: "asc" },
    ],
    take: 100,
    select: { reminderId: true, userId: true },
  });
  for (const key of candidates) {
    if (!(await isPersonalRemindersEnabled())) return;
    const claimed = await prisma.$transaction(async (tx) => {
      // Same lock order as reminder mutations and owner removal.
      const parent = await tx.reminder.updateMany({
        where: { id: key.reminderId },
        data: { revision: { increment: 0 } },
      });
      if (!parent.count) return null;
      const claim = await tx.reminderRecipient.updateMany({
        where: { ...key, notificationStatus: "pending" },
        data: { notificationStatus: "sending" },
      });
      if (!claim.count) return null;
      return tx.reminderRecipient.findUniqueOrThrow({
        where: { reminderId_userId: key },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              emailVerified: true,
              banned: true,
              wantsRemindersMails: true,
            },
          },
          reminder: {
            include: {
              user: { select: { name: true } },
              pet: {
                select: {
                  name: true,
                  createdByUserId: true,
                  owner: { select: { id: true } },
                },
              },
            },
          },
        },
      });
    });
    if (!claimed) continue;
    if (!(await canSend(key))) return;
    let status = "skipped";
    let channel: "push" | "email" | null = null;
    let error: string | null = null;
    try {
      const { user, reminder } = claimed;
      const { pet } = reminder;
      const ownsPet =
        pet.createdByUserId === user.id ||
        pet.owner.some((owner) => owner.id === user.id);
      if (
        user.banned ||
        !ownsPet ||
        reminder.cancelled ||
        reminder.scheduledAt <= new Date()
      ) {
        error = "Compte indisponible, accès retiré ou rappel terminé.";
      } else {
        let useEmail = !(await isPushEnabled());
        if (!useEmail) {
          if (!(await canSend(key))) return;
          channel = "push";
          await prisma.reminderRecipient.updateMany({
            where: { ...key, notificationStatus: "sending" },
            data: { notificationChannel: channel },
          });
          const results = await sendUserPush(user.id, {
            title: "PetCare — Nouveau rappel partagé",
            body: `${reminder.user.name} a partagé un rappel pour votre animal ${pet.name}.`,
            url: "/rappels",
          });
          const accepted = results.some(
            (result) => result.status === "accepted",
          );
          const failed = results.some((result) => result.status === "failed");
          if (accepted) {
            status = failed ? "partial" : "accepted";
            if (failed) error = "Échec sur un ou plusieurs appareils.";
          } else if (failed) {
            // A timeout may hide a successful push. Do not send a second channel.
            status = "failed";
            error =
              "Échec push ou résultat incertain. Aucun repli automatique.";
          } else {
            // No subscription, or every subscription is known to have expired.
            useEmail = true;
          }
        }
        if (useEmail) {
          channel = "email";
          if (
            !user.emailVerified ||
            !user.wantsRemindersMails ||
            !(await isEmailRemindersEnabled())
          ) {
            error = "E-mails désactivés ou adresse non vérifiée.";
          } else {
            if (!process.env.MAIL_FROM) throw new Error("Missing mail sender");
            if (!(await canSend(key))) return;
            await prisma.reminderRecipient.updateMany({
              where: { ...key, notificationStatus: "sending" },
              data: { notificationChannel: channel },
            });
            const result = await sendEmail(
              process.env.MAIL_FROM,
              user.email,
              `PetCare — ${reminder.user.name} a partagé un rappel pour ${pet.name}`,
              personalReminderEmail({
                title: reminder.title,
                petName: pet.name,
                notes: reminder.notes,
                clientName: user.name,
                sharedBy: reminder.user.name,
                sharingNotification: true,
                dateLabel: new Intl.DateTimeFormat("fr-FR", {
                  dateStyle: "long",
                  timeStyle: "short",
                  timeZone: reminder.timeZone,
                }).format(reminder.scheduledAt),
                appUrl: process.env.CLIENT_URL || process.env.BETTER_AUTH_URL,
              }),
            );
            status = result.error ? "failed" : "accepted";
            if (result.error) error = "Le fournisseur e-mail a refusé l’envoi.";
          }
        }
      }
    } catch {
      status = "failed";
      error =
        "L’envoi a échoué ou son résultat est incertain. Aucun renvoi automatique.";
    }
    await prisma.reminderRecipient.updateMany({
      where: { ...key, notificationStatus: "sending" },
      data: {
        notificationStatus: status,
        notificationChannel: channel,
        notificationError: error,
      },
    });
  }
}
