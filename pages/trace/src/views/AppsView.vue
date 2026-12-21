<script setup lang="ts">
/**
 * 应用实例：GET /v2/logger/apps。
 * errorCount > 0 的实例在应用列挂「异常」标签、错误数红色加粗（行级高亮）；
 * lastSeen 用 ReTime 组件展示（绝对时间 + 中文相对时间）；状态只表述近期上报，不推断服务发现在线；
 * 点应用名下钻到日志检索页（有错误的实例预置 level=ERROR）；错误数 > 0 的错误数同样可点下钻；
 * 支持应用/实例关键字过滤、按错误数/日志数/最近上报排序、手动刷新与 30s 可选自动刷新；
 * 无任何应用上报时展示接入指引（SDK 引入 + ingest 上报示例）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTime from "@repo/ui/re-time";
import { fetchApps, type LoggerAppInfo } from "../api/logger";
import { goSearch } from "../utils/navigation";
import IngestGuide from "../components/IngestGuide.vue";
import { ReLink } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReSwitch from "@repo/ui/re-switch";
import ReErrorState from "@repo/ui/re-error-state";

/** 超过该时长未上报视为近期无上报（灰显） */
const RECENT_REPORT_MS = 5 * 60 * 1000;

const rows = ref<LoggerAppInfo[]>([]);
const loading = ref(false);
const loadError = ref("");
/** 接入指引常驻展开（有数据时可手动打开；无数据时空态区自动展示） */
const guideOpen = ref(false);
/** ReTable 内置搜索的过滤值；本地数据模式表格不自动过滤，由页面 watch 后自行计算 */
const searchModel = ref<Record<string, unknown>>({});

const columns: ReTableColumn[] = [
  { prop: "app", label: "应用", minWidth: 200 },
  { prop: "instance", label: "实例", minWidth: 220, showOverflowTooltip: true },
  { prop: "lastSeen", label: "最近上报", width: 150 },
  { prop: "eventCount", label: "日志数", width: 120 },
  { prop: "errorCount", label: "错误数", width: 120 },
];

const filteredRows = computed<LoggerAppInfo[]>(() => {
  const kw = String(searchModel.value.keyword ?? "").trim().toLowerCase();
  if (!kw) return rows.value;
  return rows.value.filter((row) => `${row.app ?? ""}\n${row.instance ?? ""}`.toLowerCase().includes(kw));
});

/** /apps may contain both app summaries (no instance) and per-instance rows. */
const instanceRows = computed(() => rows.value.filter((row) => Boolean(row.instance)));
const summaryRows = computed(() => rows.value.filter((row) => !row.instance));
const errorTotal = computed(() => {
  const source = summaryRows.value.length > 0 ? summaryRows.value : instanceRows.value;
  return source.reduce((sum, row) => sum + (Number(row.errorCount) || 0), 0);
});

/** 近期上报数：仅统计时间戳可解析且落在阈值内的实例，不代表服务发现在线。 */
const recentlyReportedCount = computed(() => instanceRows.value.filter((row) => hasRecentReport(row)).length);

/** 排序：默认保持后端顺序；支持按错误数 / 日志数 / 最近上报降序（本地数据模式，无需后端参数） */
type SortKey = "default" | "errorCount" | "eventCount" | "lastSeen";
const sortOptions: Array<{ value: SortKey; label: string }> = [
  { value: "default", label: "默认排序" },
  { value: "errorCount", label: "错误数最多" },
  { value: "eventCount", label: "日志数最多" },
  { value: "lastSeen", label: "最近上报在前" },
];

/** lastSeen → 毫秒时间戳（不可解析按 0，沉底） */
function lastSeenMs(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  const ts = typeof raw === "number" || /^\d+$/.test(String(raw)) ? Number(raw) : Date.parse(String(raw));
  return Number.isFinite(ts) ? ts : 0;
}

const sortedRows = computed<LoggerAppInfo[]>(() => {
  const sortKey = String(searchModel.value.sort ?? "default") as SortKey;
  if (sortKey === "default") return filteredRows.value;
  const list = [...filteredRows.value];
  if (sortKey === "lastSeen") {
    list.sort((a, b) => lastSeenMs(b.lastSeen) - lastSeenMs(a.lastSeen));
  } else {
    const key = sortKey;
    list.sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0));
  }
  return list;
});

const router = useRouter();
const route = useRoute();

/** 筛选 URL 同步：setup 恢复 keyword/sort，变更后回写（空值不进 query） */
let syncingAppsFromRoute = false;
function syncAppsQueryToUrl(): void {
  if (syncingAppsFromRoute) return;
  const query: Record<string, string> = {};
  const keyword = String(searchModel.value.keyword ?? "").trim();
  const sort = String(searchModel.value.sort ?? "");
  if (keyword) query.keyword = keyword;
  if (sort && sort !== "default") query.sort = sort;
  void router.replace({ query }).catch(() => {});
}

function presetAppsFromRoute(): void {
  syncingAppsFromRoute = true;
  try {
    const query = route.query;
    const keyword = String(query.keyword ?? "");
    const sort = String(query.sort ?? "");
    searchModel.value = {
      ...searchModel.value,
      ...(keyword ? { keyword } : {}),
      ...(sort && sortOptions.some((item) => item.value === sort) ? { sort } : {}),
    };
  } finally {
    syncingAppsFromRoute = false;
  }
}
presetAppsFromRoute();

