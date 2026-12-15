<script setup lang="ts">
/**
 * scatter 组网态势（只读）：节点口径、成员表、拓扑、服务池与成员变更时间线。
 *
 * <p>数据源为本宿主 JVM 内的 scatter 实例（后端点 /scatter/status|members|pool）；
 * 端点未启用（HTTP 404）时展示降级提示，不伪造数据。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import {
  getScatterStatus, getScatterMembersPage, getScatterPool, getScatterEvents, getScatterFaults, getScatterHealth, getScatterCluster,
  drainScatter, undrainScatter, setScatterStrategy, setScatterWeight,
  syncScatterNow, getScatterSyncState, cancelScatterSync, resetScatterMetrics,
  type ScatterStatus, type ScatterMember, type ScatterPool, type ScatterPoolInstance,
  type ScatterMemberEvents, type ScatterBreakerState, type ScatterFaults, type ScatterHealth,
  type ScatterClusterView, type ScatterClusterNode,
} from "../api/serviceManage";

/** 成员变更时间线条目（type 为内部码，界面走语言包） */
interface TimelineItem {
  time: number;
  type: "added" | "removed" | "changed";
  id: string;
  text: string;
}

/** 自动刷新档位（秒；0 = 关闭） */
const { t } = useI18n();
const REFRESH_OPTIONS = computed(() => [
  { label: t("menu.server.scatter.off"), value: 0 },
  { label: `5 ${t("menu.server.scatter.seconds")}`, value: 5 },
  { label: `10 ${t("menu.server.scatter.seconds")}`, value: 10 },
  { label: `30 ${t("menu.server.scatter.seconds")}`, value: 30 },
]);

/** scatter 组网面板文案键（menu.server.scatter.*；模板与 script 共用） */
type ScatterKey =
  | "title" | "hostView" | "live" | "updatedAt" | "refresh" | "autoRefresh" | "off" | "seconds"
  | "disabledHint" | "disabledHint2" | "loadFailed" | "retry" | "empty" | "singleNode" | "poolEmpty" | "timelineEmpty"
  | "normal" | "drain" | "configValue" | "mesh" | "biz" | "mode" | "strategy"
  | "members" | "forwarded" | "local" | "skipped" | "failed" | "retried" | "streamed" | "streamBroken" | "avg"
  | "drainLabel" | "strategyLabel" | "apply" | "weightLabel" | "syncNow" | "resetStats"
  | "writeDisabled" | "authFailFrames" | "authFailHint" | "breaker" | "remaining" | "rejectedMembers"
  | "meshNodes" | "endpoints" | "entries" | "rounds" | "syncOk" | "syncFail" | "roundFailures"
  | "heartbeatSent" | "heartbeatFailures" | "nodesAdded" | "nodesUpdated" | "nodesRemoved" | "lastRound"
  | "skipPrefix" | "failuresTimes" | "samples" | "seriesTitle" | "seriesAria" | "seriesTooltip"
  | "configToggle" | "configCollapse" | "configExpand" | "protocol" | "autoDiscovery" | "subnet" | "localSubnet" | "seeds" | "none"
  | "discoveryInterval" | "heartbeat" | "removeThreshold" | "persistence" | "on" | "offState"
  | "meshAuth" | "forwardTimeout" | "retries" | "forwardStreaming" | "breakerThreshold" | "cooldown" | "routingKey" | "routingHeader"
  | "excludePrefixes" | "metadata"
  | "membersTitle" | "searchPlaceholder" | "allProtocols" | "sortByNode" | "sortByWeight"
  | "sortByHeartbeat" | "sortByRecent" | "colNode" | "colAddress" | "colProtocol" | "colRole" | "colWeight"
  | "colHeartbeatFailures" | "colLastSeen" | "colBreakerForward" | "thisNode" | "seedTag" | "memberTag"
  | "staleHint" | "cooling" | "pageCount" | "meshCountThisPage" | "endpointCountThisPage" | "selfWeight"
  | "prevPage" | "nextPage" | "pageLabel" | "perPage" | "peerStatsTitle" | "forwardedShort" | "failedShort"
  | "failureRate" | "peerAvg" | "streamedShort" | "topologyTitle" | "topologyHint" | "topologyAria"
  | "poolTitle" | "poolPathPlaceholder" | "query" | "timelineTitle" | "tlAdded" | "tlRemoved" | "tlChanged"
  | "healthUp" | "healthDown" | "statsSince" | "statsSinceStart"
  | "justNow" | "secondsAgo" | "minutesAgo" | "hoursAgo"
  | "runtimeOps" | "confirm" | "cancel" | "opFailed"
  | "drainConfirm" | "undrainConfirm" | "drainedOk" | "undrainedOk"
  | "strategyConfirm" | "strategyOk" | "syncConfirm" | "syncAccepted" | "syncAcceptedTask"
  | "syncRunning" | "syncDone" | "syncRoundsDone" | "syncFailed" | "syncUnknownError"
  | "syncCancelOk" | "syncCancelled" | "resetConfirm" | "resetOk"
  | "weightConfirm" | "weightOk"
  | "skipLoopGuard" | "skipWebSocket" | "skipSse" | "skipAsync" | "skipBodyTooLarge" | "skipPathExcluded"
  | "skipRouteMiss" | "skipCircuitOpen" | "skipDrained" | "skipUnknown"
  | "clusterTitle" | "clusterDisabled" | "clusterRefresh" | "clusterTotals" | "clusterUnreachable"
  | "clusterReachLocal" | "clusterReachRemote" | "clusterReachUnreachable" | "clusterHealth" | "clusterLatency"
  | "frameUnknown" | "frameAuthFail" | "frameRejected" | "frameDiscRateLimited"
  | "healthDetail" | "schedulerCheck" | "lastRoundCheck" | "membersCheck" | "mainMetrics" | "secondaryMetrics"
  | "staleData" | "viewMember" | "viewBreaker" | "viewTopPeer" | "timelineAll" | "timelineSearch" | "timelineAdmin"
  | "syncCancel" | "syncIdle" | "poolOnlyUri" | "poolDetail" | "poolCollapse"
  | "exportMembers" | "exportPool" | "exportCluster" | "pageJump" | "pageTotal" | "sortAsc" | "sortDesc" | "selfShort"
  | "peerDetail" | "peerDetailHint" | "peerForwarded" | "peerFailed" | "peerSamples" | "peerBreakerOpen" | "peerBreakerClosed" | "peerLocate"
  | "syncProgress" | "syncTaskId" | "syncRounds" | "metricChanged"
  | "topologyStale" | "topologyCooling" | "faultAuth" | "faultBreaker" | "faultRejected" | "faultTopPeer" | "faultGoto"
  | "poolGroupCount" | "clusterSource" | "clusterSourceLocal" | "poolOnlyUriClear";
function st(key: ScatterKey, params?: Record<string, unknown>): string {
  return params ? t(`menu.server.scatter.${key}`, params) : t(`menu.server.scatter.${key}`);
}

/** 排空开关选项 */
const DRAIN_OPTIONS = computed(() => [
  { label: st("normal"), value: "normal" },
  { label: st("drain"), value: "drain" },
]);

/** 负载均衡策略选项（末项为空值 = 恢复配置值） */
const STRATEGY_OPTIONS = computed(() => [
  { label: "weight", value: "weight" },
  { label: "random", value: "random" },
  { label: "round", value: "round" },
  { label: st("configValue"), value: "" },
]);

/** 成员搜索关键字（匹配 serverId/host/协议；写回 URL） */
const route = useRoute();
const router = useRouter();
const memberKeyword = ref(queryText("scatterKeyword"));
/** 成员协议过滤（空 = 全部；写回 URL） */
const memberProtocolFilter = ref(queryText("scatterProtocol"));
/** 成员排序键（写回 URL） */
const memberSortKey = ref<"serverId" | "weight" | "heartbeatFailures" | "lastSeenAtMillis">(
  (["serverId", "weight", "heartbeatFailures", "lastSeenAtMillis"].includes(queryText("scatterSort"))
    ? queryText("scatterSort")
    : "serverId") as "serverId" | "weight" | "heartbeatFailures" | "lastSeenAtMillis",
);
/** 成员排序方向（写回 URL；缺省由后端按字段决定，前端显式传便于刷新恢复） */
const memberSortOrder = ref<"asc" | "desc">(queryText("scatterOrder") === "asc" ? "asc" : "desc");
/** 服务池查询路径（空 = 本节点分组；写回 URL） */
const poolPathInput = ref(queryText("scatterPoolPath"));
/** 服务池当前查询路径 */
const poolPath = ref(queryText("scatterPoolPath"));
/** 是否显示生效配置块 */
const showConfig = ref(false);
/** 诊断视图（/scatter/faults，只读） */
const faults = ref<ScatterFaults | null>(null);
/** 健康探针（/scatter/health，只读） */
const health = ref<ScatterHealth | null>(null);
/** 跨节点聚合视图（/scatter/cluster，只读；关闭时后端回 enabled=false） */
const cluster = ref<ScatterClusterView | null>(null);
/** 聚合加载中（独立于主加载，失败保留上次结果） */
const clusterLoading = ref(false);
/** 成员服务端分页总数 */
const memberTotal = ref(0);
/** 成员页码（写回 URL） */
const memberPage = ref(Math.max(1, Number(queryText("scatterPage")) || 1));
/** 成员每页条数（写回 URL） */
const memberPageSize = ref([20, 50, 100, 500].includes(Number(queryText("scatterPageSize")))
  ? Number(queryText("scatterPageSize")) : 50);
/** 健康诊断展开 */
const showHealthDetail = ref(false);
/** 拓扑选中节点（点击联动成员表定位） */
const selectedTopologyId = ref("");
/** 服务池展开详情的实例键 */
const expandedPoolKey = ref("");
/** 服务池只看某 uriSpec（空 = 全部） */
const poolOnlyUri = ref(queryText("scatterPoolUri"));
/** 时间线类型筛选 */
const timelineFilter = ref<"all" | "added" | "removed" | "changed" | "admin">("all");
/** 时间线关键字 */
const timelineKeyword = ref("");
/** 跳页输入 */
const pageJumpInput = ref(1);
/** SSE 连接（事件实时推送；失败自动回落轮询） */
let eventSource: EventSource | undefined;
/** SSE 是否已连通（用于展示实时标记，不连通不伪造） */
const sseLive = ref(false);
/** 同步任务轮询定时器 */
let syncPollTimer: ReturnType<typeof setInterval> | undefined;
/** 同步任务进行中文案 */
const syncTaskText = ref("");
/** 同步任务 ID（进行时常驻展示） */
const syncTaskId = ref<number | null>(null);
/** 同步已跑轮数（后端回读） */
const syncRoundsRun = ref<number | null>(null);
/** 对端详情选中（点按对端行展开） */
const selectedPeerId = ref("");
/** 主指标上一帧值（变化高亮用） */
const prevMainMetrics = ref<Record<string, string>>({});
/** 主指标变化集合（本次刷新与上帧不同） */
const changedMetrics = ref<Set<string>>(new Set());
/** 最近一次真实加载时刻（毫秒；加载完成时刷新，失败保留旧时刻） */
const lastLoadedAt = ref(0);

