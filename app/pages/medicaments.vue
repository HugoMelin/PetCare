<script setup>
import { DEFAULT_MEDICATION_REMINDER_DAYS } from "~~/shared/constants/medication";
import Card from "~/components/ui/card/Card.vue";
import Button from "~/components/ui/button/Button.vue";
import { Badge } from "~/components/ui/badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";

import useMedications from "~/composables/useMedications";

const { updateMedication, isLate, isToday } = useMedications();
const { selectedPet } = storeToRefs(usePetStore());
const { data: reminderCustomizationFeature } = await isFeatureEnabled(
  "medication-reminder-customization",
);

const markAsDone = async (medication) => {
  console.log("Marqué comme fait aujourd'hui !");

  const payload = {
    petId: selectedPet.value.id,
    entryId: medication.id,
    medication: medication.medication,
    frequencyDays: medication.frequencyDays,
  };

  try {
    const res = await updateMedication(payload);

    const index = medications.value.findIndex((med) => med.id === res.id);
    if (index !== -1) {
      medications.value[index] = res;
    }
  } catch (error) {
    console.error("Erreur lors de la mise à jour du médicament :", error);
    throw error;
  }
};

// --------------------------------
const medicationStore = useMedicationStore();
const { medications } = storeToRefs(medicationStore);

const isAddingNew = ref(false);
const expandedMedication = ref(null);
const editingId = ref(null);
const editForm = ref(null);
const editError = ref("");
const isSaving = ref(false);
const pendingAlertIndex = ref(null);
const alertRemovalOpen = computed({
  get: () => pendingAlertIndex.value !== null,
  set: (open) => {
    if (!open) pendingAlertIndex.value = null;
  },
});

const confirmAlertRemoval = () => {
  if (pendingAlertIndex.value !== null && editForm.value && !isSaving.value) {
    editForm.value.reminderDaysBefore.splice(pendingAlertIndex.value, 1);
  }
  pendingAlertIndex.value = null;
};

const startEditing = (medication) => {
  editForm.value = {
    ...medication,
    reminderDaysBefore: [
      ...(medication.reminderDaysBefore ?? DEFAULT_MEDICATION_REMINDER_DAYS),
    ],
  };
  editError.value = "";
  editingId.value = medication.id;
};

watch(
  () => selectedPet.value?.id,
  () => {
    editingId.value = null;
    editForm.value = null;
    pendingAlertIndex.value = null;
    editError.value = "";
  },
);

const toggleExpanded = (medicationId) => {
  if (expandedMedication.value === medicationId) {
    expandedMedication.value = null;
  } else {
    expandedMedication.value = medicationId;
  }
};

const newForm = ref({
  medication: "",
  lastDoseDate: new Date().toISOString().slice(0, 10),
  frequencyDays: 90,
});

const handleDelete = async (medicationId) => {
  if (confirm("Êtes-vous sûr de vouloir supprimer ce médicament ?")) {
    await medicationStore.deleteMedication(medicationId);
    if (expandedMedication.value === medicationId) {
      expandedMedication.value = null;
    }
  }
};

const handleUpdate = async (medication) => {
  isSaving.value = true;
  editError.value = "";
  try {
    await medicationStore.updateMedication({
      petId: selectedPet.value.id,
      entryId: medication.id,
      medication: medication.medication.trim(),
      lastDoseDate: medication.lastDoseDate,
      frequencyDays: medication.frequencyDays,
      ...(reminderCustomizationFeature.value?.enabled && {
        reminderDaysBefore: medication.reminderDaysBefore,
      }),
    });
    editingId.value = null;
    console.log("Médicament mis à jour avec succès : ", medication);
  } catch (error) {
    editError.value =
      "Impossible d’enregistrer le médicament. Vérifiez vos données et réessayez.";
    console.error("Erreur lors de la mise à jour du médicament :", error);
  } finally {
    isSaving.value = false;
  }
};

const handleNewMedication = async () => {
  try {
    const payload = {
      petId: selectedPet.value.id,
      medication: newForm.value.medication.trim(),
      lastDoseDate: newForm.value.lastDoseDate,
      frequencyDays: newForm.value.frequencyDays,
    };
    const res = await updateMedication(payload);
    console.log("Nouveau médicament ajouté avec succès : ", res);
    // Reset form
    newForm.value.medication = "";
    newForm.value.lastDoseDate = new Date().toISOString().slice(0, 10);
    newForm.value.frequencyDays = 90;
    isAddingNew.value = false;

    medications.value.push(res);
  } catch (error) {
    console.error("Erreur lors de l'ajout du médicament :", error);
  }
};
</script>

