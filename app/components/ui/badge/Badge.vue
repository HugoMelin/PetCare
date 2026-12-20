<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { cn } from "~/lib/utils";

const props = defineProps<{
  class?: HTMLAttributes["class"];
}>();
</script>

<template>
  <span
    :class="
      cn(
        'inline-flex items-center rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-800',
        props.class,
      )
    "
  >
    <slot />
  </span>
</template>
