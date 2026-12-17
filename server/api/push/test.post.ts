import { requireAuth } from "~~/server/utils/auth";
import { prisma } from "~~/server/utils/prisma";
import {
  endpointHash,
  validateEndpoint,
  sendPush,
  requirePushEnabled,
} from "~~/server/utils/push";
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  await requirePushEnabled();
  const body = await readBody(event);
  const subscription = await prisma.pushSubscription.findFirst({
    where: {
      userId: session.user.id,
      endpointHash: endpointHash(validateEndpoint(body?.endpoint)),
    },
  });
  if (!subscription)
    throw createError({ statusCode: 404, message: "Abonnement introuvable" });
  const reserved = await prisma.pushSubscription.updateMany({
    where: {
      id: subscription.id,
      OR: [
        { lastTestAt: null },
        { lastTestAt: { lt: new Date(Date.now() - 60000) } },
      ],
    },
    data: { lastTestAt: new Date() },
  });
  if (!reserved.count) {
    const retryAfterSeconds = Math.max(
      1,
      Math.min(
        60,
        Math.ceil(
          ((subscription.lastTestAt?.getTime() || Date.now()) +
            60000 -
            Date.now()) /
            1000,
        ),
      ),
    );
    setHeader(event, "Retry-After", retryAfterSeconds);
    throw createError({
      statusCode: 429,
      message: "Attendez une minute avant un nouveau test.",
      data: { retryAfterSeconds },
    });
  }
  let accepted: boolean;
  try {
    accepted = await sendPush(subscription, {
      title: "PetCare — Test des notifications",
      body: "Les notifications sont activées sur cet appareil.",
      url: "/parametres",
    });
  } catch (error) {
    if ((error as { data?: { code?: string } }).data?.code === "PUSH_DISABLED")
      throw error;
    const statusCode = (error as { statusCode?: number }).statusCode;
    console.error("Échec du test push", {
      providerStatus: statusCode || "unavailable",
    });
    throw createError({
      statusCode: 502,
      message:
        "Le service push n’a pas accepté le test. Vérifiez la configuration VAPID et la connexion du serveur, puis réessayez dans une minute.",
    });
  }
  if (!accepted)
    throw createError({
      statusCode: 410,
      message: "Abonnement expiré, réactivez les notifications.",
    });
  return { success: true };
});
