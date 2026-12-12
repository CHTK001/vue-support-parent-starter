<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElEmpty, ElTag } from "element-plus";
import { getConfig } from "@repo/config";
import { msgError } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { SHARD_KEY_OPTIONS, type DeltaEventRow, type DeltaOverview } from "../types/datalake";

defineOptions({ name: "DatalakeHistory" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

const overview = ref<DeltaOverview | null>(null);
const rows = ref<DeltaEventRow[]>([]);
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mode = ref<"seq" | "time" | "range">("range");
const seqAsOf = ref<number | null>(null);
const timeAsOf = ref("");
const rangeFrom = ref("");
const rangeTo = ref("");
const seqFrom = ref<number | null>(null);
const seqTo = ref<number | null>(null);
const appliedMode = ref<"seq" | "time" | "range">("range");

const MODE_OPTIONS = [
  { label: "区间", value: "range" },
  { label: "按位点", value: "seq" },
  { label: "按时刻", value: "time" },
];
const shardOptionLabels = SHARD_KEY_OPTIONS.map((item: { label: string; value: string }) => item.label).join(" / ");

const columns: ReTableColumn[] = [
  { prop: "seq", label: "位点", width: 110, align: "right" },
  { prop: "traceId", label: "追踪", minWidth: 160, showOverflowTooltip: true },
  { prop: "pipelineId", label: "管线", minWidth: 140, showOverflowTooltip: true },
  { prop: "serviceId", label: "服务", minWidth: 140, showOverflowTooltip: true },
  { prop: "ingestTime", label: "受理时刻", width: 180 },
  { prop: "payloadText", label: "业务数据", minWidth: 360, slot: "payload" },
];
const displayRows = computed(() =>
  rows.value.map((row) => ({
    ...row,
    payloadText: JSON.stringify(row.payload ?? {}),
  })),
);
const shardLabel = computed(() => {
  const key = overview.value?.shardKey ?? "DAY";
  return SHARD_KEY_OPTIONS.find((item) => item.value === key)?.label ?? key;
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function loadOverview(): Promise<void> {
  try {
    overview.value = await api.deltaOverview();
    notEnabled.value = false;
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) {
      notEnabled.value = true;
      overview.value = null;
    } else {
      loadError.value = errorText(error);
    }
  }
}

async function query(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  loadError.value = "";
  try {
    appliedMode.value = mode.value;
    let result: DeltaEventRow[];
    if (mode.value === "seq") {
      const seq = seqAsOf.value ?? overview.value?.maxSeq ?? 0;
      result = await api.deltaAsOfSeq(seq);
    } else if (mode.value === "time") {
      if (!timeAsOf.value.trim()) {
        msgError("请填写时刻（ISO 格式，如 2026-12-12T10:00:00）");
        return;
      }
      result = await api.deltaAsOfTime(timeAsOf.value.trim());
    } else {
      result = await api.deltaRange({
        from: rangeFrom.value.trim() || undefined,
        to: rangeTo.value.trim() || undefined,
        seqFrom: seqFrom.value ?? undefined,
        seqTo: seqTo.value ?? undefined,
      });
    }
    rows.value = result;
    notEnabled.value = false;
    await loadOverview();
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

onMounted(() => {
  void (async () => {
    await loadOverview();
    loading.value = true;
    try {
      rows.value = await api.deltaRange({});
    } catch (error) {
      if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
      else loadError.value = errorText(error);
    } finally {
      loading.value = false;
      bootstrapped.value = true;
    }
  })();
});
</script>

<template>
  <div class="dl-hist data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">数据历史<small>事件日志；可按位点/时刻做时间旅行</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新历史" show-text :loading="loading" @click="query">刷新</ReButton>
      </div>
    </div>

    <div class="dl-hist-body">
      <div class="dl-hist-card">
        <ElEmpty v-if="notEnabled" description="历史服务未启用（需装配 delta-lake 且配置数据源）" :image-size="100" />
        <template v-else>
          <div class="dl-hist-overview">
            <div class="dl-hist-stat">
              <span class="dl-hist-stat__label">最大位点</span>
              <span class="dl-hist-stat__value">{{ overview?.maxSeq ?? "—" }}</span>
            </div>
            <div class="dl-hist-stat">
              <span class="dl-hist-stat__label">事件总数</span>
              <span class="dl-hist-stat__value">{{ overview?.total ?? "—" }}</span>
            </div>
            <div class="dl-hist-stat">
              <span class="dl-hist-stat__label">分片粒度</span>
              <span class="dl-hist-stat__value">{{ shardLabel }}</span>
            </div>
            <div class="dl-hist-shards">
              <span class="dl-hist-stat__label">已建分片表</span>
              <span class="dl-hist-shard-list">
                <ElTag v-for="table in overview?.shardTables ?? []" :key="table" size="small">{{ table }}</ElTag>
                <span v-if="!(overview?.shardTables ?? []).length" class="dl-hist-muted">暂无（写入事件后自动建表）</span>
              </span>
            </div>
          </div>

          <div class="dl-hist-filters">
            <ReSegmented v-model="mode" :options="MODE_OPTIONS" aria-label="时间旅行模式" />
            <template v-if="mode === 'seq'">
              <label class="dl-hist-field">位点（≤）
                <input v-model.number="seqAsOf" type="number" class="dl-hist-input dl-hist-input--num" placeholder="留空取最大位点" />
              </label>
            </template>
            <template v-else-if="mode === 'time'">
              <label class="dl-hist-field">时刻（≤）
                <input v-model="timeAsOf" class="dl-hist-input" placeholder="2026-12-12T10:00:00" />
              </label>
            </template>
            <template v-else>
              <label class="dl-hist-field">时间从
                <input v-model="rangeFrom" class="dl-hist-input" placeholder="2026-12-12T00:00:00" />
              </label>
              <label class="dl-hist-field">时间到
                <input v-model="rangeTo" class="dl-hist-input" placeholder="2026-12-13T00:00:00" />
              </label>
              <label class="dl-hist-field">位点从
                <input v-model.number="seqFrom" type="number" class="dl-hist-input dl-hist-input--num" placeholder="不限" />
              </label>
              <label class="dl-hist-field">位点到
                <input v-model.number="seqTo" type="number" class="dl-hist-input dl-hist-input--num" placeholder="读到最新" />
              </label>
            </template>
            <ReButton size="small" type="primary" icon="Search" tip="查询历史事件" show-text :loading="loading" @click="query">查询</ReButton>
          </div>
          <p class="dl-hist-note">
            分片粒度为部署配置项（{{ shardOptionLabels }}，默认按天），切换需改后端
            <code>datalake.history.shard-key</code> 后重启；此处只展示当前生效值，不做运行期切换。
          </p>

          <div v-if="bootstrapped && loadError" class="dl-hist-failed">
            <ElEmpty description="历史事件暂时不可用" :image-size="80">
              <p class="dl-hist-failed-reason">{{ loadError }}</p>
              <ReButton size="small" icon="Refresh" tip="重试查询" show-text @click="query">重试</ReButton>
            </ElEmpty>
          </div>
          <div v-else-if="!bootstrapped" class="dl-hist-skeleton" role="status" aria-busy="true" aria-label="历史加载中">
            <div class="dl-skel-row dl-skel-row--head"></div>
            <div class="dl-skel-row"></div><div class="dl-skel-row"></div><div class="dl-skel-row"></div>
          </div>
          <ReTable
            v-else
            class="dl-hist-table"
            table-id="datalake-history"
            :loading="loading"
            :layout-table="{ fill: true }"
            :data="displayRows"
            :columns="columns"
            :pagination="false"
          >
            <template #toolbar>
              <span class="dl-hist-hint">命中 {{ displayRows.length }} 条（{{ appliedMode }}）</span>
            </template>
            <template #payload="{ row }">
              <span class="dl-hist-mono">{{ row.payloadText }}</span>
            </template>
            <template #empty>
              <ReEmpty layout="modern" description="该区间内还没有历史事件" />
            </template>
          </ReTable>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped src="../styles/history.css"></style>
