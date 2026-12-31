import { createError } from "h3";
import type { ReminderInput } from "~~/shared/types/reminder";

export function validateReminder(
  value: unknown,
  now = new Date(),
  allowPast = false,
  requireFutureNotice = true,
) {
  const fail = (message: string): never => {
    throw createError({ statusCode: 400, message });
  };
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail("Rappel invalide.");
  const body = value as Record<string, unknown>;
  if (
    typeof body.title !== "string" ||
    !body.title.trim() ||
    body.title.trim().length > 90
  )
    return fail("Le titre doit contenir entre 1 et 90 caractères.");
  if (typeof body.notes !== "string" || body.notes.length > 5000)
    return fail("Les notes sont limitées à 5 000 caractères.");
  if (
    typeof body.petId !== "string" ||
    !/^[1-9]\d*$/.test(body.petId) ||
    !Number.isSafeInteger(Number(body.petId))
  )
    return fail("Animal invalide.");
  if (
    typeof body.scheduledAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      body.scheduledAt,
    )
  )
    return fail("La date doit préciser son fuseau horaire.");
  const calendarDate = body.scheduledAt.slice(0, 10);
  const calendarDay = new Date(`${calendarDate}T00:00:00Z`);
  if (
    !Number.isFinite(calendarDay.getTime()) ||
    calendarDay.toISOString().slice(0, 10) !== calendarDate
  )
    return fail("La date est invalide.");
  const scheduledAt = new Date(body.scheduledAt);
  if (
    !Number.isFinite(scheduledAt.getTime()) ||
    (!allowPast && scheduledAt <= now)
  )
    return fail("Choisissez une date future valide.");
  if (typeof body.timeZone !== "string" || body.timeZone.length > 100)
    return fail("Fuseau horaire invalide.");
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: body.timeZone }).format(
      scheduledAt,
    );
  } catch {
    return fail("Fuseau horaire invalide.");
  }
  if (
    !Array.isArray(body.noticeMinutes) ||
    !body.noticeMinutes.length ||
    body.noticeMinutes.length > 4 ||
    body.noticeMinutes.some((n) => ![1440, 60, 15, 0].includes(n))
  )
    return fail("Choisissez au moins un délai d’alerte valide.");
  if (
    !Array.isArray(body.channels) ||
    !body.channels.length ||
    body.channels.length > 2 ||
    body.channels.some((c) => c !== "push" && c !== "email")
  )
    return fail("Choisissez au moins un canal valide.");
  const noticeMinutes = [...new Set(body.noticeMinutes)] as number[];
  if (
    requireFutureNotice &&
    scheduledAt > now &&
    !noticeMinutes.some(
      (n) => scheduledAt.getTime() - n * 60000 > now.getTime(),
    )
  )
    return fail(
      "Tous les délais sont déjà passés. Choisissez une alerte plus proche du rendez-vous, ou à l’heure du rendez-vous.",
    );
  return {
    title: body.title.trim(),
    notes: body.notes.trim(),
    petId: Number(body.petId),
    scheduledAt,
    timeZone: body.timeZone,
    noticeMinutes: noticeMinutes.sort((a, b) => b - a),
    channels: [...new Set(body.channels)] as ReminderInput["channels"],
  };
}

export function reminderSchedule(
  reminderId: string,
  revision: number,
  input: ReturnType<typeof validateReminder>,
  now: Date,
) {
  return input.noticeMinutes.flatMap((noticeMinutes) => {
    const dueAt = new Date(input.scheduledAt.getTime() - noticeMinutes * 60000);
    return dueAt > now
      ? input.channels.map((channel) => ({
          reminderId,
          revision,
          noticeMinutes,
          channel,
          dueAt,
        }))
      : [];
  });
}

export function validateRecipientIds(body: unknown): string[] | undefined {
  const value = (body as Record<string, unknown>)?.recipientIds;
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !id.trim() || id.length > 191)
  )
    throw createError({ statusCode: 400, message: "Destinataires invalides." });
  return [...new Set(value)] as string[];
}
