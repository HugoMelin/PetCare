<script setup>
import Button from "~/components/ui/button/Button.vue";
import Card from "~/components/ui/card/Card.vue";
const { pets, selectedPet } = storeToRefs(usePetStore());

const form = ref({
  name: "",
  breed: "",
  birthdate: new Date().toISOString().substr(0, 10),
});

const photo = ref({ action: "keep", file: null });
const saving = ref(false);
const photoLoading = ref(false);
const error = ref("");
const handleSubmit = async () => {
  if (saving.value || photoLoading.value) return;
  saving.value = true;
  error.value = "";
  try {
    const res = await addPet(form.value, photo.value);
    if (!res.data) {
      error.value = res.message;
      return;
    }
    selectedPet.value = res.data;
    pets.value.push(res.data);
    await navigateTo("/");
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <div>
    <h2 class="text-2xl font-bold mb-4">Ajouter un animal</h2>

    <Card>
      <template #title> Formulaire d'ajout d'un animal </template>
      <template #content>
        <form class="space-y-4" @submit.prevent="handleSubmit">
          <PetPhotoField
            v-model="photo"
            :disabled="saving"
            @validating="photoLoading = $event"
          />
          <p v-if="error" role="alert" class="text-sm text-red-600">
            {{ error }}
          </p>
          <div>
            <label for="name" class="block text-sm font-medium text-gray-700"
              >Nom</label
            >
            <input
              id="name"
              v-model="form.name"
              type="text"
              required
              class="mt-1 w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
            />
          </div>

          <div>
            <label for="breed" class="block text-sm font-medium text-gray-700"
              >Race</label
            >
            <input
              id="breed"
              v-model="form.breed"
              type="text"
              class="mt-1 w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
            />
          </div>

          <div>
            <label
              for="birthdate"
              class="block text-sm font-medium text-gray-700"
              >Date de naissance</label
            >
            <input
              id="birthdate"
              v-model="form.birthdate"
              type="date"
              class="mt-1 w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
            />
          </div>

          <Button
            class="w-full sm:w-auto"
            variant="default"
            size="lg"
            type="submit"
            :disabled="saving || photoLoading"
          >
            Ajouter l'animal
          </Button>
        </form>
      </template>
    </Card>
  </div>
</template>
