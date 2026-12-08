<template>
  <el-select
    :model-value="modelValue ?? null"
    filterable
    clearable
    remote
    :remote-method="search"
    :placeholder="placeholder"
    :style="{ width }"
    v-bind="$attrs"
    @change="(v: unknown) => emit('update:modelValue', v == null ? null : Number(v))"
  >
    <el-option label="全部商户" value="" />
    <el-option
      v-for="option in options"
      :key="option.value"
      :label="option.label"
      :value="option.value"
    />
  </el-select>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { loadMerchantSelectOptions } from "./payOptions";

withDefaults(defineProps<{
  modelValue?: number | string | null;
  width?: string;
  placeholder?: string;
}>(), { width: "220px", placeholder: "搜索商户名称或编号" });

const emit = defineEmits<{ "update:modelValue": [value: number | null] }>();
const options = ref<Array<{ label: string; value: string }>>([]);

async function search(keyword: string): Promise<void> {
  const all = await loadMerchantSelectOptions();
  const key = String(keyword ?? "").trim().toLowerCase();
  options.value = key ? all.filter((item) => item.label.toLowerCase().includes(key)) : all.slice(0, 100);
}
void search("");
</script>
