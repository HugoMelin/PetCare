<script setup lang="ts">
import { computed } from "vue";
import { useNow } from "@vueuse/core";
import { CalendarDays, Clock, Bell, Mail, Users, FileText } from "@lucide/vue";
import PetAvatar from "~/components/PetAvatar.vue";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import type { Reminder, ReminderPet } from "~~/shared/types/reminder";

const open = defineModel<boolean>("open", { default: false });
const props = withDefaults(
  defineProps<{
    reminder?: Reminder | null;
    pet?: ReminderPet | null;
  }>(),
  { reminder: null, pet: null },
);

const now = useNow({ interval: 60_000 });
const isUpcoming = computed(
  () =>
    !!props.reminder &&
    !props.reminder.cancelled &&
    Date.parse(props.reminder.scheduledAt) >= now.value.getTime(),
);

const noticeLabels: Record<number, string> = {
  1440: "La veille",
  60: "1 heure avant",
  15: "15 min avant",
  0: "À l’heure du rendez-vous",
};
const noticeLabel = (minutes: number) =>
  noticeLabels[minutes] ?? `${minutes} min avant`;
const formatDate = (date: string) =>
  new Date(date).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const formatTime = (date: string) =>
  new Date(date).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      class="max-h-[90dvh] w-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-2xl border-gray-200 p-0 shadow-xl sm:max-w-[540px] sm:rounded-2xl"
    >
      <DialogHeader
        class="border-b border-gray-100 px-5 pb-5 pt-6 text-left sm:px-6"
      >
        <div
          class="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-primary"
        >
          <CalendarDays class="h-3.5 w-3.5" aria-hidden="true" />
          Détails du rappel
        </div>
        <DialogTitle
          class="break-words pr-6 text-xl font-bold leading-tight tracking-tight text-gray-900 sm:text-2xl"
          >{{ reminder?.title }}</DialogTitle
        >
        <DialogDescription
          class="flex items-center gap-2 pt-2 text-sm text-gray-500"
        >
          <PetAvatar
            :pet="pet"
            class="h-7 w-7 rounded-full bg-orange-50 text-base"
            fallback="🐾"
          />
          Pour {{ pet?.name }}
        </DialogDescription>
      </DialogHeader>

      <div v-if="reminder" class="space-y-5 px-5 py-5 sm:px-6">
        <section
          aria-label="Date et état du rappel"
          class="rounded-xl border border-[#d9ece9] bg-[#f0f8f6] p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span
              class="text-[11px] font-semibold uppercase tracking-wider text-[#427a70]"
              >Date du rendez-vous</span
            >
            <span
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              :class="
                reminder.cancelled
                  ? 'bg-red-100 text-red-700'
                  : isUpcoming
                    ? 'bg-white text-[#207f70] ring-1 ring-[#d9ece9]'
                    : 'bg-gray-200 text-gray-600'
              "
            >
              <span
                class="h-1.5 w-1.5 rounded-full bg-current"
                aria-hidden="true"
              />
              {{
                reminder.cancelled ? "Annulé" : isUpcoming ? "À venir" : "Passé"
              }}
            </span>
          </div>
          <p class="mt-2 text-lg font-semibold tracking-tight text-[#194e47]">
            {{ formatDate(reminder.scheduledAt) }}
          </p>
          <p class="mt-1 flex items-center gap-1.5 text-sm text-[#427a70]">
            <Clock class="h-3.5 w-3.5" aria-hidden="true" />
            {{ formatTime(reminder.scheduledAt) }}
            <span class="ml-1 text-xs text-[#608a82]"
              >· {{ reminder.timeZone }}</span
            >
          </p>
        </section>

        <section aria-label="Notifications" class="space-y-3">
          <h3
            class="flex items-center gap-2 text-xs font-semibold text-gray-800"
          >
            <Bell class="h-4 w-4 text-gray-400" aria-hidden="true" />
            Notifications
          </h3>
          <div class="flex flex-wrap gap-2">
            <span
              v-for="minutes in reminder.noticeMinutes"
              :key="minutes"
              class="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600"
              >{{ noticeLabel(minutes) }}</span
            >
          </div>
          <div class="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-500">
            <span
              v-for="channel in reminder.channels"
              :key="channel"
              class="inline-flex items-center gap-1.5"
            >
              <component
                :is="channel === 'push' ? Bell : Mail"
                class="h-3.5 w-3.5"
                aria-hidden="true"
              />
              {{ channel === "push" ? "Notifications push" : "E-mail" }}
            </span>
          </div>
        </section>

        <section aria-label="Notes" class="border-t border-gray-100 pt-4">
          <h3
            class="mb-2 flex items-center gap-2 text-xs font-semibold text-gray-800"
          >
            <FileText class="h-4 w-4 text-gray-400" aria-hidden="true" />
            Notes
          </h3>
          <p
            class="whitespace-pre-wrap break-words text-sm leading-relaxed"
            :class="reminder.notes ? 'text-gray-600' : 'text-gray-400'"
          >
            {{ reminder.notes || "Aucune note pour ce rappel." }}
          </p>
        </section>

        <section
          v-if="reminder.isShared"
          aria-label="Partage"
          class="rounded-xl border border-gray-100 bg-gray-50 p-4"
        >
          <h3
            class="mb-2 flex items-center gap-2 text-xs font-semibold text-gray-800"
          >
            <Users class="h-4 w-4 text-primary" aria-hidden="true" /> Rappel
            partagé
          </h3>
          <p class="text-xs leading-relaxed text-gray-500">
            Créé par
            <span class="font-medium text-gray-700">{{
              reminder.creator.name
            }}</span>
          </p>
          <div
            v-if="reminder.canManage && reminder.recipients?.length"
            class="mt-3 flex flex-wrap gap-1.5"
          >
            <span
              v-for="recipient in reminder.recipients"
              :key="recipient.id"
              class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-600"
            >
              <span
                class="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#eaf5f3] text-[10px] font-semibold text-primary"
                aria-hidden="true"
                >{{ recipient.name.charAt(0).toUpperCase() }}</span
              >
              <span class="truncate">{{ recipient.name }}</span>
            </span>
          </div>
          <p
            v-if="!reminder.canManage"
            class="mt-2 text-xs leading-relaxed text-gray-500"
          >
            Vous recevez les alertes de ce rappel. Seul son créateur peut le
            modifier.
          </p>
        </section>
      </div>

      <DialogFooter class="border-t border-gray-100 px-5 py-4 sm:px-6">
        <Button
          variant="outline"
          class="w-full rounded-lg sm:w-auto"
          @click="open = false"
          >Fermer</Button
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
