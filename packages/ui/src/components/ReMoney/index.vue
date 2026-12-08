<template>
  <span class="re-money" v-bind="$attrs">
    <slot name="icon" :icon-name="iconName"><ReIcon v-if="iconName" :name="iconName" class="re-money__icon" /></slot>
    <slot name="prefix">{{ prefix }}</slot>
    <slot>{{ formatted }}</slot>
    <slot name="suffix">{{ suffix }}</slot>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";

defineOptions({ name: "ReMoney", inheritAttrs: true });
const props = withDefaults(defineProps<{
  value?: string | number | null;
  prefix?: string;
  suffix?: string;
  precision?: number;
  formatter?: (value: string | number | null) => string;
  iconName?: string;
  name?: string;
}>(), { value: null, prefix: "", suffix: "", precision: 2, formatter: undefined, iconName: "Money", name: undefined });

const formatted = computed(() => {
  if (props.formatter) return props.formatter(props.value);
  if (props.value === null || props.value === undefined || props.value === "") return "-";
  const n = Number(props.value);
  return Number.isFinite(n) ? n.toFixed(props.precision) : String(props.value);
});
</script>

<style scoped>
.re-money { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.re-money__icon { font-size: 1em; }
</style>
