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
import {
  getScatterStatus, getScatterMembersPage, getScatterPool, getScatterEvents, getScatterFaults, getScatterHealth,
  drainScatter, undrainScatter, setScatterStrategy, setScatterWeight,
  syncScatterNow, getScatterSyncState, cancelScatterSync, resetScatterMetrics,
  type ScatterStatus, type ScatterMember, type ScatterPool, type ScatterPoolInstance,
  type ScatterMemberEvents, type ScatterBreakerState, type ScatterFaults, type ScatterHealth,
} from "../api/serviceManage";

/** 成员变更时间线条目 */
interface TimelineItem {
  time: number;
  type: "上线" | "下线" | "变更";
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

/** 排空开关选项 */
const DRAIN_OPTIONS: { label: string; value: string }[] = [
  { label: "正常", value: "normal" },
  { label: "排空", value: "drain" },
];

/** 负载均衡策略选项（末项为空值 = 恢复配置值） */
const STRATEGY_OPTIONS: { label: string; value: string }[] = [
  { label: "weight", value: "weight" },
  { label: "random", value: "random" },
  { label: "round", value: "round" },
  { label: "配置值", value: "" },
];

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
/** 成员服务端分页总数 */
const memberTotal = ref(0);
/** 成员页码 */
const memberPage = ref(1);
/** 成员每页条数 */
const memberPageSize = ref(50);
/** SSE 连接（事件实时推送；失败自动回落轮询） */
let eventSource: EventSource | undefined;
/** SSE 是否已连通（用于展示实时标记，不连通不伪造） */
const sseLive = ref(false);
/** 同步任务轮询定时器 */
let syncPollTimer: ReturnType<typeof setInterval> | undefined;
/** 同步任务进行中文案 */
const syncTaskText = ref("");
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
  put("scatterPoolPath", poolPath.value);
  void router.replace({ path: route.path, query });
}

