import { createError } from "h3";
import { prisma } from "../prisma";
import type { Prisma } from "../../../generated/prisma/client";
import type { Reminder } from "../../../shared/types/reminder";
import {
  reminderSchedule,
  validateReminder,
  validateRecipientIds,
} from "./validation";

export const reminderPetAccess = (userId: string) => ({
  OR: [{ createdByUserId: userId }, { owner: { some: { id: userId } } }],
});

export const reminderInclude = {
  user: { select: { id: true, name: true } },
  recipients: { include: { user: { select: { id: true, name: true } } } },
} satisfies Prisma.ReminderInclude;
type ReminderRow = Prisma.ReminderGetPayload<{
  include: typeof reminderInclude;
}>;

export function serializeReminder(row: ReminderRow, userId: string): Reminder {
  const canManage = row.userId === userId;
  return {
    id: row.id,
    title: row.title,
    petId: String(row.petId),
    scheduledAt: row.scheduledAt.toISOString(),
    timeZone: row.timeZone,
    notes: row.notes,
    noticeMinutes: row.noticeMinutes as number[],
    channels: row.channels as Reminder["channels"],
    cancelled: row.cancelled,
    isShared: row.recipients.length > 0,
    canManage,
    creator: row.user,
    ...(canManage ? { recipients: row.recipients.map((r) => r.user) } : {}),
  };
}

// Pet locks serialize sharing with owner removal. Always lock pets in ID order,
// then reminder, then deliveries (the worker also locks reminder before delivery).
async function lockPets(tx: Prisma.TransactionClient, ids: number[]) {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    await tx.pet.updateMany({ where: { id }, data: { id } });
  }
}

async function checkPet(
  tx: Prisma.TransactionClient,
  userId: string,
  petId: number,
) {
  const pet = await tx.pet.findFirst({
    where: { id: petId, ...reminderPetAccess(userId) },
    select: {
      id: true,
      createdByUserId: true,
      owner: { select: { id: true } },
    },
  });
  if (!pet)
    throw createError({
      statusCode: 403,
      message: "Vous n’avez pas accès à cet animal.",
    });
  return pet;
}

async function lockReminder(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
  nextPetId?: number,
) {
  const initial = await tx.reminder.findFirst({ where: { id, userId } });
  if (!initial)
    throw createError({ statusCode: 404, message: "Rappel introuvable." });
  await lockPets(tx, [initial.petId, ...(nextPetId ? [nextPetId] : [])]);
  const locked = await tx.reminder.updateMany({
    where: { id, userId, petId: initial.petId },
    data: { revision: { increment: 0 } },
  });
  if (!locked.count)
    throw createError({
      statusCode: 409,
      message: "Le rappel a changé. Actualisez la page.",
    });
  await checkPet(tx, userId, initial.petId);
  if (
    (await tx.reminderDelivery.count({
      where: { reminderId: id, status: "sending" },
    })) ||
    (await tx.reminderRecipient.count({
      where: { reminderId: id, notificationStatus: "sending" },
    }))
  ) {
    throw createError({
      statusCode: 409,
      message:
        "Une alerte est en cours d’envoi. Réessayez dans quelques instants.",
    });
  }
  return tx.reminder.findUniqueOrThrow({
    where: { id },
    include: reminderInclude,
  });
}

function checkRecipients(
  userId: string,
  ids: string[],
  pet: { createdByUserId: string; owner: { id: string }[] },
) {
  const allowed = new Set([pet.createdByUserId, ...pet.owner.map((o) => o.id)]);
  if (ids.some((id) => id === userId || !allowed.has(id))) {
    throw createError({
      statusCode: 403,
      message:
        "Partage autorisé uniquement avec les autres propriétaires de cet animal.",
    });
  }
}

function participantSchedule(
  id: string,
  revision: number,
  input: ReturnType<typeof validateReminder>,
  now: Date,
  users: string[],
) {
  return users.flatMap((userId) =>
    reminderSchedule(id, revision, input, now).map((d) => ({ ...d, userId })),
  );
}

