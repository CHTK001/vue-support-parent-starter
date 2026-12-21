<script setup lang="ts">
/**
 * 日志检索：ReTable 内置 ReSearch 过滤 + /v2/logger/events cursor 分页 + 日志视图详情。
 *
 * cursor 分页与 ReTable 的 page 分页映射：
 *   - cursorByPage[page] = 取第 page 页要带的 cursor（第 1 页为空串）；
 *   - 每次响应把 next cursor 记到 cursorByPage[page + 1]；
 *   - 后端 cursor 为空串 = 没有更多（total 用「已见条数 + 是否还有下一页」合成，
 *     让分页器在 cursor 耗尽前始终认为还有下一页）；
 *   - 每次搜索/重置清空游标链；不在第一页时先跳回第 1 页再取数。
 *
 * 输入过滤条件走「草稿 / 提交」两态；应用页签与级别快捷过滤即时提交，避免草稿状态与页签视觉状态分离。
 *
 * 已提交条件回写 URL（app/instance/level/keyword/traceId/startTs/endTs）：刷新 / 分享链接不丢
 * 筛选条件；工具条提供时间范围快捷项（15分钟 / 1小时 / 3小时 / 6小时 / 24小时 / 7天 / 今天，
 * 点中高亮、手动改时间即清除）与「复制链接」；消息 / Logger 按已提交关键字命中高亮。
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn, ReTableLoader, ReTableSearchConfig } from "@repo/ui/re-table";
import { ElMessage } from "element-plus";
import { LOG_LEVELS, fetchApps, fetchEvents, type LoggerAppInfo, type LoggerEvent } from "../api/logger";
import { formatTs } from "../utils/format";
import { goTrace as goTraceRoute } from "../utils/navigation";
import { effectiveTraceId, traceProviderOf } from "../utils/traceId";
import TraceEventDetail from "../components/TraceEventDetail.vue";
import CopyButton from "../components/CopyButton.vue";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";

interface SearchQuery {
  app: string;
  instance: string;
  levels: string[];
  keyword: string;
  traceId: string;
  /** 精确 Logger 名；空为不过滤 */
  logger: string;
  /** 只看带有效链路标识的事件 */
  hasTrace: boolean;
  range: [number, number] | null;
}

const route = useRoute();
const router = useRouter();
/** 内置搜索区草稿值（v-model:search-model） */
const searchModel = ref<Record<string, unknown>>({ app: "", instance: "", levels: [], keyword: "", traceId: "", logger: "", hasTrace: false, range: null });
/** 已提交的查询快照：点搜索/重置才更新（loader 闭包读取） */
const submitted = ref<SearchQuery>({ app: "", instance: "", levels: [], keyword: "", traceId: "", logger: "", hasTrace: false, range: null });
const page = ref(1);
const apps = ref<LoggerAppInfo[]>([]);
const appsLoaded = ref(false);
const tableRef = ref<{ reload: () => void; goto: (page?: number) => void } | null>(null);
const expandedRows = ref<Set<string>>(new Set());
/** 当前页已加载事件（导出只导当前页可见数据，不在前端另行全量拉取） */
const currentPageEvents = ref<LoggerEvent[]>([]);
/** 检索失败文案：页内错误区展示并提供重试，避免长期停在“正在加载更多…” */
const searchError = ref("");
const searchLoading = ref(false);
const exporting = ref(false);
let searchController: AbortController | null = null;
const SEARCH_TIMEOUT_MS = 90_000;
/**
 * 首次进入（链接没带任何条件）的缺省时间窗：最近 24 小时。
 *
 * <p>此前缺省不带时间范围、也不触发检索，进入页面只有一片空态，用户得先点一次
 * 「搜索」才知道页面能不能用（2026-12-17 验收实测）。24 小时是「一定有日志、
 * 又不会把全库扫一遍」的折中；它不是筛选条件，所以不写进 URL。</p>
 */
const DEFAULT_RANGE_MINUTES = 1440;
/** 已提交条件摘要：工具条上方常驻展示，逐项可清除（避免草稿与已提交混淆）。 */
const activeConditionChips = computed<Array<{ key: string; label: string }>>(() => {
  const q = submitted.value;
  const chips: Array<{ key: string; label: string }> = [];
  if (q.app) chips.push({ key: "app", label: `应用 ${q.app}` });
  if (q.instance) chips.push({ key: "instance", label: `实例 ${q.instance}` });
  q.levels.forEach((lv) => chips.push({ key: `level:${lv}`, label: lv }));
  if (q.keyword) chips.push({ key: "keyword", label: `关键字 ${q.keyword}` });
  if (q.logger) chips.push({ key: "logger", label: `Logger ${q.logger}` });
  if (q.traceId) chips.push({ key: "traceId", label: `TraceId ${q.traceId}` });
  if (q.hasTrace) chips.push({ key: "hasTrace", label: "仅带链路" });
  if (q.range) chips.push({ key: "range", label: `时间 ${formatTs(q.range[0], true)} ~ ${formatTs(q.range[1], true)}` });
  return chips;
});