watch([memberKeyword, memberProtocolFilter, memberSortKey, poolPath], syncFiltersToUrl);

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
  try {
    const [nextStatus, nextMembers, nextPool, nextEvents, nextFaults, nextHealth] = await Promise.all([
      getScatterStatus(),
      getScatterMembersPage({
        keyword: memberKeyword.value.trim() || undefined,
        protocol: memberProtocolFilter.value || undefined,
        page: memberPage.value,
        pageSize: memberPageSize.value,
      }).catch(() => null),
      getScatterPool(poolPath.value || undefined),
      getScatterEvents(60).catch(() => null as ScatterMemberEvents | null),
      getScatterFaults().catch(() => null as ScatterFaults | null),
      getScatterHealth().catch(() => null as ScatterHealth | null),
    ]);
    status.value = nextStatus ?? null;
    faults.value = nextFaults ?? null;
    health.value = nextHealth ?? null;
    if (nextMembers) {
      memberTotal.value = nextMembers.total ?? 0;
      applyMembers(Array.isArray(nextMembers.items) ? nextMembers.items : []);
    }
    pool.value = nextPool ?? null;
    if (nextEvents?.items?.length) {
      mergeServerEvents(nextEvents.items);
    }
    lastLoadedAt.value = Date.now();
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
    let type: TimelineItem["type"] = "变更";
    if (admin) {
      type = "变更";
    } else if (item.event === "REMOVE") {
      type = "下线";
    } else if (item.event === "ADD") {
      type = "上线";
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
      events.push({ time: stamp, type: "上线", id, text: `${current.host}:${current.port}（${current.protocol}）` });
      continue;
    }
    if (previous.host !== current.host || previous.port !== current.port
        || previous.protocol !== current.protocol || previous.weight !== current.weight) {
      events.push({ time: stamp, type: "变更", id, text: `${previous.host}:${previous.port} → ${current.host}:${current.port}` });
    }
  }
  for (const [id, previous] of lastSnapshot) {
    if (!next.has(id)) {
      events.push({ time: stamp, type: "下线", id, text: `${previous.host}:${previous.port}（${previous.protocol}）` });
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
watch(memberPage, () => void load());
watch(memberPageSize, () => {
  memberPage.value = 1;
  void load();
});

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

/** 服务池按 uriSpec 分组 */
const poolGroups = computed<{ uriSpec: string; instances: ScatterPoolInstance[] }[]>(() => {
  const grouped = new Map<string, ScatterPoolInstance[]>();
  for (const instance of pool.value?.instances ?? []) {
    const key = instance.uriSpec || pool.value?.servicePath || "";
    const list = grouped.get(key);
    if (list) {
      list.push(instance);
    } else {
      grouped.set(key, [instance]);
    }
  }
  return [...grouped.entries()].map(([uriSpec, instances]) => ({ uriSpec, instances }));
});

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

/** 成员排序后的列表（服务端已过滤分页，这里只排序当前页） */
const visibleMembers = computed(() => {
  const key = memberSortKey.value;
  return [...members.value].sort((a, b) => {
    if (key === "weight") {
      return (b.weight ?? 0) - (a.weight ?? 0);
    }
    if (key === "heartbeatFailures") {
      return (b.heartbeatFailures ?? 0) - (a.heartbeatFailures ?? 0);
    }
    if (key === "lastSeenAtMillis") {
      return (b.lastSeenAtMillis ?? 0) - (a.lastSeenAtMillis ?? 0);
    }
    return String(a.serverId).localeCompare(String(b.serverId));
  });
});

/** 转发时序（最近 60 分钟，升序；无数据时空） */
const seriesRows = computed(() => status.value?.forward?.series ?? []);

/** 时序最大值（画棒高用，0 时全平） */
const seriesMax = computed(() => Math.max(1, ...seriesRows.value.map((r) => Math.max(r.forwarded, r.failed, r.skipped, r.local))));

/** 健康文案（DOWN 时标红并写明原因） */
const healthText = computed(() => {
  if (!health.value) return "";
  return health.value.health === "UP" ? `健康 UP · ${health.value.reason}` : `健康 DOWN · ${health.value.reason}`;
});

/** 跳过原因中文名 */
const SKIP_REASON_LABELS: Record<string, string> = {
  marker: "防循环标记",
  websocket: "WebSocket",
  sse: "SSE",
  async: "异步请求",
  multipart: "multipart",
  "body-too-large": "请求体过大",
  "path-excluded": "路径排除",
  "route-miss": "路由未命中",
  "circuit-open": "熔断冷却",
  drained: "排空",
  unknown: "未知",
};

/**
 * 跳过原因展示行（名称 + 次数，按次数降序）。
 */
const skipReasonRows = computed(() => {
  const byReason = status.value?.forward?.skippedByReason ?? {};
  return Object.entries(byReason)
    .map(([reason, count]) => ({ reason, label: SKIP_REASON_LABELS[reason] || reason, count }))
    .sort((a, b) => b.count - a.count);
});

/** 熔断中的对端（open=true） */
const openBreakers = computed<ScatterBreakerState[]>(() =>
  (status.value?.forward?.breakers ?? []).filter((b) => b.open),
);

/** 帧计数展示行（仅非零项） */
const frameRows = computed(() => {
  const frames = status.value?.mesh?.frames ?? {};
  const labels: Record<string, string> = {
    req: "REQ",
    push: "PUSH",
    elec: "ELEC",
    disc: "DISC",
    leave: "LEAVE",
    unknown: "未知帧",
    authFail: "鉴权失败",
    rejectedMembers: "拒绝成员",
    discRateLimited: "DISC 限流",
  };
  return Object.entries(labels)
    .map(([key, label]) => ({ key, label, value: frames[key] ?? 0 }))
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
  return resetAt ? `统计自 ${timeText(resetAt)} 起` : "统计自启动起";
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
    return "刚刚";
  }
  if (diff < 60_000) {
    return `${Math.floor(diff / 1000)} 秒前`;
  }
  if (diff < 3_600_000) {
    return `${Math.floor(diff / 60_000)} 分钟前`;
  }
  return `${Math.floor(diff / 3_600_000)} 小时前`;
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
    return "本节点";
  }
  return member.seed ? "seed" : "成员";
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
  if (type === "上线") {
    return "tl-added";
  }
  if (type === "下线") {
    return "tl-removed";
  }
  return "tl-changed";
}

/**
 * 二次确认（取消返回 false）。
 *
 * @param message 提示文案
 * @returns 是否确认
 */
async function confirmAction(message: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, "运行期操作", {
      type: "warning",
      confirmButtonText: "确认",
      cancelButtonText: "取消",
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
    ? "确认排空本节点？排空期间本节点不再对外转发，业务权重降为 0。"
    : "确认解除排空？恢复对外转发并恢复原业务权重。");
  if (!confirmed) {
    drainMode.value = current ? "drain" : "normal";
    return;
  }
  adminBusy.value = true;
  try {
    if (target) {
      await drainScatter();
      ElMessage.success("已进入排空");
    } else {
      await undrainScatter();
      ElMessage.success("已解除排空");
    }
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
    drainMode.value = current ? "drain" : "normal";
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用策略热切换。
 */
async function applyStrategy(): Promise<void> {
  const target = strategyChoice.value ? strategyChoice.value : "配置值";
  if (!(await confirmAction(`确认把负载均衡策略切换为 ${target}？`))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterStrategy(strategyChoice.value);
    ElMessage.success("策略已更新");
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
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
  if (!(await confirmAction("确认立即触发一次发现轮，与各节点对齐成员表？"))) {
    return;
  }
  adminBusy.value = true;
  try {
    const state = await syncScatterNow();
    const taskId = state?.syncTaskId;
    ElMessage.success(taskId != null ? `已受理同步任务 #${taskId}，后台执行中…` : "已受理同步任务");
    await pollSyncTask();
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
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
        if (taskState === "RUNNING") {
          syncTaskText.value = `同步中…（任务 #${state?.syncTaskId ?? ""}）`;
          if (tries >= 30) {
            resolve();
          }
          return;
        }
        if (taskState === "DONE") {
          syncTaskText.value = `同步完成（累计第 ${state?.discoveryRounds ?? ""} 轮）`;
          ElMessage.success("发现轮已完成");
        } else if (taskState === "FAILED") {
          syncTaskText.value = `同步失败：${state?.syncError || "未知错误"}`;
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
    ElMessage.success("已请求取消同步");
    syncTaskText.value = "同步已取消";
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 重置转发统计（确认后执行）。
 */
async function onResetMetrics(): Promise<void> {
  if (!(await confirmAction("确认重置本节点转发统计？全局与按对端计数将归零。"))) {
    return;
  }
  adminBusy.value = true;
  try {
    await resetScatterMetrics();
    ElMessage.success("转发统计已重置");
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
  } finally {
    adminBusy.value = false;
  }
}

/**
 * 应用业务权重。
 */
async function applyWeight(): Promise<void> {
  const value = Math.max(0, Math.min(100, Number(weightInput.value) || 0));
  if (!(await confirmAction(`确认把本节点业务权重调整为 ${value}？`))) {
    return;
  }
  adminBusy.value = true;
  try {
    await setScatterWeight(value);
    ElMessage.success("权重已更新");
    await load();
  } catch (e) {
    ElMessage.error(`操作失败：${errText(e)}`);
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
          <span v-if="healthText" class="sp-scope" :class="{ 'sp-warn': health?.health === 'DOWN' }">{{ healthText }}</span>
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
        <div v-if="errorText" class="sp-error">
          <span>{{ t("menu.server.scatter.loadFailed") }}：{{ errorText }}</span>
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
                <span>组网 {{ status.node.host }}:{{ status.node.meshPort }}</span>
                <span>业务 :{{ status.node.serverPort }}</span>
                <span>group={{ status.node.group }}</span>
                <span v-if="status.mesh.mode">模式 {{ status.mesh.mode }}</span>
                <span v-if="status.node.balanceStrategy">策略 {{ status.node.balanceStrategy }}</span>
              </div>
            </div>
            <div class="sp-metrics">
              <div class="sp-metric">
                <span class="sp-metric-label">成员</span>
                <span class="sp-metric-value">{{ status.mesh.memberCount ?? members.length }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">转发</span>
                <span class="sp-metric-value">{{ status.forward?.forwarded ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">本地</span>
                <span class="sp-metric-value">{{ status.forward?.local ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">跳过</span>
                <span class="sp-metric-value">{{ status.forward?.skipped ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">失败</span>
                <span class="sp-metric-value">{{ status.forward?.failed ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">重试</span>
                <span class="sp-metric-value">{{ status.forward?.retried ?? 0 }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">p95</span>
                <span class="sp-metric-value">{{ p95Text }}</span>
              </div>
              <div class="sp-metric">
                <span class="sp-metric-label">平均</span>
                <span class="sp-metric-value">{{ avgText }}</span>
              </div>
            </div>
          </div>

          <div v-if="status.management" class="sp-ops">
            <template v-if="status.management.writeEnabled">
              <span class="sp-ops-label">排空</span>
              <ReSegmented
                :model-value="drainMode"
                :options="DRAIN_OPTIONS"
                :disabled="adminBusy"
                @change="onDrainChange"
              />
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">策略</span>
              <ReSelect v-model="strategyChoice" :options="STRATEGY_OPTIONS" style="width: 120px" :disabled="adminBusy" />
              <ReButton icon="Check" :show-text="true" size="small" :loading="adminBusy" @click="applyStrategy">
                应用
              </ReButton>
              <span class="sp-ops-sep" />
              <span class="sp-ops-label">权重</span>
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
                应用
              </ReButton>
              <span class="sp-ops-sep" />
              <ReButton icon="RefreshRight" :show-text="true" size="small" :loading="adminBusy" @click="onSyncNow">
                立即同步
              </ReButton>
              <ReButton icon="Delete" :show-text="true" size="small" :loading="adminBusy" @click="onResetMetrics">
                重置统计
              </ReButton>
            </template>
            <span v-else class="sp-ops-hint">写操作未开启：设置 plugin.scatter.management.write-enabled=true 后可用</span>
          </div>

          <div v-if="faults && !faults.healthy" class="sp-faults" role="alert">
            <span v-if="faults.authFailFrames > 0" class="sp-warn">鉴权失败 {{ faults.authFailFrames }} 帧（令牌对不上）</span>
            <span v-for="b in faults.openBreakers" :key="'fb-' + b.serverId" class="sp-warn">
              熔断 {{ b.serverId }}（剩余 {{ Math.ceil(b.cooldownRemainingMillis / 1000) }}s）
            </span>
            <span v-if="faults.rejectedMembers > 0" class="sp-warn">拒绝成员 {{ faults.rejectedMembers }}</span>
          </div>
          <div v-if="syncTaskText" class="sp-sub">{{ syncTaskText }}</div>

          <div class="sp-mesh-stats">
            <span>控制面节点 {{ status.mesh.nodeCount ?? meshMembers.length }} · 业务端点 {{ status.mesh.endpointCount ?? businessMembers.length }} · 条目 {{ status.mesh.memberCount ?? members.length }}</span>
            <span>发现轮次 {{ status.mesh.discoveryRounds ?? 0 }}</span>
            <span>同步成功 {{ status.mesh.syncSuccesses ?? 0 }}</span>
            <span>同步失败 {{ status.mesh.syncFailures ?? 0 }}</span>
            <span>发现异常 {{ status.mesh.roundFailures ?? 0 }}</span>
            <span>心跳发送 {{ status.mesh.heartbeatsSent ?? 0 }}</span>
            <span>心跳失败 {{ status.mesh.heartbeatFailures ?? 0 }}</span>
            <span>新增 {{ status.mesh.nodesAdded ?? 0 }}</span>
            <span>变更 {{ status.mesh.nodesUpdated ?? 0 }}</span>
            <span>剔除 {{ status.mesh.nodesRemoved ?? 0 }}</span>
            <span>最近一轮 {{ relativeTime(status.mesh.lastRoundAtMillis) }}</span>
          </div>

          <div v-if="frameRows.length || skipReasonRows.length || openBreakers.length" class="sp-mesh-stats">
            <span v-for="row in frameRows" :key="'f-' + row.key" :class="{ 'sp-warn': row.key === 'authFail' }">
              {{ row.label }} {{ row.value }}
            </span>
            <span v-for="row in skipReasonRows" :key="'s-' + row.reason">跳过·{{ row.label }} {{ row.count }}</span>
            <span v-for="b in openBreakers" :key="'b-' + b.serverId" class="sp-warn">
              熔断 {{ b.serverId }}（失败 {{ b.failures }} 次，剩余 {{ Math.ceil(b.cooldownRemainingMillis / 1000) }}s）
            </span>
          </div>

          <div class="sp-sub">{{ metricsSinceText }}<span v-if="status.forward?.latencySamples"> · 样本 {{ status.forward.latencySamples }}</span></div>

          <div v-if="seriesRows.length" class="sp-series">
            <div class="sp-series-title">最近一小时转发（每格一分钟：绿转 / 红败 / 灰跳）</div>
            <div class="sp-series-bars" role="img" aria-label="最近一小时转发时序">
              <span
                v-for="bucket in seriesRows"
                :key="bucket.minuteStartMillis"
                class="sp-series-bar"
                :title="`${timeText(bucket.minuteStartMillis)} 转${bucket.forwarded} 败${bucket.failed} 跳${bucket.skipped} 本${bucket.local}`"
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
              生效配置{{ showConfig ? "（收起）" : "（展开）" }}
            </ReButton>
            <div v-if="showConfig" class="sp-config-body">
              <span>协议 {{ status.config.protocol || "—" }}</span>
              <span>自动发现 {{ status.config.autoDiscovery ? "开" : "关" }}</span>
              <span>子网 {{ status.config.subnet || "本机同网段" }}</span>
              <span>seeds {{ status.config.seeds?.length ? status.config.seeds.join(", ") : "无" }}</span>
              <span>发现间隔 {{ status.config.autoDiscoveryIntervalMillis || 30000 }}ms</span>
              <span>心跳 {{ status.config.heartbeatIntervalMillis || 30000 }}ms</span>
              <span>剔除阈值 {{ status.config.failRemoveCount || 3 }}</span>
              <span>持久化 {{ status.config.persistenceEnabled ? "开" : "关" }}</span>
              <span>控制面鉴权 {{ status.config.authEnabled ? "开" : "关" }}</span>
              <span>转发超时 {{ status.config.forwardTimeoutMillis || 30000 }}ms</span>
              <span>重试 {{ status.config.forwardRetries ?? 0 }}</span>
              <span>熔断阈值 {{ status.config.forwardBreakerThreshold || 0 }}（冷却 {{ status.config.forwardBreakerCooldownMillis ?? 30000 }}ms）</span>
              <span v-if="status.config.routingMetadataKey">路由键 {{ status.config.routingMetadataKey }}（头 {{ status.config.routingHeader }}）</span>
              <span v-if="status.config.forwardExcludePrefixes?.length">排除前缀 {{ status.config.forwardExcludePrefixes.join(", ") }}</span>
              <span v-if="status.config.metadata && Object.keys(status.config.metadata).length">
                元数据 {{ Object.entries(status.config.metadata).map(([k, v]) => `${k}=${v}`).join(", ") }}
              </span>
            </div>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">成员与端点（{{ visibleMembers.length }} / {{ members.length }}）</div>
              <div class="sp-member-tools">
                <ReInput v-model="memberKeyword" placeholder="搜索节点/地址/协议" clearable style="width: 190px" />
                <ReSelect v-model="memberProtocolFilter" style="width: 120px" :options="[
                  { label: '全部协议', value: '' },
                  { label: 'tcp', value: 'tcp' },
                  { label: 'udp', value: 'udp' },
                  { label: 'http', value: 'http' },
                ]" />
                <ReSelect v-model="memberSortKey" style="width: 120px" :options="[
                  { label: '按节点', value: 'serverId' },
                  { label: '按权重', value: 'weight' },
                  { label: '按心跳失败', value: 'heartbeatFailures' },
                  { label: '按最近更新', value: 'lastSeenAtMillis' },
                ]" />
              </div>
              <el-table :data="visibleMembers" size="small" height="260" class="sp-table">
                <el-table-column label="节点" prop="serverId" show-overflow-tooltip min-width="170" />
                <el-table-column label="地址" min-width="140">
                  <template #default="{ row }">{{ row.host }}:{{ row.port }}</template>
                </el-table-column>
                <el-table-column label="协议" prop="protocol" width="76" />
                <el-table-column label="角色" width="86">
                  <template #default="{ row }">
                    <span class="sp-tag" :class="{ 'is-self': row.self, 'is-seed': row.seed && !row.self }">
                      {{ roleText(row) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="权重" width="120">
                  <template #default="{ row }">
                    <div class="sp-weight-cell">
                      <span class="sp-weight-num">{{ Number(row.weight ?? 0).toFixed(2) }}</span>
                      <span class="sp-weight-bar" aria-hidden="true">
                        <i :style="{ width: `${Math.max(0, Math.min(100, Number(row.weight ?? 0) * 100))}%` }" />
                      </span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="心跳失败" width="88">
                  <template #default="{ row }">
                    <span :class="{ 'sp-warn': row.heartbeatFailures > 0 }">{{ row.heartbeatFailures }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="最近更新" width="110">
                  <template #default="{ row }">
                    <span :class="{ 'sp-stale': isStale(row) }" :title="isStale(row) ? '长时间未更新（陈旧）' : ''">
                      {{ relativeTime(row.lastSeenAtMillis) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="熔断/转发" width="150">
                  <template #default="{ row }">
                    <span v-if="breakerOf(row.serverId)?.open" class="sp-warn">冷却中</span>
                    <span v-else-if="peerOf(row.serverId)">
                      转 {{ peerOf(row.serverId)?.forwarded ?? 0 }} · 败 {{ peerOf(row.serverId)?.failed ?? 0 }}
                    </span>
                    <span v-else>—</span>
                  </template>
                </el-table-column>
              </el-table>
              <div class="sp-sub">
                共 {{ memberTotal }} 条 · 控制面 {{ meshMembers.length }} 条（本页） · 业务端点 {{ businessMembers.length }} 条（本页）
                <template v-if="selfMember"> · 本节点权重 {{ Number(selfMember.weight ?? 0).toFixed(2) }}</template>
              </div>
              <div class="sp-member-pager">
                <ReButton icon="ArrowLeft" :show-text="false" size="small" :disabled="memberPage <= 1 || loading" aria-label="上一页" @click="memberPage--" />
                <span>第 {{ memberPage }} 页</span>
                <ReButton icon="ArrowRight" :show-text="false" size="small" :disabled="memberPage * memberPageSize >= memberTotal || loading" aria-label="下一页" @click="memberPage++" />
                <ReSelect v-model="memberPageSize" style="width: 110px" :options="[
                  { label: '20 条/页', value: 20 },
                  { label: '50 条/页', value: 50 },
                  { label: '100 条/页', value: 100 },
                  { label: '500 条/页', value: 500 },
                ]" />
              </div>
              <div v-if="peerRows.length" class="sp-peer-stats">
                <div class="sp-peer-title">按对端转发（失败率降序）</div>
                <div v-for="peer in peerRows" :key="peer.serverId" class="sp-peer-row">
                  <span class="sp-peer-id" :title="peer.serverId">{{ shortId(peer.serverId) }}</span>
                  <span :title="peer.serverId">{{ peer.forwarded ?? 0 }} 转 · {{ peer.failed ?? 0 }} 败</span>
                  <span :class="{ 'sp-warn': (peer.failureRate ?? 0) > 0 }">失败率 {{ failureRateText(peer.failureRate) }}</span>
                  <span>平均 {{ (peer.samples ?? 0) ? `${Math.round(peer.avgLatencyMillis ?? 0)}ms` : "—" }}</span>
                </div>
              </div>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">拓扑（组网控制面）</div>
              <div class="sp-sub">内圈为 seed 引导节点，外圈为普通成员</div>
              <svg class="sp-svg" viewBox="0 0 460 260" role="img" aria-label="scatter 组网拓扑">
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
                <text :x="topology.cx" :y="topology.cy + 5" text-anchor="middle" class="sp-svg-text sp-svg-self">self</text>
                <g
                  v-for="n in topology.nodes"
                  :key="n.serverId"
                  tabindex="0"
                  role="button"
                  :aria-label="`${n.serverId} ${n.host}:${n.port} ${n.protocol}${n.seed ? ' seed' : ''}`"
                  :title="`${n.serverId} · ${n.host}:${n.port} · ${n.protocol}`"
                >
                  <circle :cx="n.x" :cy="n.y" r="16" class="sp-peer" :class="{ 'is-seed': n.seed }" />
                  <text :x="n.x" :y="n.y + 34" text-anchor="middle" class="sp-svg-text">{{ shortId(n.serverId) }}</text>
                </g>
              </svg>
              <div v-if="topology.nodes.length === 0" class="sp-empty">{{ t("menu.server.scatter.singleNode") }}</div>
            </div>
          </div>

          <div class="sp-grid">
            <div class="sp-block">
              <div class="sp-block-h">
                服务池 · {{ pool?.servicePath || status.node.servicePath }}（{{ pool?.total ?? 0 }} 条）
              </div>
              <div class="sp-pool-tools">
                <ReInput
                  v-model="poolPathInput"
                  placeholder="服务分组路径，如 /demo（留空为本节点）"
                  clearable
                  style="width: 260px"
                  @keyup.enter="applyPoolPath"
                />
                <ReButton icon="Search" :show-text="true" size="small" :loading="loading" @click="applyPoolPath">
                  查询
                </ReButton>
              </div>
              <div v-if="poolGroups.length" class="sp-pool">
                <div v-for="group in poolGroups" :key="group.uriSpec" class="sp-pool-group">
                  <div class="sp-pool-uri">{{ group.uriSpec }}</div>
                  <div class="sp-chips">
                    <span
                      v-for="instance in group.instances"
                      :key="(instance.serverId || instance.host + ':' + instance.port) + ':' + instance.protocol"
                      class="sp-chip"
                      :title="`[${instance.serverId || ''}]${instanceTie(instance)}`"
                    >
                      {{ instance.host }}:{{ instance.port }} · {{ instance.protocol }}
                      <template v-if="instance.weight"> · w={{ Number(instance.weight).toFixed(2) }}</template>
                    </span>
                  </div>
                </div>
              </div>
              <div v-else class="sp-empty">{{ t("menu.server.scatter.poolEmpty") }}</div>
            </div>

            <div class="sp-block">
              <div class="sp-block-h">成员变更时间线</div>
              <div v-if="timeline.length" class="sp-timeline">
                <div
                  v-for="(event, index) in timeline"
                  :key="event.time + '-' + event.id + '-' + index"
                  class="sp-tl-item"
                  :class="timelineClass(event.type)"
                >
                  <span class="sp-tl-time">{{ timeText(event.time) }}</span>
                  <span class="sp-tl-type">{{ event.type }}</span>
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
.sp-tl-text {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
