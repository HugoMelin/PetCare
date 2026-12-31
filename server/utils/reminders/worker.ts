import { prisma } from "../prisma";
import { processReminderSharingNotifications } from "./sharing-notifications";
import { sendEmail } from "../resend";
import { sendUserPush, isPushEnabled } from "../push";
import { isEmailRemindersEnabled } from "../email-reminders";
import { personalReminderEmail } from "../../mails/personal-reminder";
import { isPersonalRemindersEnabled } from "./feature";

async function canSendReminder(deliveryId: string) {
  if (await isPersonalRemindersEnabled()) return true;
  await prisma.reminderDelivery.updateMany({
    where: { id: deliveryId, status: "sending" },
    data: { status: "pending", error: null },
  });
  return false;
}

export async function processReminders() {
  if (!(await isPersonalRemindersEnabled())) return;
  await processReminderSharingNotifications();
  // An interrupted send is ambiguous: never retry it and risk notifying twice.
  await prisma.reminderDelivery.updateMany({
    where: {
      status: "sending",
      updatedAt: { lt: new Date(Date.now() - 15 * 60000) },
    },
    data: { status: "unknown", error: "Envoi interrompu, résultat inconnu." },
  });
  const candidates = await prisma.reminderDelivery.findMany({
    where: { status: "pending", dueAt: { lte: new Date() } },
    orderBy: { dueAt: "asc" },
    take: 100,
    select: { id: true, reminderId: true, revision: true },
  });
  for (const candidate of candidates) {
    if (!(await isPersonalRemindersEnabled())) return;
    const claimed = await prisma.$transaction(async (tx) => {
      // Same lock order as CRUD: parent then delivery, across all app instances.
      const parent = await tx.reminder.updateMany({
        where: {
          id: candidate.reminderId,
          revision: candidate.revision,
          cancelled: false,
        },
        data: { revision: { increment: 0 } },
      });
      if (!parent.count) return null;
      const claim = await tx.reminderDelivery.updateMany({
        where: { id: candidate.id, status: "pending" },
        data: { status: "sending" },
      });
      if (!claim.count) return null;
      return tx.reminderDelivery.findUniqueOrThrow({
        where: { id: candidate.id },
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
              recipients: { select: { userId: true } },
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
    if (!(await canSendReminder(claimed.id))) return;
    let status = "skipped";
    let error: string | null = null;
    try {
      const { reminder } = claimed;
      const { user } = claimed;
      const { pet } = reminder;
      const isParticipant =
        reminder.userId === user.id ||
        reminder.recipients.some((r) => r.userId === user.id);
      const ownsPet =
        pet.createdByUserId === user.id ||
        pet.owner.some((owner) => owner.id === user.id);
      const expiresAt =
        reminder.scheduledAt.getTime() +
        (claimed.noticeMinutes === 0 ? 5 * 60000 : 0);
      if (
        user.banned ||
        !ownsPet ||
        !isParticipant ||
        Date.now() >= expiresAt
      ) {
        error =
          "Compte indisponible, accès à l’animal retiré ou rendez-vous dépassé.";
      } else {
        const dateLabel = new Intl.DateTimeFormat("fr-FR", {
          dateStyle: "long",
          timeStyle: "short",
          timeZone: reminder.timeZone,
        }).format(reminder.scheduledAt);
        if (claimed.channel === "email") {
          if (
            !user.emailVerified ||
            !user.wantsRemindersMails ||
            !(await isEmailRemindersEnabled())
          ) {
            error = "E-mails désactivés ou adresse non vérifiée.";
          } else {
            if (!process.env.MAIL_FROM) throw new Error("Missing mail sender");
            if (!(await canSendReminder(claimed.id))) return;
            const result = await sendEmail(
              process.env.MAIL_FROM,
              user.email,
              `PetCare — ${reminder.title}`,
              personalReminderEmail({
                title: reminder.title,
                petName: pet.name,
                dateLabel,
                notes: reminder.notes,
                clientName: user.name,
                ...(reminder.userId !== user.id
                  ? { sharedBy: reminder.user.name }
                  : {}),
                appUrl: process.env.CLIENT_URL || process.env.BETTER_AUTH_URL,
              }),
            );
            status = result.error ? "failed" : "accepted";
            if (result.error) error = "Le fournisseur e-mail a refusé l’envoi.";
          }
        } else if (claimed.channel === "push") {
          if (!(await isPushEnabled())) {
            error = "Notifications push désactivées.";
          } else {
            if (!(await canSendReminder(claimed.id))) return;
            const results = await sendUserPush(user.id, {
              title: `PetCare — ${reminder.title}`,
              body: `${pet.name} · ${dateLabel}`,
              url: "/rappels",
            });
            const accepted = results.some(
              (result) => result.status === "accepted",
            );
            const failed = results.some((result) => result.status === "failed");
            status = accepted
              ? failed
                ? "partial"
                : "accepted"
              : failed
                ? "failed"
                : "skipped";
            if (status === "skipped") error = "Aucun appareil abonné actif.";
            if (failed) error = "Échec sur un ou plusieurs appareils.";
          }
        }
      }
    } catch {
      status = "failed";
      error =
        "L’envoi a échoué ou son résultat est incertain. Aucun renvoi automatique.";
    }
    await prisma.reminderDelivery.updateMany({
      where: { id: claimed.id, status: "sending" },
      data: { status, error },
    });
  }
}
