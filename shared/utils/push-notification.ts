export interface PushNotification {
  body: string;
  title?: string;
  /** Internal application path, including an optional query string or fragment. */
  url?: string;
}

export function pushNotificationPath(value: unknown, fallback = "/") {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return fallback;
  try {
    const base = "https://petcare.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function normalizePushNotification(
  value: unknown,
  fallbackUrl = "/",
): Required<PushNotification> {
  const notification = value as Partial<PushNotification> | null;
  return {
    title:
      typeof notification?.title === "string" && notification.title.trim()
        ? notification.title
        : "PetCare",
    body:
      typeof notification?.body === "string" && notification.body.trim()
        ? notification.body
        : "Une notification vous attend dans PetCare.",
    url: pushNotificationPath(notification?.url, fallbackUrl),
  };
}
