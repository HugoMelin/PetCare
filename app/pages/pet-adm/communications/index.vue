<script setup lang="ts">
import { toast } from "vue-sonner";
import Button from "~/components/ui/button/Button.vue";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "~/components/ui/dialog";
import type {
  CommunicationDraft,
  CommunicationRecord,
  CommunicationsResponse,
} from "~~/shared/types/admin-communication";

definePageMeta({ middleware: ["check-admin"], layout: "admin" });
useHead({ title: "Communications · PetCare" });
const { data, status, error, refresh } = await useFetch<CommunicationsResponse>(
  "/api/admin/communications",
);
const [pushFeature, emailFeature] = await Promise.all([
  isFeatureEnabled("push-notifications"),
  isFeatureEnabled("email-notifications"),
]);
const pushEnabled = computed(
  () => !pushFeature.error.value && pushFeature.data.value?.enabled === true,
);
const emailEnabled = computed(
  () => !emailFeature.error.value && emailFeature.data.value?.enabled === true,
);
const channelEnabled = (channel: CommunicationDraft["channels"][number]) =>
  channel === "push" ? pushEnabled.value : emailEnabled.value;
const users = computed(() => data.value?.users ?? []);
const history = computed(() => data.value?.history ?? []);
const busy = ref(false);
const requestId = ref("");
const draftId = ref<string>();
const statusLabels = {
  draft: "Brouillon",
  queued: "En attente",
  scheduled: "Programmé",
  processing: "En cours",
  completed: "Terminé",
  partial: "Échecs partiels",
  failed: "Échec",
};
let poll: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  poll = setInterval(() => {
    if (!busy.value)
      void Promise.allSettled([
        refresh(),
        pushFeature.refresh(),
        emailFeature.refresh(),
      ]);
  }, 15000);
});
onUnmounted(() => clearInterval(poll));
const route = useRoute();
const router = useRouter();
const panel = computed({
  get: () => (route.query.tab === "history" ? "history" : "compose"),
  set: (tab: string) => {
    if (tab === panel.value) return;
    void router.push({
      query: { ...route.query, tab },
      hash: route.hash,
    });
  },
});
const preview = ref("push");
const search = ref("");
const form = reactive<CommunicationDraft>({
  title: "",
  body: "",
  audience: "all",
  userIds: [],
  channels: (["push", "email"] as const).filter(channelEnabled),
  scheduledAt: "",
});
watch([pushEnabled, emailEnabled], () => {
  form.channels = form.channels.filter(channelEnabled);
});
const scheduled = ref(false);
const confirming = ref(false);
const validation = ref("");
const filteredUsers = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("fr");
  if (!query) return users.value.slice(0, 20);

  return users.value.filter((user) =>
    `${user.name} ${user.email}`.toLocaleLowerCase("fr").includes(query),
  );
});
const recipientCount = computed(() =>
  form.audience === "all" ? users.value.length : form.userIds.length,
);
const channels = computed(
  () =>
    form.channels
      .map((channel) => (channel === "push" ? "Push" : "Email"))
      .join(" + ") || "Aucun",
);
const formatDate = (value: string) =>
  new Date(value).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "medium",
    timeStyle: "short",
  });
