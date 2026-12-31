<script setup lang="ts">
import {
  CalendarDays,
  Clock,
  Check,
  Plus,
  Search,
  MoreHorizontal,
  Bell,
  Pencil,
  Trash2,
  Ban,
  Sparkles,
} from "@lucide/vue";
import { toast } from "vue-sonner";
import { Button } from "~/components/ui/button";
import { Pagination } from "~/components/ui/pagination";
import type { LocationQueryRaw } from "vue-router";
import ReminderFormDialog from "~/components/rappels/ReminderFormDialog.vue";
import ReminderDetailDialog from "~/components/rappels/ReminderDetailDialog.vue";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type {
  Reminder,
  ReminderInput,
  ReminderListTab,
  RemindersResponse,
} from "~~/shared/types/reminder";

definePageMeta({ middleware: ["personal-reminders"] });
useHead({ title: "Mes rappels — PetCare" });
const route = useRoute();
const router = useRouter();
const positiveInteger = (value: unknown, fallback: number, max: number) =>
  typeof value === "string" &&
  /^[1-9]\d*$/.test(value) &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) <= max
    ? Number(value)
    : fallback;
const page = computed(() => positiveInteger(route.query.page, 1, 1000000));
const pageSize = computed(() => positiveInteger(route.query.pageSize, 20, 100));
function updateListQuery(query: LocationQueryRaw, replace = false) {
  const location = { query: { ...route.query, ...query }, hash: route.hash };
  return replace ? router.replace(location) : router.push(location);
}
const filter = computed({
  get: (): ReminderListTab =>
    route.query.tab === "past" || route.query.tab === "all"
      ? route.query.tab
      : "upcoming",
  set: (tab: ReminderListTab) => {
    if (tab !== filter.value) void updateListQuery({ tab, page: undefined });
  },
});
const searchQuery = computed(() =>
  typeof route.query.search === "string"
    ? route.query.search.slice(0, 200).trim()
    : "",
);
const search = ref(searchQuery.value);
let searchTimeout: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(searchTimeout);
  if (value.trim() === searchQuery.value) return;
  searchTimeout = setTimeout(() => {
    void updateListQuery(
      { search: value.trim() || undefined, page: undefined },
      true,
    );
  }, 300);
});
watch(searchQuery, (value) => {
  clearTimeout(searchTimeout);
  search.value = value;
});
function changePageSize(value: number) {
  void updateListQuery({ pageSize: String(value), page: undefined });
}
const listQuery = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  tab: filter.value,
  search: searchQuery.value || undefined,
}));
const { data, status, error, refresh } = await useFetch<RemindersResponse>(
  "/api/reminders",
  { query: listQuery },
);
const visibleReminders = computed(() => data.value?.reminders ?? []);
const pets = computed(() => data.value?.pets ?? []);
const pagination = computed(
  () =>
    data.value?.pagination ?? {
      page: 1,
      pageSize: pageSize.value,
      total: 0,
      totalPages: 1,
    },
);
watch(
  data,
  (value) => {
    if (import.meta.client && value && value.pagination.page !== page.value) {
      void updateListQuery(
        {
          page: value.pagination.page === 1 ? undefined : value.pagination.page,
        },
        true,
      );
    }
  },
  { immediate: true },
);
function goToPage(value: number) {
  if (status.value === "pending") return;
  void updateListQuery({ page: value === 1 ? undefined : value });
}
const referenceTime = ref(Date.now());
watch(
  data,
  (value) => {
    if (value) referenceTime.value = Date.parse(value.referenceTime);
  },
  { immediate: true },
);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  referenceTime.value = Date.now();
  timer = setInterval(() => {
    referenceTime.value = Date.now();
    if (status.value !== "pending") void refresh();
  }, 60000);
});
onUnmounted(() => {
  clearInterval(timer);
  clearTimeout(searchTimeout);
});
const filters = [
  { value: "upcoming", label: "À venir" },
  { value: "past", label: "Passés" },
  { value: "all", label: "Tous" },
] as const;
const isUpcoming = (reminder: Reminder) =>
  !reminder.cancelled &&
  Date.parse(reminder.scheduledAt) >= referenceTime.value;
const stats = computed(() => [
  {
    label: "À venir",
    value: data.value?.stats.upcoming ?? 0,
    icon: CalendarDays,
  },
  {
    label: "Dans les 7 jours",
    value: data.value?.stats.week ?? 0,
    icon: Clock,
  },
  { label: "Passés", value: data.value?.stats.past ?? 0, icon: Check },
]);
const petFor = (id: string) => pets.value.find((pet) => pet.id === id);
const noticeOptions = [
  { value: 1440, label: "La veille" },
  { value: 60, label: "1 heure avant" },
  { value: 15, label: "15 min avant" },
  { value: 0, label: "À l’heure du rendez-vous" },
];
const noticeLabel = (minutes: number) =>
  noticeOptions.find((o) => o.value === minutes)?.label ??
  `${minutes} min avant`;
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

