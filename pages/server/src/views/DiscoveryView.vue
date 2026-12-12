<script setup lang="ts">
/**
 * 发现服务 —— 服务发现状态、协议查询与服务实例列表
 * 后端端点：/ms/monitor/discovery（status / protocols / services）
 * 未启用发现服务时降级展示空列表与提示，不报错。
 *
 * <p>增强能力：</p>
 * <ul>
 *   <li>状态卡扩容：展示容器内 DiscoveryService 装配状态（discoveryServicePresent）与最近刷新时间；</li>
 *   <li>表格自动刷新：平铺实例表走 ReTable 远程 loader 模式并开启内置 auto-refresh 工具栏入口
 *       （默认关闭，用户按需选档；轮询会真正打到后端查询接口）；</li>
 *   <li>uriSpec 归一化：表格单元格与分组 key 对缺前导斜杠的 uriSpec 补「/」展示，
 *       行内原始值与查询条件均不动；</li>
 *   <li>变更时间线 + resync：前端对相邻两次实例快照做 diff 生成「上线/下线/变更」事件
 *       （换查询条件只重建基线、不产生事件）；「重新同步」按钮强制重查状态与实例并记录一条同步事件。</li>
 *   <li>筛选增强：环境（env）下拉与关键字即时搜索，均为前端本地过滤（关键字匹配
 *       id/host/port/协议/环境/标识/元数据），不额外打后端查询；</li>
 *   <li>表格可视化：权重列以当前实例最大权重归一的迷你条形展示；元数据列改 key=value 徽标，
 *       超过 2 个折叠为「+N」并以 title 展示全量；</li>
 *   <li>时间线增强：事件类型筛选（全部/上线/下线/变更，带计数）、相邻同秒同类型事件合并展示、
 *       一键复制当前筛选下的事件明细；</li>
 *   <li>体验增强：查询失败展示错误态与「重试」按钮（区别于未启用降级提示）；「最近刷新」
 *       以相对时间（刚刚 / N 秒前 / N 分钟前）每秒自走；状态卡改「左徽标 + 右指标格」两栏布局。</li>
 *   <li>状态失败态：状态接口加载失败时徽标区展示「状态加载失败」与重试按钮，不再误显示「状态加载中…」；</li>
 *   <li>分组模式自动刷新：分组展示时提供页级自动刷新开关与档位（5/10/30/60 秒），复用
 *       loadServices 单一取数路径驱动时间线 diff，与平铺表内置 auto-refresh 口径一致；</li>
 *   <li>筛选 chips：当前生效的协议/标识/环境/关键字渲染为可移除 chips 并支持一键清空；
 *       uriSpec 输入框支持回车触发查询；实例列表可导出 CSV（带 BOM，Excel 可直接打开）；</li>
 *   <li>元数据与权重可视化：元数据「+N」改为 popover 展示完整键值表；权重条增加 tooltip
 *       （原始权重 + 相对当前最大权重的占比）；</li>
 *   <li>时间线日期分隔与导出：事件携带完整时间戳，跨天时按日期插入分隔行；当前筛选下的事件可导出 CSV。</li>
 *   <li>视图状态持久化：协议/标识/环境/关键字/分组开关/自动刷新档位/事件筛选写入 localStorage，
 *       刷新页面恢复现场（恢复不额外触发后端查询，协议/标识随首次加载生效）；</li>
 *   <li>翻页免重查：loader 层对最近一次后端全量结果做短 TTL 缓存（4s，小于最短自动刷新档位），
 *       翻页与本地筛选触发的重载在 TTL 内复用缓存，不重复打后端；手动查询/换查询条件强制失效回源；</li>
 *   <li>页面可见性：转后台暂停分组轮询与相对时间 tick，回前台恢复并立即补一次真实查询；
 *       分组自动刷新展示「下次刷新 Ns」倒计时；</li>
 *   <li>实例详情抽屉：行内「详情」打开侧抽屉，展示完整字段、全量元数据与该实例的变更事件
 *       （事件结构化携带实例键，支持按实例检索）；</li>
 *   <li>时间线增强：新增时间范围筛选（全部/近 1 小时/今天）；达到保留上限时展示截断提示；
 *       新事件入场一次性高亮；</li>
 *   <li>协议快捷切换：协议列表以 pill 按钮呈现，点击即按当前条件查询；</li>
 *   <li>分组组头汇总与可达性：组头展示权重合计与环境分布徽标；组头改为原生 button，
 *       支持键盘 Enter/Space 触发并携带 aria-expanded；</li>
 *   <li>导出增强：实例 CSV 头部携带导出时间与当前查询条件；新增 JSON 导出（含查询条件元信息）。</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import ReIcon from "@repo/ui/re-icon";
import type { RePageResult, ReTableColumn, ReTableLoadParams } from "@repo/ui/re-table";
import {
  getDiscoveryStatus, queryDiscoveryInstances, listDiscoveryProtocols,
  type DiscoveryStatus, type DiscoveryInstance,
} from "../api/serviceManage";

/** 组网态势面板（按需异步加载：切到「组网」视图才拉取 chunk） */
const ScatterGroupPanel = defineAsyncComponent(() => import("./ScatterGroupPanel.vue"));

/** 视图模式：注册中心（原有发现插件）/ 组网（scatter 只读态势）；可经 ?view=scatter 直达 */
const route = useRoute();
const router = useRouter();
const initialView = route.query.view === "scatter" ? "scatter" : "registry";
const viewMode = ref<"registry" | "scatter">(initialView as "registry" | "scatter");
watch(viewMode, (mode) => {
  const query = { ...route.query };
  if (mode === "scatter") query.view = "scatter";
  else delete query.view;
  void router.replace({ path: route.path, query });
});
watch(
  () => route.query.view,
  (value) => {
    const next = value === "scatter" ? "scatter" : "registry";
    if (next !== viewMode.value) viewMode.value = next;
  },
);
/** 视图模式选项 */
const VIEW_MODE_OPTIONS: { label: string; value: "registry" | "scatter" }[] = [
  { label: "注册中心", value: "registry" },
  { label: "组网（scatter）", value: "scatter" },
];

/** 发现服务状态 */
const status = ref<DiscoveryStatus | null>(null);
/** 服务实例列表 */
const instances = ref<DiscoveryInstance[]>([]);
/** 实例查询说明文案（未启用 / 查询失败时由后端返回） */
const message = ref("");
/** 可用的发现协议选项 */
const protocolOptions = ref<string[]>([]);
/** 查询条件：协议（可选） */
const queryProtocol = ref("");
/** 查询条件：服务标识 uriSpec（可选） */
const queryUriSpec = ref("");
/** 查询条件：环境（可选，前端本地过滤，不参与后端查询条件） */
const queryEnv = ref("");
/** 查询条件：关键字（可选，前端本地过滤，匹配 id/host/port/协议/环境/标识/元数据） */
const queryKeyword = ref("");
/** 加载中 */
const loading = ref(false);
/** 是否按服务标识（uriSpec）分组展示实例 */
const groupByService = ref(false);
/** 分组模式下被折叠的组 key 集合（按 key 保留，重新查询不打断） */
const collapsedGroups = ref<ReadonlySet<string>>(new Set());
/** 最近一次成功刷新时间（状态卡展示） */
const lastRefreshAt = ref<Date | null>(null);
/** 平铺实例表引用（显式刷新走表格 reload，与自动刷新同一取数路径） */
const flatTableRef = ref<{ reload?: () => Promise<unknown> } | null>(null);
/** 实例查询失败标记（区别于「未启用」降级提示；失败时展示错误态与重试按钮） */
const loadError = ref(false);
/** 状态加载失败标记（区别于「未启用」降级提示；失败时徽标区展示错误态与重试按钮） */
const statusError = ref(false);
/** 每秒跳动的当前时间（驱动「最近刷新 N 秒前」相对时间自走） */
const now = ref(Date.now());
/** 相对时间定时器句柄 */
let tickTimer: ReturnType<typeof setInterval> | undefined;
/** 页面是否处于后台（document.hidden）：后台时暂停分组轮询与相对时间 tick，回前台恢复 */
const pageHidden = ref(false);

