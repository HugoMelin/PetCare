import { requireAuth, requireAdmin } from "../../utils/auth";
import { prisma } from "../../utils/prisma";
import { validateCommunication } from "../../utils/admin/communication-validation";
import { requirePushEnabled } from "../../utils/push";
import { requireEmailRemindersEnabled } from "../../utils/email-reminders";

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  await requireAdmin(session);
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const input = validateCommunication(await readBody(event));
  const previous = await prisma.adminCommunication.findUnique({
    where: { requestId: input.requestId },
  });
  if (previous) return { id: previous.id };
  if (!input.draft) {
    if (input.channels.includes("push")) {
      await requirePushEnabled();
      const config = useRuntimeConfig();
      if (
        !config.vapidPrivateKey ||
        !config.public.vapidPublicKey ||
        !config.vapidSubject
      )
        throw createError({
          statusCode: 503,
          message: "Configuration push indisponible.",
        });
    }
    if (input.channels.includes("email")) {
      await requireEmailRemindersEnabled();
      if (
        !process.env.MAIL_FROM ||
        (process.env.MAIL_TRANSPORT !== "smtp" && !process.env.RESEND_API_KEY)
      )
        throw createError({
          statusCode: 503,
          message: "Configuration email indisponible.",
        });
    }
  }
  const users = await prisma.user.findMany({
    where: {
      ...(input.audience === "custom" ? { id: { in: input.userIds } } : {}),
      OR: [{ banned: false }, { banned: null }],
    },
    select: { id: true },
  });
  // Nullable banned flags are handled explicitly for legacy users.
  const recipients =
    input.audience === "custom" ? input.userIds : users.map((u) => u.id);
  if (input.audience === "custom" && users.length !== recipients.length)
    throw createError({
      statusCode: 400,
      message: "Certains utilisateurs sont indisponibles. Rechargez la liste.",
    });
  if (!input.draft && !recipients.length)
    throw createError({ statusCode: 400, message: "Aucun destinataire." });
  try {
    const record = await prisma.$transaction(
      async (tx) => {
        const recordData = {
          requestId: input.requestId,
          title: input.title,
          body: input.body,
          audience: input.audience,
          userIds: input.userIds,
          channels: input.channels,
          scheduledAt: input.scheduledAt,
          status: input.draft
            ? "draft"
            : input.scheduledAt
              ? "scheduled"
              : "queued",
          recipientCount: recipients.length,
        };
        let record;
        if (input.draftId) {
          const updated = await tx.adminCommunication.updateMany({
            where: { id: input.draftId, status: "draft" },
            data: recordData,
          });
          if (!updated.count)
            throw createError({
              statusCode: 409,
              message: "Ce brouillon a déjà été envoyé ou n’existe plus.",
            });
          record = await tx.adminCommunication.findUniqueOrThrow({
            where: { id: input.draftId },
          });
        } else {
          record = await tx.adminCommunication.create({
            data: { ...recordData, createdById: session.user.id },
          });
        }
        if (!input.draft) {
          const deliveries = recipients.flatMap((userId) =>
            input.channels.map((channel) => ({
              communicationId: record.id,
              userId,
              channel,
            })),
          );
          for (let offset = 0; offset < deliveries.length; offset += 500)
            await tx.communicationDelivery.createMany({
              data: deliveries.slice(offset, offset + 500),
            });
        }
        return record;
      },
      { timeout: 30000 },
    );
    return { id: record.id };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      const existing = await prisma.adminCommunication.findUnique({
        where: { requestId: input.requestId },
      });
      if (existing) return { id: existing.id };
    }
    throw error;
  }
});