<template>
  <div class="space-y-6">
    <Dialog v-model:open="alertRemovalOpen">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Supprimer cette alerte ?</DialogTitle>
          <DialogDescription>
            Cette alerte sera retirée de votre liste. Enregistrez ensuite le
            médicament pour appliquer la modification.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose as-child>
            <Button type="button" variant="outline">Annuler</Button>
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            @click="confirmAlertRemoval"
          >
            Supprimer l’alerte
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <div class="flex items-center justify-between mb-4">
      <h2 class="text-2xl font-bold">Médicaments</h2>

      <Button size="lg" @click="isAddingNew = true">
        <IconPlus class="w-4 h-4" />
        <span class="hidden sm:inline ml-2">Ajouter un médicament</span>
      </Button>
    </div>

    <Card v-if="isAddingNew">
      <template #title>Nouveau médicament</template>
      <template #content>
        <form class="space-y-4" @submit.prevent="handleNewMedication">
          <div>
            <label class="block text-gray-700 mb-2 text-sm">
              Nom du médicament <span class="text-red-600">*</span>
            </label>
            <input
              v-model="newForm.medication"
              type="text"
              class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
              placeholder="Nom du médicament"
            />
          </div>
          <div class="grid sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-gray-700 mb-2 text-sm">
                Dernière prise <span class="text-red-600">*</span>
              </label>
              <input
                v-model="newForm.lastDoseDate"
                type="date"
                class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
              />
            </div>
            <div>
              <label class="block text-gray-700 mb-2 text-sm">
                Fréquence <span class="text-red-600">*</span>
              </label>
              <select
                v-model="newForm.frequencyDays"
                class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
              >
                <option value="7">7 jours</option>
                <option value="14">14 jours</option>
                <option value="30">30 jours</option>
                <option value="60">60 jours</option>
                <option value="90">90 jours</option>
                <option value="180">180 jours</option>
                <option value="365">365 jours</option>
              </select>
            </div>
          </div>
          <div class="flex gap-2 pt-2">
            <Button
              type="submit"
              size="lg"
              class="flex items-center gap-2 w-2/4 lg:w-auto"
            >
              <IconSave class="w-4 h-4" />
              Ajouter
            </Button>
            <Button
              variant="outline"
              size="lg"
              class="flex items-center gap-2 w-2/4 lg:w-auto"
              @click="isAddingNew = false"
            >
              <IconX class="w-4 h-4" />
              Annuler
            </Button>
          </div>
        </form>
      </template>
    </Card>

    <div class="space-y-4">
      <Card v-for="medication in medications" :key="medication.id">
        <template #content>
          <button
            class="w-full flex items-center justify-between gap-4 text-left"
            @click="toggleExpanded(medication.id)"
          >
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-3 mb-2">
                <h3 class="truncate">{{ medication.medication }}</h3>
                <span
                  :class="[
                    'text-sm font-semibold p-1 px-3 rounded-xl',
                    isLate(medication?.nextDoseDate)
                      ? 'text-red-600 bg-red-100'
                      : 'text-green-600 bg-green-100',
                  ]"
                >
                  {{
                    isLate(medication?.nextDoseDate)
                      ? "En retard"
                      : isToday(medication?.nextDoseDate)
                        ? "Aujourd’hui"
                        : "À jour"
                  }}
                </span>
              </div>
              <p class="text-sm text-gray-600">
                Prochaine dose :
                {{
                  new Date(medication?.nextDoseDate).toLocaleDateString("fr-FR")
                }}
              </p>
            </div>
            <IconChevronUp
              class="w-5 h-5 text-gray-500 transition-transform"
              :class="{ 'rotate-180': expandedMedication !== medication.id }"
            />
          </button>

          <div
            v-if="expandedMedication === medication.id"
            class="mt-6 pt-6 border-t border-gray-200"
          >
            <form
              v-if="editingId === medication.id"
              class="space-y-4"
              @submit.prevent="handleUpdate(editForm)"
            >
              <div>
                <label class="block text-gray-700 mb-2 text-sm">
                  Nom du médicament <span class="text-red-600">*</span>
                </label>
                <input
                  v-model="editForm.medication"
                  type="text"
                  class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
                  placeholder="Milbemax"
                />
              </div>

              <div class="grid sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-gray-700 mb-2 text-sm">
                    Dernière prise <span class="text-red-600">*</span>
                  </label>
                  <input
                    :value="
                      editForm?.lastDoseDate
                        ? new Date(editForm.lastDoseDate)
                            .toISOString()
                            .slice(0, 10)
                        : ''
                    "
                    type="date"
                    class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
                    @input="editForm.lastDoseDate = $event.target.value"
                  />
                </div>
                <div>
                  <label class="block text-gray-700 mb-2 text-sm">
                    Fréquence <span class="text-red-600">*</span>
                  </label>
                  <select
                    v-model="editForm.frequencyDays"
                    class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4CA8E0] focus:border-transparent outline-none transition-shadow"
                  >
                    <option value="7">7 jours</option>
                    <option value="14">14 jours</option>
                    <option value="30">30 jours</option>
                    <option value="60">60 jours</option>
                    <option value="90">90 jours</option>
                    <option value="180">180 jours</option>
                    <option value="365">365 jours</option>
                  </select>
                </div>
              </div>

              <fieldset
                v-if="reminderCustomizationFeature?.enabled"
                class="space-y-3"
              >
                <legend class="font-semibold">
                  Mes alertes avant la prise
                </legend>
                <p class="text-sm text-gray-600">
                  Ces alertes sont personnelles. Seuls les délais de cette liste
                  sont utilisés. Les rappels quotidiens de retard restent
                  actifs, même si la liste est vide.
                </p>
                <div
                  v-for="(_, index) in editForm.reminderDaysBefore"
                  :key="index"
                  class="flex flex-wrap items-center gap-2"
                >
                  <label :for="`reminder-${medication.id}-${index}`"
                    >Me prévenir</label
                  >
                  <input
                    :id="`reminder-${medication.id}-${index}`"
                    v-model.number="editForm.reminderDaysBefore[index]"
                    type="number"
                    min="0"
                    step="1"
                    required
                    class="w-24 px-3 py-2 border border-gray-300 rounded-lg"
                  />
                  <span>jours avant</span>
                  <Button
                    type="button"
                    variant="outline"
                    :disabled="isSaving"
                    :aria-label="`Supprimer l’alerte ${index + 1}`"
                    @click="pendingAlertIndex = index"
                  >
                    <IconTrash2 class="w-4 h-4" />
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  :disabled="isSaving"
                  @click="editForm.reminderDaysBefore.push(1)"
                >
                  Ajouter une alerte
                </Button>
                <p class="text-sm text-gray-600">
                  0 jour correspond au jour de la prise.
                </p>
              </fieldset>
              <p v-if="editError" role="alert" class="text-sm text-red-600">
                {{ editError }}
              </p>

              <div class="flex gap-2 pt-2">
                <Button
                  :disabled="isSaving"
                  type="submit"
                  size="lg"
                  class="flex items-center gap-2 w-2/4 lg:w-auto"
                >
                  <IconSave class="w-4 h-4" />
                  Enregistrer
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  class="flex items-center gap-2 w-2/4 lg:w-auto"
                  :disabled="isSaving"
                  @click="editingId = null"
                >
                  <IconX class="w-4 h-4" />
                  Annuler
                </Button>
              </div>
            </form>

            <div v-else class="text-center">
              <div class="space-y-4">
                <div class="space-y-3 text-gray-700">
                  <div
                    class="flex justify-between items-center py-2 border-b border-gray-100"
                  >
                    <span class="text-gray-600">Dernière prise :</span>
                    <span>{{
                      new Date(medication.lastDoseDate).toLocaleDateString(
                        "fr-FR",
                      )
                    }}</span>
                  </div>
                  <div
                    class="flex justify-between items-center py-2 border-b border-gray-100"
                  >
                    <span class="text-gray-600">Prochaine dose :</span>
                    <span>{{
                      new Date(medication.nextDoseDate).toLocaleDateString(
                        "fr-FR",
                      )
                    }}</span>
                  </div>
                  <div
                    class="flex justify-between items-center py-2 border-b border-gray-100"
                  >
                    <span class="text-gray-600">Fréquence :</span>
                    <span>{{ medication.frequencyDays }} jours</span>
                  </div>
                  <div
                    v-if="reminderCustomizationFeature?.enabled"
                    class="flex justify-between items-start gap-4 py-2 border-b border-gray-100"
                  >
                    <span class="text-gray-600">Mes alertes :</span>
                    <div class="flex flex-wrap justify-end gap-2">
                      <Badge
                        v-for="day in medication.reminderDaysBefore ??
                        DEFAULT_MEDICATION_REMINDER_DAYS"
                        :key="day"
                      >
                        {{ day === 0 ? "Jour J" : `J−${day}` }}
                      </Badge>
                      <span
                        v-if="medication.reminderDaysBefore?.length === 0"
                        class="text-sm text-gray-500"
                      >
                        Aucune alerte avant la prise
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div class="flex gap-2 pt-2 justify-between sm:justify-start">
                <Button
                  class="flex items-center gap-2 w-full sm:w-auto"
                  @click="markAsDone(medication)"
                >
                  Fait aujourd'hui
                </Button>
                <Button
                  variant="outline"
                  class="flex items-center gap-2 w-full sm:w-auto"
                  @click="startEditing(medication)"
                >
                  <IconPencil class="w-4 h-4" />
                  Modifier
                </Button>
                <Button
                  variant="destructive"
                  class="flex items-center gap-2 w-auto"
                  @click="handleDelete(medication.id)"
                >
                  <IconTrash2 class="w-4 h-4" />
                  <span class="hidden sm:inline">Supprimer</span>
                </Button>
              </div>
            </div>
          </div>
        </template>
      </Card>

      <Card v-if="medications.length === 0 && !isAddingNew">
        <template #content>
          <p class="text-gray-600">
            Aucun médicament enregistré pour le moment.
          </p>
          <Button
            size="lg"
            class="mt-4 flex items-center gap-2 w-full sm:w-auto"
            @click="isAddingNew = true"
          >
            <IconPlus class="w-4 h-4" />
            <span>Ajouter un médicament</span>
          </Button>
        </template>
      </Card>
    </div>
  </div>
</template>