// datetime-local follows the administrator's device timezone, shown explicitly in the UI.
const deviceTimezone = ref("");
onMounted(() => {
  deviceTimezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
});
const scheduleLabel = computed(() =>
  scheduled.value
    ? form.scheduledAt
      ? `${form.scheduledAt.replace("T", " à ")} (${deviceTimezone.value})`
      : "À programmer"
    : "Immédiat",
);
function validate() {
  if (!form.title.trim() || !form.body.trim())
    return "Renseignez le titre et le contenu du message.";
  if (!recipientCount.value) return "Sélectionnez au moins un utilisateur.";
  if (form.channels.some((channel) => !channelEnabled(channel)))
    return "Un canal sélectionné est désactivé. Vérifiez les canaux disponibles.";
  if (!form.channels.length)
    return "Sélectionnez au moins un canal de diffusion.";
  if (
    scheduled.value &&
    (!form.scheduledAt ||
      !Number.isFinite(new Date(form.scheduledAt).getTime()) ||
      new Date(form.scheduledAt).getTime() <= Date.now())
  )
    return "Choisissez une date et une heure futures.";
  return "";
}
function review() {
  validation.value = validate();
  if (!validation.value) confirming.value = true;
}
async function record(draft = false) {
  if (busy.value) return;
  if (!draft) {
    validation.value = validate();
    if (validation.value) {
      confirming.value = false;
      return;
    }
  }
  if (!requestId.value) requestId.value = crypto.randomUUID();
  busy.value = true;
  try {
    const saved = await $fetch<{ id: string }>("/api/admin/communications", {
      method: "POST",
      body: {
        ...form,
        draft,
        draftId: draftId.value,
        requestId: requestId.value,
        scheduledAt:
          scheduled.value && form.scheduledAt
            ? new Date(form.scheduledAt).toISOString()
            : "",
      },
    });
    requestId.value = "";
    draftId.value = draft ? saved.id : undefined;
    confirming.value = false;
    toast.success(
      draft
        ? "Brouillon enregistré."
        : "Communication enregistrée dans la file d’envoi.",
    );
    if (!draft) {
      panel.value = "history";
      form.title = "";
      form.body = "";
    }
    await refresh();
  } catch (error) {
    const detail = error as {
      data?: { message?: string };
      statusCode?: number;
    };
    validation.value =
      detail.data?.message ||
      "Impossible d’enregistrer la communication. Réessayez.";
    toast.error(validation.value);
    if (detail.statusCode && detail.statusCode < 500) requestId.value = "";
  } finally {
    await nextTick();
    busy.value = false;
  }
}
watch(
  () => JSON.stringify([form, scheduled.value]),
  () => {
    if (!busy.value) requestId.value = "";
  },
);
function localDateTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function restore(item: CommunicationRecord) {
  draftId.value = item.id;
  Object.assign(form, {
    title: item.title,
    body: item.body,
    audience: item.audience,
    userIds: [...item.userIds],
    channels: item.channels.filter(channelEnabled),
    scheduledAt: localDateTime(item.scheduledAt),
  });
  scheduled.value = !!item.scheduledAt;
  validation.value = "";
  panel.value = "compose";
}
</script>

