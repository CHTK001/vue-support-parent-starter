<script setup lang="ts">
/**
 * 数据历史（`/datalake/history`）· 事件流视图。
 *
 * 结构：主视觉 → 分片概览读数 → 时间旅行查询（区间 / 按位点 / 按时刻）→ 自绘事件流（位点轨 + 载荷）→ 详情抽屉。
 * 逻辑与原 ReTable 版一致：只读 `/v2/delta-history/**`，请求参数与 URL 恢复口径不变。
 */
import { computed, onMounted, ref, watch } from "vue";
import { ElDatePicker, ElDrawer, ElInputNumber, ElOption, ElSelect } from "element-plus";
import { useRoute } from "vue-router";
import { getConfig } from "@repo/config";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { SHARD_KEY_OPTIONS, type DeltaEventRow, type DeltaOverview, type DeltaShardStat, type DlService } from "../types/datalake";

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

/* ---------- 按服务查看：历史接口按区间分页、不带 serviceId 过滤，这里对区间全量拉取后本地筛选与分页 ---------- */
/** 按服务筛选时一次最多回读的条数（区间全量拉取上限，防止大表拖垮浏览器） */
const SERVICE_SCAN_LIMIT_PAGES = 20;
const SERVICE_SCAN_PAGE_SIZE = 200;
const services = ref<DlService[]>([]);
const serviceId = ref("");
const appliedServiceId = ref("");
const serviceRows = ref<DeltaEventRow[]>([]);
const serviceScanned = ref(0);
const serviceScanTruncated = ref(false);
const serviceLabel = computed(() => services.value.find((item) => item.id === serviceId.value)?.name || serviceId.value);

async function loadServices(): Promise<void> {
  try {
    services.value = await api.listServices();
  } catch {
    services.value = [];
  }
}

/** 区间全量回读（最多 20 页 × 200 条）后按当前服务过滤，结果留在 serviceRows 供本地分页 */
async function fetchServiceRows(): Promise<void> {
  const all: DeltaEventRow[] = [];
  let totalPages = 1;
  let fetched = 0;
  let total = 0;
  for (let current = 1; current <= Math.min(totalPages, SERVICE_SCAN_LIMIT_PAGES); current += 1) {
    const page = await api.deltaRangePage({ ...rangeParams(), pageNum: current, pageSize: SERVICE_SCAN_PAGE_SIZE });
    all.push(...page.rows);
    totalPages = page.totalPages;
    total = page.total;
    fetched += page.rows.length;
    if (!page.hasNext) break;
  }
  serviceScanned.value = fetched;
  serviceScanTruncated.value = total > fetched;
  serviceRows.value = all.filter((row) => String(row.serviceId ?? "") === appliedServiceId.value);
}

/** 把过滤后的服务事件按当前页码切页写入事件流 */
function applyServicePage(): void {
  const total = serviceRows.value.length;
  pageTotal.value = total;
  pageTotalPages.value = total ? Math.ceil(total / pageSize.value) : 0;
  pageNum.value = pageTotalPages.value ? Math.min(Math.max(1, pageNum.value), pageTotalPages.value) : 1;
  const start = (pageNum.value - 1) * pageSize.value;
  rows.value = serviceRows.value.slice(start, start + pageSize.value);
}

async function loadServiceRows(resetPage: boolean): Promise<void> {
  if (resetPage) pageNum.value = 1;
  await fetchServiceRows();
  applyServicePage();
}