/** 空态文案：区分「正在检索」「时间窗内没有日志」「筛选无命中」，避免只显示一句「暂无数据」 */
const emptyText = computed<string>(() => {
  if (searchLoading.value) return "正在检索日志…";
  if (searchError.value) return "检索失败，可按提示重试";
  const range = submitted.value.range;
  if (range) {
    return `所选时间范围内没有日志（${formatTs(range[0], true)} ~ ${formatTs(range[1], true)}），可放宽时间范围后重试`;
  }
  return "暂无日志；可设置时间范围或筛选条件后重新检索";
});

function clearConditionChip(key: string): void {
  const next = { ...searchModel.value };
  if (key === "app") { next.app = ""; next.instance = ""; }
  else if (key === "instance") next.instance = "";
  else if (key.startsWith("level:")) {
    const lv = key.slice("level:".length);
    next.levels = (Array.isArray(next.levels) ? [...(next.levels as string[])] : []).filter((item) => item !== lv);
  } else if (key === "keyword") next.keyword = "";
  else if (key === "logger") next.logger = "";
  else if (key === "traceId") next.traceId = "";
  else if (key === "hasTrace") next.hasTrace = "";
  else if (key === "range") next.range = null;
  searchModel.value = next;
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

/** 列表密度：comfortable=双行视图，compact=紧凑单行 */
const density = ref<"comfortable" | "compact">("comfortable");
const DENSITY_STORAGE_KEY = "logger:search:density";
try {
  const savedDensity = localStorage.getItem(DENSITY_STORAGE_KEY);
  if (savedDensity === "compact" || savedDensity === "comfortable") density.value = savedDensity;
} catch {
  // localStorage 不可用时保持默认密度
}
watch(density, (value) => {
  try {
    localStorage.setItem(DENSITY_STORAGE_KEY, value);
  } catch {
    // 隐私模式等场景下静默忽略
  }
});

const cursorByPage = new Map<number, string>();
let queryGeneration = 0;

const columns: ReTableColumn[] = [
  { prop: "ts", label: "时间", width: 170 },
  { prop: "level", label: "级别", width: 96 },
  { prop: "app", label: "应用", width: 150, showOverflowTooltip: true },
  { prop: "instance", label: "实例", width: 150, showOverflowTooltip: true },
  { prop: "logger", label: "Logger", minWidth: 200, showOverflowTooltip: true },
  { prop: "message", label: "消息", minWidth: 320, showOverflowTooltip: true },
];

/**
 * ReTable may restore a cached page number, but cursor tokens only live in this component.
 * Rebuild the cursor chain after a full reload before requesting the restored page.
 */
async function cursorForPage(
  targetPage: number,
  pageSize: number,
  query: SearchQuery,
  generation: number,
  signal?: AbortSignal,
): Promise<string | null> {
  if (targetPage <= 1) return "";
  for (let previousPage = 1; previousPage < targetPage; previousPage += 1) {
    const nextPage = previousPage + 1;
    if (cursorByPage.has(nextPage)) {
      if (!cursorByPage.get(nextPage)) return "";
      continue;
    }
    const previousCursor = previousPage === 1 ? "" : cursorByPage.get(previousPage) ?? "";
    const response = await fetchEvents({
      cursor: previousCursor,
      limit: pageSize,
      app: query.app || undefined,
      instance: query.instance || undefined,
      level: query.levels,
      keyword: query.keyword || undefined,
      traceId: query.traceId || undefined,
      logger: query.logger || undefined,
      hasTrace: query.hasTrace ? true : undefined,
      startTs: query.range?.[0],
      endTs: query.range?.[1],
    }, signal, SEARCH_TIMEOUT_MS);
    if (generation !== queryGeneration) return null;
    const nextCursor = response.cursor ?? "";
    cursorByPage.set(nextPage, nextCursor);
    if (!nextCursor) return "";
  }
  return cursorByPage.get(targetPage) ?? "";
}

/** 不把时间、消息等业务字段当作稳定 id：相同日志可能合法地出现多次。 */
function naturalEventKey(row: Record<string, unknown>): string {
  return [row.ts, row.level, row.app, row.instance, row.thread, row.logger, row.message]
    .map((item) => String(item ?? ""))
    .join("|");
}

const loader: ReTableLoader = async ({ page: requestedPage, pageSize }) => {
  const query = submitted.value;
  const generation = queryGeneration;
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  searchLoading.value = true;
  searchError.value = "";
  try {
    let targetPage = requestedPage;
    const cursor = await cursorForPage(requestedPage, pageSize, query, generation, controller.signal);
    if (generation !== queryGeneration || cursor === null) return { total: 0, items: [] };
    if (requestedPage > 1 && !cursor) {
      // The saved page may no longer exist after events were cleared or expired.
      // Return to page 1 instead of showing first-page data under a stale page number.
      targetPage = 1;
      page.value = 1;
      cursorByPage.clear();
    }
    const resp = await fetchEvents({
      cursor,
      limit: pageSize,
      app: query.app || undefined,
      instance: query.instance || undefined,
      level: query.levels,
      keyword: query.keyword || undefined,
      traceId: query.traceId || undefined,
      logger: query.logger || undefined,
      hasTrace: query.hasTrace ? true : undefined,
      startTs: query.range?.[0],
      endTs: query.range?.[1],
    }, controller.signal, SEARCH_TIMEOUT_MS);
    if (generation !== queryGeneration) return { total: 0, items: [] };
    cursorByPage.set(targetPage + 1, resp.cursor ?? "");
    const items = (resp.items ?? []).map((item, index) => ({
      ...item,
      // ReTableView.rowKey is a field name, so keep the UI-only key on each record.
      // Page + item index preserves distinct duplicate events without changing the API data.
      __rowKey: `${targetPage}:${index}:${naturalEventKey(item)}`,
    }));
    currentPageEvents.value = (resp.items ?? []) as LoggerEvent[];
    const seen = (targetPage - 1) * pageSize + items.length;
    // cursor 分页没有总数：还有下一页时把 total 抬高一页，驱动分页器继续
    const total = resp.cursor ? seen + 1 : seen;
    return { total, items };
  } catch (cause) {
    if (generation === queryGeneration) {
      const aborted = controller.signal.aborted;
      searchError.value = aborted
        ? `日志检索超过 ${Math.round(SEARCH_TIMEOUT_MS / 1000)} 秒，已停止等待；可缩小时间范围或重试`
        : cause instanceof Error ? cause.message : "日志检索失败";
    }
    return { total: 0, items: [] };
  } finally {
    if (generation === queryGeneration) searchLoading.value = false;
  }
};

/** 关键字命中切片：按「已提交」关键字（不区分大小写）切分文本，命中段标 hit（纯文本切片渲染，不用 v-html 防注入） */
function highlightSegments(text: unknown): Array<{ text: string; hit: boolean }> {
  const raw = String(text ?? "");
  const kw = submitted.value.keyword.trim();
  if (!raw || !kw) return [{ text: raw, hit: false }];
  const lower = raw.toLowerCase();
  const needle = kw.toLowerCase();
  const out: Array<{ text: string; hit: boolean }> = [];
  let from = 0;
  while (from < raw.length) {
    const at = lower.indexOf(needle, from);
    if (at < 0) {
      out.push({ text: raw.slice(from), hit: false });
      break;
    }
    if (at > from) out.push({ text: raw.slice(from, at), hit: false });
    out.push({ text: raw.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  return out;
}

/** 日志视图行身份：同一页内允许相同消息并存，不使用数组下标作为唯一键。 */
function rowKey(row: Record<string, unknown>): string {
  return String(row.__rowKey ?? naturalEventKey(row));
}

function isExpanded(row: Record<string, unknown>): boolean {
  return expandedRows.value.has(rowKey(row));
}

function toggleExpanded(row: Record<string, unknown>): void {
  const key = rowKey(row);
  const next = new Set(expandedRows.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expandedRows.value = next;
}

/** 应用页签：汇总行优先，兼容 /apps 同时返回应用行与实例行的契约。 */
const appTabOptions = computed(() => {
  const appNames = Array.from(new Set(apps.value.map((item) => String(item.app ?? "")).filter(Boolean)));
  return appNames.map((app) => {
    const appRows = apps.value.filter((item) => String(item.app ?? "") === app);
    const summary = appRows.find((item) => !item.instance) ?? appRows[0];
    return {
      app,
      eventCount: Number(summary?.eventCount ?? 0),
      errorCount: Number(summary?.errorCount ?? 0),
    };
  });
});

/** 实例选项：草稿里选中应用时只列该应用实例，未选应用时列全部 */
const instanceOptions = computed<string[]>(() => {
  const draftApp = String(searchModel.value.app ?? "");
  const list = draftApp ? apps.value.filter((item) => item.app === draftApp) : apps.value;
  const options = list.map((item) => item.instance || "").filter(Boolean);
  // The directory endpoint may expose only app summaries. Keep a URL-preset or
  // submitted instance selectable even when that instance is absent from it.
  if (submitted.value.app === draftApp && submitted.value.instance) options.push(submitted.value.instance);
  return Array.from(new Set(options));
});

/** 应用页签切换即提交筛选，避免在应用维度保留另一套草稿态。 */
function onAppTabClick(app: string): void {
  if (submitted.value.app === app && !submitted.value.instance) return;
  searchModel.value = { ...searchModel.value, app, instance: "" };
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

function toggleLevel(level: string): void {
  const levels = submitted.value.levels.includes(level)
    ? submitted.value.levels.filter((item) => item !== level)
    : [...submitted.value.levels, level];
  searchModel.value = { ...searchModel.value, levels };
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

function levelInitial(level: string): string {
  return level === "WARN" ? "W" : level.slice(0, 1);
}

function levelClass(level: unknown): string {
  const normalized = String(level ?? "INFO").toUpperCase();
  return LOG_LEVELS.includes(normalized) ? normalized.toLowerCase() : "unknown";
}

function originLabel(row: Record<string, unknown>): string {
  const app = String(row.app || "-");
  const instance = String(row.instance || "");
  return instance ? `${app} / ${instance}` : app;
}

function shortTraceId(value: unknown): string {
  const traceId = String(value ?? "");
  if (traceId.length <= 14) return traceId;
  return `${traceId.slice(0, 8)}…${traceId.slice(-4)}`;
}

/** 行内链路短码：OTel 优先，与后端聚合/effectiveTraceId 同口径 */
function rowTraceShort(row: Record<string, unknown>): string {
  return shortTraceId(effectiveTraceId(row as LoggerEvent));
}

/** 链路来源短标签（行内元数据区分），无标识返回空 */
function rowTraceProvider(row: Record<string, unknown>): string {
  const provider = traceProviderOf(row as LoggerEvent);
  if (provider === "opentelemetry") return "OTel";
  if (provider === "skywalking") return "SW";
  return "";
}

onMounted(async () => {
  try {
    apps.value = (await fetchApps()) ?? [];
  } catch {
    apps.value = [];
  } finally {
    appsLoaded.value = true;
  }
});

/** 草稿应用变化收窄实例选项：失效实例过滤复位 */
watch(
  () => [searchModel.value.app, appsLoaded.value] as const,
  () => {
    if (!appsLoaded.value) return;
    const draftInstance = String(searchModel.value.instance ?? "");
    if (draftInstance && !instanceOptions.value.includes(draftInstance)) {
      searchModel.value = { ...searchModel.value, instance: "" };
    }
  },
);

/** 内置搜索区配置；级别由终端式快捷按键控制，日期范围保持毫秒精度。 */
const searchFilters = computed<ReTableSearchConfig>(() => ({
  filters: [
    {
      key: "instance",
      label: "实例",
      type: "select",
      placeholder: "全部实例",
      options: instanceOptions.value.map((ins) => ({ label: ins, value: ins })),
    },
    { key: "keyword", label: "关键字", type: "input", placeholder: "消息 / Logger 子串" },
    { key: "logger", label: "Logger精确", type: "input", placeholder: "精确 Logger 名", attrs: { class: "logger-mono-input" } },
    { key: "traceId", label: "TraceId", type: "input", placeholder: "链路追踪标识", attrs: { class: "logger-mono-input" } },
    { key: "hasTrace", label: "仅带链路", type: "select", placeholder: "全部事件", options: [{ label: "只看带链路", value: "true" }, { label: "全部事件", value: "" }] },
    {
      key: "range",
      label: "时间范围",
      type: "daterange",
      span: 2,
      attrs: { type: "datetimerange", valueFormat: "x", startPlaceholder: "开始时间", endPlaceholder: "结束时间" },
    },
  ],
}));

function snapshot(): void {
  searchController?.abort();
  searchController = null;
  searchError.value = "";
  queryGeneration += 1;
  submitted.value = {
    app: String(searchModel.value.app ?? ""),
    instance: String(searchModel.value.instance ?? ""),
    levels: Array.isArray(searchModel.value.levels) ? [...(searchModel.value.levels as string[])] : [],
    keyword: String(searchModel.value.keyword ?? ""),
    traceId: String(searchModel.value.traceId ?? ""),
    logger: String(searchModel.value.logger ?? "").trim(),
    hasTrace: searchModel.value.hasTrace === true || searchModel.value.hasTrace === "true",
    range: Array.isArray(searchModel.value.range) ? ([...searchModel.value.range] as [number, number]) : null,
  };
  cursorByPage.clear();
  expandedRows.value = new Set();
}

/** 点「搜索」：快照草稿；不在第一页时先跳回第 1 页重查（第 1 页由 ReTable 的 @search 内部自动重载） */
function doSearch(): void {
  snapshot();
  syncQueryToUrl();
  if (page.value !== 1) void tableRef.value?.goto(1);
}

/** 点「重置」：草稿已被 ReSearch 清空，快照后回第 1 页重查（重置不触发 ReTable 自动重载） */
function resetSearch(): void {
  // 重置不该变成「不限时间」的整表扫描：清空后仍按缺省窗（最近 24 小时）检索，
  // 与首次进入同一口径，避免点了重置反而长时间转圈。
  const range = searchModel.value.range;
  if (!Array.isArray(range) || range.length !== 2) {
    const end = Date.now();
    searchModel.value = { ...searchModel.value, range: [end - DEFAULT_RANGE_MINUTES * 60_000, end] };
  }
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

/** 常用筛选预设：只保存可序列化条件；时间窗用相对分钟数，应用恢复时按当前时刻重算 */
interface SearchPreset {
  name: string;
  app?: string;
  levels?: string[];
  keyword?: string;
  logger?: string;
  hasTrace?: boolean;
  /** 相对时间窗（分钟）；无则不设时间范围 */
  minutes?: number;
  today?: boolean;
}

const BUILTIN_PRESETS: SearchPreset[] = [
  { name: "近1小时错误", levels: ["ERROR"], minutes: 60 },
  { name: "近1小时警告", levels: ["WARN"], minutes: 60 },
  { name: "今天全部", today: true },
  { name: "近1小时带链路", hasTrace: true, minutes: 60 },
];

const SEARCH_PRESETS_KEY = "logger:search:presets";

function loadSearchPresets(): SearchPreset[] {
  try {
    const raw = localStorage.getItem(SEARCH_PRESETS_KEY);
    if (!raw) return [...BUILTIN_PRESETS];
    const parsed = JSON.parse(raw) as SearchPreset[];
    if (!Array.isArray(parsed)) return [...BUILTIN_PRESETS];
    const custom = parsed.filter((item) => item && typeof item.name === "string" && item.name.trim());
    return [...BUILTIN_PRESETS, ...custom];
  } catch {
    return [...BUILTIN_PRESETS];
  }
}

const searchPresets = ref<SearchPreset[]>(loadSearchPresets());

function saveSearchPresets(): void {
  try {
    const custom = searchPresets.value.filter((item) => !BUILTIN_PRESETS.some((built) => built.name === item.name));
    localStorage.setItem(SEARCH_PRESETS_KEY, JSON.stringify(custom));
  } catch {
    // 存储不可用时只保留内存态
  }
}

function applySearchPreset(preset: SearchPreset): void {
  const end = Date.now();
  let range: [number, number] | null = null;
  if (preset.today) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    range = [day.getTime(), end];
  } else if (preset.minutes) {
    range = [end - preset.minutes * 60_000, end];
  }
  searchModel.value = {
    ...searchModel.value,
    app: preset.app ?? "",
    instance: "",
    levels: preset.levels ? [...preset.levels] : [],
    keyword: preset.keyword ?? "",
    logger: preset.logger ?? "",
    hasTrace: preset.hasTrace ? "true" : "",
    traceId: "",
    range,
  };
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

function saveCurrentPreset(): void {
  const query = submitted.value;
  const name = window.prompt("预设名称", query.app ? `${query.app} 当前筛选` : "当前筛选")?.trim();
  if (!name) return;
  const preset: SearchPreset = {
    name,
    app: query.app || undefined,
    levels: query.levels.length ? [...query.levels] : undefined,
    keyword: query.keyword || undefined,
    logger: query.logger || undefined,
    hasTrace: query.hasTrace ? true : undefined,
  };
  if (query.range) {
    const spanMinutes = Math.round((query.range[1] - query.range[0]) / 60_000);
    if (spanMinutes > 0) preset.minutes = spanMinutes;
  }
  searchPresets.value = [...searchPresets.value.filter((item) => item.name !== name), preset];
  saveSearchPresets();
  ElMessage.success(`已保存预设「${name}」`);
}

function removeSearchPreset(name: string): void {
  searchPresets.value = searchPresets.value.filter((item) => item.name !== name);
  saveSearchPresets();
}

/** 已提交条件 → URL query（空条件不进，避免污染地址栏） */
function queryFromSnapshot(query: SearchQuery): Record<string, string> {
  const out: Record<string, string> = {};
  if (query.app) out.app = query.app;
  if (query.instance) out.instance = query.instance;
  if (query.levels.length > 0) out.level = query.levels.join(",");
  if (query.keyword) out.keyword = query.keyword;
  if (query.traceId) out.traceId = query.traceId;
  if (query.logger) out.logger = query.logger;
  if (query.hasTrace) out.hasTrace = "true";
  if (query.range) {
    out.startTs = String(query.range[0]);
    out.endTs = String(query.range[1]);
  }
  return out;
}

/** 已提交条件回写地址栏：刷新 / 分享链接不丢条件（replace 不产生历史记录） */
function syncQueryToUrl(): void {
  router.replace({ query: queryFromSnapshot(submitted.value) }).catch(() => {});
}

/** 当前已提交条件的可分享链接（复制到剪贴板） */
const shareUrl = computed(() => {
  const href = router.resolve({ query: queryFromSnapshot(submitted.value) }).href;
  return new URL(href, window.location.origin).href;
});

/** 导出当前页：仅导出已加载的 currentPageEvents，不额外拉取全量数据，避免内存与接口压力 */
function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadText(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function exportCurrentPage(format: "csv" | "jsonl"): void {
  const items = currentPageEvents.value;
  if (!items.length) {
    ElMessage.warning("当前页暂无可导出日志");
    return;
  }
  exporting.value = true;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    if (format === "jsonl") {
      const content = items.map((item) => JSON.stringify(item)).join("\n") + "\n";
      downloadText(`logger-page-${stamp}.jsonl`, content, "application/x-ndjson;charset=utf-8");
    } else {
      const header = ["时间", "级别", "应用", "实例", "线程", "Logger", "消息", "TraceId", "OTelTraceId", "OTelSpanId"];
      const rows = items.map((item) => [
        formatTs(item.ts, true, true),
        item.level ?? "",
        item.app ?? "",
        item.instance ?? "",
        item.thread ?? "",
        item.logger ?? "",
        item.message ?? "",
        item.traceId ?? "",
        item.otelTraceId ?? "",
        item.otelSpanId ?? "",
      ].map(csvCell).join(","));
      downloadText(`logger-page-${stamp}.csv`, [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
    }
    ElMessage.success(`已导出当前页 ${items.length} 条`);
  } catch {
    ElMessage.error("导出失败，请重试");
  } finally {
    exporting.value = false;
  }
}

/** 时间范围快捷项：今天 = 本地零点起 */
const quickRanges: Array<{ label: string; minutes?: number; today?: boolean }> = [
  { label: "最近15分钟", minutes: 15 },
  { label: "最近1小时", minutes: 60 },
  { label: "最近3小时", minutes: 180 },
  { label: "最近6小时", minutes: 360 },
  { label: "最近24小时", minutes: 1440 },
  { label: "近7天", minutes: 10080 },
  { label: "今天", today: true },
];

/**
 * 快捷项激活态：由「已提交时间范围」推导，不用组件内状态。
 *
 * <p>宿主壳的路由视图按 fullPath 重建页面组件（route.query 一变即重挂载），
 * 组件内的激活标记活不过一次检索；而「已提交范围」会经 URL 回写、并在新实例的
 * presetFromRoute 里还原。因此按范围特征匹配：分钟档看跨度（end-start），
 * 「今天」看起点是否为本地零点——刷新 / 分享链接打开时激活态同样成立。</p>
 */
const activeQuick = computed<string>(() => {
  const range = submitted.value.range;
  if (!range) return "";
  const s = Number(range[0]);
  const e = Number(range[1]);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return "";
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  if (s === midnight.getTime()) return "今天";
  const bySpan = quickRanges.find((item) => !item.today && item.minutes && e - s === item.minutes * 60_000);
  return bySpan ? bySpan.label : "";
});

/** 点快捷项：改草稿时间范围并立即按新条件检索 */
function applyQuickRange(item: { label: string; minutes?: number; today?: boolean }): void {
  const end = Date.now();
  let start: number;
  if (item.today) {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    start = day.getTime();
  } else {
    start = end - (item.minutes ?? 60) * 60_000;
  }
  searchModel.value = { ...searchModel.value, range: [start, end] };
  snapshot();
  syncQueryToUrl();
  void tableRef.value?.goto(1);
}

/** 跳链路追踪页（?traceId= 直达；宿主/独立路由前缀判定见 utils/navigation） */
function goTrace(traceId: string): void {
  goTraceRoute(router, traceId);
}

/**
 * 路由页参数预置（?app=&instance=&level=ERROR,WARN&keyword=&traceId=），有预置即自动检索。
 *
 * <p>必须在 setup 阶段同步执行：ReTable 的首批取数由其内部 useDataSource 的
 * immediate watch 驱动，发生在子组件 setup 期，早于本组件 onMounted；若等
 * onMounted 再预置，首屏已按空条件取数，URL 条件只改了草稿与快照、无人触发重查。</p>
 */
function presetFromRoute(): void {
  const query = route.query;
  const presetApp = String(query.app ?? "");
  const presetInstance = String(query.instance ?? "");
  const presetLevels = String(query.level ?? "")
    .split(",")
    .map((lv) => lv.trim())
    .filter((lv) => LOG_LEVELS.includes(lv));
  const presetKeyword = String(query.keyword ?? "");
  const presetTraceId = String(query.traceId ?? "");
  const presetLogger = String(query.logger ?? "");
  const presetHasTrace = String(query.hasTrace ?? "") === "true";
  const presetStart = Number(query.startTs ?? "");
  const presetEnd = Number(query.endTs ?? "");
  const hasRange = Number.isFinite(presetStart) && Number.isFinite(presetEnd) && presetStart > 0 && presetEnd >= presetStart;
  const draft: Record<string, unknown> = { ...searchModel.value };
  if (presetApp) draft.app = presetApp;
  if (presetInstance) draft.instance = presetInstance;
  if (presetLevels.length > 0) draft.levels = presetLevels;
  if (presetKeyword) draft.keyword = presetKeyword;
  if (presetTraceId) draft.traceId = presetTraceId;
  if (presetLogger) draft.logger = presetLogger;
  if (presetHasTrace) draft.hasTrace = "true";
  if (hasRange) draft.range = [presetStart, presetEnd];
  const hasAnyFilter = Boolean(presetApp || presetInstance || presetLevels.length > 0 || presetKeyword
    || presetTraceId || presetLogger || presetHasTrace || hasRange);
  if (!hasAnyFilter) {
    // 进入即检索：缺省窗（最近 24 小时）只在没有 URL 条件时生效，且不回写 URL
    // （无 startTs/endTs 即代表缺省窗），避免首屏触发一次宿主路由重建。
    const end = Date.now();
    draft.range = [end - DEFAULT_RANGE_MINUTES * 60_000, end];
  }
  searchModel.value = draft;
  // 首屏取数由 ReTable 内部 immediate watch 驱动，这里同步提交快照（含缺省时间窗），
  // 否则第一次请求拿的是空条件。
  snapshot();
}
presetFromRoute();

</script>

<template>
  <div class="search-view logger-scope">
    <div class="search-workspace">
      <section class="search-results">
        <ReErrorState
          v-if="searchError"
          size="compact"
          :description="searchError"
          retry-text="重试检索"
          @retry="doSearch"
        />
        <div v-if="activeConditionChips.length" class="search-condition-chips" aria-label="已提交筛选条件">
          <span class="search-condition-chips__label">已筛选</span>
          <button
            v-for="chip in activeConditionChips"
            :key="chip.key"
            type="button"
            class="search-condition-chip"
            :title="`清除：${chip.label}`"
            :aria-label="`清除筛选 ${chip.label}`"
            @click="clearConditionChip(chip.key)"
          >
            {{ chip.label }} ×
          </button>
          <span class="search-condition-chips__meta">已加载 {{ currentPageEvents.length }} 条{{ searchLoading ? " · 加载中…" : "" }}</span>
        </div>
        <ReTable
          ref="tableRef"
          v-model:page="page"
          v-model:search-model="searchModel"
          class="search-table"
          :class="{ 'is-compact': density === 'compact' }"
          :columns="columns"
          :loader="loader"
          :search="searchFilters"
          layout="view"
          :layout-switch="false"
          :search-default-collapsed="false"
          :search-collapsible="false"
          :show-search-toggle="false"
          pagination-mode="scroll"
          :pagination-mode-persist="false"
          :row-key="'__rowKey'"
          :empty-text="emptyText"
          :layout-view="{ gap: 0, radius: 0, showIndex: false, hoverable: false, background: 'transparent' }"
          :layout-table="{ fill: true }"
          @search="doSearch"
          @search-reset="resetSearch"
        >
          <template #search-nav>
            <div class="search-app-tabs" role="group" aria-label="按应用筛选" :aria-busy="!appsLoaded">
              <button
                type="button"
                class="search-app-tab"
                :class="{ 'is-active': !submitted.app }"
                :aria-pressed="!submitted.app"
                aria-label="全部应用"
                @click="onAppTabClick('')"
              >
                <span class="search-app-tab__name">全部</span>
              </button>
              <button
                v-for="item in appTabOptions"
                :key="item.app"
                type="button"
                class="search-app-tab"
                :class="{ 'is-active': submitted.app === item.app }"
                :aria-pressed="submitted.app === item.app"
                :aria-label="`${item.app}，${item.eventCount.toLocaleString()} 条日志，${item.errorCount.toLocaleString()} 条错误`"
                :title="`${item.eventCount.toLocaleString()} 条日志 · ${item.errorCount.toLocaleString()} 条错误`"
                @click="onAppTabClick(item.app)"
              >
                <span class="search-app-tab__name">{{ item.app }}</span>
                <span class="search-app-tab__count">{{ item.eventCount.toLocaleString() }}</span>
                <span v-if="item.errorCount > 0" class="search-app-tab__errors" :title="`${item.errorCount.toLocaleString()} 条错误`">
                  {{ item.errorCount.toLocaleString() }}E
                </span>
              </button>
            </div>
          </template>

          <template #search-title-extra>
            <CopyButton :text="shareUrl" label="链接" />
            <span class="search-page-tools">
              <ReButton size="small" plain :disabled="!currentPageEvents.length" :loading="exporting" :title="`导出当前页已加载日志（CSV，${currentPageEvents.length} 条）`" @click="exportCurrentPage('csv')">导出CSV{{ currentPageEvents.length ? ` (${currentPageEvents.length})` : "" }}</ReButton>
              <ReButton size="small" plain :disabled="!currentPageEvents.length" :loading="exporting" :title="`导出当前页已加载日志（JSONL，${currentPageEvents.length} 条）`" @click="exportCurrentPage('jsonl')">导出JSONL{{ currentPageEvents.length ? ` (${currentPageEvents.length})` : "" }}</ReButton>
              <ReButton size="small" plain title="保存当前已提交筛选为常用预设" @click="saveCurrentPreset">保存预设</ReButton>
              <ReButton size="small" plain :title="density === 'compact' ? '切到舒适密度' : '切到紧凑密度'" @click="density = density === 'compact' ? 'comfortable' : 'compact'">{{ density === 'compact' ? '舒适密度' : '紧凑密度' }}</ReButton>
            </span>
          </template>

          <template #toolbar>
            <div class="search-terminal-tools">
              <div class="search-level-filters" role="group" aria-label="按日志级别筛选">
                <button
                  v-for="level in LOG_LEVELS"
                  :key="level"
                  type="button"
                  class="search-level-key"
                  :class="[`search-level-key--${levelClass(level)}`, { 'is-active': submitted.levels.includes(level) }]"
                  :aria-label="level"
                  :aria-pressed="submitted.levels.includes(level)"
                  :title="`${level}${submitted.levels.includes(level) ? '（已筛选）' : ''}`"
                  @click="toggleLevel(level)"
                >
                  {{ levelInitial(level) }}
                </button>
              </div>
              <span class="search-terminal-divider" aria-hidden="true"></span>
              <div class="search-presets" role="group" aria-label="常用筛选预设">
                <button
                  v-for="preset in searchPresets"
                  :key="preset.name"
                  type="button"
                  class="search-preset-key"
                  :title="`应用预设「${preset.name}」`"
                  @click="applySearchPreset(preset)"
                >
                  {{ preset.name }}
                  <span
                    v-if="!BUILTIN_PRESETS.some((item) => item.name === preset.name)"
                    class="search-preset-remove"
                    title="删除预设"
                    @click.stop="removeSearchPreset(preset.name)"
                  >×</span>
                </button>
              </div>
              <span class="search-terminal-divider" aria-hidden="true"></span>
              <div class="search-quick-ranges" role="group" aria-label="快捷时间范围">
                <ReButton
                  v-for="item in quickRanges"
                  :key="item.label"
                  size="small"
                  text
                  type="primary"
                  :class="{ 'quick-item--active': activeQuick === item.label }"
                  @click.stop="applyQuickRange(item)"
                >
                  {{ item.label }}
                </ReButton>
              </div>
            </div>
          </template>

          <template #view="{ row }">
            <article class="log-view-row">
              <div class="log-view-row__line">
                <time class="log-view-row__time" :title="formatTs(row.ts as string | number | undefined, true, true)">
                  {{ formatTs(row.ts as string | number | undefined, false, true) }}
                </time>
                <span class="search-level-glyph" :class="`search-level-key--${levelClass(row.level)}`" aria-hidden="true">
                  {{ levelInitial(String(row.level || "INFO").toUpperCase()) }}
                </span>
                <span class="sr-only">{{ row.level || "INFO" }}</span>
                <span class="log-view-row__content">
                  <span class="log-view-row__origin" :title="originLabel(row)">
                    {{ row.app || "-" }}<template v-if="row.instance">/{{ row.instance }}</template>
                  </span>
                  <span class="log-view-row__logger" :title="String(row.logger || '')">
                    <span v-for="(seg, i) in highlightSegments(row.logger)" :key="i" :class="{ 'hl-mark': seg.hit }">{{ seg.text }}</span>
                  </span>
                  <span class="log-view-row__separator" aria-hidden="true">—</span>
                  <span class="log-view-row__message" :title="String(row.message || '')">
                    <span v-for="(seg, i) in highlightSegments(row.message)" :key="i" :class="{ 'hl-mark': seg.hit }">{{ seg.text }}</span>
                  </span>
                </span>
                <span v-if="row.thread || rowTraceShort(row)" class="log-view-row__meta" :aria-label="`元数据：${row.thread || ''}${rowTraceShort(row) ? `，TraceId ${effectiveTraceId(row as LoggerEvent)}` : ''}`">
                  <span v-if="row.thread" class="log-view-row__thread" :title="`线程：${row.thread}`">{{ row.thread }}</span>
                  <span v-if="rowTraceShort(row)" class="log-view-row__trace" :title="`TraceId（${rowTraceProvider(row) || 'Logger'}）：${effectiveTraceId(row as LoggerEvent)}`">#{{ rowTraceProvider(row) ? `${rowTraceProvider(row)} ` : "" }}{{ rowTraceShort(row) }}</span>
                </span>
                <ReButton
                  link
                  type="primary"
                  size="small"
                  class="log-view-row__toggle"
                  :aria-label="isExpanded(row) ? '收起详情' : '查看详情'"
                  :title="isExpanded(row) ? '收起详情' : '查看详情'"
                  @click.stop="toggleExpanded(row)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13ZM7 8.5h10M7 12h6M7 15.5h8" /></svg>
                  <span class="sr-only">{{ isExpanded(row) ? "收起详情" : "查看详情" }}</span>
                </ReButton>
              </div>
              <div v-if="isExpanded(row)" class="log-view-row__detail">
                <TraceEventDetail :event="row as unknown as LoggerEvent" :on-open-trace="goTrace" />
              </div>
            </article>
          </template>
        </ReTable>
      </section>
    </div>
  </div>
</template>