/** uriSpec 展示归一化：缺前导斜杠补「/」（仅展示与分组 key，原始值与查询条件不动） */
function normalizeUriSpec(v?: string): string {
  if (!v) return "";
  return v.startsWith("/") ? v : `/${v}`;
}

/** 时间字符串（24 小时制） */
function timeText(d = new Date()): string {
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}

/** 两位数字补零 */
const pad2 = (n: number): string => String(n).padStart(2, "0");

/** 日期文本（YYYY-MM-DD，本地时区；时间线日期分隔与事件导出用） */
function dateText(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 文件名时间戳（yyyyMMdd-HHmmss） */
function fileStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

/** 最近刷新的相对时间文案（刚刚 / N 秒前 / N 分钟前，超 1 小时回退绝对时间） */
const relativeRefreshText = computed(() => {
  if (!lastRefreshAt.value) return "—";
  const s = Math.max(0, Math.floor((now.value - lastRefreshAt.value.getTime()) / 1000));
  if (s < 5) return "刚刚";
  if (s < 60) return `${s} 秒前`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟前`;
  return timeText(lastRefreshAt.value);
});

/** 变更事件（前端对相邻两次实例快照做 diff 生成） */
interface DiscoveryEvent {
  /** 事件完整时间戳（时间线日期分隔与导出用） */
  at: Date;
  /** 事件时间（HH:mm:ss） */
  time: string;
  /** up=实例上线 / down=实例下线 / change=实例变更 */
  type: "up" | "down" | "change";
  /** 事件描述 */
  text: string;
  /** 事件关联实例键（id 或 host:port）：按实例检索事件与实例详情抽屉用；页面级事件（手动同步等）为空 */
  instanceKey?: string;
  /** 是否为最新一批 diff 产生的事件（入场一次性高亮标记，数秒后清除） */
  fresh?: boolean;
}

/** 变更时间线（最新在前，最多保留 50 条） */
const events = ref<DiscoveryEvent[]>([]);
/** 上一份实例快照（diff 基线） */
let lastSnapshot: DiscoveryInstance[] | null = null;
/** 上一份快照对应的查询条件（换条件只重建基线，不生成事件） */
let lastSnapshotKey = "";
/** 时间线保留上限（达到后丢弃更早事件，并在时间线顶部展示截断提示） */
const EVENT_CAP = 50;
/** 是否因达到上限丢弃过事件（清空时间线后复位） */
const eventsTruncated = ref(false);
/** 新事件入场高亮的清除定时器 */
let freshTimer: ReturnType<typeof setTimeout> | undefined;

/** 实例身份键：优先后端 id，缺省用 host:port */
function instanceKey(i: DiscoveryInstance): string {
  return i.id || `${i.host}:${i.port}`;
}

/** 元数据键值对列表（徽标展示用；值统一转字符串，超长截断展示、title 留全量） */
function metadataEntries(row: unknown): Array<{ k: string; full: string; short: string }> {
  const md = (row as { metadata?: unknown } | null | undefined)?.metadata;
  if (!md || typeof md !== "object") return [];
  return Object.entries(md as Record<string, unknown>).map(([k, v]) => {
    const full = typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
    return { k, full, short: full.length > 18 ? `${full.slice(0, 18)}…` : full };
  });
}

/** 行级元数据预计算表：模板对同一行多次取元数据时走 Map 查表，避免每次渲染重复 Object.entries */
const metadataMap = computed(() => {
  const m = new Map<string, Array<{ k: string; full: string; short: string }>>();
  for (const i of instances.value) m.set(instanceKey(i), metadataEntries(i));
  return m;
});

/** 模板用：取行元数据（优先查预计算表，未命中再现算） */
function metadataOf(row: unknown): Array<{ k: string; full: string; short: string }> {
  const key = instanceKey(row as DiscoveryInstance);
  return metadataMap.value.get(key) ?? metadataEntries(row);
}

/** 用新实例快照与上一份快照做 diff，生成上线/下线/变更事件 */
function recordInstanceDiff(next: DiscoveryInstance[]) {
  const key = `${queryProtocol.value}|${queryUriSpec.value}`;
  const prev = lastSnapshot;
  lastSnapshot = next;
  if (!prev || key !== lastSnapshotKey) {
    // 首次加载或查询条件变化：只建立基线，不产生事件（避免把「被过滤掉」误报成下线）
    lastSnapshotKey = key;
    return;
  }
  lastSnapshotKey = key;
  const prevMap = new Map(prev.map(i => [instanceKey(i), i]));
  const nextMap = new Map(next.map(i => [instanceKey(i), i]));
  const nowDate = new Date();
  const now = timeText(nowDate);
  const fresh: DiscoveryEvent[] = [];
  for (const i of next) {
    const p = prevMap.get(instanceKey(i));
    if (!p) {
      fresh.push({ at: nowDate, time: now, type: "up", instanceKey: instanceKey(i), text: `实例上线 ${i.host}:${i.port}（${normalizeUriSpec(i.uriSpec) || "未设置"}）` });
      continue;
    }
    const changes: string[] = [];
    if (p.weight !== i.weight) changes.push(`权重 ${p.weight ?? "-"} → ${i.weight ?? "-"}`);
    if (p.env !== i.env) changes.push(`环境 ${p.env ?? "-"} → ${i.env ?? "-"}`);
    if (normalizeUriSpec(p.uriSpec) !== normalizeUriSpec(i.uriSpec)) changes.push(`标识 ${p.uriSpec || "-"} → ${i.uriSpec || "-"}`);
    if (JSON.stringify(p.metadata ?? null) !== JSON.stringify(i.metadata ?? null)) changes.push("元数据更新");
    if (changes.length) fresh.push({ at: nowDate, time: now, type: "change", instanceKey: instanceKey(i), text: `实例变更 ${i.host}:${i.port}：${changes.join("、")}` });
  }
  for (const p of prev) {
    if (!nextMap.has(instanceKey(p))) {
      fresh.push({ at: nowDate, time: now, type: "down", instanceKey: instanceKey(p), text: `实例下线 ${p.host}:${p.port}（${normalizeUriSpec(p.uriSpec) || "未设置"}）` });
    }
  }
  if (fresh.length) prependEvents(fresh);
}

/** 新事件插入时间线头部：超上限截断并标记提示，同时给本批事件打入场高亮标记（数秒后统一清除） */
function prependEvents(fresh: DiscoveryEvent[]) {
  const merged = [...fresh, ...events.value];
  if (merged.length > EVENT_CAP) {
    events.value = merged.slice(0, EVENT_CAP);
    eventsTruncated.value = true;
  } else {
    events.value = merged;
  }
  for (const e of events.value.slice(0, fresh.length)) e.fresh = true;
  if (freshTimer) clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    for (const e of events.value) e.fresh = false;
  }, 4000);
}

/** 时间线筛选：all=全部 / up=上线 / down=下线 / change=变更 */
const eventFilter = ref<"all" | DiscoveryEvent["type"]>("all");
/** 筛选选项 */
const eventFilterOptions: Array<{ label: string; value: "all" | DiscoveryEvent["type"] }> = [
  { label: "全部", value: "all" },
  { label: "上线", value: "up" },
  { label: "下线", value: "down" },
  { label: "变更", value: "change" },
];
/** 各类型事件计数（筛选按钮角标） */
const eventCounts = computed(() => {
  const c = { all: events.value.length, up: 0, down: 0, change: 0 };
  for (const e of events.value) c[e.type] += 1;
  return c;
});
/** 时间线时间范围筛选：all=全部 / 1h=近 1 小时 / today=今天 */
const eventTimeFilter = ref<"all" | "1h" | "today">("all");
/** 时间范围筛选选项 */
const eventTimeOptions: Array<{ label: string; value: "all" | "1h" | "today" }> = [
  { label: "全部时间", value: "all" },
  { label: "近 1 小时", value: "1h" },
  { label: "今天", value: "today" },
];

/** 事件是否落在所选时间范围内（按事件完整时间戳判断） */
function inTimeRange(e: DiscoveryEvent): boolean {
  if (eventTimeFilter.value === "all") return true;
  const t = e.at.getTime();
  if (eventTimeFilter.value === "1h") return Date.now() - t <= 3_600_000;
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  return t >= dayStart.getTime();
}

/** 按类型 + 时间范围筛选后的事件 */
const filteredEvents = computed(() =>
  events.value.filter(e => (eventFilter.value === "all" || e.type === eventFilter.value) && inTimeRange(e)),
);
/** 展示用事件：合并相邻同秒同类型事件为一条（批量滚动发布 diff 不刷屏），count 记录合并条数 */
const displayEvents = computed(() => {
  const out: Array<DiscoveryEvent & { count: number }> = [];
  for (const e of filteredEvents.value) {
    const last = out[out.length - 1];
    if (last && last.time === e.time && last.type === e.type) {
      last.text = `${last.text}；${e.text}`;
      last.count += 1;
    } else {
      out.push({ ...e, count: 1 });
    }
  }
  return out;
});

/** 时间线展示行：事件行 + 日期分隔行（跨天时按日期分组，最新在前） */
const timelineRows = computed(() => {
  const rows: Array<
    | { kind: "date"; key: string; label: string }
    | { kind: "event"; key: string; ev: DiscoveryEvent & { count: number } }
  > = [];
  let lastDate = "";
  displayEvents.value.forEach((ev, idx) => {
    const label = dateText(ev.at);
    if (label !== lastDate) {
      rows.push({ kind: "date", key: `date-${label}`, label });
      lastDate = label;
    }
    rows.push({ kind: "event", key: `${ev.time}-${idx}`, ev });
  });
  return rows;
});
/** 事件类型文案 */
function eventTypeLabel(t: DiscoveryEvent["type"]): string {
  return t === "up" ? "上线" : t === "down" ? "下线" : "变更";
}

/** 复制当前筛选下的事件明细到剪贴板 */
async function copyEvents() {
  if (!filteredEvents.value.length) return;
  const text = filteredEvents.value
    .map(e => `${dateText(e.at)} ${e.time} [${eventTypeLabel(e.type)}] ${e.text}`)
    .join("\n");
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    ElMessage.success(`已复制 ${filteredEvents.value.length} 条事件`);
  } catch {
    ElMessage.error("复制失败：浏览器剪贴板不可用");
  }
}

/** resync 进行中 */
const resyncing = ref(false);

/** 下拉选项（首项为空 = 全部） */
const protocolSelectOptions = () => [
  { label: "全部", value: "" },
  ...protocolOptions.value.map(p => ({ label: p, value: p })),
];

/** 环境筛选选项（当前实例集合去重排序，首项为空 = 全部） */
const envSelectOptions = computed(() => {
  const set = new Set<string>();
  for (const i of instances.value) if (i.env) set.add(i.env);
  return [{ label: "全部", value: "" }, ...Array.from(set).sort().map(e => ({ label: e, value: e }))];
});

/** 前端本地过滤：环境 + 关键字（关键字匹配 id/host/port/协议/环境/标识/元数据） */
const filteredInstances = computed(() => {
  const kw = queryKeyword.value.trim().toLowerCase();
  return instances.value.filter(i => {
    if (queryEnv.value && i.env !== queryEnv.value) return false;
    if (!kw) return true;
    const hay = [i.id, i.host, i.port, i.protocol, i.env, i.uriSpec, i.metadata ? JSON.stringify(i.metadata) : ""]
      .join(" ")
      .toLowerCase();
    return hay.includes(kw);
  });
});

/** 权重条归一化分母：当前实例集合中的最大权重（至少为 1，避免除零） */
const maxWeight = computed(() => {
  let m = 0;
  for (const i of filteredInstances.value) m = Math.max(m, Number(i.weight) || 0);
  return Math.max(m, 1);
});

/** 权重条宽度百分比（0 权重不画条，非 0 至少 6% 保证可见） */
function weightPercent(w: unknown): number {
  const n = Number(w) || 0;
  if (n <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((n / maxWeight.value) * 100)));
}

/** 权重条 tooltip：原始权重 + 相对当前最大权重的真实占比（不做 6% 可见性下限修饰） */
function weightTooltip(w: unknown): string {
  const n = Number(w) || 0;
  const pct = maxWeight.value > 0 ? Math.round((n / maxWeight.value) * 100) : 0;
  return `权重 ${n}（占当前最大权重 ${pct}%）`;
}

/** 实例表列定义（平铺与分组子表共用；uriSpec 列展示归一化值，行内原始值不动） */
const instanceColumns: ReTableColumn[] = [
  { prop: "id", label: "ID", width: 100 },
  { prop: "host", label: "主机", width: 150 },
  { prop: "port", label: "端口", width: 80 },
  { prop: "protocol", label: "协议", width: 100 },
  { prop: "weight", label: "权重", width: 110, slot: "weight" },
  { prop: "env", label: "环境", width: 90 },
  {
    prop: "uriSpec", label: "服务标识", minWidth: 140, showOverflowTooltip: true,
    formatter: (row: Record<string, unknown>) => normalizeUriSpec(row.uriSpec as string | undefined) || "（未设置）",
  },
  { prop: "metadata", label: "元数据", minWidth: 160, slot: "metadata", showOverflowTooltip: true },
  { prop: "op", label: "操作", width: 90, slot: "op" },
];

/** 按 uriSpec 分组（保持出现顺序，空标识归入「（未设置）」；分组 key 用归一化值；附带组内权重合计与环境分布） */
const groupedInstances = computed(() => {
  const map = new Map<string, DiscoveryInstance[]>();
  for (const item of filteredInstances.value) {
    const key = normalizeUriSpec(item.uriSpec) || "（未设置）";
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return Array.from(map, ([key, items]) => {
    let weight = 0;
    const envs = new Map<string, number>();
    for (const i of items) {
      weight += Number(i.weight) || 0;
      if (i.env) envs.set(i.env, (envs.get(i.env) ?? 0) + 1);
    }
    return { key, items, weight, envs: Array.from(envs.entries()).sort((a, b) => a[0].localeCompare(b[0])) };
  });
});

/** 组是否处于折叠态 */
const isGroupCollapsed = (key: string) => collapsedGroups.value.has(key);

/** 切换分组折叠/展开 */
function toggleGroup(key: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsedGroups.value = next;
}

/** 查询计数文案（筛选生效时附带总计） */
const countText = computed(() => {
  const base = groupByService.value
    ? `共 ${groupedInstances.value.length} 组 / ${filteredInstances.value.length} 条`
    : `共 ${filteredInstances.value.length} 条`;
  return filteredInstances.value.length !== instances.value.length ? `${base}（总计 ${instances.value.length}）` : base;
});

/**
 * 加载状态 + 协议列表
 */
async function loadStatus() {
  loading.value = true;
  statusError.value = false;
  try {
    [status.value, protocolOptions.value] = await Promise.all([
      getDiscoveryStatus(),
      listDiscoveryProtocols().catch(() => []),
    ]);
    lastRefreshAt.value = new Date();
  } catch (e: any) {
    statusError.value = true;
    ElMessage.error(`加载失败：${e?.message ?? e}`);
  } finally {
    loading.value = false;
  }
}

/**
 * 查询服务实例列表（页面级统一取数路径：分组模式查询 / 平铺表 loader / 自动刷新共用）
 */
async function loadServices() {
  loading.value = true;
  try {
    const result = await queryDiscoveryInstances(
      queryProtocol.value || undefined,
      queryUriSpec.value || undefined,
    );
    const next = result?.instances ?? [];
    recordInstanceDiff(next);
    instances.value = next;
    message.value = result?.message && result.message !== "ok" ? result.message : "";
    loadError.value = false;
    lastRefreshAt.value = new Date();
  } catch (e: any) {
    instances.value = [];
    loadError.value = true;
    message.value = `查询失败：${e?.message ?? e}`;
  } finally {
    loading.value = false;
  }
}

/* ===== loader 结果短缓存：TTL 内翻页与本地筛选触发的重载复用同一次后端全量结果，不重复打后端 ===== */
/** 缓存有效期（毫秒）：小于最短自动刷新档位 5s，保证开启自动刷新时每轮仍真实回源驱动时间线 diff */
const LOADER_CACHE_TTL = 4000;
/** 最近一次后端全量结果缓存（按查询条件指纹命中） */
let loaderCacheKey = "";
let loaderCacheAt = 0;
let loaderCacheData: DiscoveryInstance[] | null = null;
/** 强制失效标记：手动查询/重置筛选等显式取数路径置位，下一次 loader 取数必须回源 */
let loaderForceRefresh = false;

/** 当前影响后端取数的查询条件指纹（环境/关键字是前端本地过滤，不参与） */
function loaderQueryKey(): string {
  return `${queryProtocol.value}|${queryUriSpec.value}`;
}

/**
 * 带短缓存的取数：命中未过期缓存直接复用（不打后端、不重复 diff）；
 * 否则走 loadServices 真实查询，成功后回写缓存（失败不缓存，下次重试）。
 */
async function loadServicesCached() {
  const key = loaderQueryKey();
  const hit = !loaderForceRefresh && loaderCacheData !== null && key === loaderCacheKey
    && Date.now() - loaderCacheAt < LOADER_CACHE_TTL;
  loaderForceRefresh = false;
  if (hit) return;
  await loadServices();
  if (!loadError.value) {
    loaderCacheData = instances.value;
    loaderCacheKey = key;
    loaderCacheAt = Date.now();
  }
}

/**
 * 平铺实例表远程 loader：复用 loadServicesCached 单一取数路径，
 * ReTable 内置自动刷新 / 翻页 / 本地筛选重载都从这里取数。
 * 后端一次返回全量实例，这里按 loader 的 page/pageSize 切片返回，保证分页语义一致。
 */
async function discoveryLoader(params: ReTableLoadParams): Promise<RePageResult> {
  await loadServicesCached();
  const all = filteredInstances.value as unknown as Array<Record<string, unknown>>;
  const size = params?.pageSize ?? 0;
  const page = params?.page ?? 1;
  const records = size > 0 ? all.slice((page - 1) * size, page * size) : all;
  return { total: all.length, records };
}

/** 查询按钮：强制失效 loader 缓存后回源；平铺模式走表格 reload（单一取数路径），分组模式或表格未挂载（空态/降级提示）时直接取数 */
function onQuery(): Promise<void> {
  loaderForceRefresh = true;
  if (groupByService.value) return loadServices();
  const r = flatTableRef.value?.reload?.();
  if (r instanceof Promise) return r.then(() => undefined);
  return loadServices();
}

/**
 * uriSpec 回车查询入口。
 * ReInput 对透传的原生监听存在多级挂载（inheritAttrs:true 且 v-bind="$attrs" 向内转发），
 * 单次按键会重复触发 handler（诊断实证：一次 Enter 发出两个相同请求），这里按时间窗去重，
 * 保证一次回车只发一次查询；库级修复（inheritAttrs:false）另行处理。
 */
let lastEnterQueryAt = 0;
function onUriSpecEnter() {
  const now = Date.now();
  if (now - lastEnterQueryAt < 300) return;
  lastEnterQueryAt = now;
  void onQuery();
}

/** 协议 pill 点击：设置协议并立即按当前条件查询（与协议下拉同口径，「全部」传空串） */
function selectProtocol(p: string) {
  if (queryProtocol.value === p) return;
  queryProtocol.value = p;
  void onQuery();
}

/**
 * 刷新状态 + 实例
 */
function refresh() {
  void loadStatus();
  void onQuery();
}

/**
 * 手动 resync：强制重查发现状态与实例列表，并在时间线记录一条同步事件
 * （后端暂无 resync 端点，此处为前端全量重查口径）
 */
async function resync() {
  resyncing.value = true;
  try {
    await Promise.all([loadStatus(), onQuery()]);
    const syncAt = new Date();
    const syncEvent: DiscoveryEvent = {
      at: syncAt,
      time: timeText(syncAt),
      type: "change",
      text: "手动重新同步：已强制重查发现状态与实例列表",
    };
    prependEvents([syncEvent]);
  } finally {
    resyncing.value = false;
  }
}

/** 清空时间线（同时复位截断提示） */
function clearEvents() {
  events.value = [];
  eventsTruncated.value = false;
}

/* ===== 实例详情抽屉 ===== */
/** 抽屉可见性 */
const detailVisible = ref(false);
/** 当前查看的实例 */
const detailRow = ref<DiscoveryInstance | null>(null);
/** 当前实例的变更事件（按实例键过滤；页面级事件如手动同步不归属实例，不展示） */
const detailEvents = computed(() => {
  const key = detailRow.value ? instanceKey(detailRow.value) : "";
  return events.value.filter(e => e.instanceKey === key);
});
/** 元数据键值对列表（抽屉全量展示用，不截断） */
const detailMetadata = computed(() => (detailRow.value ? Object.entries(detailRow.value.metadata ?? {}) : []));

/** 打开实例详情抽屉 */
function openDetail(row: unknown) {
  detailRow.value = row as DiscoveryInstance;
  detailVisible.value = true;
}

/* ===== 分组模式自动刷新（与平铺表内置 auto-refresh 口径一致：默认关闭，档位可选） ===== */
/** 分组模式自动刷新开关 */
const groupAutoRefresh = ref(false);
/** 分组模式自动刷新间隔（秒） */
const groupRefreshInterval = ref(10);
/** 自动刷新档位选项（与平铺表 auto-refresh 档位一致） */
const groupIntervalOptions = [
  { label: "每 5 秒", value: 5 },
  { label: "每 10 秒", value: 10 },
  { label: "每 30 秒", value: 30 },
  { label: "每 1 分钟", value: 60 },
];
/** 分组模式轮询定时器句柄 */
let groupPollTimer: ReturnType<typeof setInterval> | undefined;
/** 分组模式下次自动刷新的时间戳（驱动「下次刷新 Ns」倒计时；用 ref 承载——首帧渲染时轮询尚未启动，
 *  普通变量不会进入 computed 依赖集，后续赋值无法触发重算，倒计时会永久冻结在初始值 0） */
const groupPollDeadline = ref(0);
/** 分组模式「下次刷新 Ns」倒计时（秒；未开启/后台暂停时为 0 不展示） */
const groupNextRefreshIn = computed(() => {
  if (!groupByService.value || !groupAutoRefresh.value || pageHidden.value || !groupPollDeadline.value) return 0;
  return Math.max(0, Math.ceil((groupPollDeadline.value - now.value) / 1000));
});

/** 启动/重启分组模式轮询：复用 loadServices 单一取数路径，驱动时间线 diff 持续更新 */
function startGroupPolling() {
  stopGroupPolling();
  if (!groupByService.value || !groupAutoRefresh.value) return;
  const intervalMs = Math.max(5, groupRefreshInterval.value) * 1000;
  groupPollDeadline.value = Date.now() + intervalMs;
  groupPollTimer = setInterval(() => {
    groupPollDeadline.value = Date.now() + intervalMs;
    if (!loading.value) void loadServices();
  }, intervalMs);
}

/** 停止分组模式轮询（同步清零倒计时基准，避免停止后残留倒计时展示） */
function stopGroupPolling() {
  if (groupPollTimer) {
    clearInterval(groupPollTimer);
    groupPollTimer = undefined;
  }
  groupPollDeadline.value = 0;
}

watch(groupAutoRefresh, on => {
  if (on) startGroupPolling();
  else stopGroupPolling();
});
watch(groupRefreshInterval, () => startGroupPolling());
watch(groupByService, on => {
  if (on) startGroupPolling();
  else {
    groupAutoRefresh.value = false;
    stopGroupPolling();
  }
});

/* ===== 页面可见性：转后台暂停分组轮询与相对时间 tick，回前台恢复并补一次真实查询 ===== */
function onVisibilityChange() {
  pageHidden.value = document.hidden;
  if (pageHidden.value) {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = undefined;
    }
    stopGroupPolling();
    return;
  }
  // 回前台：恢复相对时间 tick 与分组轮询，并补一次真实查询（拿回后台期间错过的实例变更）
  now.value = Date.now();
  if (!tickTimer) tickTimer = setInterval(() => { now.value = Date.now(); }, 1000);
  if (groupByService.value) {
    if (groupAutoRefresh.value) startGroupPolling();
    void loadServices();
  } else {
    void onQuery();
  }
}

/* ===== 视图状态持久化：刷新页面恢复筛选/分组/刷新档位/事件筛选现场 ===== */
/** localStorage 键 */
const VIEW_STORE_KEY = "monitor.discovery.view";

/** 采集当前视图状态 */
function collectViewPrefs() {
  return {
    protocol: queryProtocol.value,
    uriSpec: queryUriSpec.value,
    env: queryEnv.value,
    keyword: queryKeyword.value,
    groupByService: groupByService.value,
    groupAutoRefresh: groupAutoRefresh.value,
    groupRefreshInterval: groupRefreshInterval.value,
    eventFilter: eventFilter.value,
    eventTimeFilter: eventTimeFilter.value,
  };
}

/** 写入 localStorage（失败静默：隐私模式/配额满不影响页面功能） */
function saveViewPrefs() {
  try {
    localStorage.setItem(VIEW_STORE_KEY, JSON.stringify(collectViewPrefs()));
  } catch { /* ignore */ }
}

/** 从 localStorage 恢复视图状态（在保存 watch 注册前同步执行；恢复的分组/轮询态由既有 watch 与 onMounted 接管） */
function restoreViewPrefs() {
  try {
    const raw = localStorage.getItem(VIEW_STORE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Partial<ReturnType<typeof collectViewPrefs>>;
    if (typeof p.protocol === "string") queryProtocol.value = p.protocol;
    if (typeof p.uriSpec === "string") queryUriSpec.value = p.uriSpec;
    if (typeof p.env === "string") queryEnv.value = p.env;
    if (typeof p.keyword === "string") queryKeyword.value = p.keyword;
    if (typeof p.groupByService === "boolean") groupByService.value = p.groupByService;
    if (typeof p.groupAutoRefresh === "boolean") groupAutoRefresh.value = p.groupAutoRefresh;
    if (typeof p.groupRefreshInterval === "number" && [5, 10, 30, 60].includes(p.groupRefreshInterval)) {
      groupRefreshInterval.value = p.groupRefreshInterval;
    }
    if (p.eventFilter === "all" || p.eventFilter === "up" || p.eventFilter === "down" || p.eventFilter === "change") {
      eventFilter.value = p.eventFilter;
    }
    if (p.eventTimeFilter === "all" || p.eventTimeFilter === "1h" || p.eventTimeFilter === "today") {
      eventTimeFilter.value = p.eventTimeFilter;
    }
  } catch { /* 损坏的存档直接忽略 */ }
}
restoreViewPrefs();
// 任一视图状态变化即持久化（restore 在本 watch 注册前完成，恢复过程不会触发回写）
watch(
  [queryProtocol, queryUriSpec, queryEnv, queryKeyword, groupByService, groupAutoRefresh, groupRefreshInterval, eventFilter, eventTimeFilter],
  () => saveViewPrefs(),
);

/* ===== 筛选 chips（当前生效条件的可视化与一键重置） ===== */
/** 当前生效的筛选条件（协议/标识为后端查询参数，移除后需重查；环境/关键字为前端本地过滤） */
const activeFilters = computed(() => {
  const chips: Array<{ key: string; label: string; backend: boolean }> = [];
  if (queryProtocol.value) chips.push({ key: "protocol", label: `协议：${queryProtocol.value}`, backend: true });
  if (queryUriSpec.value) chips.push({ key: "uriSpec", label: `标识：${queryUriSpec.value}`, backend: true });
  if (queryEnv.value) chips.push({ key: "env", label: `环境：${queryEnv.value}`, backend: false });
  if (queryKeyword.value.trim()) chips.push({ key: "keyword", label: `关键字：${queryKeyword.value.trim()}`, backend: false });
  return chips;
});

/** 移除单个筛选 chip：后端参数（协议/标识）移除后立即重查，本地过滤项由 watch/computed 自行生效 */
function removeFilter(chip: { key: string; backend: boolean }) {
  if (chip.key === "protocol") queryProtocol.value = "";
  else if (chip.key === "uriSpec") queryUriSpec.value = "";
  else if (chip.key === "env") queryEnv.value = "";
  else if (chip.key === "keyword") queryKeyword.value = "";
  if (chip.backend) void onQuery();
}

/** 一键清空全部筛选条件并重查 */
function resetFilters() {
  queryProtocol.value = "";
  queryUriSpec.value = "";
  queryEnv.value = "";
  queryKeyword.value = "";
  void onQuery();
}

/* ===== 导出（实例列表 CSV/JSON / 变更事件 CSV） ===== */
/** 触发浏览器下载任意 Blob */
function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** 下载 CSV（带 UTF-8 BOM，Excel 直接打开不乱码） */
function downloadCsv(filename: string, rows: string[][]) {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const blob = new Blob(["\uFEFF" + rows.map(r => r.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  downloadBlob(filename, blob);
}

/** 当前查询条件描述（导出文件头注释用） */
function queryConditionText(): string {
  const parts: string[] = [];
  if (queryProtocol.value) parts.push(`协议=${queryProtocol.value}`);
  if (queryUriSpec.value) parts.push(`标识=${queryUriSpec.value}`);
  if (queryEnv.value) parts.push(`环境=${queryEnv.value}`);
  if (queryKeyword.value.trim()) parts.push(`关键字=${queryKeyword.value.trim()}`);
  parts.push(groupByService.value ? "按服务分组" : "平铺");
  return parts.join("; ");
}

/** 导出当前筛选下的实例列表为 CSV（头部携带导出时间与查询条件注释行） */
function exportInstancesCsv() {
  const rows = filteredInstances.value;
  if (!rows.length) {
    ElMessage.info("当前没有可导出的实例");
    return;
  }
  const data: string[][] = [];
  data.push([`# 导出时间：${dateText(new Date())} ${timeText()}`]);
  data.push([`# 查询条件：${queryConditionText()}`]);
  data.push(["ID", "主机", "端口", "协议", "权重", "环境", "服务标识", "元数据"]);
  for (const i of rows) {
    data.push([
      i.id ?? "",
      i.host ?? "",
      i.port === undefined || i.port === null ? "" : String(i.port),
      i.protocol ?? "",
      i.weight === undefined || i.weight === null ? "" : String(i.weight),
      i.env ?? "",
      normalizeUriSpec(i.uriSpec) || "",
      i.metadata ? JSON.stringify(i.metadata) : "",
    ]);
  }
  downloadCsv(`discovery-instances-${fileStamp()}.csv`, data);
  ElMessage.success(`已导出 ${rows.length} 条实例`);
}

/** 导出当前筛选下的实例列表为 JSON（含导出时间与查询条件元信息，字段不做扁平化） */
function exportInstancesJson() {
  const rows = filteredInstances.value;
  if (!rows.length) {
    ElMessage.info("当前没有可导出的实例");
    return;
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    query: {
      protocol: queryProtocol.value || null,
      uriSpec: queryUriSpec.value || null,
      env: queryEnv.value || null,
      keyword: queryKeyword.value.trim() || null,
      groupByService: groupByService.value,
    },
    total: rows.length,
    instances: rows,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  downloadBlob(`discovery-instances-${fileStamp()}.json`, blob);
  ElMessage.success(`已导出 ${rows.length} 条实例（JSON）`);
}

/** 导出当前筛选下的事件明细为 CSV（含完整日期时间） */
function exportEventsCsv() {
  const list = filteredEvents.value;
  if (!list.length) return;
  const data: string[][] = [["时间", "类型", "详情"]];
  for (const e of list) {
    data.push([`${dateText(e.at)} ${e.time}`, eventTypeLabel(e.type), e.text]);
  }
  downloadCsv(`discovery-events-${fileStamp()}.csv`, data);
  ElMessage.success(`已导出 ${list.length} 条事件`);
}

/** 关键字/环境筛选防抖定时器（平铺 loader 模式下触发一次 reload 刷新视图） */
let filterReloadTimer: ReturnType<typeof setTimeout> | undefined;
watch([queryKeyword, queryEnv], () => {
  // 分组模式走 computed，过滤即时生效；平铺 loader 模式需 reload 刷新切片视图（防抖，避免逐键触发）
  if (groupByService.value || !flatTableRef.value?.reload) return;
  clearTimeout(filterReloadTimer);
  filterReloadTimer = setTimeout(() => {
    void flatTableRef.value?.reload?.();
  }, 250);
});

onMounted(() => {
  // 平铺实例表挂载时由 loader 自行完成首次实例查询，这里只拉状态与协议
  loadStatus();
  // 分组模式没有平铺表 loader 首载：挂载后主动取一次数（含持久化恢复的分组态），
  // 并在恢复态开了自动刷新时启动轮询（restore 先于 watch 注册，恢复值不会触发 watch）
  if (groupByService.value) {
    void loadServices();
    if (groupAutoRefresh.value) startGroupPolling();
  }
  tickTimer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  document.addEventListener("visibilitychange", onVisibilityChange);
});
onUnmounted(() => {
  if (tickTimer) clearInterval(tickTimer);
  if (filterReloadTimer) clearTimeout(filterReloadTimer);
  if (freshTimer) clearTimeout(freshTimer);
  stopGroupPolling();
  document.removeEventListener("visibilitychange", onVisibilityChange);
});
</script>

<template>
  <div class="px disc-page">
    <!-- 视图模式：注册中心（发现插件）/ 组网（scatter 态势） -->
    <div class="disc-mode">
      <ReSegmented v-model="viewMode" :options="VIEW_MODE_OPTIONS" />
    </div>
    <template v-if="viewMode === 'registry'">
    <!-- 状态卡片 -->
    <ReSectionHead description="服务发现能力由可选模块提供，未启用时降级返回空数据">
      <template #title>发现服务</template>
      <template #actions>
        <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="refresh">
          刷新
        </ReButton>
      </template>
    </ReSectionHead>

    <ReCard :radius="12" shadow="never">
      <template #header><span class="card-h">服务发现状态</span></template>
      <div class="status-layout">
        <div class="status-badges">
          <template v-if="statusError">
            <span class="status-badge status-err">状态加载失败</span>
            <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="loading" @click="loadStatus">
              重试
            </ReButton>
          </template>
          <template v-else>
            <span :class="['status-badge', status?.enabled ? 'status-on' : 'status-off']">
              {{ status?.enabled ? "已启用" : "未启用" }}
            </span>
            <span v-if="status" :class="['status-badge', status.discoveryServicePresent ? 'status-on' : 'status-off']">
              {{ status.discoveryServicePresent ? "DiscoveryService 已装配" : "DiscoveryService 未装配" }}
            </span>
            <span v-else class="muted">状态加载中…</span>
          </template>
        </div>
        <div class="metric-grid">
          <div class="metric-cell">
            <span class="metric-label">启用协议</span>
            <span class="metric-value" :title="status?.availableProtocols?.join('、') || '暂无'">
              {{ status?.availableProtocols?.length ?? 0 }} 个
            </span>
            <span v-if="status?.availableProtocols?.length" class="metric-sub">{{ status.availableProtocols.join("、") }}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">运行中发现插件</span>
            <span class="metric-value">{{ status?.runningDiscoveryFilters ?? 0 }} 个</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">服务实例</span>
            <span class="metric-value">{{ instances.length }} 个</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">最近刷新</span>
            <span class="metric-value" :title="lastRefreshAt ? timeText(lastRefreshAt) : ''">{{ relativeRefreshText }}</span>
          </div>
        </div>
      </div>
      <div v-if="status && !status.enabled" class="hint">
        服务发现未启用：请在 plugin.discovery 配置中开启并声明协议，然后刷新查看。
      </div>
    </ReCard>

    <!-- 查询 + 实例列表 -->
    <ReCard :radius="12" shadow="never">
      <template #header><span class="card-h">服务实例列表</span></template>
      <div class="query-bar">
        <div v-if="protocolOptions.length" class="proto-pills" role="group" aria-label="协议快捷切换">
          <button type="button" :class="['proto-pill', { active: !queryProtocol }]" @click="selectProtocol('')">全部</button>
          <button
            v-for="p in protocolOptions"
            :key="p"
            type="button"
            :class="['proto-pill', { active: queryProtocol === p }]"
            @click="selectProtocol(p)"
          >{{ p }}</button>
        </div>
        <ReSelect
          v-else
          v-model="queryProtocol"
          :options="protocolSelectOptions()"
          placeholder="协议（全部）"

          clearable
          style="width: 180px"
        />
        <ReInput
          v-model="queryUriSpec"
          placeholder="服务标识 uriSpec（可选，回车查询）"
          clearable
          style="width: 240px"
          @keyup.enter="onUriSpecEnter"
        />
        <ReSelect
          v-model="queryEnv"
          :options="envSelectOptions"
          placeholder="环境（全部）"
          clearable
          style="width: 150px"
        />
        <ReInput v-model="queryKeyword" placeholder="关键字：主机/端口/标识/元数据" clearable style="width: 220px" />
        <ReButton icon="Search" type="primary" :loading="loading" @click="onQuery">查询</ReButton>
        <div class="group-toggle" title="按服务标识分组展示实例，点击组头可折叠/展开">
          <span class="muted">按服务分组</span>
          <ReSwitch v-model="groupByService" />
        </div>
        <div v-if="groupByService" class="group-toggle" title="开启后按所选档位自动重查实例并更新变更时间线">
          <span class="muted">自动刷新</span>
          <ReSwitch v-model="groupAutoRefresh" />
          <ReSelect
            v-if="groupAutoRefresh"
            v-model="groupRefreshInterval"
            :options="groupIntervalOptions"
            style="width: 110px"
          />
          <span v-if="groupAutoRefresh && groupNextRefreshIn > 0" class="group-countdown mono" title="距下次自动刷新">
            下次刷新 {{ groupNextRefreshIn }}s
          </span>
        </div>
        <ReButton icon="Download" :show-text="true" :disabled="!filteredInstances.length" @click="exportInstancesCsv">
          导出 CSV
        </ReButton>
        <ReButton icon="Download" :show-text="true" :disabled="!filteredInstances.length" @click="exportInstancesJson">
          导出 JSON
        </ReButton>
        <span class="count">{{ countText }}</span>
      </div>
      <!-- 当前生效筛选 chips + 一键清空 -->
      <div v-if="activeFilters.length" class="filter-chips">
        <span class="chips-label">筛选条件</span>
        <span v-for="chip in activeFilters" :key="chip.key" class="filter-chip">
          {{ chip.label }}
          <button type="button" class="chip-x" :aria-label="`移除筛选：${chip.label}`" @click="removeFilter(chip)">×</button>
        </span>
        <button type="button" class="chip-reset" @click="resetFilters">清空筛选</button>
      </div>
      <!-- 查询失败：错误态 + 重试（区别于「未启用」降级提示） -->
      <div v-if="loadError" class="load-error">
        <span class="load-error-text">{{ message }}</span>
        <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="onQuery">重试</ReButton>
      </div>
      <!-- 未启用等降级提示 -->
      <ReEmpty v-else-if="message" :description="message" :image-size="70" style="padding: 16px 0" />
      <!-- 分组模式：按 uriSpec 分组，组头可折叠/展开，组内为子表 -->
      <template v-else-if="groupByService">
        <ReEmpty v-if="!filteredInstances.length" description="暂无服务实例" :image-size="70" style="padding: 16px 0" />
        <div
          v-for="group in groupedInstances"
          :key="group.key"
          class="group-block"
        >
          <button
            type="button"
            class="group-head"
            :aria-expanded="!isGroupCollapsed(group.key)"
            :title="`展开/折叠分组：${group.key}`"
            @click="toggleGroup(group.key)"
          >
            <ReIcon
              :name="isGroupCollapsed(group.key) ? 'CaretRight' : 'CaretBottom'"
              :size="12"
              class="group-arrow"
            />
            <span class="group-uri mono">{{ group.key }}</span>
            <span class="group-count">{{ group.items.length }} 个实例</span>
            <span class="group-weight mono" title="组内权重合计">Σ权重 {{ group.weight }}</span>
            <span
              v-for="[env, n] in group.envs"
              :key="env"
              class="group-env"
              :title="`环境 ${env}：${n} 个实例`"
            >{{ env }}×{{ n }}</span>
          </button>
          <ReTable
            v-if="!isGroupCollapsed(group.key)"
            :data="group.items"
            :columns="instanceColumns"
            :loading="loading"
            table-id="discovery-instances"
          >
            <template #col-weight="{ row }">
              <el-tooltip :content="weightTooltip(row.weight)" placement="top" :show-after="150">
                <div class="weight-cell">
                  <span class="weight-num mono">{{ row.weight ?? "-" }}</span>
                  <span class="weight-track"><span class="weight-bar" :style="{ width: weightPercent(row.weight) + '%' }" /></span>
                </div>
              </el-tooltip>
            </template>
            <template #col-metadata="{ row }">
              <span v-if="!metadataOf(row).length" class="muted">—</span>
              <span v-else class="md-wrap">
                <span
                  v-for="e in metadataOf(row).slice(0, 2)"
                  :key="e.k"
                  class="md-tag mono"
                  :title="`${e.k} = ${e.full}`"
                >{{ e.k }}={{ e.short }}</span>
                <el-popover
                  v-if="metadataOf(row).length > 2"
                  placement="top"
                  :width="340"
                  trigger="click"
                >
                  <template #reference>
                    <span class="md-more">+{{ metadataOf(row).length - 2 }}</span>
                  </template>
                  <div class="md-pop">
                    <div v-for="e in metadataOf(row)" :key="e.k" class="md-pop-row">
                      <span class="md-pop-key mono">{{ e.k }}</span>
                      <span class="md-pop-val mono">{{ e.full }}</span>
                    </div>
                  </div>
                </el-popover>
              </span>
            </template>
            <template #col-op="{ row }">
              <ReButton size="small" :show-text="true" @click="openDetail(row)">详情</ReButton>
            </template>
          </ReTable>
        </div>
      </template>
      <!-- 平铺模式：远程 loader 模式（自动刷新轮询会真正打到后端），auto-refresh 入口默认关闭 -->
      <ReTable
        v-else
        ref="flatTableRef"
        :loader="discoveryLoader"
        :columns="instanceColumns"
        :loading="loading"
        :auto-refresh="{ defaultOn: false }"
        table-id="discovery-instances"
      >
        <template #col-weight="{ row }">
          <el-tooltip :content="weightTooltip(row.weight)" placement="top" :show-after="150">
            <div class="weight-cell">
              <span class="weight-num mono">{{ row.weight ?? "-" }}</span>
              <span class="weight-track"><span class="weight-bar" :style="{ width: weightPercent(row.weight) + '%' }" /></span>
            </div>
          </el-tooltip>
        </template>
        <template #col-metadata="{ row }">
          <span v-if="!metadataOf(row).length" class="muted">—</span>
          <span v-else class="md-wrap">
            <span
              v-for="e in metadataOf(row).slice(0, 2)"
              :key="e.k"
              class="md-tag mono"
              :title="`${e.k} = ${e.full}`"
            >{{ e.k }}={{ e.short }}</span>
            <el-popover
              v-if="metadataOf(row).length > 2"
              placement="top"
              :width="340"
              trigger="click"
            >
              <template #reference>
                <span class="md-more">+{{ metadataOf(row).length - 2 }}</span>
              </template>
              <div class="md-pop">
                <div v-for="e in metadataOf(row)" :key="e.k" class="md-pop-row">
                  <span class="md-pop-key mono">{{ e.k }}</span>
                  <span class="md-pop-val mono">{{ e.full }}</span>
                </div>
              </div>
            </el-popover>
          </span>
        </template>
        <template #col-op="{ row }">
          <ReButton size="small" :show-text="true" @click="openDetail(row)">详情</ReButton>
        </template>
      </ReTable>
    </ReCard>

    <!-- 变更时间线 + resync -->
    <ReCard :radius="12" shadow="never">
      <template #header>
        <div class="tl-head">
          <span class="card-h">变更时间线</span>
          <div class="tl-actions">
            <div class="tl-filter" role="group" aria-label="事件类型筛选">
              <button
                v-for="opt in eventFilterOptions"
                :key="opt.value"
                type="button"
                :class="['tl-filter-btn', { active: eventFilter === opt.value }]"
                @click="eventFilter = opt.value"
              >
                {{ opt.label }}
                <span class="tl-filter-count">{{ eventCounts[opt.value] }}</span>
              </button>
            </div>
            <div class="tl-filter" role="group" aria-label="时间范围筛选">
              <button
                v-for="opt in eventTimeOptions"
                :key="opt.value"
                type="button"
                :class="['tl-filter-btn', { active: eventTimeFilter === opt.value }]"
                @click="eventTimeFilter = opt.value"
              >{{ opt.label }}</button>
            </div>
            <ReButton icon="DocumentCopy" :show-text="true" :disabled="!filteredEvents.length" @click="copyEvents">
              复制
            </ReButton>
            <ReButton icon="Download" :show-text="true" :disabled="!filteredEvents.length" @click="exportEventsCsv">
              导出
            </ReButton>
            <ReButton icon="RefreshRight" :show-text="true" :loading="resyncing" @click="resync">
              重新同步
            </ReButton>
            <ReButton :show-text="true" :disabled="!events.length" @click="clearEvents">清空</ReButton>
          </div>
        </div>
      </template>
      <div v-if="eventsTruncated" class="tl-truncated">
        时间线已达保留上限（{{ EVENT_CAP }} 条），更早事件已被丢弃；如需留存请先导出再清空。
      </div>
      <div v-if="!events.length" class="muted tl-empty">
        暂无变更事件：开启表格自动刷新或手动刷新后，实例的上线 / 下线 / 变更将按时间记录在此（最多保留 50 条）。
      </div>
      <div v-else-if="!displayEvents.length" class="muted tl-empty">当前筛选条件下暂无事件。</div>
      <ul v-else class="tl-list">
        <template v-for="row in timelineRows" :key="row.key">
          <li v-if="row.kind === 'date'" class="tl-date">
            <span class="tl-date-text mono">{{ row.label }}</span>
          </li>
          <li v-else :class="['tl-item', { 'tl-fresh': row.ev.fresh }]">
            <span :class="['tl-dot', `tl-dot-${row.ev.type}`]" />
            <span class="tl-time mono">{{ row.ev.time }}</span>
            <span :class="['tl-badge', `tl-badge-${row.ev.type}`]">{{ eventTypeLabel(row.ev.type) }}</span>
            <span class="tl-text">{{ row.ev.text }}</span>
            <span v-if="row.ev.count > 1" class="tl-merge">合并 {{ row.ev.count }} 条</span>
          </li>
        </template>
      </ul>
    </ReCard>

    <!-- 实例详情抽屉 -->
    <el-drawer v-model="detailVisible" title="实例详情" size="440px" :append-to-body="true">
      <div v-if="detailRow" class="detail-body">
        <div class="detail-grid">
          <div class="detail-item"><span class="detail-label">ID</span><span class="detail-value mono">{{ detailRow.id || "—" }}</span></div>
          <div class="detail-item"><span class="detail-label">主机</span><span class="detail-value mono">{{ detailRow.host }}</span></div>
          <div class="detail-item"><span class="detail-label">端口</span><span class="detail-value mono">{{ detailRow.port }}</span></div>
          <div class="detail-item"><span class="detail-label">协议</span><span class="detail-value">{{ detailRow.protocol }}</span></div>
          <div class="detail-item"><span class="detail-label">权重</span><span class="detail-value">{{ detailRow.weight ?? "—" }}</span></div>
          <div class="detail-item"><span class="detail-label">环境</span><span class="detail-value">{{ detailRow.env || "—" }}</span></div>
          <div class="detail-item detail-item-full">
            <span class="detail-label">服务标识</span>
            <span class="detail-value mono">{{ normalizeUriSpec(detailRow.uriSpec) || "（未设置）" }}</span>
          </div>
        </div>
        <div class="detail-section">
          <div class="detail-section-title">元数据（{{ detailMetadata.length }}）</div>
          <div v-if="!detailMetadata.length" class="muted">无元数据</div>
          <div v-else class="detail-md">
            <div v-for="[k, v] in detailMetadata" :key="k" class="detail-md-row">
              <span class="md-pop-key mono">{{ k }}</span>
              <span class="md-pop-val mono">{{ typeof v === "object" ? JSON.stringify(v) : String(v ?? "") }}</span>
            </div>
          </div>
        </div>
        <div class="detail-section">
          <div class="detail-section-title">变更事件（{{ detailEvents.length }}）</div>
          <div v-if="!detailEvents.length" class="muted">该实例暂无变更事件记录。</div>
          <ul v-else class="detail-events">
            <li v-for="(e, i) in detailEvents" :key="`${e.time}-${e.type}-${i}`" class="detail-event">
              <span class="tl-time mono">{{ e.time }}</span>
              <span :class="['tl-badge', `tl-badge-${e.type}`]">{{ eventTypeLabel(e.type) }}</span>
              <span class="tl-text">{{ e.text }}</span>
            </li>
          </ul>
        </div>
      </div>
    </el-drawer>
    </template>

    <ScatterGroupPanel v-if="viewMode === 'scatter'" />
  </div>
</template>

<style scoped lang="scss">
.disc-mode {
  display: flex;
  align-items: center;
}
.card-h { font-size: 15px; font-weight: 600; }
.px { display: flex; flex-direction: column; gap: 14px; }
.status-layout {
  display: flex;
  align-items: flex-start;
  gap: 28px;
  flex-wrap: wrap;
}
.status-badges {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  min-width: 170px;
}
.metric-grid {
  flex: 1;
  min-width: 300px;
  display: grid;
  grid-template-columns: repeat(2, minmax(140px, 1fr));
  gap: 10px 28px;
}
.metric-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.metric-label { font-size: 12px; color: var(--text-tertiary); }
.metric-value { font-size: 15px; font-weight: 600; color: var(--text-primary); }
.metric-sub {
  font-size: 11px;
  color: var(--text-tertiary);
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.load-error {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--status-error-border);
  background: var(--status-error-bg);
  border-radius: var(--radius-md);
  margin-bottom: 12px;
}
.load-error-text { color: var(--status-error-text); font-size: 13px; }
.weight-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}
.weight-num { flex-shrink: 0; min-width: 22px; text-align: right; }
.weight-track {
  flex: 1;
  min-width: 48px;
  height: 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  overflow: hidden;
}
.weight-bar {
  display: block;
  height: 100%;
  border-radius: var(--radius-sm);
  background: var(--brand-gradient);
  transition: width 0.25s var(--ease-out);
}
.md-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.md-tag {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--brand-50);
  color: var(--brand-300);
  font-size: 11px;
  line-height: 18px;
}
.md-more {
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
  transition: color 0.15s var(--ease-out), background 0.15s var(--ease-out);
  &:hover {
    color: var(--brand-600);
    background: var(--brand-50);
  }
}
.md-pop {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 240px;
  overflow-y: auto;
}
.md-pop-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
}
.md-pop-key {
  flex-shrink: 0;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-tertiary);
}
.md-pop-val {
  color: var(--text-secondary);
  word-break: break-all;
}
.status-badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: var(--radius-md);
  font-size: 12px;
  font-weight: 600;
}
.status-on {
  background: var(--sev-p3-bg);
  color: var(--sev-p3-text);
  border: 1px solid var(--sev-p3-border);
}
.status-off {
  background: var(--bg-fill);
  color: var(--text-tertiary);
  border: 1px solid var(--border-default);
}
.status-err {
  background: var(--status-error-bg);
  color: var(--status-error-text);
  border: 1px solid var(--status-error-border);
}
.hint {
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--sev-p2-bg);
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 13px;
}
.muted { color: var(--text-tertiary); font-size: 12px; }
.mono { font-family: monospace; font-size: 12px; }
.query-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.count { margin-left: auto; font-size: 12px; color: var(--text-tertiary); }
/* 筛选 chips */
.filter-chips {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.chips-label {
  font-size: 12px;
  color: var(--text-tertiary);
}
.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px 2px 10px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  font-size: 12px;
  color: var(--text-secondary);
}
.chip-x {
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  padding: 2px 4px;
  transition: color 0.15s var(--ease-out);
  &:hover { color: var(--status-error-text); }
}
.chip-reset {
  border: none;
  background: transparent;
  color: var(--brand-600);
  cursor: pointer;
  font-size: 12px;
  padding: 2px 4px;
  &:hover { text-decoration: underline; }
}
.group-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
}
.group-block {
  margin-bottom: 8px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 12px;
  cursor: pointer;
  user-select: none;
  background: var(--bg-fill);
  border: none;
  font: inherit;
  text-align: left;
  transition: background 0.15s var(--ease-out);
  &:hover { background: var(--bg-hover); }
  &:focus-visible {
    box-shadow: var(--focus-ring);
    outline: none;
    z-index: 1;
  }
}
.group-arrow { flex-shrink: 0; color: var(--text-tertiary); }
.group-uri { font-size: 13px; font-weight: 600; }
.group-count { margin-left: auto; font-size: 12px; color: var(--text-tertiary); }
/* 变更时间线 */
.tl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}
.tl-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tl-empty { padding: 8px 0; }
.tl-date {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 4px 2px;
  &::after {
    content: "";
    flex: 1;
    border-top: 1px dashed var(--border-default);
  }
}
.tl-date-text {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-tertiary);
}
.tl-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 320px;
  overflow-y: auto;
}
.tl-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px dashed var(--border-default);
  font-size: 13px;
  &:last-child { border-bottom: none; }
}
.tl-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.tl-dot-up { background: var(--status-success); }
.tl-dot-down { background: var(--status-error); }
.tl-dot-change { background: var(--brand-400); }
.tl-time { color: var(--text-tertiary); flex-shrink: 0; }
.tl-badge {
  font-size: 12px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  font-weight: 600;
  flex-shrink: 0;
}
.tl-badge-up { background: var(--sev-p3-bg); color: var(--sev-p3-text); }
.tl-badge-down { background: var(--status-error-bg); color: var(--status-error-text); }
.tl-badge-change { background: var(--brand-50); color: var(--brand-300); }
.tl-text { color: var(--text-secondary); min-width: 0; }
.tl-merge {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary);
}
.tl-filter {
  display: flex;
  align-items: center;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.tl-filter-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 12px;
  padding: 4px 10px;
  cursor: pointer;
  transition: background 0.15s var(--ease-out), color 0.15s var(--ease-out);
  &:hover { color: var(--text-secondary); }
  &.active {
    background: var(--brand-50);
    color: var(--brand-600);
    font-weight: 600;
  }
}
.tl-filter-count { font-size: 11px; opacity: 0.75; }
/* 协议快捷 pills */
.proto-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.proto-pill {
  border: 1px solid var(--border-default);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1;
  padding: 5px 12px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background 0.15s var(--ease-out), color 0.15s var(--ease-out), border-color 0.15s var(--ease-out);
  &:hover {
    color: var(--brand-600);
    border-color: var(--brand-300);
  }
  &.active {
    background: var(--brand-50);
    border-color: var(--brand-300);
    color: var(--brand-600);
    font-weight: 600;
  }
  &:focus-visible {
    box-shadow: var(--focus-ring);
    outline: none;
  }
}
/* 分组自动刷新倒计时 */
.group-countdown {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary);
}
/* 组头汇总：权重合计与环境徽标 */
.group-weight {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}
.group-env {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 18px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  background: var(--brand-50);
  color: var(--brand-600);
}
/* 时间线截断提示 */
.tl-truncated {
  margin-bottom: 8px;
  padding: 6px 12px;
  border: 1px dashed var(--sev-p2-border);
  background: var(--sev-p2-bg);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 12px;
}
/* 新事件入场高亮（一次性，数秒后由 freshTimer 统一清除） */
.tl-item.tl-fresh {
  animation: tl-fresh-in 0.35s var(--ease-out);
  background: var(--brand-50);
  border-radius: var(--radius-sm);
}
@keyframes tl-fresh-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}
/* 实例详情抽屉 */
.detail-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
}
.detail-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.detail-item-full { grid-column: 1 / -1; }
.detail-label { font-size: 12px; color: var(--text-tertiary); }
.detail-value {
  font-size: 13px;
  color: var(--text-primary);
  word-break: break-all;
}
.detail-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.detail-section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.detail-md {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.detail-md-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
}
.detail-events {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}
.detail-event {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--border-default);
  font-size: 13px;
  &:last-child { border-bottom: none; }
}
</style>
