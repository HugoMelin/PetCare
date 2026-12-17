import { requireAuth } from "~~/server/utils/auth";
import { prisma } from "~~/server/utils/prisma";
import { validateSubscription, requirePushEnabled } from "~~/server/utils/push";
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  await requirePushEnabled();
  const data = validateSubscription(await readBody(event));
  try {
    await prisma.pushSubscription.create({
      data: { ...data, userId: session.user.id },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const updated = await prisma.pushSubscription.updateMany({
      where: { endpointHash: data.endpointHash, userId: session.user.id },
      data: { p256dh: data.p256dh, auth: data.auth },
    });
    if (!updated.count)
      throw createError({
        statusCode: 409,
        message:
          "Désactivez les notifications du compte précédent sur cet appareil.",
      });
  }
  return { success: true };
});
