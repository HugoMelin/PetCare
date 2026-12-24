<script setup lang="ts">
import { toast } from "vue-sonner";
const { data, error, refresh } = await useFetch("/api/account/communications");
const busy = ref(false);
async function update(event: Event) {
  const input = event.target as HTMLInputElement;
  const enabled = input.checked;
  busy.value = true;
  try {
    await $fetch("/api/account/communications", {
      method: "PUT",
      body: { wantsCommunicationEmails: enabled },
    });
    if (data.value) data.value.wantsCommunicationEmails = enabled;
    toast.success("Préférence enregistrée.");
  } catch {
    input.checked = data.value?.wantsCommunicationEmails ?? false;
    toast.error("Impossible de modifier la préférence.");
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="mb-4 rounded-lg border border-gray-200 p-4">
    <p v-if="error" role="alert">
      Impossible de charger votre préférence.
      <button class="underline" @click="refresh()">Réessayer</button>
    </p>
    <label v-else class="flex items-start gap-2">
      <input
        type="checkbox"
        class="mt-1"
        :checked="data?.wantsCommunicationEmails ?? false"
        :disabled="busy || !data"
        @change="update"
      />
      <span>
        Recevoir les nouveautés et communications PetCare par email
        <span class="mt-1 block text-xs text-gray-500">
          Vous pouvez vous désinscrire ici à tout moment. Ce choix ne modifie
          pas vos rappels de médicaments.
        </span>
      </span>
    </label>
  </div>
</template>
