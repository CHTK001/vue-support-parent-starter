<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElDatePicker, ElDrawer, ElEmpty, ElInputNumber, ElTag } from "element-plus";
import { useRoute } from "vue-router";
import { getConfig } from "@repo/config";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { SHARD_KEY_OPTIONS, type DeltaEventRow, type DeltaOverview, type DeltaShardStat } from "../types/datalake";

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
const pageNum = ref(1);
const pageSize = ref(20);
const pageTotal = ref(0);
const pageTotalPages = ref(0);
const exporting = ref(false);
const shardStats = ref<DeltaShardStat[]>([]);
const detailRow = ref<DeltaEventRow | null>(null);
const detailOpen = computed({
  get: () => detailRow.value !== null,
  set: (open: boolean) => { if (!open) detailRow.value = null; },
});
const route = useRoute();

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
  { prop: "action", label: "操作", width: 90, slot: "action", fixed: "right" },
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

async function loadShards(): Promise<void> {
  try {
    shardStats.value = await api.deltaShards();
  } catch {
    shardStats.value = [];
  }
}

function shardStatOf(table: string): DeltaShardStat | undefined {
  return shardStats.value.find((row) => row.tableName === table);
}

function queryText(value: unknown): string {
  return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
}

function queryNumber(value: unknown): number | null {
  const text = queryText(value).trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * 查询后不回写路由：宿主按 fullPath 重挂载页面组件时，旧实例的 router.replace 与
 * 新实例的 route.query watch 会互相覆盖状态（pageNum 递增、pageSize 被洗回默认），
 * 已实测复现「第 3 / 2 页」空表。筛选条件只在挂载时从 URL 恢复一次（深链兼容），
 * 运行期以组件内状态为准，不再改写地址栏。
 */
function restoreFiltersFromUrl(): void {
  const m = queryText(route.query.mode);
  if (m === "seq" || m === "time" || m === "range") mode.value = m;
  seqAsOf.value = queryNumber(route.query.seqAsOf);
  timeAsOf.value = queryText(route.query.timeAsOf);
  rangeFrom.value = queryText(route.query.rangeFrom);
  rangeTo.value = queryText(route.query.rangeTo);
  seqFrom.value = queryNumber(route.query.seqFrom);
  seqTo.value = queryNumber(route.query.seqTo);
  const pn = queryNumber(route.query.pageNum);
  if (pn != null && pn >= 1) pageNum.value = pn;
  const ps = queryNumber(route.query.pageSize);
  if (ps != null && [10, 20, 50].includes(ps)) pageSize.value = ps;
}

function rangeParams(): { from?: string; to?: string; seqFrom?: number; seqTo?: number } {
  return {
    from: rangeFrom.value.trim() || undefined,
    to: rangeTo.value.trim() || undefined,
    seqFrom: seqFrom.value ?? undefined,
    seqTo: seqTo.value ?? undefined,
  };
}

async function loadPage(): Promise<void> {
  const page = await api.deltaRangePage({ ...rangeParams(), pageNum: pageNum.value, pageSize: pageSize.value });
  applyPage(page);
  // 越界页（如旧链接带 pageNum=2 但总数只够 1 页）自动收敛到最后一页，避免空页冒充「该区间无事件」
  if (page.total > 0 && page.pageNum > page.totalPages) {
    const last = await api.deltaRangePage({ ...rangeParams(), pageNum: page.totalPages, pageSize: page.pageSize });
    applyPage(last);
  }
}

/** 三口径分页结果统一落表（区间/按位点/按时刻同口径，后端截断分页） */
function applyPage(page: { rows: DeltaEventRow[]; total: number; pageNum: number; pageSize: number; totalPages: number }): void {
  rows.value = page.rows;
  pageTotal.value = page.total;
  pageTotalPages.value = page.totalPages;
  pageNum.value = page.pageNum;
  pageSize.value = page.pageSize;
}

async function query(resetPage: boolean | MouseEvent = true): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  loadError.value = "";
  try {
    appliedMode.value = mode.value;
    if (resetPage !== false) pageNum.value = 1;
    if (mode.value === "seq") {
      const seq = seqAsOf.value ?? overview.value?.maxSeq ?? 0;
      applyPage(await api.deltaAsOfSeqPage(seq, pageNum.value, pageSize.value));
    } else if (mode.value === "time") {
      if (!timeAsOf.value.trim()) {
        msgError("请选择时刻");
        return;
      }
      applyPage(await api.deltaAsOfTimePage(timeAsOf.value.trim(), pageNum.value, pageSize.value));
    } else {
      await loadPage();
    }
    notEnabled.value = false;
    await loadOverview();
    await loadShards();
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function onPageChange(next: number): void {
  pageNum.value = next;
  void query(false);
}

function onPageSizeChange(next: number): void {
  pageSize.value = next;
  pageNum.value = 1;
  void query(false);
}

async function exportCsv(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    // 导出集合与屏幕所见同口径：按已应用模式（appliedMode）而非当前编辑中的 mode
    const params = appliedMode.value === "seq"
      ? { mode: "seq", seqTo: seqAsOf.value ?? overview.value?.maxSeq ?? 0 }
      : appliedMode.value === "time"
        ? { mode: "time", to: timeAsOf.value.trim() || undefined }
        : { mode: "range", ...rangeParams() };
    const blob = await api.deltaExportCsvBlob(params);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "delta-history.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    msgSuccess("历史事件已导出");
  } catch (error) {
    msgError(errorText(error));
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  void (async () => {
    restoreFiltersFromUrl();
    await loadOverview();
    await loadShards();
    loading.value = true;
    try {
      await loadPage();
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
              <span class="dl-hist-stat__label">已建分片表（行数 · 受理跨度）</span>
              <span class="dl-hist-shard-list">
                <ElTag v-for="table in overview?.shardTables ?? []" :key="table" size="small">
                  {{ table }}<template v-if="shardStatOf(table)"> · {{ shardStatOf(table)?.rowCount }} 行<span v-if="shardStatOf(table)?.earliest"> · {{ shardStatOf(table)?.earliest }} ~ {{ shardStatOf(table)?.latest }}</span></template>
                </ElTag>
                <span v-if="!(overview?.shardTables ?? []).length" class="dl-hist-muted">暂无（写入事件后自动建表）</span>
              </span>
            </div>
          </div>

          <div class="dl-hist-filters">
            <ReSegmented v-model="mode" :options="MODE_OPTIONS" aria-label="时间旅行模式" />
            <template v-if="mode === 'seq'">
              <label class="dl-hist-field">位点（≤）
                <ElInputNumber v-model="seqAsOf" :min="0" controls-position="right" placeholder="留空取最大位点" class="dl-hist-num" />
              </label>
            </template>
            <template v-else-if="mode === 'time'">
              <label class="dl-hist-field">时刻（≤）
                <ElDatePicker v-model="timeAsOf" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="请选择时刻" class="dl-hist-date" />
              </label>
            </template>
            <template v-else>
              <label class="dl-hist-field">时间从
                <ElDatePicker v-model="rangeFrom" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限下界" class="dl-hist-date" />
              </label>
              <label class="dl-hist-field">时间到
                <ElDatePicker v-model="rangeTo" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限上界" class="dl-hist-date" />
              </label>
              <label class="dl-hist-field">位点从
                <ElInputNumber v-model="seqFrom" :min="0" controls-position="right" placeholder="不限" class="dl-hist-num" />
              </label>
              <label class="dl-hist-field">位点到
                <ElInputNumber v-model="seqTo" :min="0" controls-position="right" placeholder="读到最新" class="dl-hist-num" />
              </label>
            </template>
            <ReButton size="small" type="primary" icon="Search" tip="查询历史事件" show-text :loading="loading" @click="query">查询</ReButton>
            <ReButton size="small" icon="Download" tip="导出当前区间事件（CSV）" show-text :loading="exporting" @click="exportCsv">导出</ReButton>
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
              <span class="dl-hist-hint">命中 {{ pageTotal }} 条（{{ appliedMode }}）· 第 {{ pageNum }} / {{ pageTotalPages || 1 }} 页</span>
              <span class="dl-hist-pager">
                <ReButton size="small" icon="ArrowLeft" tip="上一页" aria-label="历史上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
                <ReButton size="small" icon="ArrowRight" tip="下一页" aria-label="历史下一页" :disabled="loading || !pageTotalPages || pageNum >= pageTotalPages" @click="onPageChange(pageNum + 1)" />
                <label class="dl-hist-page-size">每页
                  <select :value="pageSize" class="dl-hist-page-select" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                    <option :value="10">10</option>
                    <option :value="20">20</option>
                    <option :value="50">50</option>
                  </select>
                </label>
              </span>
            </template>
            <template #payload="{ row }">
              <span class="dl-hist-mono">{{ row.payloadText }}</span>
            </template>
            <template #action="{ row }">
              <ReButton size="small" icon="View" tip="查看事件详情" aria-label="查看事件详情" @click="detailRow = row as unknown as DeltaEventRow" />
            </template>
            <template #empty>
              <ReEmpty layout="modern" description="该区间内还没有历史事件" />
            </template>
          </ReTable>
        </template>
      </div>
    </div>
    <ElDrawer v-model="detailOpen" title="事件详情" size="520px">
      <template v-if="detailRow">
        <dl class="dl-hist-detail">
          <div><dt>位点</dt><dd>{{ detailRow.seq }}</dd></div>
          <div><dt>追踪</dt><dd>{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>管线</dt><dd>{{ detailRow.pipelineId || "—" }}</dd></div>
          <div><dt>服务</dt><dd>{{ detailRow.serviceId || "—" }}</dd></div>
          <div><dt>来源</dt><dd>{{ detailRow.source || "—" }}</dd></div>
          <div><dt>主题</dt><dd>{{ (detailRow.topics ?? []).join("、") || "—" }}</dd></div>
          <div><dt>事件时刻</dt><dd>{{ detailRow.eventTime || "—" }}</dd></div>
          <div><dt>受理时刻</dt><dd>{{ detailRow.ingestTime || "—" }}</dd></div>
        </dl>
        <h4>业务数据（payload）</h4>
        <pre class="dl-hist-detail-json">{{ JSON.stringify(detailRow.payload ?? {}, null, 2) }}</pre>
        <h4>原文（raw）</h4>
        <pre class="dl-hist-detail-json">{{ detailRow.raw == null ? "—" : JSON.stringify(detailRow.raw, null, 2) }}</pre>
      </template>
    </ElDrawer>
  </div>
</template>

<style scoped src="../styles/history.css"></style>