export async function createReminder(userId: string, body: unknown) {
  const now = new Date();
  const input = validateReminder(body, now);
  const recipientIds = validateRecipientIds(body) ?? [];
  return prisma.$transaction(
    async (tx) => {
      await lockPets(tx, [input.petId]);
      const pet = await checkPet(tx, userId, input.petId);
      checkRecipients(userId, recipientIds, pet);
      const row = await tx.reminder.create({
        data: {
          ...input,
          userId,
          recipients: { create: recipientIds.map((userId) => ({ userId })) },
        },
        include: reminderInclude,
      });
      const deliveries = participantSchedule(row.id, row.revision, input, now, [
        userId,
        ...recipientIds,
      ]);
      if (deliveries.length)
        await tx.reminderDelivery.createMany({ data: deliveries });
      return serializeReminder(row, userId);
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function updateReminder(
  userId: string,
  id: string,
  body: unknown,
) {
  const input = validateReminder(body, new Date(), true, false);
  const selectedIds = validateRecipientIds(body);
  return prisma.$transaction(
    async (tx) => {
      const row = await lockReminder(tx, userId, id, input.petId);
      const now = new Date();
      if (row.scheduledAt > now && input.scheduledAt <= now) {
        throw createError({
          statusCode: 400,
          message: "Choisissez une date future.",
        });
      }
      if (row.petId !== input.petId && selectedIds === undefined) {
        throw createError({
          statusCode: 400,
          message: "Sélectionnez à nouveau les destinataires pour cet animal.",
        });
      }
      const pet = await checkPet(tx, userId, input.petId);
      const previousIds = row.recipients.map((r) => r.userId);
      const recipientIds = selectedIds ?? previousIds;
      checkRecipients(userId, recipientIds, pet);
      const added = recipientIds.filter((id) => !previousIds.includes(id));
      if (
        added.length &&
        (row.cancelled || row.scheduledAt <= now || input.scheduledAt <= now)
      ) {
        throw createError({
          statusCode: 400,
          message:
            "Le partage est possible uniquement pour un rappel à venir et non annulé.",
        });
      }
      const removed = previousIds.filter((id) => !recipientIds.includes(id));
      const changed =
        row.title !== input.title ||
        row.notes !== input.notes ||
        row.petId !== input.petId ||
        row.scheduledAt.getTime() !== input.scheduledAt.getTime() ||
        row.timeZone !== input.timeZone ||
        JSON.stringify(
          [...(row.noticeMinutes as number[])].sort((a, b) => b - a),
        ) !== JSON.stringify(input.noticeMinutes) ||
        JSON.stringify([...(row.channels as string[])].sort()) !==
          JSON.stringify([...input.channels].sort());
      // Sharing may change after the last alert; content edits retain the existing scheduling validation.
      if (changed) validateReminder(body, now, true);
      await tx.reminderRecipient.deleteMany({
        where: { reminderId: id, userId: { in: removed } },
      });
      if (added.length)
        await tx.reminderRecipient.createMany({
          data: added.map((userId) => ({ reminderId: id, userId })),
        });
      await tx.reminderDelivery.updateMany({
        where: {
          reminderId: id,
          status: "pending",
          ...(changed ? {} : { userId: { in: removed } }),
        },
        data: { status: "cancelled" },
      });
      const updated = await tx.reminder.update({
        where: { id },
        data: { ...input, ...(changed ? { revision: { increment: 1 } } : {}) },
        include: reminderInclude,
      });
      if (!row.cancelled) {
        const users = changed ? [userId, ...recipientIds] : added;
        const deliveries = participantSchedule(
          id,
          updated.revision,
          input,
          now,
          users,
        );
        // Revoked pending slots may be restored, but terminal slots (including
        // accepted/unknown/failed) must never be resent after removal + re-addition.
        if (!changed && added.length) {
          await tx.reminderDelivery.updateMany({
            where: {
              reminderId: id,
              revision: updated.revision,
              userId: { in: added },
              status: "cancelled",
              dueAt: { gt: now },
            },
            data: { status: "pending", error: null },
          });
        }
        if (deliveries.length)
          await tx.reminderDelivery.createMany({
            data: deliveries,
            skipDuplicates: true,
          });
      }
      return serializeReminder(updated, userId);
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function cancelReminder(userId: string, id: string) {
  return prisma.$transaction(
    async (tx) => {
      await lockReminder(tx, userId, id);
      await tx.reminderRecipient.updateMany({
        where: { reminderId: id, notificationStatus: "pending" },
        data: { notificationStatus: "cancelled" },
      });
      await tx.reminderDelivery.updateMany({
        where: { reminderId: id, status: "pending" },
        data: { status: "cancelled" },
      });
      return serializeReminder(
        await tx.reminder.update({
          where: { id },
          data: { cancelled: true },
          include: reminderInclude,
        }),
        userId,
      );
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function deleteReminder(userId: string, id: string) {
  await prisma.$transaction(
    async (tx) => {
      await lockReminder(tx, userId, id);
      await tx.reminder.delete({ where: { id } });
    },
    { isolationLevel: "ReadCommitted" },
  );
}
