<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElButton, ElOption, ElSelect } from "element-plus";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import type { DatalakePipeline } from "../types/datalake";

const props = withDefaults(defineProps<{ modelValue?: string; apiBase?: string }>(), { modelValue: "", apiBase: "" });
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const rows = ref<DatalakePipeline[]>([]);
const loading = ref(false);
const error = ref("");
async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try { rows.value = await createDatalakeApi(props.apiBase).listPipelines(); error.value = ""; }
  catch (reason) { error.value = reason instanceof DatalakeError && reason.status === 404 ? "当前后端未启用数据中台" : reason instanceof Error ? reason.message : String(reason); }
  finally { loading.value = false; }
}
onMounted(load);
</script>
<template>
  <div class="pipeline-select">
    <ElSelect :model-value="modelValue" :loading="loading" filterable placeholder="选择已保存的投递配置" @update:model-value="(value: string) => emit('update:modelValue', value)">
      <ElOption v-for="row in rows" :key="row.id" :label="row.id" :value="row.id" />
    </ElSelect>
    <ElButton text :loading="loading" @click="load">刷新</ElButton>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!loading && !rows.length">尚无投递配置，请在采集器「资源与设置 → 投递与订阅」中创建。</p>
  </div>
</template>
<style scoped>
.pipeline-select { display: flex; flex-wrap: wrap; gap: var(--dl-space-2, var(--space-2)); min-width: 0; }
.pipeline-select .el-select { flex: 1; min-width: 140px; }
.pipeline-select p { flex-basis: 100%; margin: 0; color: var(--text-secondary); font-size: var(--font-size-small); }
</style>
