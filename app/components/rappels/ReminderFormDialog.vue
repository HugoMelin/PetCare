<script setup lang="ts">
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import type {
  Reminder,
  ReminderInput,
  ReminderPet,
  ReminderPerson,
} from "~~/shared/types/reminder";

const open = defineModel<boolean>("open", { default: false });
const props = withDefaults(
  defineProps<{
    pets: ReminderPet[];
    reminder?: Reminder | null;
    saving?: boolean;
    error?: string;
  }>(),
  { reminder: null, saving: false, error: "" },
);
const emit = defineEmits<{
  save: [value: ReminderInput];
}>();
const noticeOptions = [
  { value: 1440, label: "La veille" },
  { value: 60, label: "1 heure avant" },
  { value: 15, label: "15 min avant" },
  { value: 0, label: "À l’heure du rendez-vous" },
];

const formError = ref("");
const form = reactive({
  title: "",
  petId: "",
  date: "",
  time: "09:00",
  notes: "",
  noticeMinutes: [1440, 60],
  channels: ["push", "email"] as Reminder["channels"],
  recipientIds: [] as string[],
});
function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

watch(
  [open, () => props.reminder],
  ([isOpen]) => {
    if (!isOpen) return;
    formError.value = "";
    const date = props.reminder
      ? new Date(props.reminder.scheduledAt)
      : new Date(Date.now() + 86400000);
    Object.assign(form, {
      title: props.reminder?.title ?? "",
      petId: props.reminder?.petId ?? "",
      date: localDate(date),
      time: props.reminder
        ? `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
        : "09:00",
      notes: props.reminder?.notes ?? "",
      noticeMinutes: [...(props.reminder?.noticeMinutes ?? [1440, 60])],
      channels: [...(props.reminder?.channels ?? ["push", "email"])],
      recipientIds: props.reminder?.recipients?.map((r) => r.id) ?? [],
    });
  },
  { immediate: true },
);

const owners = ref<ReminderPerson[]>([]);
const ownersLoading = ref(false);
const ownersError = ref("");
let ownersRequest = 0;
watch(
  [open, () => form.petId],
  async ([isOpen, petId], previous) => {
    const request = ++ownersRequest;
    owners.value = [];
    ownersError.value = "";
    ownersLoading.value = false;
    // Preserve the saved selection when opening; clear it when switching animals.
    if (previous?.[0] && isOpen && previous[1] !== petId)
      form.recipientIds = [];
    if (!isOpen || !petId) return;
    ownersLoading.value = true;
    try {
      const result = await $fetch<ReminderPerson[]>(
        `/api/pets/${petId}/owners`,
        {
          query: { forSharing: "true" },
        },
      );
      if (request === ownersRequest) owners.value = result;
    } catch {
      if (request === ownersRequest)
        ownersError.value =
          "Impossible de charger les propriétaires. Fermez puis rouvrez le formulaire pour réessayer.";
    } finally {
      if (request === ownersRequest) ownersLoading.value = false;
    }
  },
  { immediate: true },
);
const canAddRecipients = computed(
  () =>
    !props.reminder ||
    (!props.reminder.cancelled &&
      Date.parse(props.reminder.scheduledAt) > Date.now()),
);

function save() {
  if (props.saving || ownersLoading.value || ownersError.value) return;
  formError.value = "";
  if (
    !form.title.trim() ||
    !props.pets.some((p) => p.id === form.petId) ||
    !form.date ||
    !form.time
  ) {
    formError.value = "Renseignez le titre, l’animal, la date et l’heure.";
    return;
  }
  const scheduledAt = new Date(`${form.date}T${form.time}`);
  if (!Number.isFinite(scheduledAt.getTime())) {
    formError.value = "La date est invalide.";
    return;
  }
  if (
    localDate(scheduledAt) !== form.date ||
    `${String(scheduledAt.getHours()).padStart(2, "0")}:${String(scheduledAt.getMinutes()).padStart(2, "0")}` !==
      form.time
  ) {
    formError.value =
      "Cette heure n’existe pas à cette date dans le fuseau de cet appareil.";
    return;
  }
  if (!props.reminder && scheduledAt.getTime() <= Date.now()) {
    formError.value = "La date du rappel doit être dans le futur.";
    return;
  }
  if (!form.noticeMinutes.length || !form.channels.length) {
    formError.value = "Choisissez au moins un délai et un canal.";
    return;
  }
  emit("save", {
    title: form.title.trim(),
    petId: form.petId,
    scheduledAt: scheduledAt.toISOString(),
    timeZone:
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris",
    notes: form.notes.trim(),
    noticeMinutes: [...form.noticeMinutes],
    channels: [...form.channels],
    recipientIds: [...form.recipientIds],
  });
}
</script>

<template>
  <Dialog :open="open" @update:open="!saving && (open = $event)"
    ><DialogContent
      class="max-h-[93dvh] overflow-y-auto rounded-lg w-[calc(100%-1rem)] sm:max-w-[560px]"
    >
      <DialogHeader
        ><DialogTitle>{{
          reminder ? "Modifier le rappel" : "Nouveau rappel"
        }}</DialogTitle
        ><DialogDescription
          >Un petit rappel, beaucoup de tranquillité.</DialogDescription
        ></DialogHeader
      >
      <form :aria-busy="saving" class="min-w-0" @submit.prevent="save">
        <fieldset :disabled="saving" class="min-w-0 space-y-4">
          <div class="min-w-0">
            <label for="reminder-title" class="mb-2 block text-xs font-semibold"
              >Titre du rappel *</label
            ><input
              id="reminder-title"
              v-model="form.title"
              class="box-border w-full min-w-0 max-w-full rounded-md border border-[#d8dadd] bg-white px-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px] text-sm"
              required
              maxlength="90"
              placeholder="Ex. : Rendez-vous vétérinaire"
            />
          </div>
          <div class="min-w-0">
            <label for="reminder-pet" class="mb-2 block text-xs font-semibold"
              >Animal concerné *</label
            >
            <Select
              v-model="form.petId"
              name="petId"
              required
              :disabled="saving"
            >
              <SelectTrigger
                id="reminder-pet"
                aria-required="true"
                class="w-full min-h-11 border-gray-300 bg-white shadow-none focus:ring-2 focus:ring-primary focus:ring-offset-0"
              >
                <SelectValue placeholder="Sélectionner un animal" />
              </SelectTrigger>
              <SelectContent position="popper" class="z-[60]">
                <SelectItem v-for="pet in pets" :key="pet.id" :value="pet.id">
                  {{ pet.name }} ·
                  {{
                    pet.breed ??
                    (pet.type === "cat"
                      ? "Chat"
                      : pet.type === "dog"
                        ? "Chien"
                        : "Autre")
                  }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p v-if="ownersLoading" role="status" class="text-xs text-gray-500">
            Chargement des propriétaires…
          </p>
          <p v-if="ownersError" role="alert" class="text-sm text-red-600">
            {{ ownersError }}
          </p>
          <fieldset v-if="owners.length" class="space-y-2">
            <legend class="text-xs font-semibold">Partager avec</legend>
            <label
              v-for="owner in owners"
              :key="owner.id"
              class="flex items-center gap-2 text-sm"
            >
              <input
                v-model="form.recipientIds"
                type="checkbox"
                :value="owner.id"
                :disabled="
                  !canAddRecipients &&
                  !reminder?.recipients?.some((r) => r.id === owner.id)
                "
                class="accent-[#279595]"
              />
              {{ owner.name }}
            </label>
            <p class="text-xs text-gray-500">
              Les destinataires peuvent consulter ce rappel et recevoir ses
              alertes selon leurs préférences. Ils sont avertis du partage par
              notification, ou par e-mail si les notifications sont désactivées.
              Vous seul pouvez le gérer.
            </p>
            <p v-if="!canAddRecipients" class="text-xs text-gray-500">
              Vous pouvez retirer des destinataires. L’ajout est réservé aux
              rappels à venir et non annulés.
            </p>
          </fieldset>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="min-w-0">
              <label
                for="reminder-date"
                class="mb-2 block text-xs font-semibold"
                >Date *</label
              ><input
                id="reminder-date"
                v-model="form.date"
                class="box-border w-full min-w-0 max-w-full rounded-md border border-[#d8dadd] bg-white px-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px] block min-h-11 appearance-none text-left text-base sm:text-sm [&::-webkit-date-and-time-value]:min-h-[1.5em] [&::-webkit-date-and-time-value]:text-left"
                type="date"
                required
                :min="reminder ? undefined : localDate(new Date())"
              />
            </div>
            <div class="min-w-0">
              <label
                for="reminder-time"
                class="mb-2 block text-xs font-semibold"
                >Heure *</label
              ><input
                id="reminder-time"
                v-model="form.time"
                class="box-border w-full min-w-0 max-w-full rounded-md border border-[#d8dadd] bg-white px-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px] block min-h-11 appearance-none text-left text-base sm:text-sm [&::-webkit-date-and-time-value]:min-h-[1.5em] [&::-webkit-date-and-time-value]:text-left"
                type="time"
                required
              />
            </div>
          </div>
          <div class="min-w-0">
            <label for="reminder-notes" class="mb-2 block text-xs font-semibold"
              >Notes
              <span class="text-gray-400 font-normal">(facultatif)</span></label
            ><textarea
              id="reminder-notes"
              v-model="form.notes"
              class="box-border w-full min-w-0 max-w-full rounded-md border border-[#d8dadd] bg-white px-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px] text-sm"
              rows="3"
              maxlength="5000"
              placeholder="Adresse, informations utiles, choses à prévoir…"
            />
          </div>
          <fieldset class="border-t pt-4">
            <legend class="text-xs font-semibold pt-4">
              Quand souhaitez-vous être prévenu ?
            </legend>
            <div class="flex flex-wrap gap-2 mt-2">
              <label
                v-for="option in noticeOptions"
                :key="option.value"
                class="inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-[#d9dcdf] px-3 py-2.5 text-xs has-[input:checked]:border-[#7ac4c3] has-[input:checked]:bg-[#e9f5f4] has-[input:checked]:text-[#207f80]"
                ><input
                  v-model="form.noticeMinutes"
                  type="checkbox"
                  class="accent-[#279595] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
                  :value="option.value"
                />{{ option.label }}</label
              >
            </div>
            <p class="text-xs text-gray-400 mt-2">
              Seules les alertes encore à venir seront programmées. Les heures
              utilisent le fuseau de cet appareil.
            </p>
          </fieldset>
          <fieldset>
            <legend class="text-xs font-semibold">
              Recevoir une notification par
            </legend>
            <div class="flex flex-wrap gap-2 mt-2">
              <label
                class="inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-[#d9dcdf] px-3 py-2.5 text-xs has-[input:checked]:border-[#7ac4c3] has-[input:checked]:bg-[#e9f5f4] has-[input:checked]:text-[#207f80]"
                ><input
                  v-model="form.channels"
                  type="checkbox"
                  class="accent-[#279595] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
                  value="push"
                />Notifications push</label
              ><label
                class="inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-[#d9dcdf] px-3 py-2.5 text-xs has-[input:checked]:border-[#7ac4c3] has-[input:checked]:bg-[#e9f5f4] has-[input:checked]:text-[#207f80]"
                ><input
                  v-model="form.channels"
                  type="checkbox"
                  class="accent-[#279595] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
                  value="email"
                />E-mail</label
              >
            </div>
            <p class="text-xs text-gray-400 mt-2">
              Au moins un canal est nécessaire. Les push nécessitent un appareil
              abonné ; les e-mails une adresse vérifiée et les rappels e-mail
              activés dans vos paramètres.
            </p>
          </fieldset>
          <p
            v-if="formError || error"
            role="alert"
            class="text-sm text-red-600"
          >
            {{ formError || error }}
          </p>
          <DialogFooter class="gap-2 border-t pt-4"
            ><Button
              type="button"
              variant="outline"
              class="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
              @click="open = false"
              >Annuler</Button
            ><Button
              type="submit"
              :disabled="ownersLoading || !!ownersError"
              class="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
              >{{
                saving
                  ? "Enregistrement…"
                  : reminder
                    ? "Enregistrer les modifications"
                    : "Créer le rappel"
              }}</Button
            ></DialogFooter
          >
        </fieldset>
      </form>
    </DialogContent></Dialog
  >
</template>