<template>
  <section class="communications">
    <div class="breadcrumb">Administration / Communications</div>
    <div class="heading-row">
      <div>
        <h1>Centre de communications</h1>
        <p class="sub">
          Envoyez des notifications et des emails à vos utilisateurs.
        </p>
      </div>
      <span class="pill">Envois réels</span>
    </div>
    <p class="info delivery-note">
      Les envois sont réels. Les emails sont réservés aux utilisateurs ayant
      confirmé leur adresse et activé les communications PetCare. Les
      notifications push nécessitent un appareil abonné.
    </p>
    <div v-if="error" role="alert" class="info">
      Impossible de charger les communications.
      <button class="underline" @click="refresh()">Réessayer</button>
    </div>
    <p v-else-if="status === 'pending' && !data" role="status">
      Chargement des communications…
    </p>
    <template v-else-if="data">
      <div class="tabs" aria-label="Communications">
        <button
          v-for="tab in [
            { id: 'compose', label: 'Nouvelle communication' },
            { id: 'history', label: 'Historique des envois' },
          ]"
          :key="tab.id"
          class="tab"
          :class="{ active: panel === tab.id }"
          :aria-pressed="panel === tab.id"
          @click="panel = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>
      <form v-if="panel === 'compose'" class="layout" @submit.prevent="review">
        <div class="left-stack">
          <article class="card">
            <div class="card-head">
              <span class="section-num">1</span>
              <div>
                <h2>Destinataires</h2>
                <p>Choisissez qui recevra votre communication.</p>
              </div>
            </div>
            <div class="card-body">
              <fieldset>
                <legend class="field-label">Envoyer à</legend>
                <div class="recipient-options">
                  <label class="choice">
                    <input
                      v-model="form.audience"
                      type="radio"
                      value="all"
                      name="audience"
                    />
                    Tous les utilisateurs
                  </label>
                  <label class="choice">
                    <input
                      v-model="form.audience"
                      type="radio"
                      value="custom"
                      name="audience"
                    />
                    Par utilisateur
                  </label>
                </div>
              </fieldset>
              <div v-if="form.audience === 'custom'">
                <label for="user-search" class="sr-only">
                  Rechercher des utilisateurs
                </label>
                <input
                  id="user-search"
                  v-model="search"
                  type="search"
                  class="input mt-4"
                  placeholder="Rechercher par nom ou email…"
                />
                <div class="users max-h-72 overflow-y-auto">
                  <label
                    v-for="user in filteredUsers"
                    :key="user.id"
                    class="user-row"
                  >
                    <input
                      v-model="form.userIds"
                      type="checkbox"
                      :value="user.id"
                    />
                    <span class="user-circle" aria-hidden="true">
                      {{
                        user.name
                          .split(" ")
                          .map((part) => part[0])
                          .join("")
                      }}
                    </span>
                    <span class="user-data">
                      <strong>{{ user.name }}</strong>
                      <small>{{ user.email }}</small>
                      <small>
                        Email :
                        {{ user.emailEligible ? "éligible" : "non éligible" }} ·
                        Push : {{ user.pushEligible ? "abonné" : "non abonné" }}
                      </small>
                    </span>
                  </label>
                  <p v-if="!filteredUsers.length" class="empty">
                    Aucun utilisateur trouvé.
                  </p>
                </div>
                <p
                  v-if="!search.trim() && users.length > 20"
                  class="field-hint"
                >
                  Les 20 premiers utilisateurs sont affichés. Recherchez par nom
                  ou email pour retrouver les autres comptes.
                </p>
                <div class="selected-summary">
                  <span role="status">
                    {{ form.userIds.length }} utilisateur(s) sélectionné(s)
                  </span>
                  <button
                    type="button"
                    class="text-primary underline"
                    @click="form.userIds = []"
                  >
                    Effacer la sélection
                  </button>
                </div>
              </div>
            </div>
          </article>
          <article class="card">
            <div class="card-head">
              <span class="section-num">2</span>
              <div>
                <h2>Votre message</h2>
                <p>Rédigez le contenu qui sera diffusé.</p>
              </div>
            </div>
            <div class="card-body">
              <div class="form-field">
                <label class="field-label" for="message-title">
                  Titre / objet *
                </label>
                <input
                  id="message-title"
                  v-model="form.title"
                  class="input"
                  maxlength="100"
                  placeholder="Ex. : Une nouveauté arrive sur PetCare !"
                />
                <div class="counter">
                  {{ form.title.length }} / 100 caractères
                </div>
              </div>
              <div class="form-field">
                <label class="field-label" for="message-body">
                  Contenu du message *
                </label>
                <textarea
                  id="message-body"
                  v-model="form.body"
                  class="textarea"
                  maxlength="2000"
                  placeholder="Votre message aux utilisateurs…"
                />
                <div class="counter">
                  {{ form.body.length }} / 2 000 caractères
                </div>
              </div>
              <p class="field-hint">
                Le même texte est utilisé pour les deux canaux. L’aperçu push
                affiche un extrait.
              </p>
            </div>
          </article>
          <article class="card">
            <div class="card-head">
              <span class="section-num">3</span>
              <div>
                <h2>Canaux et programmation</h2>
                <p>Définissez comment et quand envoyer le message.</p>
              </div>
            </div>
            <div class="card-body">
              <fieldset>
                <legend class="field-label">Canaux de diffusion</legend>
                <div class="channel-options">
                  <label
                    class="channel-choice"
                    :class="{ 'channel-disabled': !pushEnabled }"
                  >
                    <input
                      v-model="form.channels"
                      type="checkbox"
                      :disabled="!pushEnabled"
                      value="push"
                    />
                    <span>
                      <strong>Notification push</strong>
                      <small v-if="!pushEnabled">
                        Canal désactivé dans les fonctionnalités
                      </small>
                      <small>
                        Sur les appareils avec notifications activées
                      </small>
                    </span>
                  </label>
                  <label
                    class="channel-choice"
                    :class="{ 'channel-disabled': !emailEnabled }"
                  >
                    <input
                      v-model="form.channels"
                      type="checkbox"
                      :disabled="!emailEnabled"
                      value="email"
                    />
                    <span>
                      <strong>Email</strong>
                      <small v-if="!emailEnabled">
                        Canal désactivé dans les fonctionnalités
                      </small>
                      <small>À l’adresse renseignée dans le compte</small>
                    </span>
                  </label>
                </div>
              </fieldset>
              <p
                v-if="!pushEnabled && !emailEnabled"
                role="status"
                class="info"
              >
                Aucun canal disponible. Activez les notifications push ou email
                dans
                <NuxtLink to="/pet-adm/features" class="underline">
                  les fonctionnalités
                </NuxtLink>
                pour envoyer une communication.
              </p>
              <div class="stat-line" />
              <label class="toggle-row">
                <span>
                  <strong>Programmer l’envoi</strong>
                  <span class="field-hint block">
                    Sinon, envoyer dès validation.
                  </span>
                </span>
                <input
                  v-model="scheduled"
                  type="checkbox"
                  class="size-5 accent-teal-600"
                />
              </label>
              <div v-if="scheduled" class="mt-4">
                <label for="schedule-at" class="field-label">
                  Date et heure
                  <span v-if="deviceTimezone">({{ deviceTimezone }})</span>
                </label>
                <input
                  id="schedule-at"
                  v-model="form.scheduledAt"
                  type="datetime-local"
                  class="input"
                />
                <p class="field-hint">
                  Fuseau horaire de votre appareil. Les envois programmés sont
                  traités automatiquement lorsque le serveur fonctionne.
                </p>
              </div>
            </div>
          </article>
        </div>
        <div class="right-stack">
          <article class="card">
            <div class="card-head">
              <div>
                <h2>Aperçu du message</h2>
                <p>Visualisez le rendu avant l’envoi.</p>
              </div>
            </div>
            <div class="card-body pb-0">
              <div class="preview-tabs">
                <button
                  v-for="view in ['push', 'email']"
                  :key="view"
                  type="button"
                  class="preview-tab"
                  :class="{ active: preview === view }"
                  :aria-pressed="preview === view"
                  @click="preview = view"
                >
                  {{ view === "push" ? "Notification push" : "Email" }}
                </button>
              </div>
            </div>
            <div class="preview">
              <template v-if="preview === 'push'">
                <p class="preview-label">Aperçu sur smartphone</p>
                <div class="phone">
                  <div class="phone-top">
                    <span>9:41</span>
                    <span aria-hidden="true">●●● ▰</span>
                  </div>
                  <div class="notification">
                    <div class="source">
                      <span>PetCare</span>
                      <span>maintenant</span>
                    </div>
                    <strong>
                      {{ form.title || "Titre de la notification" }}
                    </strong>
                    <p>
                      {{
                        form.body
                          ? form.body.slice(0, 135) +
                            (form.body.length > 135 ? "…" : "")
                          : "Contenu de la notification…"
                      }}
                    </p>
                  </div>
                </div>
              </template>
              <template v-else>
                <p class="preview-label">Aperçu de l’email</p>
                <div class="email-preview">
                  <div class="email-header">
                    <span>PetCare</span>
                    <h3>{{ form.title || "Objet de l’email" }}</h3>
                  </div>
                  <div class="email-body">
                    <p class="mb-4">Bonjour,</p>
                    <p>{{ form.body || "Contenu de votre email…" }}</p>
                    <p class="mt-5 text-xs">L’équipe PetCare</p>
                  </div>
                  <div class="email-footer">
                    Vous recevez cet email car vous avez activé les
                    communications PetCare. Vous pouvez les désactiver à tout
                    moment dans les paramètres de votre compte.
                    <span class="mt-2 block text-primary underline"
                      >Gérer mes préférences</span
                    >
                  </div>
                </div>
              </template>
            </div>
          </article>
          <article class="card">
            <div class="card-head">
              <div>
                <h2>Récapitulatif de l’envoi</h2>
                <p>Vérifiez votre communication.</p>
              </div>
            </div>
            <div class="card-body">
              <dl>
                <div class="stat-row">
                  <dt>Audience</dt>
                  <dd>
                    {{
                      form.audience === "all"
                        ? "Tous les utilisateurs"
                        : "Par utilisateur"
                    }}
                  </dd>
                </div>
                <div class="stat-row">
                  <dt>Destinataires concernés</dt>
                  <dd>{{ recipientCount }} compte(s)</dd>
                </div>
                <div class="stat-row">
                  <dt>Éligibles email / push</dt>
                  <dd>
                    {{
                      users.filter(
                        (u) =>
                          (form.audience === "all" ||
                            form.userIds.includes(u.id)) &&
                          emailEnabled &&
                          u.emailEligible,
                      ).length
                    }}
                    /
                    {{
                      users.filter(
                        (u) =>
                          (form.audience === "all" ||
                            form.userIds.includes(u.id)) &&
                          pushEnabled &&
                          u.pushEligible,
                      ).length
                    }}
                  </dd>
                </div>
                <div class="stat-row">
                  <dt>Canaux</dt>
                  <dd>{{ channels }}</dd>
                </div>
                <div class="stat-row">
                  <dt>Envoi</dt>
                  <dd>{{ scheduleLabel }}</dd>
                </div>
              </dl>
              <p class="info">
                La réception dépend des préférences et des coordonnées
                disponibles. Le nombre de comptes ne garantit pas la réception
                sur chaque canal.
              </p>
              <p
                v-if="validation"
                role="alert"
                class="mt-4 text-sm text-red-700"
              >
                {{ validation }}
              </p>
              <div class="actions flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  :disabled="busy"
                  @click="record(true)"
                >
                  Enregistrer un brouillon
                </Button>
                <Button type="submit" :disabled="busy || !form.channels.length">
                  Vérifier et {{ scheduled ? "programmer" : "envoyer" }}
                </Button>
              </div>
            </div>
          </article>
        </div>
      </form>
      <article v-else class="card">
        <div class="card-head">
          <div>
            <h2>Historique des communications</h2>
            <p>
              Les 100 dernières communications. Dates affichées à l’heure de
              Paris.
            </p>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="history-table">
            <caption class="sr-only">
              Historique des communications
            </caption>
            <thead>
              <tr>
                <th>Communication</th>
                <th>Audience</th>
                <th>Canaux</th>
                <th>Statut</th>
                <th>Date</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in history" :key="item.id">
                <td class="max-w-xs break-words">
                  <strong>{{ item.title }}</strong>
                  <p
                    v-if="item.status !== 'draft'"
                    class="mt-1 text-xs text-gray-500"
                  >
                    {{ item.results.accepted }} accepté(s) ·
                    {{ item.results.failed }} échec(s) ·
                    {{ item.results.skipped }} ignoré(s) ·
                    {{ item.results.pending }} en attente ·
                    {{ item.results.unknown }} indéterminé(s)
                  </p>
                </td>
                <td>
                  {{
                    item.audience === "all"
                      ? "Tous les utilisateurs"
                      : "Par utilisateur"
                  }}
                  ({{ item.recipientCount }})
                </td>
                <td>
                  {{
                    item.channels
                      .map((c) => (c === "push" ? "Push" : "Email"))
                      .join(" + ") || "Aucun"
                  }}
                </td>
                <td>
                  <span
                    class="status whitespace-nowrap"
                    :class="{ scheduled: item.status !== 'completed' }"
                  >
                    {{ statusLabels[item.status] }}
                  </span>
                </td>
                <td class="whitespace-nowrap">
                  {{
                    item.status === "scheduled"
                      ? formatDate(item.scheduledAt)
                      : formatDate(item.createdAt)
                  }}
                </td>
                <td>
                  <Button
                    v-if="item.status === 'draft'"
                    variant="outline"
                    @click="restore(item)"
                  >
                    Reprendre
                  </Button>
                </td>
              </tr>
              <tr v-if="!history.length">
                <td colspan="6" class="empty">Aucune communication.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </template>
    <Dialog
      :open="confirming"
      @update:open="
        (value) => {
          if (!busy) confirming = value;
        }
      "
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Confirmer {{ scheduled ? "la programmation" : "l’envoi" }}
          </DialogTitle>
          <DialogDescription>
            Envoyer la communication « {{ form.title.trim() }} » auprès de
            {{ recipientCount }} compte(s), via {{ channels }}.
            {{ scheduleLabel }}.
          </DialogDescription>
        </DialogHeader>
        <p v-if="validation" role="alert" class="text-sm text-red-700">
          {{ validation }}
        </p>
        <p class="info">
          Cette action déclenche un envoi réel aux destinataires éligibles.
        </p>
        <div class="flex justify-end gap-3">
          <Button
            variant="outline"
            :disabled="busy"
            @click="confirming = false"
          >
            Annuler
          </Button>
          <Button :disabled="busy || !form.channels.length" @click="record()">
            Confirmer l’envoi
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </section>
</template>