function queryText(key: string): string {
  const value = route.query[key];
  return typeof value === "string" ? value : "";
}

/** 筛选写回 URL（replace，不堆历史） */
function syncFiltersToUrl(): void {
  const query = { ...route.query };
  const put = (key: string, value: string) => {
    if (value) query[key] = value;
    else delete query[key];
  };
  put("scatterKeyword", memberKeyword.value.trim());
  put("scatterProtocol", memberProtocolFilter.value);
  put("scatterSort", memberSortKey.value === "serverId" ? "" : memberSortKey.value);
  put("scatterOrder", memberSortOrder.value === "asc" ? "asc" : "desc");
  put("scatterPage", memberPage.value > 1 ? String(memberPage.value) : "");
  put("scatterPageSize", memberPageSize.value === 50 ? "" : String(memberPageSize.value));
  put("scatterPoolPath", poolPath.value);
  put("scatterPoolUri", poolOnlyUri.value);
  void router.replace({ path: route.path, query });
}

watch([memberKeyword, memberProtocolFilter, memberSortKey, memberSortOrder, poolPath, poolOnlyUri, memberPage, memberPageSize], syncFiltersToUrl);

/** 当前自动刷新档位（秒；0 = 关闭；缺省 10 秒，避免打开面板看旧数） */
const refreshSeconds = ref(10);
/** 排空开关当前值 */
const drainMode = ref<"normal" | "drain">("normal");
/** 策略选择当前值 */
const strategyChoice = ref("weight");
/** 权重输入当前值 */
const weightInput = ref(1);
/** 写操作进行中（防重复提交） */
const adminBusy = ref(false);
/** 加载中 */
const loading = ref(false);
/** 是否已成功加载过至少一次（骨架屏判定） */
const loadedOnce = ref(false);
/** 管理端点未启用（HTTP 404） */
const disabled = ref(false);
/** 加载失败文案 */
const errorText = ref("");
/** 组网态势 */
const status = ref<ScatterStatus | null>(null);
/** 成员表 */
const members = ref<ScatterMember[]>([]);
/** 服务池 */
const pool = ref<ScatterPool | null>(null);
/** 每秒跳动的当前时间（相对时间自走） */
const now = ref(Date.now());
/** 成员变更时间线（最多保留 60 条） */
const timeline = ref<TimelineItem[]>([]);

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | undefined;
/** 相对时间定时器 */
let tickTimer: ReturnType<typeof setInterval> | undefined;
/** 上一次成员快照（用于生成变更时间线） */
let lastSnapshot = new Map<string, ScatterMember>();

/**
 * 拉取态势/成员/服务池（并发且各自落地，失败降级不伪造数据）。
 */
async function load(): Promise<void> {
  loading.value = true;
  errorText.value = "";
  clusterLoading.value = true;
  try {
    const [nextStatus, nextMembers, nextPool, nextEvents, nextFaults, nextHealth, nextCluster] = await Promise.all([
      getScatterStatus(),
      getScatterMembersPage({
        keyword: memberKeyword.value.trim() || undefined,
        protocol: memberProtocolFilter.value || undefined,
        sort: memberSortKey.value,
        order: memberSortOrder.value,
        page: memberPage.value,
        pageSize: memberPageSize.value,
      }).catch(() => null),
      getScatterPool(poolPath.value || undefined),
      getScatterEvents(60).catch(() => null as ScatterMemberEvents | null),
      getScatterFaults().catch(() => null as ScatterFaults | null),
      getScatterHealth().catch(() => null as ScatterHealth | null),
      getScatterCluster().catch(() => null as ScatterClusterView | null),
    ]);
    status.value = nextStatus ?? status.value;
    faults.value = nextFaults ?? faults.value;
    health.value = nextHealth ?? health.value;
    if (nextCluster) {
      cluster.value = nextCluster;
    }
    if (nextMembers) {
      memberTotal.value = nextMembers.total ?? 0;
      applyMembers(Array.isArray(nextMembers.items) ? nextMembers.items : []);
      pageJumpInput.value = memberPage.value;
    }
    pool.value = nextPool ?? pool.value;
    if (nextEvents?.items?.length) {
      mergeServerEvents(nextEvents.items);
    }
    lastLoadedAt.value = Date.now();
    // 主指标变化高亮：与上一帧对比，变化项本轮标.changed（下一轮自然覆盖）
    {
      const cur: Record<string, string> = {
        members: String(nextStatus?.mesh?.memberCount ?? members.value.length),
        forwarded: String(nextStatus?.forward?.forwarded ?? 0),
        failureRate: mainFailureRateText.value,
        p95: p95Text.value,
      };
      const changed = new Set<string>();
      for (const [k, v] of Object.entries(cur)) {
        if (prevMainMetrics.value[k] !== undefined && prevMainMetrics.value[k] !== v) changed.add(k);
      }
      changedMetrics.value = changed;
      prevMainMetrics.value = cur;
    }
    if (!adminBusy.value && nextStatus?.management) {
      drainMode.value = nextStatus.management.drained ? "drain" : "normal";
      const override = nextStatus.management.strategyOverride;
      strategyChoice.value = override && override.trim() ? override : "";
      weightInput.value = nextStatus.management.currentWeight ?? 1;
    }
    disabled.value = false;
    loadedOnce.value = true;
  } catch (e) {
    const err = e as { response?: { status?: number }; message?: string };
    if (err?.response?.status === 404) {
      disabled.value = true;
      status.value = null;
      members.value = [];
      pool.value = null;
    } else {
      errorText.value = err?.message || String(e);
    }
  } finally {
    loading.value = false;
    clusterLoading.value = false;
  }
}

/**
 * 单独刷新跨节点聚合（失败保留上次结果，不影响本机视图）。
 */
async function loadCluster(): Promise<void> {
  clusterLoading.value = true;
  try {
    const next = await getScatterCluster();
    if (next) {
      cluster.value = next;
      lastLoadedAt.value = Date.now();
    }
  } catch {
    // 聚合拉取失败保留上次结果，本机视图不受影响
  } finally {
    clusterLoading.value = false;
  }
}

/**
 * 把后端事件历史合并到时间线（按时间+serverId+事件去重，后端为准）。
 *
 * @param items 后端事件列表（最新在前）
 */
function mergeServerEvents(items: { occurredAtMillis: number; event?: string; serverId?: string; host?: string; port?: number; protocol?: string; metadata?: Record<string, string> }[]): void {
  const mapped: TimelineItem[] = items.map((item) => {
    const admin = item.protocol === "admin" || String(item.serverId || "").startsWith("admin:");
    let type: TimelineItem["type"] = "changed";
    if (admin) {
      type = "changed";
    } else if (item.event === "REMOVE") {
      type = "removed";
    } else if (item.event === "ADD") {
      type = "added";
    }
    const detail = item.metadata?.detail;
    const addr = item.host ? `${item.host}:${item.port ?? ""}` : "";
    const text = admin && detail ? detail : addr ? `${addr}（${item.protocol || ""}）` : detail || "";
    return {
      time: item.occurredAtMillis || Date.now(),
      type,
      id: item.serverId || (admin ? "admin" : ""),
      text,
    };
  });
  // 时间线只认后端历史：不与本地轮询差分合并，避免同变更双条目。
  mapped.sort((a, b) => b.time - a.time);
  timeline.value = mapped.slice(0, 60);
}

/**
 * 应用成员快照并生成「上线 / 下线 / 变更」时间线事件。
 *
 * @param list 最新成员快照
 */
function applyMembers(list: ScatterMember[]): void {
  const next = new Map<string, ScatterMember>();
  for (const member of list) {
    next.set(member.serverId, member);
  }
  const events: TimelineItem[] = [];
  const stamp = Date.now();
  for (const [id, current] of next) {
    const previous = lastSnapshot.get(id);
    if (!previous) {
      events.push({ time: stamp, type: "added", id, text: `${current.host}:${current.port}（${current.protocol}）` });
      continue;
    }
    if (previous.host !== current.host || previous.port !== current.port
        || previous.protocol !== current.protocol || previous.weight !== current.weight) {
      events.push({ time: stamp, type: "changed", id, text: `${previous.host}:${previous.port} → ${current.host}:${current.port}` });
    }
  }
  for (const [id, previous] of lastSnapshot) {
    if (!next.has(id)) {
      events.push({ time: stamp, type: "removed", id, text: `${previous.host}:${previous.port}（${previous.protocol}）` });
    }
  }
  if (events.length > 0) {
    // 本地差分只作兜底：后端历史可用时由 mergeServerEvents 覆盖，不在此堆叠。
    if (!timeline.value.length) {
      timeline.value = [...events.reverse()].slice(0, 60);
    }
  }
  lastSnapshot = next;
  members.value = list;
}

/**
 * 重置自动刷新定时器（0 = 关闭）。
 */
function resetPoll(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
  if (refreshSeconds.value > 0) {
    pollTimer = setInterval(() => {
      if (!document.hidden) {
        load();
      }
    }, refreshSeconds.value * 1000);
  }
}

watch(refreshSeconds, resetPoll);

/** 筛选变化回第 1 页并服务端重查（防抖由输入框自身节流，这里直接以当前值为准） */
let filterTimer: ReturnType<typeof setTimeout> | undefined;
watch([memberKeyword, memberProtocolFilter], () => {
  if (filterTimer) clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    memberPage.value = 1;
    void load();
  }, 300);
});
watch([memberSortKey, memberSortOrder], () => {
  memberPage.value = 1;
  void load();
});
watch(memberPage, () => void load());
watch(memberPageSize, () => {
  memberPage.value = 1;
  void load();
});

/** 跳页：钳制到 1..总页数 */
function jumpToPage(): void {
  const target = Math.max(1, Math.min(memberTotalPages.value, Number(pageJumpInput.value) || 1));
  pageJumpInput.value = target;
  memberPage.value = target;
}

