import { requireAuth } from "../utils/auth";
import { prisma } from "../utils/prisma";
import {
  reminderPetAccess,
  serializeReminder,
} from "../utils/reminders/service";
import type { RemindersResponse } from "../../shared/types/reminder";

export default defineEventHandler(async (event): Promise<RemindersResponse> => {
  const { user } = await requireAuth(event);
  setHeader(event, "Cache-Control", "no-store");
  const [rows, pets] = await prisma.$transaction([
    prisma.reminder.findMany({
      where: { userId: user.id, pet: reminderPetAccess(user.id) },
      orderBy: { scheduledAt: "asc" },
    }),
    prisma.pet.findMany({
      where: reminderPetAccess(user.id),
      select: { id: true, name: true, type: true, breed: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    reminders: rows.map(serializeReminder),
    pets: pets.map((p) => ({
      id: String(p.id),
      name: p.name,
      type:
        p.type.toLowerCase() === "chien"
          ? "dog"
          : p.type.toLowerCase() === "chat"
            ? "cat"
            : "other",
      breed: p.breed ?? undefined,
    })),
    referenceTime: new Date().toISOString(),
  };
});
