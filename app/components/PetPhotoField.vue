<script setup>
import Input from "~/components/ui/input/Input.vue";
import Button from "~/components/ui/button/Button.vue";

const props = defineProps({
  modelValue: { type: Object, required: true },
  pet: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(["update:modelValue", "validating"]);
const id = useId();
const inputKey = ref(0);
const preview = ref("");
const error = ref("");
let selection = 0;
const revoke = () => {
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = "";
};
onBeforeUnmount(() => {
  emit("validating", false);
  selection++;
  revoke();
});
watch(
  () => props.modelValue.file,
  (file) => {
    if (!file) revoke();
  },
);

async function selectPhoto(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const current = ++selection;
  emit("validating", false);
  error.value = "";
  if (file.size > 10 * 1024 * 1024 || !file.size) {
    error.value = "La photo doit peser au maximum 10 Mo et ne pas être vide.";
  } else if (
    !/\.(jpe?g|png|webp)$/i.test(file.name) ||
    (file.type &&
      !["image/jpeg", "image/png", "image/webp"].includes(file.type))
  ) {
    error.value =
      "Choisissez un JPEG, PNG ou WebP. Convertissez les photos HEIC/HEIF en JPEG.";
  }
  if (error.value) {
    inputKey.value++;
    return;
  }
  emit("validating", true);
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (current !== selection) {
      URL.revokeObjectURL(url);
      return;
    }
    revoke();
    preview.value = url;
    emit("update:modelValue", { action: "replace", file });
  } catch {
    URL.revokeObjectURL(url);
    if (current === selection) error.value = "Impossible de lire cette image.";
  }
  if (current === selection) emit("validating", false);
  inputKey.value++;
}
function remove() {
  selection++;
  emit("validating", false);
  revoke();
  error.value = "";
  inputKey.value++;
  emit("update:modelValue", { action: "remove", file: null });
}
const displayedPet = computed(() => ({
  ...props.pet,
  photoUrl:
    preview.value ||
    (props.modelValue.action === "remove" ? null : props.pet?.photoUrl),
}));
</script>

<template>
  <div class="space-y-2">
    <label :for="id" class="block text-sm font-medium"
      >Photo de l’animal (facultative)</label
    >
    <div class="flex items-center gap-4">
      <div
        class="group relative h-32 w-32 shrink-0 rounded-full focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 sm:h-40 sm:w-40"
        :class="disabled ? 'opacity-50' : ''"
      >
        <PetAvatar
          :pet="displayedPet"
          class="h-full w-full rounded-full bg-primary/10 text-5xl"
        />
        <span
          class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-full bg-black/45 px-3 text-center text-sm font-medium text-white transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          :class="
            displayedPet.photoUrl ? '[@media(hover:hover)]:opacity-0' : ''
          "
          aria-hidden="true"
        >
          <IconCamera class="h-7 w-7" />
          {{
            displayedPet.photoUrl ? "Modifier votre photo" : "Ajouter une photo"
          }}
        </span>
        <Input
          :id="id"
          :key="inputKey"
          type="file"
          class="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          :disabled="disabled"
          :aria-label="
            displayedPet.photoUrl ? 'Modifier votre photo' : 'Ajouter une photo'
          "
          :aria-describedby="`${id}-help ${id}-error`"
          :aria-invalid="Boolean(error)"
          @change="selectPhoto"
        />
        <label
          :for="id"
          class="absolute -bottom-1 -right-1 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-primary shadow-sm sm:hidden"
          :class="disabled ? 'cursor-not-allowed' : 'cursor-pointer'"
          title="Modifier votre photo"
        >
          <IconPencil class="h-5 w-5" aria-hidden="true" />
          <span class="sr-only">Modifier votre photo</span>
        </label>
      </div>
      <Button
        v-if="displayedPet.photoUrl"
        type="button"
        variant="outline"
        class="min-w-0 text-red-600 hover:text-red-700"
        :disabled="disabled"
        @click="remove"
      >
        Supprimer l’image
      </Button>
    </div>
    <p :id="`${id}-help`" class="text-xs text-gray-500">
      JPEG, PNG ou WebP · 10 Mo maximum. Sélectionnez une nouvelle image pour
      remplacer la photo. Aperçu recadré au centre.
    </p>
    <p :id="`${id}-error`" role="alert" class="text-sm text-red-600">
      {{ error }}
    </p>
  </div>
</template>