/** 浏览器下载 Blob（CSV 导出，带 BOM 保证 Excel 中文） */
function downloadCsv(filename: string, rows: string[][]): void {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const text = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** 导出成员（当前已加载页口径，文件名带时刻） */
function exportMembersCsv(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadCsv(`scatter-members-${stamp}.csv`, [
    ["serverId", "host", "port", "protocol", "weight", "seed", "self", "heartbeatFailures", "lastSeenAtMillis"],
    ...members.value.map((m) => [m.serverId, m.host, String(m.port), m.protocol, String(m.weight ?? ""), String(!!m.seed), String(!!m.self), String(m.heartbeatFailures ?? ""), String(m.lastSeenAtMillis ?? "")]),
  ]);
}

/** 导出服务池（当前查询路径的全量已加载实例） */
function exportPoolCsv(): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadCsv(`scatter-pool-${stamp}.csv`, [
    ["servicePath", "uriSpec", "serverId", "host", "port", "protocol", "weight", "metadata"],
    ...(pool.value?.instances ?? []).map((i) => [
      pool.value?.servicePath || poolPath.value,
      i.uriSpec || "",
      i.serverId || "",
      i.host,
      String(i.port),
      i.protocol,
      String(i.weight ?? ""),
      JSON.stringify(i.metadata ?? {}),
    ]),
  ]);
}

/** 导出跨节点聚合 */
function exportClusterCsv(): void {
  if (!cluster.value) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  downloadCsv(`scatter-cluster-${stamp}.csv`, [
    ["nodeId", "serverId", "host", "port", "reach", "health", "forwarded", "failed", "streamed", "latencyMillis", "error"],
    ...cluster.value.nodes.map((n) => [
      n.nodeId,
      n.serverId,
      n.host,
      String(n.port),
      n.reach,
      n.health || "",
      String(n.forwarded ?? ""),
      String(n.failed ?? ""),
      String(n.streamed ?? ""),
      String(n.latencyMillis ?? ""),
      n.error || "",
    ]),
  ]);
}

/** 服务池实例展开键 */
function poolInstanceKey(instance: ScatterPoolInstance): string {
  return `${instance.serverId || `${instance.host}:${instance.port}`}:${instance.protocol}`;
}

/** 健康检查项文案（后端名走语言包） */
function healthCheckLabel(name: string): string {
  if (name === "scheduler") return st("schedulerCheck");
  if (name === "lastRound") return st("lastRoundCheck");
  if (name === "members") return st("membersCheck");
  return name;
}

/** 打开 SSE 事件流（失败静默回落轮询，不伪造连通态） */
function connectEvents(): void {
  try {
    eventSource?.close();
  } catch {
    // ignore
  }
  eventSource = undefined;
  sseLive.value = false;
  try {
    const es = new EventSource("/scatter/events/stream");
    eventSource = es;
    es.addEventListener("ready", () => {
      sseLive.value = true;
    });
    es.addEventListener("events", (e) => {
      try {
        const items = JSON.parse((e as MessageEvent).data) as Array<Record<string, unknown>>;
        if (Array.isArray(items)) {
          mergeServerEvents(items as never);
          void load();
        }
      } catch {
        // 单条坏帧忽略，轮询兜底
      }
    });
    es.onerror = () => {
      sseLive.value = false;
    };
  } catch {
    sseLive.value = false;
  }
}

onMounted(() => {
  load();
  connectEvents();
  tickTimer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  resetPoll();
});

onUnmounted(() => {
  if (pollTimer) {
    clearInterval(pollTimer);
  }
  if (tickTimer) {
    clearInterval(tickTimer);
  }
  if (syncPollTimer) {
    clearInterval(syncPollTimer);
  }
  if (filterTimer) {
    clearTimeout(filterTimer);
  }
  try {
    eventSource?.close();
  } catch {
    // ignore
  }
  eventSource = undefined;
  sseLive.value = false;
});

/** 本节点成员条目 */
const selfMember = computed(() => members.value.find((m) => m.self) ?? null);

/** 组网控制面成员（tcp/udp） */
const meshMembers = computed(() => members.value.filter((m) => m.protocol !== "http"));

/** 业务端点成员（http） */
const businessMembers = computed(() => members.value.filter((m) => m.protocol === "http"));

/** 成员列表（服务端已过滤排序分页；前端不再重排，避免与后端口径分叉） */
const visibleMembers = computed(() => members.value);

/** ReTable 统一宽类型入口（与原 el-table 同一份服务端分页结果，不做二次分页） */
const memberRows = computed<Array<Record<string, unknown>>>(
  () => visibleMembers.value as unknown as Array<Record<string, unknown>>
);

/** 成员列定义与原 el-table 逐列对齐 */
const memberColumns = computed<ReTableColumn[]>(() => [
  { prop: "serverId", label: st("colNode"), slot: "serverId", minWidth: 170, showOverflowTooltip: true },
  { prop: "address", label: st("colAddress"), slot: "address", minWidth: 140 },
  { prop: "protocol", label: st("colProtocol"), width: 76 },
  { prop: "role", label: st("colRole"), slot: "role", width: 86 },
  { prop: "weight", label: st("colWeight"), slot: "weight", width: 120 },
  { prop: "heartbeatFailures", label: st("colHeartbeatFailures"), slot: "heartbeatFailures", width: 88 },
  { prop: "lastSeenAtMillis", label: st("colLastSeen"), slot: "lastSeen", width: 110 },
  { prop: "breaker", label: st("colBreakerForward"), slot: "breaker", width: 150 },
]);

/** 主失败率（失败 / 转发+失败；无样本占位） */
const mainFailureRateText = computed(() => {
  const forwarded = status.value?.forward?.forwarded ?? 0;
  const failed = status.value?.forward?.failed ?? 0;
  const total = forwarded + failed;
  return total > 0 ? failureRateText(failed / total) : "—";
});

/** 数据是否已过期（加载失败且已有旧结果） */
const staleData = computed(() => !!errorText.value && loadedOnce.value && !!status.value);

/** 服务池分组（支持只看某 uriSpec） */
const poolGroups = computed<{ uriSpec: string; instances: ScatterPoolInstance[] }[]>(() => {
  const grouped = new Map<string, ScatterPoolInstance[]>();
  for (const instance of pool.value?.instances ?? []) {
    const key = instance.uriSpec || pool.value?.servicePath || "";
    if (poolOnlyUri.value && key !== poolOnlyUri.value) continue;
    const list = grouped.get(key);
    if (list) {
      list.push(instance);
    } else {
      grouped.set(key, [instance]);
    }
  }
  return [...grouped.entries()].map(([uriSpec, instances]) => ({ uriSpec, instances }));
});

/** 健康结构化检查行（后端 checks 优先，老后端回落 reason） */
const healthChecks = computed(() => health.value?.checks ?? []);

/** 时间线筛选结果 */
const visibleTimeline = computed(() => {
  const kw = timelineKeyword.value.trim().toLowerCase();
  return timeline.value.filter((item) => {
    if (timelineFilter.value === "admin") {
      if (!item.id.startsWith("admin:")) return false;
    } else if (timelineFilter.value !== "all" && item.type !== timelineFilter.value) {
      return false;
    }
    return !kw || `${item.id} ${item.text}`.toLowerCase().includes(kw);
  });
});

/** 总页数 */
const memberTotalPages = computed(() => Math.max(1, Math.ceil(memberTotal.value / Math.max(1, memberPageSize.value))));

/** 定位成员：优先在当前页找，找不到则按关键字服务端重查 */
async function locateMember(serverId?: string): Promise<void> {
  if (!serverId) return;
  selectedTopologyId.value = serverId;
  if (members.value.some((m) => m.serverId === serverId) && !memberKeyword.value.trim()) {
    return;
  }
  memberKeyword.value = serverId;
  memberPage.value = 1;
  await load();
}

/** 拓扑布局：本节点居中；seed 在内圈（r=56），普通成员外圈（r=92），各自均布（不含 http 业务端点） */
const topology = computed(() => {
  const self = selfMember.value;
  const peers = meshMembers.value.filter((m) => !m.self);
  const cx = 230;
  const cy = 130;
  const layoutRing = (list: typeof peers, radius: number) =>
    list.map((member, index) => {
      const angle = (2 * Math.PI * index) / Math.max(1, list.length) - Math.PI / 2;
      return {
        ...member,
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      };
    });
  const seeds = peers.filter((m) => m.seed);
  const ordinary = peers.filter((m) => !m.seed);
  return { cx, cy, self, nodes: [...layoutRing(seeds, 56), ...layoutRing(ordinary, 92)] };
});

/** 转发时序（最近 60 分钟，升序；无数据时空） */
const seriesRows = computed(() => status.value?.forward?.series ?? []);

/** 时序最大值（画棒高用，0 时全平） */
const seriesMax = computed(() => Math.max(1, ...seriesRows.value.map((r) => Math.max(r.forwarded, r.failed, r.skipped, r.local))));

/** 健康文案（DOWN 时标红并写明原因） */
const healthText = computed(() => {
  if (!health.value) return "";
  return health.value.health === "UP"
    ? `${st("healthUp")} · ${health.value.reason}`
    : `${st("healthDown")} · ${health.value.reason}`;
});

/** 跳过原因名称（键走语言包，未知键回落原文） */
const SKIP_REASON_KEYS: Record<string, ScatterKey> = {
  marker: "skipLoopGuard",
  websocket: "skipWebSocket",
  sse: "skipSse",
  async: "skipAsync",
  "body-too-large": "skipBodyTooLarge",
  "path-excluded": "skipPathExcluded",
  "route-miss": "skipRouteMiss",
  "circuit-open": "skipCircuitOpen",
  drained: "skipDrained",
  unknown: "skipUnknown",
};

/**
 * 跳过原因展示行（名称 + 次数，按次数降序）。
 */
const skipReasonRows = computed(() => {
  const byReason = status.value?.forward?.skippedByReason ?? {};
  return Object.entries(byReason)
    .map(([reason, count]) => ({
      reason,
      label: SKIP_REASON_KEYS[reason] ? st(SKIP_REASON_KEYS[reason]) : reason,
      count,
    }))
    .sort((a, b) => b.count - a.count);
});

/** 熔断中的对端（open=true） */
const openBreakers = computed<ScatterBreakerState[]>(() =>
  (status.value?.forward?.breakers ?? []).filter((b) => b.open),
);