/** 本地筛选结果的 CSV 导出（列与事件流同口径） */
function exportServiceCsv(): void {
  const escapeCell = (value: unknown): string => {
    const text = value == null ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ["seq", "traceId", "pipelineId", "serviceId", "source", "eventTime", "ingestTime", "payload"];
  const lines = [header.join(",")];
  serviceRows.value.forEach((row) => {
    lines.push([
      row.seq,
      row.traceId ?? "",
      row.pipelineId ?? "",
      row.serviceId ?? "",
      row.source ?? "",
      row.eventTime ?? "",
      row.ingestTime ?? "",
      JSON.stringify(row.payload ?? {}),
    ].map(escapeCell).join(","));
  });
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `delta-history-${appliedServiceId.value || "service"}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const MODE_OPTIONS = [
  { label: "区间", value: "range" },
  { label: "按位点", value: "seq" },
  { label: "按时刻", value: "time" },
] as const;
const MODE_LABELS: Record<"seq" | "time" | "range", string> = { range: "区间查询", seq: "按位点时间旅行", time: "按时刻时间旅行" };
const shardOptionLabels = SHARD_KEY_OPTIONS.map((item: { label: string; value: string }) => item.label).join(" / ");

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
 * 新实例的 route.query watch 会互相覆盖状态（pageNum 递增、pageSize 被洗回默认）。
 * 筛选条件只在挂载时从 URL 恢复一次（深链兼容），运行期以组件内状态为准。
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
  serviceId.value = queryText(route.query.serviceId);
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
  // 越界页自动收敛到最后一页，避免空页冒充「该区间无事件」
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
    appliedServiceId.value = (serviceId.value || "").trim();
    if (resetPage !== false) pageNum.value = 1;
    if (appliedServiceId.value) {
      // 按服务查看：区间全量回读 → 本地过滤 → 本地分页（与单页筛选同口径）
      await loadServiceRows(resetPage !== false);
    } else if (mode.value === "seq") {
      serviceRows.value = [];
      serviceScanned.value = 0;
      serviceScanTruncated.value = false;
      const seq = seqAsOf.value ?? overview.value?.maxSeq ?? 0;
      applyPage(await api.deltaAsOfSeqPage(seq, pageNum.value, pageSize.value));
    } else if (mode.value === "time") {
      serviceRows.value = [];
      serviceScanned.value = 0;
      serviceScanTruncated.value = false;
      if (!timeAsOf.value.trim()) {
        msgError("请选择时刻");
        return;
      }
      applyPage(await api.deltaAsOfTimePage(timeAsOf.value.trim(), pageNum.value, pageSize.value));
    } else {
      serviceRows.value = [];
      serviceScanned.value = 0;
      serviceScanTruncated.value = false;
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
  // 按服务查看时已把区间全量拉回本地，翻页只切本地切片，不再打接口
  if (appliedServiceId.value) {
    applyServicePage();
    return;
  }
  void query(false);
}

function onPageSizeChange(next: number): void {
  pageSize.value = next;
  pageNum.value = 1;
  if (appliedServiceId.value) {
    applyServicePage();
    return;
  }
  void query(false);
}

/** 切换查询口径（分段控件点击即切）。 */
function pickMode(next: string): void {
  mode.value = next as typeof mode.value;
}

/** 服务下拉切换后立即按新服务重新查询（查询中则只改值，不并发）。 */
function onServiceChange(): void {
  if (loading.value) return;
  void query(true);
}

/** 只清除按服务筛选并重新查询。 */
function clearServiceFilter(): void {
  serviceId.value = "";
  appliedServiceId.value = "";
  serviceRows.value = [];
  serviceScanned.value = 0;
  serviceScanTruncated.value = false;
  if (loading.value) return;
  void query(true);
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
  serviceId.value = "";
  appliedServiceId.value = "";
  serviceRows.value = [];
  serviceScanned.value = 0;
  serviceScanTruncated.value = false;
  void query(true);
}

/** 载荷单行摘要（最多 240 字符）。 */
function payloadText(row: DeltaEventRow): string {
  const text = JSON.stringify(row.payload ?? {});
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

async function exportCsv(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    // 按服务查看：导出集合 = 本地过滤后的全部该服务事件（而非整段全量），与屏幕所见同口径
    if (appliedServiceId.value) {
      // 若筛选后尚未查询过（serviceRows 为空但应用了服务），先同步一次
      if (!serviceRows.value.length && pageTotal.value === 0) await fetchServiceRows();
      exportServiceCsv();
      msgSuccess(`已导出服务 ${appliedServiceId.value} 的 ${serviceRows.value.length} 条历史事件`);
      return;
    }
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

// 从服务管理/服务配置带 ?serviceId= 跳进来时（页面 keepAlive 不重挂载）同步切换按服务视图
watch(() => route.query.serviceId, (value) => {
  const next = queryText(value);
  if (next === serviceId.value) return;
  serviceId.value = next;
  if (bootstrapped.value && !loading.value) void query(true);
});

onMounted(() => {
  void (async () => {
    restoreFiltersFromUrl();
    await loadOverview();
    await loadShards();
    await loadServices();
    loading.value = true;
    try {
      const sid = (serviceId.value || "").trim();
      if (sid) {
        appliedMode.value = mode.value;
        appliedServiceId.value = sid;
        await loadServiceRows(true);
      } else {
        await loadPage();
      }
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
          <span class="dl-pill dl-pill--muted">当前口径 {{ appliedServiceId ? `按服务 · ${appliedServiceId}` : MODE_LABELS[appliedMode] }}</span>
          <span v-if="serviceId" class="dl-pill dl-pill--brand"><i />按服务查看 · {{ serviceLabel }}</span>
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
            <span class="dl-hero-stat__hint">最新受理位点</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">事件总数</span>
            <span class="dl-hero-stat__value is-brand">{{ overview?.total ?? "—" }}</span>
            <span class="dl-hero-stat__hint">本次命中 {{ pageTotal }} 条</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">有效分片</span>
            <span class="dl-hero-stat__value">{{ nonEmptyShards.length }}</span>
            <span class="dl-hero-stat__hint">共 {{ overview?.shardTables?.length ?? 0 }} 张分片表</span>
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
      <!-- 读数卡 -->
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
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h10" /></svg>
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

      <!-- 时间旅行查询台 -->
      <section class="dl-card dl-hist-builder dl-enter">
        <header class="dl-hist-builder__head">
          <div class="dl-hist-builder__title">
            <span class="dl-hist-builder__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></svg>
            </span>
            <div>
              <h3>时间旅行查询</h3>
              <p>选择口径并填写边界；查询结果写入下方事件流</p>
            </div>
          </div>
          <div class="dl-seg" role="group" aria-label="时间旅行模式">
            <button
              v-for="item in MODE_OPTIONS"
              :key="item.value"
              type="button"
              class="dl-seg__item"
              :class="{ on: mode === item.value }"
              :aria-pressed="mode === item.value"
              @click="pickMode(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
          <span class="dl-card__spacer" />
          <span class="dl-pill dl-pill--muted">当前生效口径 · {{ appliedServiceId ? `按服务（${appliedServiceId}）` : MODE_LABELS[appliedMode] }}</span>
        </header>

        <div class="dl-hist-builder__body">
          <label class="dl-hist-field dl-hist-field--service">
            <span>按服务查看</span>
            <ElSelect v-model="serviceId" filterable placeholder="全部服务" aria-label="按服务筛选历史" style="width: 220px" @change="onServiceChange">
              <ElOption label="全部服务" value="" />
              <ElOption v-for="svc in services" :key="svc.id" :label="svc.name || svc.id" :value="svc.id" />
            </ElSelect>
          </label>
          <template v-if="mode === 'seq'">
            <label class="dl-hist-field">
              <span>位点（≤）</span>
              <ElInputNumber v-model="seqAsOf" :min="0" controls-position="right" placeholder="留空取最大位点" style="width: 220px" />
            </label>
          </template>
          <template v-else-if="mode === 'time'">
            <label class="dl-hist-field is-grow">
              <span>时刻（≤）</span>
              <ElDatePicker v-model="timeAsOf" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="请选择时刻" />
            </label>
          </template>
          <template v-else>
            <label class="dl-hist-field">
              <span>时间从</span>
              <ElDatePicker v-model="rangeFrom" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限下界" />
            </label>
            <label class="dl-hist-field">
              <span>时间到</span>
              <ElDatePicker v-model="rangeTo" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限上界" />
            </label>
            <label class="dl-hist-field is-narrow">
              <span>位点从</span>
              <ElInputNumber v-model="seqFrom" :min="0" controls-position="right" placeholder="不限" />
            </label>
            <label class="dl-hist-field is-narrow">
              <span>位点到</span>
              <ElInputNumber v-model="seqTo" :min="0" controls-position="right" placeholder="读到最新" />
            </label>
          </template>
          <div class="dl-hist-builder__actions">
            <ReButton size="small" type="primary" icon="Search" tip="查询历史事件" show-text :loading="loading" @click="query">查询</ReButton>
            <ReButton size="small" icon="RefreshLeft" tip="重置筛选条件" show-text @click="resetFilters">重置</ReButton>
            <ReButton size="small" icon="Download" tip="导出当前口径事件（CSV）" show-text :loading="exporting" @click="exportCsv">导出</ReButton>
          </div>
        </div>

        <div v-if="appliedServiceId" class="dl-hist-servicebar">
          <span class="dl-hist-shardbar__label">按服务</span>
          <b class="dl-mono">{{ appliedServiceId }}</b>
          <em>区间内命中 {{ pageTotal }} 条 · 已扫描 {{ serviceScanned }} 条{{ serviceScanTruncated ? `（数据量超过单次上限，仅统计已扫描部分）` : "" }}</em>
          <span class="dl-card__spacer" />
          <ReButton size="small" icon="CircleClose" tip="清除服务筛选，查看全部服务的事件" show-text @click="clearServiceFilter">查看全部</ReButton>
        </div>
        <div v-if="(overview?.shardTables ?? []).length" class="dl-hist-shardbar">
          <span class="dl-hist-shardbar__label">分片表</span>
          <span v-for="table in overview?.shardTables ?? []" :key="table" class="dl-hist-shard-chip">
            <b class="dl-mono">{{ table }}</b>
            <template v-if="shardStatOf(table)">
              <em class="dl-num">{{ shardStatOf(table)?.rowCount }} 行</em>
              <small v-if="shardStatOf(table)?.earliest">{{ shardStatOf(table)?.earliest }} → {{ shardStatOf(table)?.latest }}</small>
            </template>
          </span>
        </div>
        <p class="dl-hist-note">
          分片粒度为部署配置项（{{ shardOptionLabels }}，默认按天），切换需改后端
          <code>datalake.history.shard-key</code> 后重启；此处只展示当前生效值，不做运行期切换。
        </p>
      </section>

      <!-- 事件流 -->
      <section class="dl-card dl-hist-stream dl-enter">
        <header class="dl-hist-stream__head">
          <div class="dl-hist-builder__title">
            <span class="dl-hist-builder__mark is-alt" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16" /><path d="M4 12h10" /><path d="M4 18h7" /></svg>
            </span>
            <div>
              <h3>事件流 <small>{{ pageTotal }} 条</small></h3>
              <p>按位点倒序 · {{ appliedServiceId ? `服务 ${appliedServiceId}（区间全量拉取后本地筛选）` : MODE_LABELS[appliedMode] }} · 第 {{ pageNum }} / {{ pageTotalPages || 1 }} 页</p>
            </div>
          </div>
          <span class="dl-card__spacer" />
          <span class="dl-hist-pager">
            <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="历史上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
            <span class="dl-hist-pager__now">{{ pageNum }} / {{ pageTotalPages || 1 }}</span>
            <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="历史下一页" :disabled="loading || !pageTotalPages || pageNum >= pageTotalPages" @click="onPageChange(pageNum + 1)" />
          </span>
        </header>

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
        <div v-else-if="!rows.length" class="dl-empty dl-hist-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16" /><path d="M4 12h10" /><path d="M4 18h7" /></svg>
          </span>
          <h3 class="dl-empty__title">{{ appliedServiceId ? `服务 ${appliedServiceId} 在该区间内没有历史事件` : "该区间内还没有历史事件" }}</h3>
          <p class="dl-empty__desc">{{ appliedServiceId ? "可放宽时间或位点区间后重新查询，或点上方「查看全部」回到全量事件流。" : "调整上方口径或边界后再查询；数据湖流水线写入事件后即可在此按位点回溯。" }}</p>
        </div>
        <div v-else class="dl-ev-list" :class="{ 'is-loading': loading }">
          <article v-for="row in rows" :key="row.seq" class="dl-ev">
            <div class="dl-ev__rail" aria-hidden="true">
              <span class="dl-ev__dot" />
              <span class="dl-ev__line" />
            </div>
            <div class="dl-ev__main">
              <div class="dl-ev__top">
                <span class="dl-ev__seq dl-mono" :title="`位点 ${row.seq}`">#{{ row.seq }}</span>
                <span class="dl-ev__trace dl-mono" :title="row.traceId || ''">{{ row.traceId || "无追踪标识" }}</span>
                <span v-if="row.pipelineId" class="dl-ev__tag">管线 {{ row.pipelineId }}</span>
                <span v-if="row.serviceId" class="dl-ev__tag">服务 {{ row.serviceId }}</span>
                <span v-if="row.source" class="dl-ev__tag is-muted">{{ row.source }}</span>
                <span v-for="topic in row.topics ?? []" :key="topic" class="dl-ev__tag is-topic">{{ topic }}</span>
                <span class="dl-card__spacer" />
                <time class="dl-ev__time">{{ row.ingestTime || "—" }}</time>
                <ReButton size="small" layout="square" icon="View" tip="查看事件详情" aria-label="查看事件详情" @click="detailRow = row" />
              </div>
              <code class="dl-ev__payload" :title="payloadText(row)">{{ payloadText(row) }}</code>
            </div>
          </article>
        </div>

        <footer v-if="bootstrapped && !loadError && rows.length" class="dl-hist-stream__foot">
          <span class="dl-hist-foot-count">命中 <b>{{ pageTotal }}</b> 条（{{ MODE_LABELS[appliedMode] }}）· 第 <b>{{ pageNum }}</b> / {{ pageTotalPages || 1 }} 页</span>
          <span class="dl-card__spacer" />
          <label class="dl-hist-pagesize">每页
            <span class="dl-select-wrap">
              <select :value="pageSize" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                <option :value="10">10 条</option>
                <option :value="20">20 条</option>
                <option :value="50">50 条</option>
              </select>
            </span>
          </label>
          <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="历史上一页(底)" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
          <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="历史下一页(底)" :disabled="loading || !pageTotalPages || pageNum >= pageTotalPages" @click="onPageChange(pageNum + 1)" />
        </footer>
      </section>
    </template>

    <!-- 事件详情抽屉 -->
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

/* 查询台 */
.dl-hist-builder { overflow: hidden; }
.dl-hist-builder__head,
.dl-hist-stream__head {
  display: flex;
  align-items: center;
  gap: var(--dl-space-2) var(--dl-space-3);
  flex-wrap: wrap;
  padding: var(--dl-space-3) var(--dl-space-4);
  border-bottom: 1px solid var(--border-subtle);
}
.dl-hist-builder__title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dl-hist-builder__mark {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--brand-50);
  color: var(--brand-600);
  border: 1px solid var(--brand-300);
}
.dl-hist-builder__mark.is-alt { background: var(--bg-fill); color: var(--text-secondary); border-color: var(--border-default); }
.dl-hist-builder__title h3 { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: -0.01em; color: var(--text-primary); display: flex; align-items: baseline; gap: 7px; }
.dl-hist-builder__title h3 small { font-size: 11px; font-weight: 600; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.dl-hist-builder__title p { margin: 2px 0 0; font-size: 11.5px; color: var(--text-tertiary); line-height: 1.4; }
.dl-hist-builder__body { display: flex; align-items: flex-end; flex-wrap: wrap; gap: var(--dl-space-3); padding: var(--dl-space-3) var(--dl-space-4) var(--dl-space-2); }
.dl-hist-field { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; font-weight: 600; color: var(--text-tertiary); min-width: 0; }
.dl-hist-field :deep(.el-date-editor) { width: 210px; }
.dl-hist-field.is-grow :deep(.el-date-editor) { width: 280px; }
.dl-hist-field.is-narrow :deep(.el-input-number) { width: 136px; }
.dl-hist-builder__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.dl-hist-shardbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px;
  margin-top: 2px;
  border-top: 1px dashed var(--border-subtle);
  background: var(--bg-container);
}
.dl-hist-shardbar__label { font-size: 10.5px; font-weight: 650; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-tertiary); margin-right: 2px; }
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
.dl-hist-servicebar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px;
  margin-top: 2px;
  border-top: 1px dashed var(--border-subtle);
  background: var(--brand-50);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.dl-hist-servicebar b { font-size: 12px; font-weight: 700; color: var(--brand-600); }
.dl-hist-servicebar em { font-style: normal; color: var(--text-tertiary); }
.dl-hist-field--service :deep(.el-select) { width: 220px; }
.dl-hist-note { margin: 0; padding: 0 16px 13px; font-size: 11.5px; line-height: 1.6; color: var(--text-tertiary); }
.dl-hist-note code { font-family: var(--font-family-mono); color: var(--text-secondary); }

/* 事件流 */
.dl-hist-stream { display: flex; flex-direction: column; overflow: hidden; }
.dl-hist-pager { display: inline-flex; align-items: center; gap: 8px; }
.dl-hist-pager__now { min-width: 48px; text-align: center; font-size: 11.5px; font-weight: 650; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.dl-hist-inline-empty { border: none; margin: 16px; }
.dl-hist-skeleton { padding: var(--dl-space-4); display: flex; flex-direction: column; gap: var(--dl-space-2); }
.dl-hist-skel-row { height: 56px; border-radius: var(--radius-md); }
.dl-hist-skel-row--head { height: 30px; opacity: 0.75; }

.dl-ev-list { display: flex; flex-direction: column; padding: 6px 16px 10px; transition: opacity 150ms var(--ease-out); }
.dl-ev-list.is-loading { opacity: 0.55; pointer-events: none; }
.dl-ev { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; padding: 12px 0; }
.dl-ev + .dl-ev { border-top: 1px solid var(--border-subtle); }
.dl-ev__rail { display: flex; flex-direction: column; align-items: center; padding-top: 3px; }
.dl-ev__dot {
  width: 9px;
  height: 9px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--brand-500);
  box-shadow: 0 0 0 3px var(--brand-50);
}
.dl-ev__line { flex: 1 1 auto; width: 1px; margin-top: 4px; background: var(--border-default); opacity: 0.7; }
.dl-ev:last-child .dl-ev__line { display: none; }
.dl-ev__main { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.dl-ev__top { display: flex; align-items: center; gap: 7px 8px; flex-wrap: wrap; min-width: 0; }
.dl-ev__seq {
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.dl-ev__trace { font-size: 12px; font-weight: 600; color: var(--text-primary); max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-ev__tag {
  display: inline-flex;
  align-items: center;
  height: 22px;
  max-width: 220px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 550;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dl-ev__tag.is-topic { border-color: var(--brand-300); background: var(--brand-50); color: var(--brand-600); }
.dl-ev__tag.is-muted { color: var(--text-tertiary); }
.dl-ev__time { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dl-ev__payload {
  display: block;
  padding: 8px 11px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-family: var(--font-family-mono);
  font-size: 11.5px;
  line-height: 1.6;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dl-hist-stream__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 11px 16px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.dl-hist-foot-count { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.dl-hist-foot-count b { color: var(--text-primary); font-weight: 700; }
.dl-hist-pagesize { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); }
.dl-hist-pagesize select { height: 30px; font-size: 11.5px; }

/* 抽屉 */
.dl-hist-detail-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border-subtle); }
.dl-hist-detail { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0 0 16px; }
.dl-hist-detail div { display: flex; gap: 8px; min-width: 0; }
.dl-hist-detail dt { flex: 0 0 64px; font-size: 12px; color: var(--text-tertiary); }
.dl-hist-detail dd { margin: 0; font-size: 12.5px; color: var(--text-primary); word-break: break-all; }
.dl-hist-mono { font-family: var(--font-family-mono); font-size: 11.5px; }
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
  background: var(--bg-fill);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 860px) {
  .dl-hist-builder__actions { margin-left: 0; }
  .dl-hist-field,
  .dl-hist-field.is-grow,
  .dl-hist-field.is-narrow { flex: 1 1 100%; }
  .dl-hist-field :deep(.el-date-editor),
  .dl-hist-field.is-grow :deep(.el-date-editor) { width: 100%; }
  .dl-hist-detail { grid-template-columns: 1fr; }
  .dl-ev__trace { max-width: 160px; }
  .dl-ev__time { order: 9; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-ev-list { transition: none; }
}
</style>