<style scoped>
.communications {
  --teal: #248f91;
  --teal-dark: #176e71;
  --mint: #e1f1ef;
  --bg: #f8fafb;
  --border: #e2e7e9;
  --text: #171c28;
  --muted: #69717d;
  --white: #fff;
  --shadow: 0 2px 6px rgba(31, 52, 61, 0.045);
}
* {
  box-sizing: border-box;
}
button,
input,
textarea,
select {
  font: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.breadcrumb {
  font-size: 12px;
  font-weight: 650;
  color: var(--teal);
  margin-bottom: 4px;
}
.heading-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
  margin-bottom: 25px;
}
h1 {
  font-size: 27px;
  line-height: 1.2;
  letter-spacing: -0.7px;
  margin: 3px 0 7px;
}
h2 {
  font-size: 17px;
  letter-spacing: -0.2px;
  margin: 0;
}
h3 {
  font-size: 14px;
  margin: 0;
}
.sub {
  color: var(--muted);
  margin: 0;
}
.pill {
  border: 1px solid #cfe7e5;
  background: #f1faf9;
  color: var(--teal-dark);
  border-radius: 100px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 650;
}
.tabs {
  display: flex;
  gap: 26px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 24px;
}
.tab {
  border: 0;
  background: none;
  color: var(--muted);
  padding: 13px 2px;
  font-weight: 650;
  border-bottom: 2px solid transparent;
}
.tab.active {
  border-bottom-color: var(--teal);
  color: var(--teal-dark);
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.58fr) minmax(330px, 1fr);
  gap: 22px;
  align-items: start;
}
.left-stack,
.right-stack {
  display: grid;
  gap: 19px;
}
.card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: var(--shadow);
  overflow: hidden;
}
.card-head {
  padding: 19px 21px;
  border-bottom: 1px solid #eef0f1;
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.section-num {
  height: 28px;
  width: 28px;
  border-radius: 9px;
  background: var(--mint);
  color: var(--teal-dark);
  font-weight: 800;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.card-head p {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 12.5px;
}
.card-body {
  padding: 21px;
}
.field-label {
  display: block;
  font-weight: 650;
  margin-bottom: 9px;
}
.field-hint {
  font-size: 12px;
  color: var(--muted);
  margin-top: 7px;
}
.recipient-options,
.channel-options {
  display: grid;
  gap: 9px;
}
.recipient-options {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.choice {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 13px 11px;
  cursor: pointer;
  font-size: 13px;
  min-height: 49px;
}
.choice input {
  accent-color: var(--teal);
  margin: 0;
}
.choice:has(input:checked) {
  border-color: #65b5b4;
  background: #f1faf9;
  color: var(--teal-dark);
  font-weight: 650;
}
.search-area {
  border: 1px solid var(--border);
  border-radius: 8px;
  display: flex;
  align-items: center;
  padding-left: 12px;
  margin-top: 17px;
  overflow: hidden;
}
.search-area input {
  border: 0;
  outline: 0;
  flex: 1;
  min-width: 0;
  padding: 11px;
}
.search-area span {
  color: #8b96a1;
}
.users {
  margin-top: 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  overflow: hidden;
}
.user-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border-bottom: 1px solid #eff1f2;
  cursor: pointer;
}
.user-row:last-child {
  border: 0;
}
.user-row:hover {
  background: #f7fbfb;
}
.user-row input {
  accent-color: var(--teal);
}
.user-circle {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #e6eef7;
  color: #416182;
  font-weight: 750;
  font-size: 12px;
}
.user-data {
  min-width: 0;
}
.user-data strong,
.user-data small {
  display: block;
}
.user-data small {
  color: var(--muted);
  font-size: 12px;
}
.selected-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  font-size: 12px;
  color: var(--muted);
}
.input,
.textarea {
  display: block;
  width: 100%;
  border: 1px solid #dfe5e7;
  border-radius: 8px;
  padding: 11px 12px;
  background: white;
  outline: none;
  color: var(--text);
}
.input:focus,
.textarea:focus {
  border-color: var(--teal);
  box-shadow: 0 0 0 3px #dff3f1;
}
.textarea {
  resize: vertical;
  min-height: 138px;
}
.form-field + .form-field {
  margin-top: 18px;
}
.counter {
  font-size: 11.5px;
  color: var(--muted);
  text-align: right;
  margin-top: 5px;
}
.channel-options {
  grid-template-columns: 1fr 1fr;
}
.channel-choice {
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 14px;
  cursor: pointer;
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.channel-choice:has(input:checked) {
  background: #f1faf9;
  border-color: #65b5b4;
}
.channel-choice input {
  margin-top: 3px;
  accent-color: var(--teal);
}
.channel-choice strong {
  display: block;
  font-size: 13px;
}
.channel-choice small {
  display: block;
  color: var(--muted);
  font-size: 11.5px;
  margin-top: 3px;
}
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.preview-tabs {
  display: flex;
  gap: 6px;
  background: #f3f6f7;
  padding: 4px;
  border-radius: 8px;
}
.preview-tab {
  padding: 6px 10px;
  border-radius: 6px;
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 12px;
  font-weight: 650;
}
.preview-tab.active {
  background: white;
  color: var(--teal-dark);
  box-shadow: 0 1px 3px #00000012;
}
.preview {
  padding: 23px;
  background: #fafcfc;
}
.preview-label {
  font-size: 11px;
  color: #8a949b;
  text-align: center;
  margin-bottom: 18px;
}
.phone {
  width: 268px;
  max-width: 100%;
  margin: auto;
  border: 7px solid #26363b;
  border-radius: 30px;
  background: #f4f7f8;
  min-height: 225px;
  padding: 20px 10px 12px;
  box-shadow: 0 6px 16px #0f292219;
}
.phone-top {
  font-size: 11px;
  font-weight: 700;
  padding: 0 8px 15px;
  display: flex;
  justify-content: space-between;
}
.notification {
  border: 1px solid #e8eded;
  background: #fff;
  border-radius: 12px;
  padding: 12px;
  box-shadow: 0 3px 12px #163a3210;
}
.notification .source {
  color: var(--teal-dark);
  font-size: 11px;
  font-weight: 750;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
}
.notification strong {
  font-size: 12px;
  display: block;
}
.notification p {
  font-size: 11.5px;
  line-height: 1.4;
  margin: 4px 0 0;
  color: #46505a;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.email-preview {
  border: 1px solid #e2e9e9;
  background: #fff;
  border-radius: 10px;
  max-width: 440px;
  margin: auto;
  overflow: hidden;
}
.email-header {
  background: #269394;
  color: #fff;
  padding: 24px;
}
.email-header span {
  display: block;
  margin-bottom: 8px;
  color: #dff5f5;
  font-size: 14px;
  font-weight: 700;
}
.email-header h3 {
  font-size: 26px;
  line-height: 34px;
  overflow-wrap: anywhere;
}
.email-body {
  padding: 24px 18px;
  min-height: 145px;
}
.email-body h3 {
  margin-bottom: 8px;
}
.email-body p {
  color: #56616d;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.email-footer {
  padding: 18px 24px;
  background: #f9fafb;
  color: #717182;
  font-size: 13px;
  line-height: 20px;
}
.stat-row {
  display: flex;
  justify-content: space-between;
  margin: 12px 0;
  color: #626c75;
  font-size: 13px;
}
.stat-row strong {
  color: var(--text);
}
.stat-line {
  border-top: 1px solid var(--border);
  margin: 16px 0;
}
.info {
  background: #f0f8f8;
  border: 1px solid #e0eeee;
  border-radius: 9px;
  padding: 12px 13px;
  color: #4c6a6b;
  font-size: 12px;
  margin-top: 15px;
}
.actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}
.actions .primary {
  flex: 1;
}
.history-table {
  width: 100%;
  border-collapse: collapse;
}
.history-table th,
.history-table td {
  padding: 14px 18px;
  border-bottom: 1px solid #eef1f1;
  text-align: left;
}
.history-table th {
  color: #6b7680;
  background: #f9fbfb;
  font-weight: 600;
  font-size: 12px;
}
.history-table td {
  font-size: 13px;
}
.status {
  border-radius: 30px;
  background: #e6f4ee;
  color: #26795b;
  padding: 4px 9px;
  font-size: 11px;
  font-weight: 700;
}
.status.scheduled {
  background: #fff3dd;
  color: #9c701b;
}
.empty {
  padding: 45px;
  text-align: center;
  color: var(--muted);
}

@media (max-width: 1120px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .right-stack {
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
}
@media (max-width: 790px) {
  .right-stack {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 540px) {
  .recipient-options,
  .channel-options {
    grid-template-columns: 1fr;
  }
  .heading-row {
    align-items: flex-start;
  }
  .heading-row .pill {
    display: none;
  }
  .card-body,
  .card-head {
    padding: 16px;
  }
  .actions {
    flex-direction: column;
  }
  .tabs {
    gap: 15px;
  }
}
.communications {
  font-size: 14px;
  line-height: 1.5;
}
fieldset {
  min-width: 0;
}
dd {
  font-weight: 600;
  text-align: right;
  overflow-wrap: anywhere;
  max-width: 65%;
}
.delivery-note {
  margin: 0 0 18px;
}
.notification strong,
.email-body h3 {
  overflow-wrap: anywhere;
}
.user-data small {
  overflow-wrap: anywhere;
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--teal);
  outline-offset: 3px;
}
.channel-disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
