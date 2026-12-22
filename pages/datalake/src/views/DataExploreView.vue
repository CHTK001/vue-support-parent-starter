<script setup lang="ts">
/**
 * 全局数据（`/datalake/data`）· 跨服务、跨管线的历史事件总览。
 *
 * 数据源只读 `/v2/delta-history/**`（range-page / overview / shards）：
 * 区间参数下发后端分页回读（单次最多 10 页 × 200 条），服务 / 管线 / 关键字在本地筛选，
 * 因此「全部服务」与「按服务」可在同一视图内自由切换；实时跟随即定时静默重读并按位点增量计数。
 */
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref } from "vue";
import { ElDrawer, ElInput, ElInputNumber, ElOption, ElSelect } from "element-plus";
import { getConfig } from "@repo/config";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { SHARD_KEY_OPTIONS, type DeltaEventRow, type DeltaOverview, type DeltaShardStat, type DatalakePipeline, type DlService } from "../types/datalake";

defineOptions({ name: "DatalakeDataExplore" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

/** 单次全局回读上限：10 页 × 200 条 = 2000 条，超出时以扫描数为准并提示 */
const SCAN_PAGE_SIZE = 200;
const SCAN_MAX_PAGES = 10;

const services = ref<DlService[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const overview = ref<DeltaOverview | null>(null);
const shardStats = ref<DeltaShardStat[]>([]);
const rows = ref<DeltaEventRow[]>([]);
const scanned = ref(0);
const truncated = ref(false);

const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);

const serviceId = ref("");
const pipelineId = ref("");
const serviceOptions = computed(() => services.value.map((item) => ({ value: item.id, label: item.name || item.id })));
const pipelineOptions = computed(() => pipelines.value.map((item) => ({ value: item.id, label: item.id })));
const keyword = ref("");
const seqFrom = ref<number | null>(null);
const seqTo = ref<number | null>(null);

const pageNum = ref(1);
const pageSize = ref(20);
const exporting = ref(false);
const detailRow = ref<DeltaEventRow | null>(null);
const detailOpen = computed({
  get: () => detailRow.value !== null,
  set: (open: boolean) => { if (!open) detailRow.value = null; },
});

/* ---------- 实时跟随 ---------- */
const FOLLOW_INTERVAL_MS = 3000;
const follow = ref(true);
const freshCount = ref(0);
const lastRefreshAt = ref("");
let followTimer: ReturnType<typeof setInterval> | undefined;

const shardLabel = computed(() => {
  const key = overview.value?.shardKey ?? "DAY";
  return SHARD_KEY_OPTIONS.find((item) => item.value === key)?.label ?? key;
});
const nonEmptyShards = computed(() => shardStats.value.filter((row) => (row.rowCount ?? 0) > 0));

const activeFilterCount = computed(() => [serviceId.value, pipelineId.value, keyword.value.trim(), seqFrom.value, seqTo.value].filter((item) => item !== "" && item !== null).length);

/** 本地筛选结果（服务 / 管线 / 关键字同时匹配） */
const matchedRows = computed(() => {
  const sid = serviceId.value;
  const pid = pipelineId.value;
  const kw = keyword.value.trim().toLowerCase();
  return rows.value.filter((row) => {
    if (sid && String(row.serviceId ?? "") !== sid) return false;
    if (pid && String(row.pipelineId ?? "") !== pid) return false;
    if (kw) {
      const haystack = `${row.traceId ?? ""} ${row.source ?? ""} ${(row.topics ?? []).join(" ")} ${JSON.stringify(row.payload ?? {})}`.toLowerCase();
      if (!haystack.includes(kw)) return false;
    }
    return true;
  });
});
const pageTotal = computed(() => matchedRows.value.length);
const pageTotalPages = computed(() => (pageTotal.value ? Math.ceil(pageTotal.value / pageSize.value) : 0));
const pageRows = computed(() => {
  const start = (pageNum.value - 1) * pageSize.value;
  return matchedRows.value.slice(start, start + pageSize.value);
});

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function serviceName(value: string): string {
  return services.value.find((item) => item.id === value)?.name || value;
}

function refreshClock(): void {
  lastRefreshAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

async function loadMeta(): Promise<void> {
  const results = await Promise.allSettled([api.deltaOverview(), api.deltaShards(), api.listServices(), api.listPipelines()]);
  if (results[0].status === "fulfilled") { overview.value = results[0].value; notEnabled.value = false; }
  else if (results[0].reason instanceof DatalakeError && results[0].reason.status === 404) { notEnabled.value = true; overview.value = null; }
  /* 分片 / 服务 / 管线只作筛选辅助：单项失败保持空集，不覆盖主错误 */
  shardStats.value = results[1].status === "fulfilled" ? results[1].value : [];
  services.value = results[2].status === "fulfilled" ? results[2].value : [];
  pipelines.value = results[3].status === "fulfilled" ? results[3].value : [];
}

/** 按位点区间回读全量（最多 10 页），返回扫描数与截断标记 */
async function fetchRows(): Promise<void> {
  const all: DeltaEventRow[] = [];
  let totalPages = 1;
  let total = 0;
  let fetched = 0;
  for (let current = 1; current <= Math.min(totalPages, SCAN_MAX_PAGES); current += 1) {
    const page = await api.deltaRangePage({
      seqFrom: seqFrom.value ?? undefined,
      seqTo: seqTo.value ?? undefined,
      pageNum: current,
      pageSize: SCAN_PAGE_SIZE,
    });
    all.push(...page.rows);
    totalPages = page.totalPages;
    total = page.total;
    fetched += page.rows.length;
    if (!page.hasNext) break;
  }
  scanned.value = fetched;
  truncated.value = total > fetched;
  rows.value = all;
}

async function reload(silent = false, fromFollow = false): Promise<void> {
  if (loading.value) return;
  if (!silent) { loading.value = true; loadError.value = ""; }
  const prevMaxSeq = rows.value.reduce((max, row) => Math.max(max, row.seq ?? 0), 0);
  try {
    await fetchRows();
    if (fromFollow) {
      freshCount.value = rows.value.filter((row) => (row.seq ?? 0) > prevMaxSeq).length;
    }
    notEnabled.value = false;
    if (!silent) pageNum.value = 1;
    // 越界页收敛到最后一页，避免空页冒充「没有数据」
    if (pageTotalPages.value && pageNum.value > pageTotalPages.value) pageNum.value = pageTotalPages.value;
    refreshClock();
    if (!silent) {
      const [ov, sh] = await Promise.allSettled([api.deltaOverview(), api.deltaShards()]);
      if (ov.status === "fulfilled") overview.value = ov.value;
      if (sh.status === "fulfilled") shardStats.value = sh.value;
    }
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else if (!silent || !bootstrapped.value) loadError.value = errorText(error);
    if (fromFollow) freshCount.value = 0;
  } finally {
    if (!silent) loading.value = false;
    bootstrapped.value = true;
  }
}

function applyFilters(): void {
  pageNum.value = 1;
  freshCount.value = 0;
  if (!loading.value) void reload(false);
}

function clearFilters(): void {
  serviceId.value = "";
  pipelineId.value = "";
  keyword.value = "";
  seqFrom.value = null;
  seqTo.value = null;
  pageNum.value = 1;
  freshCount.value = 0;
  if (!loading.value) void reload(false);
}

function onPageChange(next: number): void {
  if (next < 1 || (pageTotalPages.value && next > pageTotalPages.value)) return;
  pageNum.value = next;
}

function onPageSizeChange(next: number): void {
  pageSize.value = next;
  pageNum.value = 1;
}

function startFollow(): void {
  stopFollow();
  followTimer = setInterval(() => {
    if (document.hidden || loading.value) return;
    void reload(true, true);
  }, FOLLOW_INTERVAL_MS);
}

function stopFollow(): void {
  if (followTimer) {
    clearInterval(followTimer);
    followTimer = undefined;
  }
}

function toggleFollow(): void {
  follow.value = !follow.value;
  if (follow.value) {
    startFollow();
    freshCount.value = 0;
    void reload(true, true);
  } else {
    stopFollow();
  }
}

function payloadText(row: DeltaEventRow): string {
  const text = JSON.stringify(row.payload ?? {});
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

function rowTime(row: DeltaEventRow): string {
  return row.ingestTime || row.eventTime || "—";
}

function exportCsv(): void {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const escapeCell = (value: unknown): string => {
      const text = value == null ? "" : String(value);
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = ["seq", "traceId", "pipelineId", "serviceId", "source", "topics", "eventTime", "ingestTime", "payload"];
    const lines = [header.join(",")];
    matchedRows.value.forEach((row) => {
      lines.push([
        row.seq,
        row.traceId ?? "",
        row.pipelineId ?? "",
        row.serviceId ?? "",
        row.source ?? "",
        (row.topics ?? []).join(" "),
        row.eventTime ?? "",
        row.ingestTime ?? "",
        JSON.stringify(row.payload ?? {}),
      ].map(escapeCell).join(","));
    });
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "datalake-global-data.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    msgSuccess(`已导出 ${matchedRows.value.length} 条全局数据`);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  void (async () => {
    await loadMeta();
    if (notEnabled.value) { bootstrapped.value = true; return; }
    await reload(false);
    if (follow.value) startFollow();
  })();
});
onActivated(() => { if (follow.value && !followTimer) startFollow(); });
onDeactivated(stopFollow);
onUnmounted(stopFollow);
</script>

<template>
  <div class="dl-gdata data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : follow ? 'is-live' : 'is-warn'" />
          Global Data · Cross-Service Explorer
        </span>
        <h2 class="dl-hero__title">全局 <em>数据</em></h2>
        <p class="dl-hero__sub">
          跨服务、跨管线浏览数据湖受理的全部历史事件：按服务 / 管线 / 关键字即时筛选，可开启实时跟随自动纳入新位点，并按当前筛选同口径导出 CSV。
        </p>
        <div class="dl-hero__meta">
          <span class="dl-pill" :class="follow ? 'dl-pill--ok is-live' : 'dl-pill--muted'"><i />{{ follow ? "实时跟随中" : "实时跟随已暂停" }}</span>
          <span v-if="serviceId" class="dl-pill dl-pill--brand"><i />服务 {{ serviceName(serviceId) }}</span>
          <span v-if="pipelineId" class="dl-pill dl-pill--muted">管线 {{ pipelineId }}</span>
          <span class="dl-pill dl-pill--muted">分片 {{ shardLabel }}</span>
          <span v-if="freshCount > 0" class="dl-pill dl-pill--warn"><i />新增 {{ freshCount }} 条</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" :icon="follow ? 'VideoPause' : 'VideoPlay'" :tip="follow ? '暂停实时跟随' : '开启实时跟随（每 3 秒静默拉取新位点）'" show-text @click="toggleFollow">{{ follow ? "暂停跟随" : "实时跟随" }}</ReButton>
          <ReButton size="small" icon="Refresh" tip="重新回读全局数据" show-text :loading="loading" @click="reload(false)">刷新</ReButton>
          <ReButton size="small" icon="Download" tip="按当前筛选导出 CSV" show-text :loading="exporting" @click="exportCsv">导出 CSV</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">最大位点</span>
            <span class="dl-hero-stat__value">{{ overview?.maxSeq ?? "—" }}</span>
            <span class="dl-hero-stat__hint">最新受理位点</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">命中事件</span>
            <span class="dl-hero-stat__value is-brand">{{ pageTotal }}</span>
            <span class="dl-hero-stat__hint">已扫描 {{ scanned }} 条</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">有效分片</span>
            <span class="dl-hero-stat__value">{{ nonEmptyShards.length }}</span>
            <span class="dl-hero-stat__hint">{{ lastRefreshAt ? `更新于 ${lastRefreshAt}` : "共 " + (overview?.shardTables?.length ?? 0) + " 张" }}</span>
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
      <!-- 筛选台 -->
      <section class="dl-card dl-gdata-filter dl-enter" aria-label="全局数据筛选">
        <header class="dl-card__head">
          <h3 class="dl-card__title">筛选条件 <small>{{ activeFilterCount ? `已启用 ${activeFilterCount} 项` : "未限制 · 全部数据" }}</small></h3>
          <span class="dl-card__spacer" />
          <ReButton size="small" icon="RefreshLeft" tip="清空所有筛选条件" show-text @click="clearFilters">清空筛选</ReButton>
        </header>
        <div class="dl-gdata-filter__body">
          <label class="dl-gdata-field">
            <span>服务</span>
            <ElSelect v-model="serviceId" filterable placeholder="全部服务" aria-label="按服务筛选" style="width: 200px" @change="applyFilters">
              <ElOption label="全部服务" value="" />
              <ElOption v-for="item in serviceOptions" :key="item.value" :label="item.label" :value="item.value" />
            </ElSelect>
          </label>
          <label class="dl-gdata-field">
            <span>管线</span>
            <ElSelect v-model="pipelineId" filterable placeholder="全部管线" aria-label="按管线筛选" style="width: 200px" @change="applyFilters">
              <ElOption label="全部管线" value="" />
              <ElOption v-for="item in pipelineOptions" :key="item.value" :label="item.label" :value="item.value" />
            </ElSelect>
          </label>
          <label class="dl-gdata-field is-grow">
            <span>关键字（追踪标识 / 来源 / 主题 / 载荷）</span>
            <ElInput v-model="keyword" clearable placeholder="输入关键字即时过滤，如 traceId、source、字段名" aria-label="全局数据关键字" />
          </label>
          <label class="dl-gdata-field is-narrow">
            <span>位点从</span>
            <ElInputNumber v-model="seqFrom" :min="0" controls-position="right" placeholder="不限" />
          </label>
          <label class="dl-gdata-field is-narrow">
            <span>位点到</span>
            <ElInputNumber v-model="seqTo" :min="0" controls-position="right" placeholder="读到最新" />
          </label>
          <div class="dl-gdata-filter__actions">
            <ReButton size="small" type="primary" icon="Search" tip="按位点区间与筛选条件回读全局数据" show-text :loading="loading" @click="reload(false)">查询</ReButton>
          </div>
        </div>
        <div v-if="truncated" class="dl-gdata-banner">
          <span>数据量超过单次回读上限（{{ SCAN_PAGE_SIZE * SCAN_MAX_PAGES }} 条），当前仅扫描区间内前 {{ scanned }} 条；可缩小位点范围后再查询。</span>
        </div>
        <p class="dl-gdata-note">
          全局回读走 <code>/v2/delta-history/range-page</code>（每次 {{ SCAN_PAGE_SIZE }} 条，最多 {{ SCAN_MAX_PAGES }} 页），服务 / 管线 / 关键字在本地筛选；{{ follow ? "实时跟随每 3 秒静默重读一次，仅统计新增位点条数。" : "实时跟随已暂停，点右上「实时跟随」恢复。" }}
        </p>
      </section>

      <!-- 事件表 -->
      <section class="dl-card dl-gdata-table dl-enter" aria-label="全局事件列表">
        <header class="dl-gdata-table__head">
          <h3 class="dl-card__title">事件总览 <small>{{ pageTotal }} 条 · 第 {{ pageNum }} / {{ pageTotalPages || 1 }} 页</small></h3>
          <span class="dl-card__spacer" />
          <span class="dl-gdata-pager">
            <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="全局数据上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
            <span class="dl-gdata-pager__now">{{ pageNum }} / {{ pageTotalPages || 1 }}</span>
            <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="全局数据下一页" :disabled="loading || !pageTotalPages || pageNum >= pageTotalPages" @click="onPageChange(pageNum + 1)" />
          </span>
        </header>

        <div class="dl-gdata-cols" aria-hidden="true">
          <span>位点</span><span>受理时刻</span><span>服务</span><span>管线</span><span>来源 / 主题</span><span>载荷摘要</span><span />
        </div>

        <div v-if="bootstrapped && loadError" class="dl-empty dl-gdata-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">!</span>
          <h3 class="dl-empty__title">全局数据暂时不可用</h3>
          <p class="dl-empty__desc">{{ loadError }}</p>
          <ReButton size="small" type="primary" icon="Refresh" show-text @click="reload(false)">重试</ReButton>
        </div>
        <div v-else-if="!bootstrapped" class="dl-gdata-skeleton" role="status" aria-busy="true" aria-label="全局数据加载中">
          <div class="dl-skel dl-gdata-skel-row"></div>
          <div class="dl-skel dl-gdata-skel-row"></div>
          <div class="dl-skel dl-gdata-skel-row"></div>
          <div class="dl-skel dl-gdata-skel-row"></div>
        </div>
        <div v-else-if="!pageTotal" class="dl-empty dl-gdata-inline-empty">
          <span class="dl-empty__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.66 3.13 3 7 3s7-1.34 7-3V6" /><path d="M5 12v6c0 1.66 3.13 3 7 3s7-1.34 7-3v-6" /></svg>
          </span>
          <h3 class="dl-empty__title">{{ rows.length ? "没有符合筛选条件的全局事件" : "该区间内还没有历史事件" }}</h3>
          <p class="dl-empty__desc">{{ rows.length ? "调整服务 / 管线 / 关键字或点「清空筛选」回到全部数据。" : "放宽位点范围或启动数据湖服务产生事件后再查看。" }}</p>
        </div>
        <div v-else class="dl-gdata-rows" :class="{ 'is-loading': loading }">
          <article v-for="row in pageRows" :key="row.seq" class="dl-gdata-row" @click="detailRow = row">
            <span class="dl-gdata-seq dl-mono">#{{ row.seq }}</span>
            <time class="dl-gdata-time">{{ rowTime(row) }}</time>
            <span class="dl-gdata-cell"><b v-if="row.serviceId" class="dl-gdata-chip">{{ row.serviceId }}</b><i v-else>—</i></span>
            <span class="dl-gdata-cell"><b v-if="row.pipelineId" class="dl-gdata-chip is-pipe">{{ row.pipelineId }}</b><i v-else>—</i></span>
            <span class="dl-gdata-cell dl-gdata-source">
              <em v-if="row.source">{{ row.source }}</em>
              <small v-for="topic in row.topics ?? []" :key="topic">{{ topic }}</small>
              <i v-if="!row.source && !(row.topics ?? []).length">—</i>
            </span>
            <code class="dl-gdata-payload" :title="payloadText(row)">{{ payloadText(row) }}</code>
            <ReButton size="small" layout="square" icon="View" tip="查看事件详情" aria-label="查看事件详情" @click.stop="detailRow = row" />
          </article>
        </div>

        <footer v-if="bootstrapped && !loadError && pageTotal" class="dl-gdata-foot">
          <span class="dl-gdata-foot__count">命中 <b>{{ pageTotal }}</b> 条 · 已扫描 <b>{{ scanned }}</b> 条{{ activeFilterCount ? " · 已应用筛选" : "" }}</span>
          <span class="dl-card__spacer" />
          <label class="dl-gdata-pagesize">每页
            <span class="dl-select-wrap">
              <select :value="pageSize" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                <option :value="10">10 条</option>
                <option :value="20">20 条</option>
                <option :value="50">50 条</option>
              </select>
            </span>
          </label>
          <ReButton size="small" layout="square" icon="ArrowLeft" tip="上一页" aria-label="全局数据上一页(底)" :disabled="pageNum <= 1" @click="onPageChange(pageNum - 1)" />
          <ReButton size="small" layout="square" icon="ArrowRight" tip="下一页" aria-label="全局数据下一页(底)" :disabled="!pageTotalPages || pageNum >= pageTotalPages" @click="onPageChange(pageNum + 1)" />
        </footer>
      </section>
    </template>

    <!-- 事件详情抽屉 -->
    <ElDrawer v-model="detailOpen" title="事件详情" size="560px">
      <template v-if="detailRow">
        <div class="dl-gdata-detail-head">
          <span class="dl-pill dl-pill--brand"><i />位点 {{ detailRow.seq }}</span>
          <span class="dl-pill dl-pill--muted">{{ detailRow.source || "未知来源" }}</span>
          <span class="dl-pill dl-pill--muted">{{ detailRow.ingestTime || "—" }}</span>
        </div>
        <dl class="dl-gdata-detail">
          <div><dt>追踪</dt><dd class="dl-mono">{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>服务</dt><dd>{{ detailRow.serviceId || "—" }}</dd></div>
          <div><dt>管线</dt><dd>{{ detailRow.pipelineId || "—" }}</dd></div>
          <div><dt>来源</dt><dd>{{ detailRow.source || "—" }}</dd></div>
          <div><dt>主题</dt><dd>{{ (detailRow.topics ?? []).join("、") || "—" }}</dd></div>
          <div><dt>事件时刻</dt><dd>{{ detailRow.eventTime || "—" }}</dd></div>
          <div><dt>受理时刻</dt><dd>{{ detailRow.ingestTime || "—" }}</dd></div>
        </dl>
        <div class="dl-gdata-json-block">
          <h4>业务数据（payload）</h4>
          <pre class="dl-gdata-json">{{ JSON.stringify(detailRow.payload ?? {}, null, 2) }}</pre>
        </div>
        <div class="dl-gdata-json-block">
          <h4>原文（raw）</h4>
          <pre class="dl-gdata-json">{{ detailRow.raw == null ? "—" : JSON.stringify(detailRow.raw, null, 2) }}</pre>
        </div>
      </template>
    </ElDrawer>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-gdata { height: 100%; min-height: 0; overflow: auto; }

/* 筛选台 */
.dl-gdata-filter { overflow: hidden; }
.dl-gdata-filter__body { display: flex; align-items: flex-end; flex-wrap: wrap; gap: var(--dl-space-3); width: 100%; min-width: 0; padding: var(--dl-space-3) var(--dl-space-4) var(--dl-space-2); }
.dl-gdata-field { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; font-weight: 600; color: var(--text-tertiary); min-width: 0; }
.dl-gdata-field.is-grow { flex: 1 1 260px; min-width: 220px; }
.dl-gdata-field.is-grow :deep(.el-input) { width: 100%; }
.dl-gdata-field.is-narrow :deep(.el-input-number) { width: 136px; }
.dl-gdata-filter__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.dl-gdata-banner { margin: 0 16px 8px; padding: 8px 12px; border-radius: var(--radius-md); border: 1px solid var(--border-subtle); border-left: 3px solid var(--status-warning); background: var(--bg-fill); color: var(--text-secondary); font-size: 11.5px; line-height: 1.55; }
.dl-gdata-note { margin: 0; padding: 0 16px 13px; font-size: 11.5px; line-height: 1.6; color: var(--text-tertiary); }
.dl-gdata-note code { font-family: var(--font-family-mono); color: var(--text-secondary); }

/* 事件表 */
.dl-gdata-table { display: flex; flex-direction: column; overflow: hidden; }
.dl-gdata-table__head { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex-wrap: wrap; padding: var(--dl-space-3) var(--dl-space-4); border-bottom: 1px solid var(--border-subtle); }
.dl-gdata-pager { display: inline-flex; align-items: center; gap: 8px; }
.dl-gdata-pager__now { min-width: 48px; text-align: center; font-size: 11.5px; font-weight: 650; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.dl-gdata-cols,
.dl-gdata-row {
  display: grid;
  grid-template-columns: 72px 156px minmax(84px, 0.75fr) minmax(84px, 0.75fr) minmax(100px, 0.9fr) minmax(0, 1.7fr) 34px;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
}
.dl-gdata-cols { height: 32px; font-size: 10.5px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-tertiary); background: var(--bg-fill); border-bottom: 1px solid var(--border-subtle); }
.dl-gdata-rows { transition: opacity 150ms var(--ease-out); }
.dl-gdata-rows.is-loading { opacity: 0.55; pointer-events: none; }
.dl-gdata-row { min-height: 46px; padding-top: 8px; padding-bottom: 8px; cursor: pointer; border-bottom: 1px solid var(--border-subtle); transition: background var(--duration-fast) var(--ease-out); }
.dl-gdata-row:last-child { border-bottom: none; }
.dl-gdata-row:hover { background: var(--bg-hover); }
.dl-gdata-seq { display: inline-flex; align-items: center; justify-content: center; height: 22px; padding: 0 6px; border-radius: 6px; background: var(--brand-50); color: var(--brand-600); font-size: 11px; font-weight: 700; }
.dl-gdata-time { font-size: 11px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dl-gdata-cell { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; font-size: 11.5px; color: var(--text-secondary); }
.dl-gdata-cell i { font-style: normal; color: var(--text-tertiary); }
.dl-gdata-chip { display: inline-flex; align-items: center; height: 22px; max-width: 100%; padding: 0 8px; border-radius: 999px; border: 1px solid var(--brand-300); background: var(--brand-50); color: var(--brand-600); font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dl-gdata-chip.is-pipe { border-color: var(--border-default); background: var(--bg-fill); color: var(--text-secondary); }
.dl-gdata-source em { font-style: normal; font-family: var(--font-family-mono); font-size: 11px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.dl-gdata-source small { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-tertiary); font-size: 10.5px; }
.dl-gdata-payload { display: block; padding: 5px 9px; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: 11px; line-height: 1.5; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-gdata-inline-empty { border: none; margin: 16px; }
.dl-gdata-skeleton { padding: var(--dl-space-4); display: flex; flex-direction: column; gap: var(--dl-space-2); }
.dl-gdata-skel-row { height: 42px; border-radius: var(--radius-md); }
.dl-gdata-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 11px 16px; border-top: 1px solid var(--border-subtle); background: var(--bg-container); }
.dl-gdata-foot__count { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.dl-gdata-foot__count b { color: var(--text-primary); font-weight: 700; }
.dl-gdata-pagesize { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-tertiary); }
.dl-gdata-pagesize select { height: 30px; font-size: 11.5px; }

/* 抽屉 */
.dl-gdata-detail-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border-subtle); }
.dl-gdata-detail { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0 0 16px; }
.dl-gdata-detail div { display: flex; gap: 8px; min-width: 0; }
.dl-gdata-detail dt { flex: 0 0 64px; font-size: 12px; color: var(--text-tertiary); }
.dl-gdata-detail dd { margin: 0; font-size: 12.5px; color: var(--text-primary); word-break: break-all; }
.dl-gdata-json-block { margin-bottom: 14px; }
.dl-gdata-json-block h4 { margin: 0 0 6px; font-size: 12px; font-weight: 650; color: var(--text-secondary); }
.dl-gdata-json { margin: 0; padding: 12px; border-radius: var(--radius-md); border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; max-height: 320px; overflow: auto; }

@media (max-width: 1100px) {
  .dl-gdata-cols { display: none; }
  .dl-gdata-row { grid-template-columns: 72px minmax(0, 1fr) 34px; row-gap: 6px; }
  .dl-gdata-row > :nth-child(2), .dl-gdata-row > :nth-child(3), .dl-gdata-row > :nth-child(4), .dl-gdata-row > :nth-child(5), .dl-gdata-row > :nth-child(6) { grid-column: 2; }
  .dl-gdata-row > :nth-child(7) { grid-column: 3; grid-row: 1; }
  .dl-gdata-row > :nth-child(1) { grid-column: 1; grid-row: 1; align-self: start; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-gdata-row, .dl-gdata-rows { transition: none; }
}
</style>
