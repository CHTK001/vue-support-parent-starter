<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElDatePicker, ElDrawer, ElInputNumber } from "element-plus";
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
const MODE_LABELS: Record<"seq" | "time" | "range", string> = { range: "区间查询", seq: "按位点时间旅行", time: "按时刻时间旅行" };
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
const nonEmptyShards = computed(() => shardStats.value.filter((row) => (row.rowCount ?? 0) > 0));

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

/** 重置筛选为区间模式且不限条件。 */
function resetFilters(): void {
  mode.value = "range";
  seqAsOf.value = null;
  timeAsOf.value = "";
  rangeFrom.value = "";
  rangeTo.value = "";
  seqFrom.value = null;
  seqTo.value = null;
  void query(true);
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
  <div class="dl-hist data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : 'is-live'" />
          Event Log · Time Travel Queries
        </span>
        <h2 class="dl-hero__title">数据 <em>历史</em></h2>
        <p class="dl-hero__sub">
          数据湖事件日志的只读时间旅行：按位点、按时刻或按区间回看受理过的事件，支持分片盘点与同口径 CSV 导出。
        </p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--brand"><i />分片粒度 {{ shardLabel }}</span>
          <span class="dl-pill dl-pill--muted">已建分片表 {{ overview?.shardTables?.length ?? 0 }} 张</span>
          <span class="dl-pill dl-pill--muted">当前口径 {{ MODE_LABELS[appliedMode] }}</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="刷新历史" show-text :loading="loading" @click="query">刷新</ReButton>
          <ReButton size="small" icon="Download" tip="导出当前口径事件（CSV）" show-text :loading="exporting" @click="exportCsv">导出 CSV</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">最大位点</span>
            <span class="dl-hero-stat__value">{{ overview?.maxSeq ?? "—" }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">事件总数</span>
            <span class="dl-hero-stat__value is-brand">{{ overview?.total ?? "—" }}</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">有效分片</span>
            <span class="dl-hero-stat__value">{{ nonEmptyShards.length }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 未启用 -->
    <section v-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">历史服务未启用</h3>
      <p class="dl-empty__desc">宿主未装配时间回溯 / 历史存储，或未配置数据源（<code>/v2/delta-history</code> 返回 404）。</p>
    </section>

    <template v-else>
      <!-- 概览读数 -->
      <section class="dl-tile-grid dl-enter" aria-label="历史概览">
        <div class="dl-tile dl-tile--info">
          <div class="dl-tile__top">
            <span class="dl-tile__label">最大位点</span>
            <span class="dl-tile__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5" /><path d="M4 15l5-5 4 3 7-8" /></svg>
            </span>
          </div>
          <div class="dl-tile__value">{{ overview?.maxSeq ?? "—" }}</div>
          <div class="dl-tile__sub"><span>最新事件受理位点</span></div>
        </div>
        <div class="dl-tile dl-tile--info">
          <div class="dl-tile__top">
            <span class="dl-tile__label">事件总数</span>
            <span class="dl-tile__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
            </span>
          </div>
          <div class="dl-tile__value">{{ overview?.total ?? "—" }}<small>条</small></div>
          <div class="dl-tile__sub"><span>本次命中 <b>{{ pageTotal }}</b> 条 · {{ MODE_LABELS[appliedMode] }}</span></div>
        </div>
        <div class="dl-tile">
          <div class="dl-tile__top">
            <span class="dl-tile__label">分片粒度</span>
            <span class="dl-tile__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="6" rx="1.5" /><rect x="3" y="14" width="18" height="6" rx="1.5" /></svg>
            </span>
          </div>
          <div class="dl-tile__value dl-hist-small-value">{{ shardLabel }}</div>
          <div class="dl-tile__sub"><span>部署配置 · 只读展示</span></div>
        </div>
        <div class="dl-tile">
          <div class="dl-tile__top">
            <span class="dl-tile__label">已建分片表</span>
            <span class="dl-tile__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6" /><path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6" /></svg>
            </span>
          </div>
          <div class="dl-tile__value">{{ overview?.shardTables?.length ?? 0 }}<small>张</small></div>
          <div class="dl-tile__sub"><span>有效 {{ nonEmptyShards.length }} 张</span></div>
        </div>
      </section>

      <!-- 分片标签 -->
      <section v-if="(overview?.shardTables ?? []).length" class="dl-card dl-hist-shards dl-enter">
        <div class="dl-card__head">
          <h3 class="dl-card__title">已建分片表 <small>行数 · 受理时间跨度</small></h3>
        </div>
        <div class="dl-hist-shard-list">
          <span v-for="table in overview?.shardTables ?? []" :key="table" class="dl-hist-shard-chip">
            <b class="dl-mono">{{ table }}</b>
            <template v-if="shardStatOf(table)">
              <em class="dl-num">{{ shardStatOf(table)?.rowCount }} 行</em>
              <small v-if="shardStatOf(table)?.earliest">{{ shardStatOf(table)?.earliest }} → {{ shardStatOf(table)?.latest }}</small>
            </template>
          </span>
        </div>
      </section>

      <!-- 过滤面板 -->
      <section class="dl-card dl-hist-filter dl-enter">
        <div class="dl-card__head">
          <h3 class="dl-card__title">时间旅行查询 <small>位点 / 时刻 / 区间三口径</small></h3>
          <span class="dl-card__spacer" />
          <ReSegmented v-model="mode" :options="MODE_OPTIONS" aria-label="时间旅行模式" />
        </div>
        <div class="dl-hist-filter__body">
          <template v-if="mode === 'seq'">
            <label class="dl-hist-field">
              <span>位点（≤）</span>
              <ElInputNumber v-model="seqAsOf" :min="0" controls-position="right" placeholder="留空取最大位点" class="dl-hist-num" />
            </label>
          </template>
          <template v-else-if="mode === 'time'">
            <label class="dl-hist-field is-grow">
              <span>时刻（≤）</span>
              <ElDatePicker v-model="timeAsOf" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="请选择时刻" class="dl-hist-date" />
            </label>
          </template>
          <template v-else>
            <label class="dl-hist-field">
              <span>时间从</span>
              <ElDatePicker v-model="rangeFrom" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限下界" class="dl-hist-date" />
            </label>
            <label class="dl-hist-field">
              <span>时间到</span>
              <ElDatePicker v-model="rangeTo" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限上界" class="dl-hist-date" />
            </label>
            <label class="dl-hist-field is-narrow">
              <span>位点从</span>
              <ElInputNumber v-model="seqFrom" :min="0" controls-position="right" placeholder="不限" class="dl-hist-num" />
            </label>
            <label class="dl-hist-field is-narrow">
              <span>位点到</span>
              <ElInputNumber v-model="seqTo" :min="0" controls-position="right" placeholder="读到最新" class="dl-hist-num" />
            </label>
          </template>
          <div class="dl-hist-filter__actions">
            <ReButton size="small" type="primary" icon="Search" tip="查询历史事件" show-text :loading="loading" @click="query">查询</ReButton>
            <ReButton size="small" icon="RefreshLeft" tip="重置筛选条件" show-text @click="resetFilters">重置</ReButton>
            <ReButton size="small" icon="Download" tip="导出当前口径事件（CSV）" show-text :loading="exporting" @click="exportCsv">导出</ReButton>
          </div>
        </div>
        <p class="dl-hist-note">
          分片粒度为部署配置项（{{ shardOptionLabels }}，默认按天），切换需改后端
          <code>datalake.history.shard-key</code> 后重启；此处只展示当前生效值，不做运行期切换。
        </p>
      </section>

      <!-- 事件表 -->
      <section class="dl-card dl-hist-table-card dl-enter">
        <div v-if="bootstrapped && loadError" class="dl-empty dl-hist-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">!</span>
          <h3 class="dl-empty__title">历史事件暂时不可用</h3>
          <p class="dl-empty__desc">{{ loadError }}</p>
          <ReButton size="small" type="primary" icon="Refresh" show-text @click="query">重试</ReButton>
        </div>
        <div v-else-if="!bootstrapped" class="dl-hist-skeleton" role="status" aria-busy="true" aria-label="历史加载中">
          <div class="dl-skel dl-hist-skel-row dl-hist-skel-row--head"></div>
          <div class="dl-skel dl-hist-skel-row"></div>
          <div class="dl-skel dl-hist-skel-row"></div>
          <div class="dl-skel dl-hist-skel-row"></div>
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
            <span class="dl-hist-hint">命中 {{ pageTotal }} 条（{{ MODE_LABELS[appliedMode] }}）· 第 {{ pageNum }} / {{ pageTotalPages || 1 }} 页</span>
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
            <ReButton size="small" layout="square" icon="View" tip="查看事件详情" aria-label="查看事件详情" @click="detailRow = row as unknown as DeltaEventRow" />
          </template>
          <template #empty>
            <ReEmpty layout="modern" description="该区间内还没有历史事件" />
          </template>
        </ReTable>
      </section>
    </template>

    <ElDrawer v-model="detailOpen" title="事件详情" size="560px">
      <template v-if="detailRow">
        <div class="dl-hist-detail-head">
          <span class="dl-pill dl-pill--brand"><i />位点 {{ detailRow.seq }}</span>
          <span class="dl-pill dl-pill--muted">{{ detailRow.source || "未知来源" }}</span>
          <span class="dl-pill dl-pill--muted">{{ detailRow.ingestTime || "—" }}</span>
        </div>
        <dl class="dl-hist-detail">
          <div><dt>追踪</dt><dd class="dl-hist-mono">{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>管线</dt><dd>{{ detailRow.pipelineId || "—" }}</dd></div>
          <div><dt>服务</dt><dd>{{ detailRow.serviceId || "—" }}</dd></div>
          <div><dt>来源</dt><dd>{{ detailRow.source || "—" }}</dd></div>
          <div><dt>主题</dt><dd>{{ (detailRow.topics ?? []).join("、") || "—" }}</dd></div>
          <div><dt>事件时刻</dt><dd>{{ detailRow.eventTime || "—" }}</dd></div>
          <div><dt>受理时刻</dt><dd>{{ detailRow.ingestTime || "—" }}</dd></div>
        </dl>
        <div class="dl-hist-json-block">
          <h4>业务数据（payload）</h4>
          <pre class="dl-hist-detail-json">{{ JSON.stringify(detailRow.payload ?? {}, null, 2) }}</pre>
        </div>
        <div class="dl-hist-json-block">
          <h4>原文（raw）</h4>
          <pre class="dl-hist-detail-json">{{ detailRow.raw == null ? "—" : JSON.stringify(detailRow.raw, null, 2) }}</pre>
        </div>
      </template>
    </ElDrawer>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-hist { height: 100%; min-height: 0; overflow: auto; }
.dl-hist-small-value { font-size: 19px; padding-top: 3px; }

/* 分片表标签 */
.dl-hist-shards { padding-bottom: 4px; }
.dl-hist-shard-list { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 16px 12px; }
.dl-hist-shard-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 5px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.dl-hist-shard-chip b { font-size: 11.5px; font-weight: 650; color: var(--text-primary); }
.dl-hist-shard-chip em { font-style: normal; color: var(--brand-600); font-weight: 650; white-space: nowrap; }
.dl-hist-shard-chip small { color: var(--text-tertiary); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 过滤面板 */
.dl-hist-filter__body { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 12px 14px; padding: 14px 16px 6px; }
.dl-hist-field { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--text-tertiary); min-width: 0; }
.dl-hist-field.is-grow { flex: 0 1 300px; }
.dl-hist-field.is-narrow { width: 140px; }
.dl-hist-field :deep(.el-date-editor) { width: 100%; }
.dl-hist-filter__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; padding-bottom: 1px; }
.dl-hist-note { margin: 4px 16px 12px; font-size: 11.5px; line-height: 1.6; color: var(--text-tertiary); }
.dl-hist-note code { font-family: var(--font-family-mono); color: var(--text-secondary); }

/* 表格卡片 */
.dl-hist-table-card { flex: 1 1 auto; min-height: 420px; display: flex; flex-direction: column; overflow: hidden; }
.dl-hist-table { flex: 1 1 auto; min-height: 0; }
.dl-hist-inline-empty { border: none; margin: 16px; }
.dl-hist-skeleton { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.dl-hist-skel-row { height: 40px; border-radius: var(--radius-md); }
.dl-hist-skel-row--head { height: 28px; opacity: 0.75; }
.dl-hist-hint { color: var(--text-tertiary); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dl-hist-pager { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
.dl-hist-page-size { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--text-tertiary); }
.dl-hist-page-select { height: 26px; padding: 0 5px; border: 1px solid var(--border-default); border-radius: var(--radius-sm); background: var(--bg-base); color: var(--text-primary); font: inherit; font-size: 11.5px; }
.dl-hist-mono { font-family: var(--font-family-mono); font-size: 11.5px; color: var(--text-secondary); }

/* 抽屉 */
.dl-hist-detail-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border-subtle); }
.dl-hist-detail { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0 0 16px; }
.dl-hist-detail div { display: flex; gap: 8px; min-width: 0; }
.dl-hist-detail dt { flex: 0 0 64px; font-size: 12px; color: var(--text-tertiary); }
.dl-hist-detail dd { margin: 0; font-size: 12.5px; color: var(--text-primary); word-break: break-all; }
.dl-hist-json-block { margin-bottom: 14px; }
.dl-hist-json-block h4 { margin: 0 0 6px; font-size: 12.5px; font-weight: 660; color: var(--text-primary); }
.dl-hist-detail-json {
  margin: 0;
  padding: 10px 12px;
  max-height: 260px;
  overflow: auto;
  font-family: var(--font-family-mono);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
  background: var(--bg-base);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 720px) {
  .dl-hist-filter__actions { margin-left: 0; }
  .dl-hist-field.is-grow,
  .dl-hist-field.is-narrow { flex: 1 1 100%; width: 100%; }
  .dl-hist-detail { grid-template-columns: 1fr; }
}
</style>
