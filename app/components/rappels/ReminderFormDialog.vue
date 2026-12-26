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
    });
  },
  { immediate: true },
);

function save() {
  if (props.saving) return;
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
      <form :aria-busy="saving" @submit.prevent="save">
        <fieldset :disabled="saving" class="space-y-4">
          <div class="field">
            <label for="reminder-title">Titre du rappel *</label
            ><input
              id="reminder-title"
              v-model="form.title"
              required
              maxlength="90"
              placeholder="Ex. : Rendez-vous vétérinaire"
            />
          </div>
          <div class="field">
            <label for="reminder-pet">Animal concerné *</label>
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
          <div class="grid grid-cols-2 gap-3">
            <div class="field">
              <label for="reminder-date">Date *</label
              ><input
                id="reminder-date"
                v-model="form.date"
                type="date"
                required
                :min="reminder ? undefined : localDate(new Date())"
              />
            </div>
            <div class="field">
              <label for="reminder-time">Heure *</label
              ><input
                id="reminder-time"
                v-model="form.time"
                type="time"
                required
              />
            </div>
          </div>
          <div class="field">
            <label for="reminder-notes"
              >Notes
              <span class="text-gray-400 font-normal">(facultatif)</span></label
            ><textarea
              id="reminder-notes"
              v-model="form.notes"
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
                class="option"
                ><input
                  v-model="form.noticeMinutes"
                  type="checkbox"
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
              <label class="option"
                ><input
                  v-model="form.channels"
                  type="checkbox"
                  value="push"
                />Notifications push</label
              ><label class="option"
                ><input
                  v-model="form.channels"
                  type="checkbox"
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
            ><Button type="button" variant="outline" @click="open = false"
              >Annuler</Button
            ><Button type="submit">{{
              saving
                ? "Enregistrement…"
                : reminder
                  ? "Enregistrer les modifications"
                  : "Créer le rappel"
            }}</Button></DialogFooter
          >
        </fieldset>
      </form>
    </DialogContent></Dialog
  >
</template>

<style scoped>
.field label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 8px;
}
.field input,
.field textarea {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid #d8dadd;
  border-radius: 6px;
  background: white;
  font-size: 14px;
}
.option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid #d9dcdf;
  border-radius: 7px;
  font-size: 12px;
  cursor: pointer;
}
.option:has(input:checked) {
  background: #e9f5f4;
  border-color: #7ac4c3;
  color: #207f80;
}
.option input {
  accent-color: #279595;
}
button:not([data-slot="select-trigger"]):focus-visible,
input:focus-visible,
textarea:focus-visible {
  outline: 2px solid #279595;
  outline-offset: 3px;
}
</style>
