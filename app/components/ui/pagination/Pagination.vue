<script setup lang="ts">
import { computed, useId } from "vue";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

const props = withDefaults(
  defineProps<{
    total: number;
    page?: number;
    pageSize?: number;
    pageSizeOptions?: number[];
    loading?: boolean;
    label?: string;
  }>(),
  {
    page: 1,
    pageSize: 20,
    pageSizeOptions: () => [10, 20, 50, 100],
    loading: false,
    label: "Pagination",
  },
);
const emit = defineEmits<{
  "update:page": [page: number];
  "update:pageSize": [pageSize: number];
}>();
const pageSizeId = `pagination-page-size-${useId()}`;
const totalPages = computed(() =>
  Math.max(1, Math.ceil(props.total / props.pageSize)),
);
const currentPage = computed(() =>
  Math.min(Math.max(1, props.page), totalPages.value),
);
const firstItem = computed(() =>
  props.total ? (currentPage.value - 1) * props.pageSize + 1 : 0,
);
const lastItem = computed(() =>
  Math.min(currentPage.value * props.pageSize, props.total),
);
const sizes = computed(() =>
  [...new Set([...props.pageSizeOptions, props.pageSize])]
    .filter((size) => Number.isSafeInteger(size) && size > 0)
    .sort((a, b) => a - b),
);
const selectedSize = computed({
  get: () => String(props.pageSize),
  set: (value: string) => {
    const size = Number(value);
    if (
      !props.loading &&
      sizes.value.includes(size) &&
      size !== props.pageSize
    ) {
      emit("update:pageSize", size);
    }
  },
});
function changePage(page: number) {
  if (
    !props.loading &&
    page >= 1 &&
    page <= totalPages.value &&
    page !== currentPage.value
  ) {
    emit("update:page", page);
  }
}
</script>

<template>
  <nav
    class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    :aria-label="label"
    :aria-busy="loading"
  >
    <div class="flex flex-wrap items-center gap-3">
      <label :for="pageSizeId" class="text-xs text-gray-500">Par page</label>
      <Select v-model="selectedSize" :disabled="loading">
        <SelectTrigger :id="pageSizeId" class="w-20"
          ><SelectValue
        /></SelectTrigger>
        <SelectContent>
          <SelectItem v-for="size in sizes" :key="size" :value="String(size)">{{
            size
          }}</SelectItem>
        </SelectContent>
      </Select>
      <p v-if="total != 0" class="text-xs text-gray-500" role="status">
        {{ firstItem }}–{{ lastItem }} sur {{ total }}
      </p>
    </div>
    <div class="flex items-center justify-between gap-3 sm:justify-end">
      <Button
        variant="outline"
        :disabled="loading || currentPage <= 1"
        @click="changePage(currentPage - 1)"
        >Précédent</Button
      >
      <span class="text-xs text-gray-500 whitespace-nowrap"
        >Page {{ currentPage }} sur {{ totalPages }}</span
      >
      <Button
        variant="outline"
        :disabled="loading || currentPage >= totalPages"
        @click="changePage(currentPage + 1)"
        >Suivant</Button
      >
    </div>
  </nav>
</template>
