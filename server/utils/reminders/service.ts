import { createError } from "h3";
import { prisma } from "../prisma";
import type {
  Prisma,
  Reminder as StoredReminder,
} from "../../../generated/prisma/client";
import type { Reminder } from "../../../shared/types/reminder";
import { reminderSchedule, validateReminder } from "./validation";

export const reminderPetAccess = (userId: string) => ({
  OR: [{ createdByUserId: userId }, { owner: { some: { id: userId } } }],
});

export function serializeReminder(row: StoredReminder): Reminder {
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
  };
}

async function checkPet(
  tx: Prisma.TransactionClient,
  userId: string,
  petId: number,
) {
  const pet = await tx.pet.findFirst({
    where: { id: petId, ...reminderPetAccess(userId) },
    select: { id: true },
  });
  if (!pet)
    throw createError({
      statusCode: 403,
      message: "Vous n’avez pas accès à cet animal.",
    });
}

// Mutations and worker claims lock the parent before its deliveries.
async function lockReminder(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
) {
  const locked = await tx.reminder.updateMany({
    where: { id, userId },
    data: { revision: { increment: 1 } },
  });
  if (!locked.count)
    throw createError({ statusCode: 404, message: "Rappel introuvable." });
  const sending = await tx.reminderDelivery.count({
    where: { reminderId: id, status: "sending" },
  });
  if (sending)
    throw createError({
      statusCode: 409,
      message:
        "Une alerte est en cours d’envoi. Réessayez dans quelques instants.",
    });
  return tx.reminder.findUniqueOrThrow({ where: { id } });
}

export async function createReminder(userId: string, body: unknown) {
  const now = new Date();
  const input = validateReminder(body, now);
  return prisma.$transaction(async (tx) => {
    await checkPet(tx, userId, input.petId);
    const row = await tx.reminder.create({ data: { ...input, userId } });
    const deliveries = reminderSchedule(row.id, row.revision, input, now);
    if (deliveries.length)
      await tx.reminderDelivery.createMany({ data: deliveries });
    return serializeReminder(row);
  });
}

export async function updateReminder(
  userId: string,
  id: string,
  body: unknown,
) {
  return prisma.$transaction(async (tx) => {
    const row = await lockReminder(tx, userId, id);
    const now = new Date();
    const input = validateReminder(body, now, true);
    if (row.scheduledAt > now && input.scheduledAt <= now)
      throw createError({
        statusCode: 400,
        message: "Choisissez une date future.",
      });
    await checkPet(tx, userId, input.petId);
    await tx.reminderDelivery.updateMany({
      where: { reminderId: id, status: "pending" },
      data: { status: "cancelled" },
    });
    const updated = await tx.reminder.update({ where: { id }, data: input });
    if (!row.cancelled) {
      const deliveries = reminderSchedule(id, row.revision, input, now);
      if (deliveries.length)
        await tx.reminderDelivery.createMany({ data: deliveries });
    }
    return serializeReminder(updated);
  });
}

export async function cancelReminder(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    await lockReminder(tx, userId, id);
    await tx.reminderDelivery.updateMany({
      where: { reminderId: id, status: "pending" },
      data: { status: "cancelled" },
    });
    return serializeReminder(
      await tx.reminder.update({ where: { id }, data: { cancelled: true } }),
    );
  });
}

export async function deleteReminder(userId: string, id: string) {
  await prisma.$transaction(async (tx) => {
    await lockReminder(tx, userId, id);
    await tx.reminder.delete({ where: { id } });
  });
}
