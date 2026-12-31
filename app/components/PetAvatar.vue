<script setup>
const props = defineProps({
  pet: { type: Object, default: null },
  fallback: { type: String, default: "" },
});
const failed = ref(false);
watch(
  () => props.pet?.photoUrl,
  () => {
    failed.value = false;
  },
);
const emoji = computed(
  () =>
    props.fallback ||
    ["🐕", "🦮", "🐺", "🐶", "🐩", "🦴", "🐕‍🦺"][Number(props.pet?.id || 0) % 7],
);
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full"
    aria-hidden="true"
  >
    <img
      v-if="pet?.photoUrl && !failed"
      :src="pet.photoUrl"
      alt=""
      class="h-full w-full object-cover"
      @error="failed = true"
    />
    <span v-else>{{ emoji }}</span>
  </span>
</template>