/** 帧计数展示行（仅非零项） */
const frameRows = computed(() => {
  const frames = status.value?.mesh?.frames ?? {};
  const labels: Record<string, ScatterKey | string> = {
    req: "REQ",
    push: "PUSH",
    elec: "ELEC",
    disc: "DISC",
    leave: "LEAVE",
    unknown: "frameUnknown",
    authFail: "frameAuthFail",
    rejectedMembers: "frameRejected",
    discRateLimited: "frameDiscRateLimited",
  };
  return Object.entries(labels)
    .map(([key, label]) => ({
      key,
      label: ["frameUnknown", "frameAuthFail", "frameRejected", "frameDiscRateLimited"].includes(label)
        ? st(label as ScatterKey)
        : label,
      value: frames[key] ?? 0,
    }))
    .filter((row) => row.value > 0);
});

/** p95 文案（无样本时显示占位，不冒充 0） */
const p95Text = computed(() => {
  const samples = status.value?.forward?.latencySamples ?? 0;
  if (!samples) {
    return "—";
  }
  return `${status.value?.forward?.p95LatencyMillis ?? 0} ms`;
});

/** 平均时延文案 */
const avgText = computed(() => {
  const samples = status.value?.forward?.latencySamples ?? 0;
  if (!samples) {
    return "—";
  }
  return `${Math.round(status.value?.forward?.avgLatencyMillis ?? 0)} ms`;
});

/** 统计口径文案（自重置点起） */
const metricsSinceText = computed(() => {
  const resetAt = status.value?.forward?.resetAtMillis ?? 0;
  return resetAt ? st("statsSince", { time: timeText(resetAt) }) : st("statsSinceStart");
});

/** 按对端拆分的转发统计行（失败率降序） */
const peerRows = computed(() => {
  const peers = status.value?.forward?.peers ?? {};
  return Object.values(peers).sort((a, b) => (b.failureRate ?? 0) - (a.failureRate ?? 0) || (b.failed ?? 0) - (a.failed ?? 0));
});

/** 某对端熔断状态 */
function breakerOf(serverId?: string): ScatterBreakerState | undefined {
  if (!serverId) {
    return undefined;
  }
  return (status.value?.forward?.breakers ?? []).find((b) => b.serverId === serverId);
}

/** 某对端转发统计 */
function peerOf(serverId?: string) {
  if (!serverId) {
    return undefined;
  }
  return status.value?.forward?.peers?.[serverId];
}

/** 失败率百分比文案（0 样本显示占位） */
function failureRateText(rate?: number): string {
  if (rate == null) {
    return "—";
  }
  return `${(rate * 100).toFixed(1)}%`;
}

/** 跨节点聚合行到达方式文案 */
function clusterReachText(node: ScatterClusterNode): string {
  if (node.reach === "local") {
    return st("clusterReachLocal");
  }
  if (node.reach === "remote") {
    return st("clusterReachRemote");
  }
  return st("clusterReachUnreachable");
}

/** 跨节点聚合行健康文案（无健康信息时占位，不冒充 UP） */
function clusterHealthText(node: ScatterClusterNode): string {
  if (node.health === "UP") {
    return `${st("healthUp")} · ${node.healthReason ?? ""}`;
  }
  if (node.health === "DOWN") {
    return `${st("healthDown")} · ${node.healthReason ?? ""}`;
  }
  return "—";
}

/** ReTable 统一宽类型入口（与原 el-table 同一份集群节点数据，不做分页截断） */
const clusterNodeRows = computed(() => (cluster.value?.nodes ?? []) as unknown as Array<Record<string, unknown>>);

/** 跨节点聚合列定义与原 el-table 逐列对齐 */
const clusterColumns = computed<ReTableColumn[]>(() => [
  { prop: "nodeId", label: st("colNode"), minWidth: 170, showOverflowTooltip: true },
  { prop: "address", label: st("colAddress"), slot: "address", minWidth: 140 },
  { prop: "reach", label: st("colRole"), slot: "reach", width: 140 },
  { prop: "health", label: st("clusterHealth"), slot: "health", width: 170 },
  { prop: "forward", label: st("colBreakerForward"), slot: "forward", width: 180 },
  { prop: "latency", label: st("clusterLatency"), slot: "latency", width: 110 },
]);

/** 服务池条目的悬停详情（serverId + 元数据摘要） */
function instanceTie(instance: ScatterPoolInstance): string {
  const meta = instance.metadata ?? {};
  const parts = Object.entries(meta).map(([k, v]) => `${k}=${String(v)}`);
  return parts.length ? ` ${parts.join(", ")}` : "";
}

/** 成员是否陈旧（超过心跳周期数倍未更新） */
function isStale(member: ScatterMember): boolean {
  const ts = member.lastSeenAtMillis ?? 0;
  if (!ts) {
    return false;
  }
  const heartbeat = status.value?.config?.heartbeatIntervalMillis ?? 30000;
  return Date.now() - ts > Math.max(heartbeat * 3, 90000);
}

/**
 * 相对时间文案。
 *
 * @param timestamp 毫秒时间戳（0/undefined 返回占位符）
 * @returns 相对时间文案
 */
function relativeTime(timestamp?: number): string {
  if (!timestamp) {
    return "—";
  }
  const diff = Math.max(0, now.value - timestamp);
  if (diff < 1000) {
    return st("justNow");
  }
  if (diff < 60_000) {
    return st("secondsAgo", { n: Math.floor(diff / 1000) });
  }
  if (diff < 3_600_000) {
    return st("minutesAgo", { n: Math.floor(diff / 60_000) });
  }
  return st("hoursAgo", { n: Math.floor(diff / 3_600_000) });
}

/**
 * 24 小时制时间文案。
 *
 * @param timestamp 毫秒时间戳
 * @returns 时间文案
 */
function timeText(timestamp?: number): string {
  return timestamp ? new Date(timestamp).toLocaleTimeString("zh-CN", { hour12: false }) : "—";
}

/**
 * 成员角色文案。
 *
 * @param member 成员条目
 * @returns 角色文案
 */
function roleText(member: ScatterMember): string {
  if (member.self) {
    return st("thisNode");
  }
  return member.seed ? st("seedTag") : st("memberTag");
}

/**
 * 缩短 nodeId 便于拓扑标注。
 *
 * @param id 节点标识
 * @returns 截断文案
 */
function shortId(id: string): string {
  return id.length > 20 ? `${id.slice(0, 20)}…` : id;
}

/**
 * 时间线事件类型对应的样式类（避免中文类名）。
 *
 * @param type 事件类型
 * @returns 样式类名
 */
function timelineClass(type: TimelineItem["type"]): string {
  if (type === "added") {
    return "tl-added";
  }
  if (type === "removed") {
    return "tl-removed";
  }
  return "tl-changed";
}

/** 时间线类型界面文案（走语言包） */
function timelineTypeText(type: TimelineItem["type"]): string {
  if (type === "added") {
    return st("tlAdded");
  }
  if (type === "removed") {
    return st("tlRemoved");
  }
  return st("tlChanged");
}

/**
 * 二次确认（取消返回 false）。
 *
 * @param message 提示文案
 * @returns 是否确认
 */
