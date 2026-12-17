<script setup lang="ts">
import Button from "~/components/ui/button/Button.vue";
import { toast } from "vue-sonner";
import {
  disableDevicePush,
  pushRegistration,
  pushErrorMessage,
  showLocalPushNotification,
} from "~/lib/push-client";
const supported = ref(false);
const installRequired = ref(false);
const active = ref(false);
const denied = ref(false);
const busy = ref(false);
const config = useRuntimeConfig();
const subscription = shallowRef<PushSubscription | null>(null);
const retrySeconds = ref(0);
let cooldownUntil = 0;
let cooldownTimer: ReturnType<typeof setInterval> | undefined;
function startCooldown(seconds: number) {
  if (cooldownTimer) clearInterval(cooldownTimer);
  cooldownUntil = Date.now() + seconds * 1000;
  retrySeconds.value = seconds;
  cooldownTimer = setInterval(() => {
    retrySeconds.value = Math.max(
      0,
      Math.ceil((cooldownUntil - Date.now()) / 1000),
    );
    if (!retrySeconds.value) {
      clearInterval(cooldownTimer);
      cooldownTimer = undefined;
    }
  }, 1000);
}
onUnmounted(() => {
  if (cooldownTimer) clearInterval(cooldownTimer);
});

async function run(action: () => Promise<void>) {
  busy.value = true;
  try {
    await action();
  } catch (error) {
    toast.error(pushErrorMessage(error));
  } finally {
    busy.value = false;
  }
}
async function reconcile() {
  if (!supported.value || installRequired.value) return;
  await run(async () => {
    denied.value = Notification.permission === "denied";
    const registration = await pushRegistration();
    subscription.value = await registration.pushManager.getSubscription();
    if (subscription.value && denied.value) {
      await disableDevicePush();
      subscription.value = null;
    }
    if (subscription.value && Notification.permission === "granted") {
      await $fetch("/api/push/subscriptions", {
        method: "POST",
        body: subscription.value.toJSON(),
      });
      active.value = true;
    } else active.value = false;
  });
}
async function enable() {
  await run(async () => {
    // Permission must be requested directly from the button's click handler.
    const permission = await Notification.requestPermission();
    denied.value = permission === "denied";
    if (permission !== "granted") {
      throw new Error(
        denied.value
          ? "L’autorisation a été refusée. Réactivez les notifications dans les réglages du navigateur ou du téléphone."
          : "Autorisation non accordée. Vous pouvez réessayer en cochant la case.",
      );
    }
    const registration = await pushRegistration();
    subscription.value = await registration.pushManager.getSubscription();
    if (!subscription.value) {
      const key = config.public.vapidPublicKey;
      if (!key)
        throw new Error("Les notifications ne sont pas encore configurées.");
      const decoded = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
      subscription.value = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(decoded, (char) =>
          char.charCodeAt(0),
        ),
      });
    }
    await $fetch("/api/push/subscriptions", {
      method: "POST",
      body: subscription.value.toJSON(),
    });
    active.value = true;
    toast.success("Notifications activées sur cet appareil.");
  });
}
async function disable() {
  await run(async () => {
    await disableDevicePush();
    subscription.value = null;
    active.value = false;
    toast.success("Notifications désactivées sur cet appareil.");
  });
}
async function toggleNotifications(event: Event) {
  const checkbox = event.target as HTMLInputElement;
  const checked = checkbox.checked;
  // Keep the displayed value tied to the last confirmed server state.
  checkbox.checked = active.value;
  if (busy.value) return;
  if (checked) await enable();
  else await disable();
  checkbox.checked = active.value;
}
async function test() {
  if (retrySeconds.value || busy.value) return;
  await run(async () => {
    if (!subscription.value) return;
    try {
      await $fetch("/api/push/test", {
        method: "POST",
        body: { endpoint: subscription.value.endpoint },
      });
      startCooldown(60);
      toast.success("Notification transmise au service push.", {
        description: "Si rien ne s’affiche, utilisez « Vérifier l’affichage ».",
      });
    } catch (error) {
      const failure = error as {
        statusCode?: number;
        status?: number;
        data?: { data?: { retryAfterSeconds?: number } };
      };
      const status = failure?.statusCode || failure?.status;
      if (status === 429)
        startCooldown(failure.data?.data?.retryAfterSeconds || 60);
      if (status === 410) {
        active.value = false;
        await subscription.value.unsubscribe();
        subscription.value = null;
      }
      throw error;
    }
  });
}
async function testDisplay() {
  await run(async () => {
    await showLocalPushNotification();
    toast.success("Test d’affichage demandé.", {
      description:
        "Si rien ne s’affiche, vérifiez les autorisations du système et le mode Ne pas déranger.",
    });
  });
}
onMounted(() => {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  installRequired.value =
    ios &&
    !window.matchMedia("(display-mode: standalone)").matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone;
  supported.value =
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  void reconcile();
});
</script>

<template>
  <section class="p-4 border border-gray-200 rounded-lg mb-4">
    <div>
      <input
        id="push-reminders"
        type="checkbox"
        class="mr-2"
        :checked="active"
        :disabled="
          busy || installRequired || !supported || !config.public.vapidPublicKey
        "
        :aria-busy="busy"
        aria-describedby="push-reminders-description"
        @change="toggleNotifications"
      />
      <label for="push-reminders" class="text-gray-900"
        >Activer les rappels de médicaments sur cet appareil</label
      >
    </div>
    <p id="push-reminders-description" class="text-sm text-gray-600 mt-2">
      Recevez les notifications sur cet appareil, indépendamment des e-mails.
    </p>
    <p v-if="installRequired" class="text-sm mt-2">
      Sur iPhone ou iPad (iOS 16.4 minimum), ajoutez PetCare à l’écran d’accueil
      via le menu de partage, puis ouvrez l’application depuis son icône.
    </p>
    <p v-else-if="!supported" class="text-sm mt-2">
      Les notifications ne sont pas disponibles dans ce navigateur. Utilisez un
      navigateur compatible en HTTPS.
    </p>
    <p v-else-if="!config.public.vapidPublicKey" class="text-sm mt-2">
      Les notifications ne sont pas encore configurées.
    </p>
    <template v-else-if="active">
      <div class="flex flex-wrap gap-2 mt-3">
        <Button
          variant="outline"
          :disabled="busy || retrySeconds > 0"
          @click="test"
          >{{
            retrySeconds > 0
              ? `Réessayer dans ${retrySeconds} s`
              : "Envoyer une notification de test"
          }}</Button
        >
      </div>
      <details class="mt-3 text-sm text-gray-600">
        <summary class="cursor-pointer">
          Vous ne voyez aucune notification ?
        </summary>
        <Button
          class="mt-2"
          variant="outline"
          :disabled="busy"
          @click="testDisplay"
          >Vérifier l’affichage</Button
        >
        <p class="mt-2">
          Si le test local reste invisible, autorisez les notifications de votre
          navigateur dans les réglages du système, vérifiez les bannières et le
          mode Ne pas déranger. Sur macOS, vérifiez aussi les notifications
          pendant le partage d’écran.
        </p>
      </details>
    </template>
  </section>
</template>
