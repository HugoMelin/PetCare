import { createHash } from "node:crypto";
import * as webpush from "web-push";
import { prisma } from "./prisma";
import { isFeatureEnabled } from "./featureEnabled";
import {
  normalizePushNotification,
  type PushNotification,
} from "../../shared/utils/push-notification";

export type PushDevice = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};
export type PushSendResult = {
  subscriptionId: string;
  status: "accepted" | "expired" | "failed";
};

export async function isPushEnabled() {
  try {
    return (await isFeatureEnabled("push-notifications")).enabled;
  } catch {
    console.error(
      "Impossible de vérifier la fonctionnalité push-notifications ; envoi désactivé.",
    );
    return false;
  }
}

export async function requirePushEnabled() {
  if (!(await isPushEnabled()))
    throw createError({
      statusCode: 503,
      message: "Les notifications push sont temporairement désactivées.",
      data: { code: "PUSH_DISABLED" },
    });
}

export const endpointHash = (endpoint: string) =>
  createHash("sha256").update(endpoint).digest("hex");

// Only browser push services may receive server requests (prevent SSRF).
export function validateEndpoint(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096)
    throw createError({ statusCode: 400, message: "Endpoint invalide" });
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw createError({ statusCode: 400, message: "Endpoint invalide" });
  }
  const allowed =
    url.hostname === "fcm.googleapis.com" ||
    url.hostname === "updates.push.services.mozilla.com" ||
    url.hostname === "web.push.apple.com" ||
    url.hostname.endsWith(".push.apple.com") ||
    url.hostname === "wns.windows.com" ||
    url.hostname.endsWith(".notify.windows.com");
  if (
    !allowed ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    throw createError({
      statusCode: 400,
      message: "Service push non autorisé",
    });
  return value;
}

export function validateSubscription(body: unknown) {
  const value = body as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  const endpoint = validateEndpoint(value?.endpoint);
  const p256dh = value?.keys?.p256dh;
  const auth = value?.keys?.auth;
  if (
    typeof p256dh !== "string" ||
    !/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) ||
    Buffer.from(p256dh, "base64url").length !== 65 ||
    typeof auth !== "string" ||
    !/^[A-Za-z0-9_-]+={0,2}$/.test(auth) ||
    Buffer.from(auth, "base64url").length !== 16
  )
    throw createError({ statusCode: 400, message: "Clés push invalides" });
  return { endpoint, endpointHash: endpointHash(endpoint), p256dh, auth };
}

export async function sendPush(
  subscription: PushDevice,
  notification: PushNotification | string,
) {
  await requirePushEnabled();
  const config = useRuntimeConfig();
  if (
    !config.public.vapidPublicKey ||
    !config.vapidPrivateKey ||
    !config.vapidSubject
  )
    throw new Error("Configuration VAPID manquante");
  validateEndpoint(subscription.endpoint);
  try {
    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(
        normalizePushNotification(
          typeof notification === "string"
            ? { body: notification, url: "/medicaments" }
            : notification,
        ),
      ),
      {
        vapidDetails: {
          subject: config.vapidSubject,
          publicKey: config.public.vapidPublicKey,
          privateKey: config.vapidPrivateKey,
        },
        TTL: 3600,
        timeout: 10000,
      },
    );
    return true;
  } catch (error) {
    if (
      [404, 410].includes((error as { statusCode?: number }).statusCode || 0)
    ) {
      await prisma.pushSubscription.deleteMany({
        where: { id: subscription.id },
      });
      return false;
    }
    throw error;
  }
}

/** Send to every opted-in device of a user. Call from trusted server code only. */
export async function sendUserPush(
  userId: string,
  notification: PushNotification,
): Promise<PushSendResult[]> {
  await requirePushEnabled();
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });
  return sendPushToDevices(subscriptions, notification);
}

/** Broadcast to every subscribed device. Call from trusted server/admin code only. */
export async function sendAllUsersPush(
  notification: PushNotification,
): Promise<PushSendResult[]> {
  await requirePushEnabled();
  const results: PushSendResult[] = [];
  const batchSize = 100;
  let afterId: string | undefined;
  while (true) {
    const subscriptions = await prisma.pushSubscription.findMany({
      where: afterId ? { id: { gt: afterId } } : undefined,
      orderBy: { id: "asc" },
      take: batchSize,
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    results.push(...(await sendPushToDevices(subscriptions, notification)));
    if (subscriptions.length < batchSize) break;
    // Use a value-based cursor: expired subscriptions may have been deleted.
    afterId = subscriptions[subscriptions.length - 1]!.id;
    await requirePushEnabled();
  }
  return results;
}

async function sendPushToDevices(
  subscriptions: PushDevice[],
  notification: PushNotification,
): Promise<PushSendResult[]> {
  const results: PushSendResult[] = [];
  for (const subscription of subscriptions) {
    try {
      const accepted = await sendPush(subscription, notification);
      results.push({
        subscriptionId: subscription.id,
        status: accepted ? "accepted" : "expired",
      });
    } catch (error) {
      if (
        (error as { data?: { code?: string } }).data?.code === "PUSH_DISABLED"
      )
        throw error;
      console.error("Échec d’envoi d’une notification push", {
        subscriptionId: subscription.id,
        providerStatus:
          (error as { statusCode?: number }).statusCode || "unavailable",
      });
      results.push({ subscriptionId: subscription.id, status: "failed" });
    }
  }
  return results;
}
