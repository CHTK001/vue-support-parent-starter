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
    <el-option
      v-for="option in options"
      :key="option.userId"
      :label="option.nickname || option.username"
      :value="option.userId"
    />
  </el-select>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { fetchUserOptions, type UserOption } from "../api/paymentApi";

withDefaults(defineProps<{
  modelValue?: number | string | null;
  width?: string;
  placeholder?: string;
}>(), { width: "220px", placeholder: "搜索用户姓名或账号" });

const emit = defineEmits<{ "update:modelValue": [value: number | null] }>();
const options = ref<UserOption[]>([]);

async function search(keyword: string): Promise<void> {
  try {
    options.value = await fetchUserOptions({ keyword: String(keyword ?? "").trim(), limit: 50 });
  } catch {
    options.value = [];
  }
}
void search("");
</script>