const modalOpen = ref(false);
const editingReminder = ref<Reminder | null>(null);
function openForm(reminder?: Reminder) {
  if (reminder && !reminder.canManage) return;
  saveError.value = "";
  editingReminder.value = reminder ?? null;
  modalOpen.value = true;
}
const viewingReminder = ref<Reminder | null>(null);
const detailOpen = computed({
  get: () => !!viewingReminder.value,
  set: (open) => {
    if (!open) viewingReminder.value = null;
  },
});
// Resolve details from refreshed data so revocation or edits do not leave stale content open.
watch(data, (value) => {
  if (viewingReminder.value)
    viewingReminder.value =
      value?.reminders.find((r) => r.id === viewingReminder.value?.id) ?? null;
});
const isSaving = ref(false);
const saveError = ref("");
const isActionPending = ref(false);
function errorMessage(error: unknown) {
  const response = error as {
    data?: { message?: string };
    statusMessage?: string;
  };
  return (
    response.data?.message ||
    response.statusMessage ||
    "Une erreur est survenue. Réessayez."
  );
}
async function saveReminder(value: ReminderInput) {
  if (isSaving.value) return;
  isSaving.value = true;
  saveError.value = "";
  const previous = editingReminder.value;
  try {
    const item = previous
      ? await $fetch<Reminder>(`/api/reminders/${previous.id}`, {
          method: "PUT",
          body: value,
        })
      : await $fetch<Reminder>("/api/reminders", {
          method: "POST",
          body: value,
        });
    clearTimeout(searchTimeout);
    search.value = "";
    const tab = isUpcoming(item) ? "upcoming" : "past";
    modalOpen.value = false;
    if (filter.value !== tab || page.value !== 1 || searchQuery.value) {
      await updateListQuery({ tab, page: undefined, search: undefined });
    } else await refresh();
    toast.success(previous ? "Rappel modifié." : "Rappel créé.");
  } catch (error) {
    saveError.value = errorMessage(error);
  } finally {
    isSaving.value = false;
  }
}
const action = ref<{ kind: "cancel" | "delete"; reminder: Reminder } | null>(
  null,
);
const confirmationOpen = computed({
  get: () => !!action.value,
  set: (open) => {
    if (!open && !isActionPending.value) action.value = null;
  },
});
async function confirmAction() {
  if (!action.value || isActionPending.value) return;
  const { kind, reminder } = action.value;
  isActionPending.value = true;
  try {
    if (kind === "delete") {
      await $fetch(`/api/reminders/${reminder.id}`, { method: "DELETE" });
    } else {
      await $fetch<Reminder>(`/api/reminders/${reminder.id}/cancel`, {
        method: "POST",
      });
    }
    action.value = null;
    await refresh();
    toast.success(
      kind === "delete"
        ? "Rappel supprimé."
        : "Rappel annulé et conservé dans l’historique.",
    );
  } catch (error) {
    toast.error(errorMessage(error));
  } finally {
    isActionPending.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <header
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div>
        <h1 class="text-xl font-bold tracking-tight">Mes rappels</h1>
        <p class="text-sm text-gray-500 mt-1">
          Planifiez vos rendez-vous et les soins de vos animaux.
        </p>
      </div>
      <Button
        class="self-start gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
        :disabled="!data || status === 'pending' || !!error"
        @click="openForm()"
        ><Plus class="w-4 h-4" />Nouveau rappel</Button
      >
    </header>

    <div
      v-if="status === 'pending' && !data"
      role="status"
      class="rounded-lg bg-white shadow-[0_2px_5px_rgb(0_0_0/0.09)] p-10 text-center text-gray-500"
    >
      Chargement des rappels…
    </div>
    <div
      v-else-if="error"
      role="alert"
      class="rounded-lg bg-white shadow-[0_2px_5px_rgb(0_0_0/0.09)] p-8 text-center space-y-3"
    >
      <p>Impossible de charger les rappels.</p>
      <Button
        variant="outline"
        class="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
        @click="refresh()"
        >Réessayer</Button
      >
    </div>
    <template v-else-if="data">
      <section
        aria-label="Statistiques des rappels"
        class="grid grid-cols-3 gap-2 sm:gap-4"
      >
        <div
          v-for="(stat, index) in stats"
          :key="stat.label"
          class="rounded-lg bg-white shadow-[0_2px_5px_rgb(0_0_0/0.09)] flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 sm:p-5"
        >
          <div
            class="grid h-10 w-10 shrink-0 place-items-center rounded-[7px]"
            :class="
              [
                'bg-[#eaf5f5] text-[#279595]',
                'bg-[#eef1f7] text-[#62718d]',
                'bg-[#f2f4f6] text-[#78808b]',
              ][index]
            "
          >
            <component :is="stat.icon" class="w-5 h-5" />
          </div>
          <div>
            <div class="text-2xl font-bold leading-tight">{{ stat.value }}</div>
            <p class="text-[10px] sm:text-xs text-gray-500 mt-1">
              {{ stat.label }}
            </p>
          </div>
        </div>
      </section>
      <section
        class="rounded-lg bg-white shadow-[0_2px_5px_rgb(0_0_0/0.09)]"
        aria-labelledby="reminder-list-title"
      >
        <div class="px-4 sm:px-5 pt-5">
          <h2 id="reminder-list-title" class="font-bold text-sm">
            Liste des rappels
          </h2>
          <p class="text-xs text-gray-500 mt-1">
            Retrouvez vos rappels passés et à venir.
          </p>
        </div>
        <div class="flex flex-col sm:flex-row justify-between gap-3 p-4 sm:p-5">
          <div
            class="flex rounded-lg bg-gray-100 p-1"
            role="group"
            aria-label="Filtrer les rappels"
          >
            <button
              v-for="tab in filters"
              :key="tab.value"
              type="button"
              class="flex-1 rounded-md px-4 py-2 text-xs whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
              :class="
                filter === tab.value ? 'bg-primary text-white' : 'text-gray-500'
              "
              :aria-pressed="filter === tab.value"
              @click="filter = tab.value"
            >
              {{ tab.label }}
            </button>
          </div>
          <label
            class="flex items-center gap-2 border border-gray-300 rounded-md px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary"
            ><Search class="w-4 h-4 text-gray-400" /><span class="sr-only"
              >Rechercher un rappel</span
            ><input
              v-model="search"
              maxlength="200"
              type="search"
              placeholder="Rechercher un rappel…"
              class="min-w-0 w-full sm:w-48 py-2 text-xs bg-transparent outline-none focus-visible:outline-none"
          /></label>
        </div>
        <div class="px-4 sm:px-5 pb-5" aria-live="polite">
          <template v-if="visibleReminders.length">
            <p class="text-xs text-gray-500 mb-3">
              {{
                filter === "upcoming"
                  ? "Prochains rendez-vous"
                  : filter === "past"
                    ? "Historique"
                    : "Tous les rappels"
              }}
              · {{ pagination.total }}
            </p>
            <article
              v-for="reminder in visibleReminders"
              :key="reminder.id"
              class="mb-2.5 grid grid-cols-[39px_minmax(0,1fr)_26px] gap-x-2.5 gap-y-2 rounded-[7px] border border-[#ebedf0] p-3 sm:flex sm:items-center sm:gap-3.5 sm:p-[15px]"
            >
              <PetAvatar
                :pet="petFor(reminder.petId)"
                :class="
                  petFor(reminder.petId)?.type === 'cat'
                    ? 'bg-purple-50'
                    : 'bg-orange-50'
                "
                :fallback="
                  petFor(reminder.petId)?.type === 'cat'
                    ? '🐱'
                    : petFor(reminder.petId)?.type === 'dog'
                      ? '🐶'
                      : '🐾'
                "
                class="row-span-2 h-[39px] w-[39px] rounded-[7px] text-2xl sm:h-[42px] sm:w-[42px]"
              />
              <div class="col-start-2 min-w-0 flex-1">
                <h3 class="font-bold text-sm">
                  <button
                    type="button"
                    class="text-left underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    @click="viewingReminder = reminder"
                  >
                    {{ reminder.title }}
                  </button>
                </h3>
                <p v-if="reminder.isShared" class="mt-1 text-xs text-primary">
                  Partagé<span v-if="!reminder.canManage">
                    par {{ reminder.creator.name }}</span
                  >
                  <span v-else>
                    avec
                    {{
                      reminder.recipients?.map((r) => r.name).join(", ")
                    }}</span
                  >
                </p>
                <div
                  class="flex flex-wrap gap-x-2 gap-y-1 text-xs text-gray-500 mt-1"
                >
                  <span>{{ petFor(reminder.petId)?.name }}</span
                  ><span aria-hidden="true">·</span
                  ><span>{{
                    reminder.channels
                      .map((c) => (c === "push" ? "push" : "e-mail"))
                      .join(" + ")
                  }}</span
                  ><span aria-hidden="true">·</span
                  ><span>{{
                    reminder.noticeMinutes.map(noticeLabel).join(" et ")
                  }}</span>
                </div>
              </div>
              <div
                class="col-start-2 row-start-2 min-w-0 text-left text-xs sm:min-w-[130px] sm:text-right"
              >
                <strong class="mr-1 inline sm:mr-0 sm:block">{{
                  formatDate(reminder.scheduledAt)
                }}</strong
                ><span class="text-gray-500"
                  >à {{ formatTime(reminder.scheduledAt) }}</span
                >
              </div>
              <span
                class="col-start-2 justify-self-start text-[11px] font-semibold rounded px-2 py-1"
                :class="
                  reminder.cancelled
                    ? 'bg-red-50 text-red-700'
                    : isUpcoming(reminder)
                      ? 'bg-teal-50 text-teal-700'
                      : 'bg-gray-100 text-gray-500'
                "
                >{{
                  reminder.cancelled
                    ? "Annulé"
                    : isUpcoming(reminder)
                      ? "À venir"
                      : "Passé"
                }}</span
              >
              <div
                v-if="reminder.canManage"
                class="col-start-3 row-start-1 self-start sm:self-auto"
              >
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <button
                      type="button"
                      class="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
                      :aria-label="`Actions pour ${reminder.title}`"
                    >
                      <MoreHorizontal class="w-5 h-5" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" class="w-48">
                    <DropdownMenuItem @select="openForm(reminder)">
                      <Pencil class="w-4 h-4" />Modifier
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      v-if="isUpcoming(reminder)"
                      class="text-red-600 focus:bg-red-50 focus:text-red-600"
                      @select="action = { kind: 'cancel', reminder }"
                    >
                      <Ban class="w-4 h-4" />Annuler le rappel
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      class="text-red-600 focus:bg-red-50 focus:text-red-600"
                      @select="action = { kind: 'delete', reminder }"
                    >
                      <Trash2 class="w-4 h-4" />Supprimer
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </article>
          </template>
          <div v-else class="text-center py-12 text-gray-500">
            <Bell class="w-8 h-8 mx-auto mb-3 text-primary" />
            <h3 class="font-semibold text-gray-900">
              {{ search.trim() ? "Aucun résultat" : "Aucun rappel à afficher" }}
            </h3>
            <p class="text-sm mt-1">
              {{
                search.trim()
                  ? "Essayez une autre recherche."
                  : "Ajoutez un rappel pour commencer."
              }}
            </p>
          </div>
        </div>
        <Pagination
          :page="pagination.page"
          :page-size="pagination.pageSize"
          :total="pagination.total"
          :loading="status === 'pending'"
          label="Pagination des rappels"
          class="border-t border-gray-100 p-4 sm:px-5"
          @update:page="goToPage"
          @update:page-size="changePageSize"
        />
      </section>
      <aside
        class="rounded-lg bg-white shadow-[0_2px_5px_rgb(0_0_0/0.09)] p-5 flex gap-3"
      >
        <Sparkles class="w-5 h-5 shrink-0 text-primary" />
        <div>
          <strong class="text-sm text-primary"
            >Vous gardez l’esprit tranquille.</strong
          >
          <p class="text-xs text-gray-500 mt-1">
            Choisissez vos alertes à l’avance : une notification push, un
            e-mail, ou les deux. Les rappels passés restent accessibles dans
            votre historique.
          </p>
        </div>
      </aside>
    </template>

    <ReminderDetailDialog
      v-model:open="detailOpen"
      :reminder="viewingReminder"
      :pet="petFor(viewingReminder?.petId ?? '')"
    />
    <ReminderFormDialog
      v-model:open="modalOpen"
      :pets="pets"
      :reminder="editingReminder"
      :saving="isSaving"
      :error="saveError"
      @save="saveReminder"
    />
    <Dialog v-model:open="confirmationOpen"
      ><DialogContent class="w-[calc(100%-2rem)] rounded-lg"
        ><DialogHeader
          ><DialogTitle>{{
            action?.kind === "delete"
              ? "Supprimer ce rappel ?"
              : "Annuler ce rappel ?"
          }}</DialogTitle
          ><DialogDescription>{{
            action?.kind === "delete"
              ? "Le rappel et ses alertes programmées seront supprimés définitivement."
              : "Le rappel restera visible dans votre historique."
          }}</DialogDescription></DialogHeader
        ><DialogFooter class="gap-2"
          ><Button
            variant="outline"
            class="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
            :disabled="isActionPending"
            @click="action = null"
            >Retour</Button
          ><Button
            variant="destructive"
            class="focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#279595] focus-visible:outline-offset-[3px]"
            :disabled="isActionPending"
            @click="confirmAction"
            >Confirmer</Button
          ></DialogFooter
        ></DialogContent
      ></Dialog
    >
  </div>
</template>
