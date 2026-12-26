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
import ReminderFormDialog from "~/components/rappels/ReminderFormDialog.vue";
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
  RemindersResponse,
} from "~~/shared/types/reminder";

useHead({ title: "Mes rappels — PetCare" });
const { data, status, error, refresh } =
  await useFetch<RemindersResponse>("/api/reminders");
const reminders = ref<Reminder[]>([]);
watch(
  data,
  (value) => {
    if (value) reminders.value = structuredClone(toRaw(value.reminders));
  },
  { immediate: true },
);
const pets = computed(() => data.value?.pets ?? []);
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
  }, 60000);
});
onUnmounted(() => clearInterval(timer));
const route = useRoute();
const router = useRouter();
const filter = computed({
  get: () =>
    route.query.tab === "past" || route.query.tab === "all"
      ? route.query.tab
      : "upcoming",
  set: (tab: string) => {
    if (tab === filter.value) return;
    void router.push({
      query: { ...route.query, tab },
      hash: route.hash,
    });
  },
});
const search = ref("");
const filters = [
  { value: "upcoming", label: "À venir" },
  { value: "past", label: "Passés" },
  { value: "all", label: "Tous" },
];
const isUpcoming = (r: Reminder) =>
  !r.cancelled && Date.parse(r.scheduledAt) >= referenceTime.value;
const upcoming = computed(() => reminders.value.filter(isUpcoming));
const stats = computed(() => [
  { label: "À venir", value: upcoming.value.length, icon: CalendarDays },
  {
    label: "Dans les 7 jours",
    value: upcoming.value.filter(
      (r) => Date.parse(r.scheduledAt) <= referenceTime.value + 7 * 86400000,
    ).length,
    icon: Clock,
  },
  {
    label: "Passés",
    value: reminders.value.length - upcoming.value.length,
    icon: Check,
  },
]);
const petFor = (id: string) => pets.value.find((p) => p.id === id);
const normalized = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr-FR");
const visibleReminders = computed(() =>
  reminders.value
    .filter((r) => {
      const matchesFilter =
        filter.value === "all" ||
        (filter.value === "upcoming" ? isUpcoming(r) : !isUpcoming(r));
      return (
        matchesFilter &&
        normalized(
          `${r.title} ${petFor(r.petId)?.name ?? ""} ${r.notes}`,
        ).includes(normalized(search.value.trim()))
      );
    })
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)) *
        (filter.value === "past" ? -1 : 1),
    ),
);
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
  saveError.value = "";
  editingReminder.value = reminder ?? null;
  modalOpen.value = true;
}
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
    if (previous)
      reminders.value = reminders.value.map((r) =>
        r.id === previous.id ? item : r,
      );
    else reminders.value.push(item);
    referenceTime.value = Date.now();
    filter.value = isUpcoming(item) ? "upcoming" : "past";
    search.value = "";
    modalOpen.value = false;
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
      reminders.value = reminders.value.filter((r) => r.id !== reminder.id);
    } else {
      const updated = await $fetch<Reminder>(
        `/api/reminders/${reminder.id}/cancel`,
        { method: "POST" },
      );
      reminders.value = reminders.value.map((r) =>
        r.id === reminder.id ? updated : r,
      );
    }
    action.value = null;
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
      v-if="status === 'pending'"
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
              · {{ visibleReminders.length }}
            </p>
            <article
              v-for="reminder in visibleReminders"
              :key="reminder.id"
              class="mb-2.5 grid grid-cols-[39px_minmax(0,1fr)_26px] gap-x-2.5 gap-y-2 rounded-[7px] border border-[#ebedf0] p-3 sm:flex sm:items-center sm:gap-3.5 sm:p-[15px]"
            >
              <div
                class="row-span-2 grid h-[39px] w-[39px] shrink-0 place-items-center rounded-[7px] text-2xl sm:h-[42px] sm:w-[42px]"
                :class="
                  petFor(reminder.petId)?.type === 'cat'
                    ? 'bg-purple-50'
                    : 'bg-orange-50'
                "
                aria-hidden="true"
              >
                {{
                  petFor(reminder.petId)?.type === "cat"
                    ? "🐱"
                    : petFor(reminder.petId)?.type === "dog"
                      ? "🐶"
                      : "🐾"
                }}
              </div>
              <div class="col-start-2 min-w-0 flex-1">
                <h3 class="font-bold text-sm">{{ reminder.title }}</h3>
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
              <div class="col-start-3 row-start-1 self-start sm:self-auto">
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