async function confirmAction(message: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, st("runtimeOps"), {
      type: "warning",
      confirmButtonText: st("confirm"),
      cancelButtonText: st("cancel"),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 提取错误文案。
 *
 * @param e 异常
 * @returns 文案
 */
function errText(e: unknown): string {
  const err = e as { message?: string };
  return err?.message || String(e);
}

/**
 * 排空开关变更（确认后调用后端，失败或取消回退）。
 *
 * @param value 目标值
 */
async function onDrainChange(value: string | number | boolean): Promise<void> {
  const target = value === "drain";
  const current = status.value?.management?.drained ?? false;
  if (target === current) {
    return;
  }
  const confirmed = await confirmAction(target
    ? st("drainConfirm")
    : st("undrainConfirm"));
  if (!confirmed) {
    drainMode.value = current ? "drain" : "normal";
    return;
  }
  adminBusy.value = true;
  try {
    if (target) {
      await drainScatter();
      ElMessage.success(st("drainedOk"));
    } else {
      await undrainScatter();
      ElMessage.success(st("undrainedOk"));
    }
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
    drainMode.value = current ? "drain" : "normal";
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用策略热切换。
 */
async function applyStrategy(): Promise<void> {
  const target = strategyChoice.value ? strategyChoice.value : st("configValue");
  if (!(await confirmAction(st("strategyConfirm", { target })))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterStrategy(strategyChoice.value);
    ElMessage.success(st("strategyOk"));
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 查询服务池（按输入路径；空 = 本节点分组）。
 */
async function applyPoolPath(): Promise<void> {
  poolPath.value = poolPathInput.value.trim();
  await load();
}

/**
 * 手动触发一次发现轮（任务化受理，后台执行；完成后回读）。
 */
async function onSyncNow(): Promise<void> {
  if (!(await confirmAction(st("syncConfirm")))) {
    return;
  }
  adminBusy.value = true;
  try {
    const state = await syncScatterNow();
    const taskId = state?.syncTaskId;
    syncTaskId.value = taskId ?? null;
    syncRoundsRun.value = state?.discoveryRounds ?? null;
    ElMessage.success(taskId != null ? st("syncAcceptedTask", { id: taskId }) : st("syncAccepted"));
    await pollSyncTask();
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 轮询手动同步任务状态（运行中 2 秒一拍，最多约 60 秒）。
 */
async function pollSyncTask(): Promise<void> {
  if (syncPollTimer) {
    clearInterval(syncPollTimer);
  }
  let tries = 0;
  await new Promise<void>((resolve) => {
    syncPollTimer = setInterval(async () => {
      tries++;
      try {
        const state = await getScatterSyncState();
        const taskState = state?.syncTaskState;
        if (state?.syncTaskId != null) syncTaskId.value = state.syncTaskId;
        if (state?.discoveryRounds != null) syncRoundsRun.value = state.discoveryRounds;
        if (taskState === "RUNNING") {
          syncTaskText.value = st("syncRunning", { id: state?.syncTaskId ?? "" });
          if (tries >= 30) {
            resolve();
          }
          return;
        }
        if (taskState === "DONE") {
          syncTaskText.value = st("syncRoundsDone", { n: state?.discoveryRounds ?? "" });
          ElMessage.success(st("syncDone"));
        } else if (taskState === "FAILED") {
          syncTaskText.value = st("syncFailed", { error: state?.syncError || st("syncUnknownError") });
          ElMessage.error(syncTaskText.value);
        }
        clearInterval(syncPollTimer);
        syncPollTimer = undefined;
        resolve();
      } catch {
        if (tries >= 30) {
          clearInterval(syncPollTimer);
          syncPollTimer = undefined;
          resolve();
        }
      }
    }, 2000);
  });
}

/**
 * 取消运行中的手动同步（best-effort）。
 */
async function onCancelSync(): Promise<void> {
  adminBusy.value = true;
  try {
    await cancelScatterSync();
    ElMessage.success(st("syncCancelOk"));
    syncTaskText.value = st("syncCancelled");
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 重置转发统计（确认后执行）。
 */
async function onResetMetrics(): Promise<void> {
  if (!(await confirmAction(st("resetConfirm")))) {
    return;
  }
  adminBusy.value = true;
  try {
    await resetScatterMetrics();
    ElMessage.success(st("resetOk"));
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用业务权重。
 */
async function applyWeight(): Promise<void> {
  const value = Math.max(0, Math.min(100, Number(weightInput.value) || 0));
  if (!(await confirmAction(st("weightConfirm", { value })))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterWeight(value);
    ElMessage.success(st("weightOk"));
    await load();
  } catch (e) {
    ElMessage.error(`${st("opFailed")}：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}
</script>

<template>
  <div class="scatter-panel">
    <ReCard :radius="12" shadow="never">
      <template #header>
        <div class="sp-head">
          <span class="card-h">{{ t("menu.server.scatter.title") }}</span>
          <span class="sp-scope">{{ t("menu.server.scatter.hostView") }}</span>
          <span v-if="sseLive" class="sp-live">{{ t("menu.server.scatter.live") }}</span>
          <button
            v-if="healthText"
            type="button"
            class="sp-scope sp-health-toggle"
            :class="{ 'sp-warn': health?.health === 'DOWN' }"
            :aria-expanded="showHealthDetail"
            @click="showHealthDetail = !showHealthDetail"
          >{{ healthText }} · {{ st("healthDetail") }}</button>
          <span v-if="lastLoadedAt" class="sp-updated">{{ t("menu.server.scatter.updatedAt") }} {{ timeText(lastLoadedAt) }}</span>
          <div class="sp-actions">
            <span class="sp-refresh-label">{{ t("menu.server.scatter.autoRefresh") }}</span>
            <ReSegmented v-model="refreshSeconds" :options="REFRESH_OPTIONS" />
            <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="loading" @click="load">
              {{ t("menu.server.scatter.refresh") }}
            </ReButton>
          </div>
        </div>
      </template>

      <div v-if="disabled" class="sp-hint">
        {{ t("menu.server.scatter.disabledHint") }} <code>plugin.scatter.management.enabled=true</code> {{ t("menu.server.scatter.disabledHint2") }}
      </div>

      <template v-else>
        <div v-if="errorText && !status" class="sp-error">
          <span>{{ t("menu.server.scatter.loadFailed") }}：{{ errorText }}</span>
          <ReButton icon="RefreshRight" :show-text="true" size="small" @click="load">{{ t("menu.server.scatter.retry") }}</ReButton>
        </div>
        <div v-else-if="errorText && status" class="sp-stale-note" role="status">
          <span>{{ t("menu.server.scatter.loadFailed") }}：{{ errorText }} · {{ st("staleData") }}</span>
          <ReButton icon="RefreshRight" :show-text="true" size="small" @click="load">{{ t("menu.server.scatter.retry") }}</ReButton>
        </div>

        <div v-else-if="!loadedOnce && loading" class="sp-skeleton">
          <div v-for="i in 4" :key="i" class="sk-line" />
        </div>

        <div v-else-if="status" class="sp-body">
          <div class="sp-status">
            <div class="sp-node">
              <div class="sp-node-id" :title="status.node.nodeId">{{ status.node.nodeId }}</div>
              <div class="sp-node-meta">
                <span>{{ st("mesh") }} {{ status.node.host }}:{{ status.node.meshPort }}</span>
                <span>{{ st("biz") }} :{{ status.node.serverPort }}</span>
                <span>group={{ status.node.group }}</span>
                <span v-if="status.mesh.mode">{{ st("mode") }} {{ status.mesh.mode }}</span>
                <span v-if="status.node.balanceStrategy">{{ st("strategy") }} {{ status.node.balanceStrategy }}</span>
              </div>
            </div>
            <div class="sp-metrics sp-metrics-main">
              <div class="sp-metric" :class="{ 'is-changed': changedMetrics.has('members') }">
                <span class="sp-metric-label">{{ st("members") }}</span>
                <span class="sp-metric-value">{{ status.mesh.memberCount ?? members.length }}</span>
              </div>
              <div class="sp-metric" :class="{ 'is-changed': changedMetrics.has('forwarded') }">
                <span class="sp-metric-label">{{ st("forwarded") }}</span>
                <span class="sp-metric-value">{{ status.forward?.forwarded ?? 0 }}</span>
              </div>
              <div class="sp-metric" :class="{ 'is-changed': changedMetrics.has('failureRate') }">
                <span class="sp-metric-label">{{ st("failureRate") }}</span>
                <span class="sp-metric-value" :class="{ 'sp-warn': (status.forward?.failed ?? 0) > 0 }">{{ mainFailureRateText }}</span>
              </div>
              <div class="sp-metric" :class="{ 'is-changed': changedMetrics.has('p95') }">
                <span class="sp-metric-label">p95</span>
                <span class="sp-metric-value">{{ p95Text }}</span>
              </div>
            </div>
          </div>

          <div class="sp-metrics-secondary">
            <span>{{ st("secondaryMetrics") }}：</span>
            <span>{{ st("local") }} {{ status.forward?.local ?? 0 }}</span>
            <span>{{ st("skipped") }} {{ status.forward?.skipped ?? 0 }}</span>
            <span>{{ st("failed") }} {{ status.forward?.failed ?? 0 }}</span>
            <span>{{ st("retried") }} {{ status.forward?.retried ?? 0 }}</span>
            <span>{{ st("streamed") }} {{ status.forward?.streamed ?? 0 }}</span>
            <span>{{ st("streamBroken") }} {{ status.forward?.streamBroken ?? 0 }}</span>
            <span>{{ st("avg") }} {{ avgText }}</span>
            <ReButton icon="Download" :show-text="true" size="small" @click="exportMembersCsv">{{ st("exportMembers") }}</ReButton>
          </div>

          <div v-if="status.management" class="sp-ops">
            <template v-if="status.management.writeEnabled">
              <span class="sp-ops-label">{{ st("drainLabel") }}</span>
              <ReSegmented
                :model-value="drainMode"
                :options="DRAIN_OPTIONS"
                :disabled="adminBusy"
                @change="onDrainChange"
              />
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">{{ st("strategyLabel") }}</span>
              <ReSelect v-model="strategyChoice" :options="STRATEGY_OPTIONS" style="width: 120px" :disabled="adminBusy" />
              <ReButton icon="Check" :show-text="true" size="small" :loading="adminBusy" @click="applyStrategy">
                {{ st("apply") }}
              </ReButton>
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">{{ st("weightLabel") }}</span>
              <ReInputNumber
                v-model="weightInput"
                :min="0"
                :max="100"
                :step="0.1"
                :precision="2"
                style="width: 120px"
                :disabled="adminBusy"
              />
              <ReButton icon="Check" :show-text="true" size="small" :loading="adminBusy" @click="applyWeight">
                {{ st("apply") }}
              </ReButton>
              <span class="sp-ops-sep" />
              <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="adminBusy" @click="onSyncNow">
                {{ st("syncNow") }}
              </ReButton>
              <ReButton icon="Delete" :show-text="true" size="small" :loading="adminBusy" @click="onResetMetrics">
                {{ st("resetStats") }}
              </ReButton>
            </template>
            <span v-else class="sp-ops-hint">{{ st("writeDisabled") }}</span>
          </div>

          <div v-if="faults && !faults.healthy" class="sp-faults" role="alert">
            <span v-if="faults.authFailFrames > 0" class="sp-fault-item">
              <span class="sp-fault-kind">{{ st("faultAuth") }}</span>
              <span class="sp-warn">{{ st("authFailFrames", { n: faults.authFailFrames }) }} {{ st("authFailHint") }}</span>
            </span>
            <span v-if="faults.openBreakers?.length" class="sp-fault-item">
              <span class="sp-fault-kind">{{ st("faultBreaker") }}</span>
              <button
                v-for="b in faults.openBreakers"
                :key="'fb-' + b.serverId"
                type="button"
                class="sp-fault-link sp-warn"
                :title="st('viewBreaker')"
                @click="locateMember(b.serverId)"
              >
                {{ b.serverId }}（{{ st("remaining", { n: Math.ceil(b.cooldownRemainingMillis / 1000) }) }}）· {{ st("faultGoto") }}
              </button>
            </span>
            <span v-if="faults.topFailurePeers?.length" class="sp-fault-item">
              <span class="sp-fault-kind">{{ st("faultTopPeer") }}</span>
              <button
                type="button"
                class="sp-fault-link sp-warn"
                :title="st('viewTopPeer')"
                @click="locateMember(faults.topFailurePeers[0].serverId)"
              >
                {{ faults.topFailurePeers[0].serverId }} · {{ st("faultGoto") }}
              </button>
            </span>
            <span v-if="faults.rejectedMembers > 0" class="sp-fault-item">
              <span class="sp-fault-kind">{{ st("faultRejected") }}</span>
              <span class="sp-warn">{{ st("rejectedMembers", { n: faults.rejectedMembers }) }}</span>
              <button type="button" class="sp-fault-link" @click="timelineFilter = 'admin'">{{ st("faultGoto") }}</button>
            </span>
          </div>
          <div v-if="showHealthDetail && healthChecks.length" class="sp-health-detail">
            <span
              v-for="checkItem in healthChecks"
              :key="checkItem.name"
              :class="{ 'sp-warn': !checkItem.passed }"
            >{{ healthCheckLabel(checkItem.name) }}：{{ checkItem.message }}</span>
          </div>

          <div v-if="syncTaskText || syncTaskId != null" class="sp-sync-line">
            <span>{{ st("syncProgress") }}</span>
            <span v-if="syncTaskId != null">{{ st("syncTaskId", { id: syncTaskId }) }}</span>
            <span v-if="syncRoundsRun != null">{{ st("syncRounds", { n: syncRoundsRun }) }}</span>
            <span>{{ syncTaskText }}</span>
            <ReButton icon="VideoPause" :show-text="true" size="small" type="warning" :loading="adminBusy" @click="onCancelSync">{{ st("syncCancel") }}</ReButton>
          </div>
          <div v-else-if="status.management?.writeEnabled" class="sp-sub">{{ st("syncIdle") }}</div>

          <div class="sp-mesh-stats">
            <span>{{ st("meshNodes") }} {{ status.mesh.nodeCount ?? meshMembers.length }} · {{ st("endpoints") }} {{ status.mesh.endpointCount ?? businessMembers.length }} · {{ st("entries") }} {{ status.mesh.memberCount ?? members.length }}</span>
            <span>{{ st("rounds") }} {{ status.mesh.discoveryRounds ?? 0 }}</span>
            <span>{{ st("syncOk") }} {{ status.mesh.syncSuccesses ?? 0 }}</span>
            <span>{{ st("syncFail") }} {{ status.mesh.syncFailures ?? 0 }}</span>
            <span>{{ st("roundFailures") }} {{ status.mesh.roundFailures ?? 0 }}</span>
            <span>{{ st("heartbeatSent") }} {{ status.mesh.heartbeatsSent ?? 0 }}</span>
            <span>{{ st("heartbeatFailures") }} {{ status.mesh.heartbeatFailures ?? 0 }}</span>
            <span>{{ st("nodesAdded") }} {{ status.mesh.nodesAdded ?? 0 }}</span>
            <span>{{ st("nodesUpdated") }} {{ status.mesh.nodesUpdated ?? 0 }}</span>
            <span>{{ st("nodesRemoved") }} {{ status.mesh.nodesRemoved ?? 0 }}</span>
            <span>{{ st("lastRound") }} {{ relativeTime(status.mesh.lastRoundAtMillis) }}</span>
          </div>

          <div v-if="frameRows.length || skipReasonRows.length || openBreakers.length" class="sp-mesh-stats">
            <span v-for="row in frameRows" :key="'f-' + row.key" :class="{ 'sp-warn': row.key === 'authFail' }">
              {{ row.label }} {{ row.value }}
            </span>
            <span v-for="row in skipReasonRows" :key="'s-' + row.reason">{{ st("skipPrefix") }}{{ row.label }} {{ row.count }}</span>
            <span v-for="b in openBreakers" :key="'b-' + b.serverId" class="sp-warn">
              {{ st("breaker") }} {{ b.serverId }}（{{ st("failuresTimes", { n: b.failures, s: Math.ceil(b.cooldownRemainingMillis / 1000) }) }}）
            </span>
          </div>

          <div class="sp-sub">{{ metricsSinceText }}<span v-if="status.forward?.latencySamples"> · {{ st("samples", { n: status.forward.latencySamples }) }}</span></div>

          <div v-if="seriesRows.length" class="sp-series">
            <div class="sp-series-title">{{ st("seriesTitle") }}</div>
            <div class="sp-series-bars" role="img" :aria-label="st('seriesAria')">
              <span
                v-for="bucket in seriesRows"
                :key="bucket.minuteStartMillis"
                class="sp-series-bar"
                :title="st('seriesTooltip', { time: timeText(bucket.minuteStartMillis), forwarded: bucket.forwarded, failed: bucket.failed, skipped: bucket.skipped, local: bucket.local })"
              >
                <i class="s-fwd" :style="{ height: `${(bucket.forwarded / seriesMax) * 100}%` }" />
                <i class="s-fail" :style="{ height: `${(bucket.failed / seriesMax) * 100}%` }" />
                <i class="s-skip" :style="{ height: `${(bucket.skipped / seriesMax) * 100}%` }" />
              </span>
            </div>
          </div>

          <div v-if="status.config" class="sp-config">
            <ReButton
              icon="Setting"
              :show-text="true"
              size="small"
              :aria-expanded="showConfig"
              @click="showConfig = !showConfig"
            >
              {{ st("configToggle", { state: showConfig ? st("configCollapse") : st("configExpand") }) }}
            </ReButton>
            <div v-if="showConfig" class="sp-config-body">
              <span>{{ st("protocol") }} {{ status.config.protocol || "—" }}</span>
              <span>{{ st("autoDiscovery") }} {{ status.config.autoDiscovery ? st("on") : st("offState") }}</span>
              <span>{{ st("subnet") }} {{ status.config.subnet || st("localSubnet") }}</span>
              <span>{{ st("seeds") }} {{ status.config.seeds?.length ? status.config.seeds.join(", ") : st("none") }}</span>
              <span>{{ st("discoveryInterval") }} {{ status.config.autoDiscoveryIntervalMillis || 30000 }}ms</span>
              <span>{{ st("heartbeat") }} {{ status.config.heartbeatIntervalMillis || 30000 }}ms</span>
              <span>{{ st("removeThreshold") }} {{ status.config.failRemoveCount || 3 }}</span>
              <span>{{ st("persistence") }} {{ status.config.persistenceEnabled ? st("on") : st("offState") }}</span>
              <span>{{ st("meshAuth") }} {{ status.config.authEnabled ? st("on") : st("offState") }}</span>
              <span>{{ st("forwardTimeout") }} {{ status.config.forwardTimeoutMillis || 30000 }}ms</span>
              <span>{{ st("retries") }} {{ status.config.forwardRetries ?? 0 }}</span>
              <span>{{ st("forwardStreaming") }} {{ status.config.forwardStreaming ? st("on") : st("offState") }}</span>
              <span>{{ st("clusterTitle") }} {{ status.config.clusterEnabled ? st("on") : st("offState") }}</span>
              <span>{{ st("breakerThreshold") }} {{ status.config.forwardBreakerThreshold || 0 }}（{{ st("cooldown") }} {{ status.config.forwardBreakerCooldownMillis ?? 30000 }}ms）</span>
              <span v-if="status.config.routingMetadataKey">{{ st("routingKey") }} {{ status.config.routingMetadataKey }}（{{ st("routingHeader") }} {{ status.config.routingHeader }}）</span>
              <span v-if="status.config.forwardExcludePrefixes?.length">{{ st("excludePrefixes") }} {{ status.config.forwardExcludePrefixes.join(", ") }}</span>
              <span v-if="status.config.metadata && Object.keys(status.config.metadata).length">
                {{ st("metadata") }} {{ Object.entries(status.config.metadata).map(([k, v]) => `${k}=${v}`).join(", ") }}
              </span>
            </div>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">{{ st("membersTitle") }}（{{ visibleMembers.length }} / {{ members.length }}）</div>
              <div class="sp-member-tools">
                <ReInput v-model="memberKeyword" :placeholder="st('searchPlaceholder')" clearable style="width: 190px" />
                <ReSelect v-model="memberProtocolFilter" style="width: 120px" :options="[
                  { label: st('allProtocols'), value: '' },
                  { label: 'tcp', value: 'tcp' },
                  { label: 'udp', value: 'udp' },
                  { label: 'http', value: 'http' },
                ]" />
                <ReSelect v-model="memberSortKey" style="width: 120px" :options="[
                  { label: st('sortByNode'), value: 'serverId' },
                  { label: st('sortByWeight'), value: 'weight' },
                  { label: st('sortByHeartbeat'), value: 'heartbeatFailures' },
                  { label: st('sortByRecent'), value: 'lastSeenAtMillis' },
                ]" />
                <ReSegmented v-model="memberSortOrder" :options="[
                  { label: st('sortAsc'), value: 'asc' },
                  { label: st('sortDesc'), value: 'desc' },
                ]" />
              </div>
              <ReTable
                :data="memberRows"
                :columns="memberColumns"
                :loading="loading"
                :pagination="false"
                :toolbar="false"
                :virtual-scroll="true"
                :layout-table="{ fill: false, height: 260 }"
                :settings="{ size: 'small' }"
                row-key="serverId"
                class="sp-table"
                table-id="scatter-members"
                :empty-text="st('empty')"
              >
                <template #col-serverId="{ row }">
                  <span :class="{ 'sp-row-selected-text': String((row as unknown as ScatterMember).serverId ?? '') === selectedTopologyId }">{{ (row as unknown as ScatterMember).serverId }}</span>
                </template>
                <template #col-address="{ row }">{{ (row as unknown as ScatterMember).host }}:{{ (row as unknown as ScatterMember).port }}</template>
                <template #col-role="{ row }">
                  <span class="sp-tag" :class="{ 'is-self': (row as unknown as ScatterMember).self, 'is-seed': (row as unknown as ScatterMember).seed && !(row as unknown as ScatterMember).self }">
                    {{ roleText(row as unknown as ScatterMember) }}
                  </span>
                </template>
                <template #col-weight="{ row }">
                  <div class="sp-weight-cell">
                    <span class="sp-weight-num">{{ Number((row as unknown as ScatterMember).weight ?? 0).toFixed(2) }}</span>
                    <span class="sp-weight-bar" aria-hidden="true">
                      <i :style="{ width: `${Math.max(0, Math.min(100, Number((row as unknown as ScatterMember).weight ?? 0) * 100))}%` }" />
                    </span>
                  </div>
                </template>
                <template #col-heartbeatFailures="{ row }">
                  <span :class="{ 'sp-warn': (row as unknown as ScatterMember).heartbeatFailures > 0 }">{{ (row as unknown as ScatterMember).heartbeatFailures }}</span>
                </template>
                <template #col-lastSeen="{ row }">
                  <span :class="{ 'sp-stale': isStale(row as unknown as ScatterMember) }" :title="isStale(row as unknown as ScatterMember) ? st('staleHint') : ''">
                    {{ relativeTime((row as unknown as ScatterMember).lastSeenAtMillis) }}
                  </span>
                </template>
                <template #col-breaker="{ row }">
                  <span v-if="breakerOf((row as unknown as ScatterMember).serverId)?.open" class="sp-warn">{{ st("cooling") }}</span>
                  <span v-else-if="peerOf((row as unknown as ScatterMember).serverId)">
                    {{ st("forwardedShort") }} {{ peerOf((row as unknown as ScatterMember).serverId)?.forwarded ?? 0 }} · {{ st("failedShort") }} {{ peerOf((row as unknown as ScatterMember).serverId)?.failed ?? 0 }}
                  </span>
                  <span v-else>—</span>
                </template>
              </ReTable>
              <div class="sp-sub">
                {{ st("pageCount", { total: memberTotal }) }} · {{ st("meshCountThisPage", { n: meshMembers.length }) }} · {{ st("endpointCountThisPage", { n: businessMembers.length }) }}
                <template v-if="selfMember"> · {{ st("selfWeight") }} {{ Number(selfMember.weight ?? 0).toFixed(2) }}</template>
              </div>
              <div class="sp-member-pager">
                <ReButton icon="ArrowLeft" :show-text="false" size="small" :disabled="memberPage <= 1 || loading" :aria-label="st('prevPage')" @click="memberPage--" />
                <span>{{ st("pageLabel", { n: memberPage }) }} / {{ st("pageTotal", { n: memberTotalPages }) }}</span>
                <ReButton icon="ArrowRight" :show-text="false" size="small" :disabled="memberPage >= memberTotalPages || loading" :aria-label="st('nextPage')" @click="memberPage++" />
                <ReInputNumber v-model="pageJumpInput" :min="1" :max="memberTotalPages" :step="1" style="width: 86px" />
                <ReButton icon="Search" :show-text="true" size="small" :loading="loading" @click="jumpToPage">{{ st("pageJump") }}</ReButton>
                <ReSelect v-model="memberPageSize" style="width: 110px" :options="[
                  { label: st('perPage', { n: 20 }), value: 20 },
                  { label: st('perPage', { n: 50 }), value: 50 },
                  { label: st('perPage', { n: 100 }), value: 100 },
                  { label: st('perPage', { n: 500 }), value: 500 },
                ]" />
              </div>
              <div v-if="peerRows.length" class="sp-peer-stats">
                <div class="sp-peer-title">{{ st("peerStatsTitle") }} · {{ st("peerDetailHint") }}</div>
                <div v-for="peer in peerRows" :key="peer.serverId">
                  <div class="sp-peer-row">
                    <button type="button" class="sp-peer-id sp-linklike" :title="peer.serverId" @click="selectedPeerId = selectedPeerId === peer.serverId ? '' : peer.serverId">{{ shortId(peer.serverId) }}</button>
                    <span :title="peer.serverId">{{ peer.forwarded ?? 0 }} {{ st("forwardedShort") }} · {{ peer.failed ?? 0 }} {{ st("failedShort") }}</span>
                    <span :class="{ 'sp-warn': (peer.failureRate ?? 0) > 0 }">{{ st("failureRate") }} {{ failureRateText(peer.failureRate) }}</span>
                    <span>{{ st("peerAvg") }} {{ (peer.samples ?? 0) ? `${Math.round(peer.avgLatencyMillis ?? 0)}ms` : "—" }}</span>
                  </div>
                  <div v-if="selectedPeerId === peer.serverId" class="sp-peer-detail">
                    <span>{{ st("peerForwarded", { n: peer.forwarded ?? 0 }) }} · {{ st("peerFailed", { n: peer.failed ?? 0 }) }} · {{ st("peerSamples", { n: peer.samples ?? 0 }) }} · {{ st("peerAvg") }} {{ (peer.samples ?? 0) ? `${Math.round(peer.avgLatencyMillis ?? 0)}ms` : "—" }}</span>
                    <span v-if="breakerOf(peer.serverId)?.open" class="sp-warn">{{ st("peerBreakerOpen", { s: Math.ceil((breakerOf(peer.serverId)?.cooldownRemainingMillis ?? 0) / 1000) }) }}</span>
                    <span v-else>{{ st("peerBreakerClosed") }}</span>
                    <button type="button" class="sp-linklike" @click="locateMember(peer.serverId)">{{ st("peerLocate") }}</button>
                  </div>
                </div>
              </div>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">{{ st("topologyTitle") }}</div>
              <div class="sp-sub">{{ st("topologyHint") }}</div>
              <svg class="sp-svg" viewBox="0 0 460 260" role="img" :aria-label="st('topologyAria')">
                <line
                  v-for="n in topology.nodes"
                  :key="'edge-' + n.serverId"
                  :x1="topology.cx"
                  :y1="topology.cy"
                  :x2="n.x"
                  :y2="n.y"
                  class="sp-edge"
                />
                <circle :cx="topology.cx" :cy="topology.cy" r="26" class="sp-self" />
                <text :x="topology.cx" :y="topology.cy + 5" text-anchor="middle" class="sp-svg-text sp-svg-self">{{ st("selfShort") }}</text>
                <g
                  v-for="n in topology.nodes"
                  :key="n.serverId"
                  tabindex="0"
                  role="button"
                  :aria-label="`${n.serverId} ${n.host}:${n.port} ${n.protocol}${n.seed ? ' seed' : ''}`"
                  :title="`${n.serverId} · ${n.host}:${n.port} · ${n.protocol}`"
                  :class="{ 'is-selected': selectedTopologyId === n.serverId, 'is-stale': isStale(n), 'is-cooling': !!breakerOf(n.serverId)?.open }"
                  @click="locateMember(n.serverId)"
                  @keydown.enter.prevent="locateMember(n.serverId)"
                  @keydown.space.prevent="locateMember(n.serverId)"
                >
                  <circle :cx="n.x" :cy="n.y" r="16" class="sp-peer" :class="{ 'is-seed': n.seed }" />
                  <text :x="n.x" :y="n.y + 34" text-anchor="middle" class="sp-svg-text">{{ shortId(n.serverId) }}</text>
                  <text v-if="isStale(n)" :x="n.x" :y="n.y - 20" text-anchor="middle" class="sp-svg-badge sp-svg-badge-stale">{{ st("topologyStale") }}</text>
                  <text v-else-if="breakerOf(n.serverId)?.open" :x="n.x" :y="n.y - 20" text-anchor="middle" class="sp-svg-badge sp-svg-badge-cooling">{{ st("topologyCooling") }}</text>
                </g>
              </svg>
              <div v-if="topology.nodes.length === 0" class="sp-empty">{{ t("menu.server.scatter.singleNode") }}</div>
            </div>
          </div>

          <div v-if="cluster" class="sp-block">
            <div class="sp-block-h sp-cluster-head">
              <span>{{ st("clusterTitle") }}</span>
              <span v-if="cluster.enabled" class="sp-sub">{{ st("clusterTotals") }} · {{ st("forwarded") }} {{ cluster.totals.forwarded }} · {{ st("failed") }} {{ cluster.totals.failed }} · {{ st("local") }} {{ cluster.totals.local }} · {{ st("skipped") }} {{ cluster.totals.skipped }} · {{ st("retried") }} {{ cluster.totals.retried }} · {{ st("streamed") }} {{ cluster.totals.streamed }} · {{ st("streamBroken") }} {{ cluster.totals.streamBroken }}</span>
              <span v-if="cluster.unreachableCount > 0" class="sp-warn">{{ st("clusterUnreachable", { n: cluster.unreachableCount }) }}</span>
              <ReButton icon="Download" :show-text="true" size="small" :loading="loading" @click="exportClusterCsv">
                {{ st("exportCluster") }}
              </ReButton>
              <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="clusterLoading" @click="loadCluster">
                {{ st("clusterRefresh") }}
              </ReButton>
            </div>
            <div v-if="!cluster.enabled" class="sp-empty">{{ st("clusterDisabled") }}</div>
            <ReTable
              v-else
              :data="clusterNodeRows"
              :columns="clusterColumns"
              :pagination="false"
              :toolbar="false"
              :virtual-scroll="true"
              :layout-table="{ fill: false, height: 420 }"
              :settings="{ border: true, size: 'small' }"
              class="sp-table"
              table-id="scatter-cluster-nodes"
              :empty-text="st('empty')"
            >
              <template #col-address="{ row }">{{ (row as unknown as ScatterClusterNode).host }}:{{ (row as unknown as ScatterClusterNode).port }}</template>
              <template #col-reach="{ row }">
                <span class="sp-tag" :class="{ 'is-self': (row as unknown as ScatterClusterNode).self, 'is-seed': (row as unknown as ScatterClusterNode).reach === 'unreachable' }">
                  {{ clusterReachText(row as unknown as ScatterClusterNode) }}
                </span>
              </template>
              <template #col-health="{ row }">{{ clusterHealthText(row as unknown as ScatterClusterNode) }}</template>
              <template #col-forward="{ row }">
                <span v-if="(row as unknown as ScatterClusterNode).reach === 'unreachable'" class="sp-warn" :title="(row as unknown as ScatterClusterNode).error || ''">{{ (row as unknown as ScatterClusterNode).error || "—" }}</span>
                <span v-else>{{ st("forwardedShort") }} {{ (row as unknown as ScatterClusterNode).forwarded ?? 0 }} · {{ st("failedShort") }} {{ (row as unknown as ScatterClusterNode).failed ?? 0 }} · {{ st("streamedShort") }} {{ (row as unknown as ScatterClusterNode).streamed ?? 0 }}</span>
              </template>
              <template #col-latency="{ row }">{{ (row as unknown as ScatterClusterNode).latencyMillis != null ? `${(row as unknown as ScatterClusterNode).latencyMillis}ms` : "—" }}</template>
            </ReTable>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">
                {{ st("poolTitle") }} · {{ pool?.servicePath || status.node.servicePath }}（{{ st("pageCount", { total: pool?.total ?? 0 }) }}）
              </div>
              <div class="sp-pool-tools">
                <ReInput
                  v-model="poolPathInput"
                  :placeholder="st('poolPathPlaceholder')"
                  clearable
                  style="width: 260px"
                  @keyup.enter="applyPoolPath"
                />
                <ReButton icon="Search" :show-text="true" size="small" :loading="loading" @click="applyPoolPath">
                  {{ st("query") }}
                </ReButton>
              </div>
              <div v-if="poolGroups.length" class="sp-pool">
                <div v-for="group in poolGroups" :key="group.uriSpec" class="sp-pool-group">
                  <div class="sp-pool-uri-row">
                    <span class="sp-pool-uri">{{ group.uriSpec }}</span>
                    <span class="sp-sub">{{ st("poolGroupCount", { n: group.instances.length }) }}</span>
                    <ReButton icon="Filter" :show-text="true" size="small" :loading="loading" @click="poolOnlyUri = poolOnlyUri === group.uriSpec ? '' : group.uriSpec">{{ poolOnlyUri === group.uriSpec ? st("poolOnlyUriClear") : st("poolOnlyUri") }}</ReButton>
                  </div>
                  <div class="sp-chips">
                    <button
                      v-for="instance in group.instances"
                      :key="poolInstanceKey(instance)"
                      type="button"
                      class="sp-chip sp-chip-button"
                      :class="{ 'is-expanded': expandedPoolKey === poolInstanceKey(instance) }"
                      :title="`[${instance.serverId || ''}]${instanceTie(instance)}`"
                      @click="expandedPoolKey = expandedPoolKey === poolInstanceKey(instance) ? '' : poolInstanceKey(instance)"
                    >
                      {{ instance.host }}:{{ instance.port }} · {{ instance.protocol }}
                      <template v-if="instance.weight"> · w={{ Number(instance.weight).toFixed(2) }}</template>
                    </button>
                  </div>
                  <div v-for="instance in group.instances" :key="'detail-' + poolInstanceKey(instance)">
                    <div v-if="expandedPoolKey === poolInstanceKey(instance)" class="sp-pool-detail">
                      {{ instance.serverId || "—" }} · {{ instance.host }}:{{ instance.port }} · {{ instance.protocol }}<span v-if="instanceTie(instance)">{{ instanceTie(instance) }}</span>
                    </div>
                  </div>
                </div>
              </div>
              <div v-else class="sp-empty">{{ t("menu.server.scatter.poolEmpty") }}</div>
              <ReButton icon="Download" :show-text="true" size="small" :loading="loading" @click="exportPoolCsv">{{ st("exportPool") }}</ReButton>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">{{ st("timelineTitle") }}</div>
              <div class="sp-timeline-tools">
                <ReSegmented v-model="timelineFilter" :options="[
                  { label: st('timelineAll'), value: 'all' },
                  { label: st('tlAdded'), value: 'added' },
                  { label: st('tlRemoved'), value: 'removed' },
                  { label: st('tlChanged'), value: 'changed' },
                  { label: st('timelineAdmin'), value: 'admin' },
                ]" />
                <ReInput v-model="timelineKeyword" :placeholder="st('timelineSearch')" clearable style="width: 170px" />
              </div>
              <div v-if="visibleTimeline.length" class="sp-timeline">
                <div
                  v-for="(event, index) in visibleTimeline"
                  :key="event.time + '-' + event.id + '-' + index"
                  class="sp-tl-item"
                  :class="timelineClass(event.type)"
                >
                  <span class="sp-tl-time">{{ timeText(event.time) }}</span>
                  <span class="sp-tl-type">{{ timelineTypeText(event.type) }}</span>
                  <span class="sp-tl-text" :title="event.id">{{ event.id }} · {{ event.text }}</span>
                </div>
              </div>
              <div v-else class="sp-empty">{{ t("menu.server.scatter.timelineEmpty") }}</div>
            </div>
          </div>
        </div>

        <div v-else class="sp-empty">{{ t("menu.server.scatter.empty") }}</div>
      </template>
    </ReCard>
  </div>
</template>

<style scoped lang="scss">
.scatter-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sp-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sp-scope {
  font-size: 12px;
  color: var(--text-tertiary);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 1px 8px;
}
.sp-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.sp-refresh-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-hint,
.sp-empty {
  color: var(--text-secondary);
  font-size: 13px;
  padding: 14px 0;
}
.sp-hint code {
  background: var(--bg-fill);
  border-radius: var(--radius-sm);
  padding: 1px 6px;
}
.sp-error {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--status-error-text);
  background: var(--status-error-bg);
  border: 1px solid var(--status-error-border);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  font-size: 13px;
}
.sp-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0;
}
.sk-line {
  height: 18px;
  border-radius: var(--radius-sm);
  background: var(--bg-hover);
  animation: sp-pulse 1.2s var(--ease-out) infinite alternate;
}
@keyframes sp-pulse {
  from { opacity: 0.45; }
  to { opacity: 0.9; }
}
.sp-status {
  display: flex;
  align-items: flex-start;
  gap: 24px;
  flex-wrap: wrap;
  padding: 4px 0 12px;
}
.sp-node {
  min-width: 280px;
}
.sp-node-id {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}
.sp-node-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-metrics {
  display: flex;
  gap: 22px;
  flex-wrap: wrap;
  margin-left: auto;
}
.sp-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.sp-metric-label {
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-metric-value {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}
.sp-metric.is-changed .sp-metric-value {
  color: var(--brand-600);
}
.sp-mesh-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 8px 12px;
  background: var(--bg-fill);
  border-radius: var(--radius-md);
}
.sp-ops {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 0 10px;
}
.sp-ops-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-ops-sep {
  width: 1px;
  height: 18px;
  background: var(--border-default);
}
.sp-ops-hint {
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 12px;
  margin-top: 12px;
}
@media (max-width: 1100px) {
  .sp-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
.sp-block {
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  min-width: 0;
}
.sp-block-h {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}
.sp-cluster-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sp-cluster-head .rs-btn {
  margin-left: auto;
}
.sp-tag {
  display: inline-block;
  font-size: 12px;
  border-radius: var(--radius-sm);
  padding: 0 6px;
  border: 1px solid var(--border-default);
  color: var(--text-secondary);
}
.sp-tag.is-self {
  border-color: var(--brand-400);
  color: var(--brand-600);
  background: var(--brand-50);
}
.sp-tag.is-seed {
  border-color: var(--sev-p3-border);
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}
.sp-warn {
  color: var(--status-error);
  font-weight: 600;
}
.sp-updated {
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.sp-faults {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 12px;
  padding: 8px 12px;
  margin-bottom: 8px;
  background: var(--sev-p2-bg);
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-md);
}
.sp-fault-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sp-fault-kind {
  font-weight: 600;
  color: var(--sev-p2-text);
}
.sp-live {
  font-size: 12px;
  color: var(--status-success);
  font-weight: 600;
}
.sp-member-pager {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-series {
  margin-top: 10px;
}
.sp-series-title {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.sp-series-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 56px;
}
.sp-series-bar {
  flex: 1 1 0;
  min-width: 4px;
  height: 100%;
  display: flex;
  align-items: flex-end;
  gap: 1px;
}
.sp-series-bar i {
  flex: 1 1 0;
  min-height: 2px;
  border-radius: 1px 1px 0 0;
}
.sp-series-bar .s-fwd { background: var(--status-success); }
.sp-series-bar .s-fail { background: var(--status-error); }
.sp-series-bar .s-skip { background: var(--border-default); }
.sp-member-tools,
.sp-pool-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.sp-weight-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sp-weight-num {
  min-width: 36px;
  font-variant-numeric: tabular-nums;
}
.sp-weight-bar {
  flex: 1;
  height: 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  overflow: hidden;
}
.sp-weight-bar i {
  display: block;
  height: 100%;
  background: var(--el-color-primary);
}
.sp-stale {
  color: var(--status-warning);
}
.sp-peer-stats {
  margin-top: 8px;
  border-top: 1px dashed var(--border-default);
  padding-top: 8px;
}
.sp-peer-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.sp-peer-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 2px 0;
}
.sp-peer-id {
  min-width: 150px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-peer-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  margin: 2px 0 6px;
}
.sp-config {
  margin-top: 10px;
}
.sp-config-toggle {
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}
.sp-config-body {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}
.sp-sub {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.sp-svg {
  width: 100%;
  height: 260px;
  display: block;
}
.sp-edge {
  stroke: var(--border-default);
  stroke-width: 1.5;
}
.sp-self {
  fill: var(--brand-400);
  stroke: var(--brand-600);
  stroke-width: 2;
}
.sp-peer {
  fill: var(--bg-fill);
  stroke: var(--border-default);
  stroke-width: 2;
}
.sp-peer.is-seed {
  stroke: var(--sev-p3-border);
  stroke-dasharray: 4 3;
}
.sp-svg g[tabindex]:focus-visible {
  outline: none;
}
.sp-svg g[tabindex]:focus-visible .sp-peer {
  stroke: var(--focus-ring);
  stroke-width: 3;
}
.sp-svg-text {
  font-size: 11px;
  fill: var(--text-secondary);
}
.sp-svg-badge {
  font-size: 10px;
  font-weight: 600;
}
.sp-svg-badge-stale {
  fill: var(--status-warning);
}
.sp-svg-badge-cooling {
  fill: var(--status-error);
}
.sp-svg-self {
  fill: var(--text-inverse);
  font-weight: 600;
}
.sp-pool {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 260px;
  overflow-y: auto;
}
.sp-pool-uri {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
.sp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sp-chip {
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 2px 8px;
}
.sp-timeline {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
}
.sp-tl-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  border-bottom: 1px dashed var(--border-default);
  padding-bottom: 5px;
}
.sp-tl-item:last-child {
  border-bottom: none;
}
.sp-tl-time {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.sp-tl-type {
  border-radius: var(--radius-sm);
  padding: 0 6px;
  border: 1px solid var(--border-default);
  color: var(--text-secondary);
}
.sp-tl-item.tl-added .sp-tl-type {
  border-color: var(--status-success);
  color: var(--status-success);
}
.sp-tl-item.tl-removed .sp-tl-type {
  border-color: var(--status-error);
  color: var(--status-error);
}
.sp-stale-note {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--status-warning);
  background: var(--sev-p3-bg);
  border: 1px solid var(--sev-p3-border);
  border-radius: var(--radius-md);
  padding: 8px 12px;
  margin-bottom: 10px;
}
.sp-health-toggle {
  cursor: pointer;
  font: inherit;
}
.sp-health-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 0 8px;
}
.sp-sync-line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 0 8px;
}
.sp-metrics-secondary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 0 10px;
}
.sp-linklike {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.sp-linklike:hover {
  color: var(--brand-600);
  text-decoration: underline;
}
.sp-fault-link {
  border: 0;
  background: transparent;
  font: inherit;
  cursor: pointer;
  padding: 0;
}
.sp-fault-link:hover {
  text-decoration: underline;
}
.sp-pool-uri-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.sp-chip-button {
  cursor: pointer;
  font: inherit;
}
.sp-chip-button.is-expanded {
  border-color: var(--brand-400);
  color: var(--brand-600);
  background: var(--brand-50);
}
.sp-pool-detail {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border-radius: var(--radius-sm);
  padding: 6px 8px;
  word-break: break-all;
}
.sp-timeline-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.sp-svg g.is-selected .sp-peer {
  stroke: var(--brand-500);
  stroke-width: 3;
}
.sp-svg g.is-stale .sp-peer {
  stroke: var(--sev-p3-border);
}
.sp-svg g.is-cooling .sp-peer {
  stroke: var(--status-error);
  fill: var(--sev-p2-bg);
}
.sp-tl-text {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-row-selected-text {
  color: var(--brand-600);
  font-weight: 600;
}
</style>
