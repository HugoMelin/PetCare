export async function pushRegistration(
  timeoutMs = 15000,
): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration?.active) return registration;

  // Registration is asynchronous on the first launch, especially in an installed PWA.
  // ready may never resolve when registration has failed, so keep this wait bounded.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new Error(
                "Le service worker n’a pas pu démarrer. Sur iPhone, testez la version compilée de PetCare (build puis preview) via votre URL HTTPS, puis rouvrez l’application depuis l’écran d’accueil.",
              ),
            ),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

export async function disableDevicePush() {
  if (
    !import.meta.client ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  )
    return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await $fetch("/api/push/subscriptions", {
    method: "DELETE",
    body: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}

export function pushErrorMessage(error: unknown) {
  const failure = error as {
    statusCode?: number;
    status?: number;
    data?: { message?: string; statusMessage?: string };
    message?: string;
  } | null;
  if ((failure?.statusCode || failure?.status) === 429)
    return "Un test vient déjà d’être demandé. Attendez une minute avant de réessayer.";
  return (
    failure?.data?.message ||
    failure?.data?.statusMessage ||
    failure?.message ||
    "Une erreur est survenue."
  );
}

// Exercises the OS display path without relying on a remote push service.
export async function showLocalPushNotification() {
  if (Notification.permission !== "granted")
    throw new Error(
      "Autorisez les notifications dans les réglages de ce site avant de tester l’affichage.",
    );
  const registration = await pushRegistration();
  await registration.showNotification("PetCare — Test d’affichage", {
    body: "L’affichage des notifications fonctionne sur cet appareil.",
    icon: "/pwa-192x192.png",
    data: { url: "/medicaments" },
  });
}
