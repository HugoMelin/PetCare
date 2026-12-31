import { photoSelection, serializePetPhoto } from "../utils/pet-photo-meta.mjs";
import { requireAuth } from "../utils/auth";
import { requirePersonalRemindersEnabled } from "../utils/reminders/feature";
import { prisma } from "../utils/prisma";
import {
  reminderPetAccess,
  reminderInclude,
  serializeReminder,
} from "../utils/reminders/service";
import { parseReminderListQuery } from "../utils/reminders/list-query";
import type { Prisma } from "../../generated/prisma/client";
import type { RemindersResponse } from "../../shared/types/reminder";

export default defineEventHandler(async (event): Promise<RemindersResponse> => {
  const { user } = await requireAuth(event);
  await requirePersonalRemindersEnabled();
  setHeader(event, "Cache-Control", "no-store");
  const query = parseReminderListQuery(getQuery(event));
  const now = new Date();
  const scope: Prisma.ReminderWhereInput = {
    OR: [{ userId: user.id }, { recipients: { some: { userId: user.id } } }],
    pet: reminderPetAccess(user.id),
  };
  const upcoming: Prisma.ReminderWhereInput = {
    cancelled: false,
    scheduledAt: { gte: now },
  };
  const past: Prisma.ReminderWhereInput = {
    OR: [{ cancelled: true }, { scheduledAt: { lt: now } }],
  };
  const conditions: Prisma.ReminderWhereInput[] = [scope];
  if (query.tab !== "all")
    conditions.push(query.tab === "past" ? past : upcoming);
  if (query.search)
    conditions.push({
      OR: [
        { title: { contains: query.search } },
        { notes: { contains: query.search } },
        { pet: { name: { contains: query.search } } },
      ],
    });
  const where: Prisma.ReminderWhereInput = { AND: conditions };
  return prisma.$transaction(async (tx) => {
    const [total, upcomingCount, weekCount, pastCount, pets] =
      await Promise.all([
        tx.reminder.count({ where }),
        tx.reminder.count({ where: { AND: [scope, upcoming] } }),
        tx.reminder.count({
          where: {
            AND: [
              scope,
              {
                cancelled: false,
                scheduledAt: {
                  gte: now,
                  lte: new Date(now.getTime() + 7 * 86400000),
                },
              },
            ],
          },
        }),
        tx.reminder.count({ where: { AND: [scope, past] } }),
        tx.pet.findMany({
          where: reminderPetAccess(user.id),
          select: {
            id: true,
            name: true,
            type: true,
            breed: true,
            photo: photoSelection,
          },
          orderBy: { name: "asc" },
        }),
      ]);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    const page = Math.min(query.page, totalPages);
    const direction = query.tab === "past" ? "desc" : "asc";
    const rows = await tx.reminder.findMany({
      where,
      include: reminderInclude,
      orderBy: [{ scheduledAt: direction }, { id: direction }],
      skip: (page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return {
      reminders: rows.map((row) => serializeReminder(row, user.id)),
      pets: pets.map((p) => ({
        id: String(p.id),
        photoUrl: serializePetPhoto(p).photoUrl,
        name: p.name,
        type:
          p.type.toLowerCase() === "chien"
            ? ("dog" as const)
            : p.type.toLowerCase() === "chat"
              ? ("cat" as const)
              : ("other" as const),
        breed: p.breed ?? undefined,
      })),
      referenceTime: now.toISOString(),
      pagination: { page, pageSize: query.pageSize, total, totalPages },
      stats: { upcoming: upcomingCount, week: weekCount, past: pastCount },
    };
  });
});