watch(searchModel, () => syncAppsQueryToUrl(), { deep: true });

function hasRecentReport(row: LoggerAppInfo): boolean {
  const ts = lastSeenMs(row.lastSeen);
  return ts > 0 && Date.now() - ts <= RECENT_REPORT_MS;
}

/** 行下钻：跳检索页按该应用/实例查日志；有错误的实例预置 level=ERROR */
function drillToSearch(row: LoggerAppInfo): void {
  goSearch(router, {
    app: row.app || undefined,
    instance: row.instance || undefined,
    level: Number(row.errorCount) > 0 ? "ERROR" : undefined,
  });
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    rows.value = (await fetchApps()) ?? [];
  } catch (cause) {
    loadError.value = cause instanceof Error ? cause.message : "应用实例加载失败";
  } finally {
    loading.value = false;
  }
}

/** 自动刷新：30s 轮询 /v2/logger/apps；开关关闭或组件卸载时清理定时器 */
const autoRefresh = ref(false);
const REFRESH_INTERVAL_MS = 30_000;
let autoTimer: ReturnType<typeof setInterval> | null = null;

watch(autoRefresh, (on) => {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  if (on) {
    autoTimer = setInterval(() => void load(), REFRESH_INTERVAL_MS);
  }
});

onMounted(load);

onBeforeUnmount(() => {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
});
</script>

<template>
  <div class="apps-view logger-scope">
    <ReErrorState
      v-if="loadError"
      size="compact"
      :description="`应用实例加载失败：${loadError}`"
      retry-text="重试"
      @retry="load"
    >
      <template #action>
        <ReButton size="small" plain :aria-expanded="guideOpen" @click="guideOpen = !guideOpen">接入指南</ReButton>
        <ReButton size="small" plain :loading="loading" @click="load">刷新</ReButton>
      </template>
    </ReErrorState>
    <!-- 空态接入指引：尚无任何应用上报时，给出 SDK 引入与 ingest 上报示例，引导接入；
         有数据时可通过工具条「接入指南」手动打开，内容与空态共用同一组件 -->
    <IngestGuide v-else-if="(!loading && rows.length === 0) || guideOpen" class="apps-guide" />
    <ReTable
      v-model:search-model="searchModel"
      :columns="columns"
      :data="sortedRows"
      :loading="loading"
      :layout-table="{ fill: true }"
      :search-collapsible="false"
      :search-default-collapsed="false"
      :layout-switch="false"
       :search="{ filters: [
         { key: 'keyword', type: 'input', label: '关键字', placeholder: '过滤应用 / 实例' },
         { key: 'sort', type: 'select', label: '排序', options: sortOptions },
       ] }"
      :config="{ pagination: { hideOnSinglePage: true, hideWhenEmpty: true } }"
    >
      <template #toolbar>
        <div class="apps-summary">
          <span>实例 {{ instanceRows.length }}</span>
          <span :title="`最近 ${RECENT_REPORT_MS / 60000} 分钟有日志上报；不代表服务发现在线`">近期上报 {{ recentlyReportedCount }}</span>
          <span :class="{ 'is-error': errorTotal > 0 }">错误总数 {{ errorTotal }}</span>
          <span class="apps-refresh">
            <ReSwitch v-model="autoRefresh" size="small" aria-label="30 秒自动刷新" />
            <span class="refresh-label">30s 自动刷新</span>
          </span>
          <ReButton size="small" plain :aria-expanded="guideOpen" @click="guideOpen = !guideOpen">接入指南</ReButton>
          <ReButton size="small" plain :loading="loading" @click="load">刷新</ReButton>
        </div>
      </template>
      <template #col-app="{ row }">
        <span class="app-cell">
          <ReLink type="primary" underline="never" class="app-link" @click="drillToSearch(row)">
            {{ row.app || "-" }}
          </ReLink>
          <ReTag v-if="Number(row.errorCount) > 0" type="danger" size="small" effect="light">异常</ReTag>
        </span>
      </template>
      <template #col-instance="{ row }">
        <span :class="{ 'is-inactive': !hasRecentReport(row) }">{{ row.instance || "-" }}</span>
      </template>
      <template #col-lastSeen="{ row }">
        <ReTime
          :value="row.lastSeen"
          format="YYYY-MM-DD HH:mm"
          relative
          placeholder="-"
          :class="{ 'is-inactive': !hasRecentReport(row) }"
        />
      </template>
      <template #col-errorCount="{ row }">
        <span
          class="error-count"
          :class="{ 'is-error': Number(row.errorCount) > 0, 'is-clickable': Number(row.errorCount) > 0 }"
          :title="Number(row.errorCount) > 0 ? '下钻查看该实例 ERROR 日志' : ''"
          @click="Number(row.errorCount) > 0 && drillToSearch(row)"
        >{{ row.errorCount ?? 0 }}</span>
      </template>
    </ReTable>
  </div>
</template>

<style scoped>
.app-link {
  font-weight: 500;
}

.is-inactive {
  color: var(--el-text-color-disabled);
}

/* ReTime 主行/相对行各自上色，近期无上报时一并灰显。 */
.is-inactive :deep(.re-time__main),
.is-inactive :deep(.re-time__relative) {
  color: var(--el-text-color-disabled);
}
</style>
