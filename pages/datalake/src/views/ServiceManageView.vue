<script setup lang="ts">
import { onActivated, onMounted, ref } from "vue";
import { ElButton, ElEmpty, ElTag } from "element-plus";
import { Delete, Plus, Refresh, VideoPause, VideoPlay } from "@element-plus/icons-vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import { useRouter } from "vue-router";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import type { DlService } from "../types/datalake";

defineOptions({ name: "DatalakeServiceManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();

const services = ref<DlService[]>([]);
const loading = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mutating = ref("");

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** 采集器数量摘要（模板里不做推断性过滤，避免 DefaultRow 退化为 any） */
function collectorSummary(service: DlService): string {
  const activeCount = service.collectors.filter((item) => item.kind === "active").length;
  return `${service.collectors.length} 个（${activeCount} 主动 / ${service.collectors.length - activeCount} 被动）`;
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    services.value = await api.listServices();
    notEnabled.value = false;
    loadError.value = "";
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function toggle(service: DlService): Promise<void> {
  if (mutating.value) return;
  mutating.value = service.id;
  try {
    if (service.runtime?.running) await api.stopService(service.id);
    else await api.startService(service.id);
    msgSuccess(service.runtime?.running ? `已停止「${service.name || service.id}」` : `已启动「${service.name || service.id}」`);
    await load();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    mutating.value = "";
  }
}

async function remove(service: DlService): Promise<void> {
  try {
    await message.confirm(`删除服务「${service.name || service.id}」？运行中的采集器会先停止。`, "删除服务", "删除");
  } catch {
    return;
  }
  mutating.value = service.id;
  try {
    await api.deleteService(service.id);
    msgSuccess("服务已删除");
    await load();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    mutating.value = "";
  }
}

function openConfig(id: string): void { void router.push(`/datalake/services/${id}`); }
function create(): void { void router.push("/datalake/services/new"); }

onMounted(() => { void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-service-manage" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="dl-sm-toolbar">
      <div>
        <h2>服务管理</h2>
        <span>一个服务 = 采集器 + 一条管线（编排 / Sink）+ 订阅；启停即采集器实例生命周期</span>
      </div>
      <div class="dl-sm-actions">
        <ElButton :icon="Refresh" :loading="loading" aria-label="刷新服务" @click="load" />
        <ElButton type="primary" :icon="Plus" @click="create">新建服务</ElButton>
      </div>
    </div>

    <ElEmpty v-if="notEnabled" description="数据湖服务未启用" :image-size="100" />
    <div v-else-if="loadError" class="dl-sm-empty">
      <ElEmpty :description="loadError" :image-size="80"><ElButton @click="load">重试</ElButton></ElEmpty>
    </div>
    <ElEmpty v-else-if="!services.length && !loading" description="还没有服务，先创建一个" :image-size="100">
      <ElButton type="primary" :icon="Plus" @click="create">新建服务</ElButton>
    </ElEmpty>

    <div v-else class="dl-sm-grid">
      <article v-for="service in services" :key="service.id" class="dl-sm-card">
        <header>
          <div class="dl-sm-name">
            <strong>{{ service.name || service.id }}</strong>
            <span>{{ service.id }}</span>
          </div>
          <ElTag :type="service.runtime?.running ? 'success' : 'info'" size="small">
            {{ service.runtime?.running ? "运行中" : "已停止" }}
          </ElTag>
        </header>
        <dl class="dl-sm-facts">
          <div><dt>管线</dt><dd>{{ service.pipelineId }}</dd></div>
          <div><dt>采集器</dt><dd>{{ collectorSummary(service as DlService) }}</dd></div>
          <div><dt>收 / 投</dt><dd>{{ service.runtime?.received ?? 0 }} / {{ service.runtime?.delivered ?? 0 }}</dd></div>
          <div v-if="service.runtime?.lastTraceId"><dt>最近 trace</dt><dd class="dl-sm-mono">{{ service.runtime.lastTraceId }}</dd></div>
        </dl>
        <footer>
          <ElButton type="primary" plain @click="openConfig(service.id)">配置</ElButton>
          <ElButton
            :icon="service.runtime?.running ? VideoPause : VideoPlay"
            :loading="mutating === service.id"
            :aria-label="service.runtime?.running ? '停止服务' : '启动服务'"
            @click="toggle(service)"
          >{{ service.runtime?.running ? "停止" : "启动" }}</ElButton>
          <ElButton type="danger" :icon="Delete" :loading="mutating === service.id" aria-label="删除服务" @click="remove(service)" />
        </footer>
      </article>
    </div>
  </div>
</template>

<style scoped>
.dl-service-manage { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--space-3); overflow: auto; color: var(--text-primary); }
.dl-sm-toolbar { display: flex; align-items: flex-end; gap: var(--space-3); flex-wrap: wrap; }
.dl-sm-toolbar > div:first-child { display: flex; flex-direction: column; gap: var(--space-1); }
.dl-sm-toolbar h2 { margin: 0; font-size: var(--font-size-title); font-weight: 650; }
.dl-sm-toolbar span { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-sm-actions { margin-left: auto; display: flex; gap: var(--space-2); }
.dl-sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: var(--space-4); }
.dl-sm-card { border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
.dl-sm-card header { display: flex; align-items: flex-start; gap: var(--space-2); }
.dl-sm-name { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dl-sm-name strong { font-size: var(--font-size-body); }
.dl-sm-name span { color: var(--text-tertiary); font-size: var(--font-size-small); }
.dl-sm-card header :deep(.el-tag) { margin-left: auto; }
.dl-sm-facts { margin: 0; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--font-size-small); }
.dl-sm-facts > div { display: flex; justify-content: space-between; gap: var(--space-3); }
.dl-sm-facts dt { color: var(--text-tertiary); }
.dl-sm-facts dd { margin: 0; color: var(--text-secondary); text-align: right; overflow-wrap: anywhere; }
.dl-sm-mono { font-family: var(--font-family-mono); }
.dl-sm-card footer { margin-top: auto; display: flex; justify-content: flex-end; gap: var(--space-2); }
.dl-sm-empty { flex: 1; display: grid; place-items: center; }
</style>
