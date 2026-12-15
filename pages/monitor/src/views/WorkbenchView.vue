<script setup lang="ts">
/**
 * 监控概览（工作台）—— 运行态驾驶舱
 *
 * <p>这一版不再只是“4 个数字 + 一个空态”：先回答“系统现在能不能用、哪块能力降级”，
 * 再回答“资产/告警怎么样”，最后给出可执行动作。页面上的每个状态都来自真实接口或
 * socket 连接态，不再无条件写“实时更新”。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { getConfig, getGlobalSocketConfig, message, useSocketService } from "@repo/core";
import { http, unwrapResult } from "@repo/utils";
import ReCountup from "@repo/ui/re-countup";
import ReSeamlessScroll from "@repo/ui/re-seamless-scroll";
import { queryHosts, testConnectHost } from "@pages/server/src/api";
import {
  fetchAlarmEvents,
  fetchAlarmWindows,
  alarmLevel,
  isUnhandled,
  handleAlarmEvent,
  type AlarmEvent,
  type AlarmMaintenanceWindow,
} from "../api/monitorApi";
import { fetchAiStatus, aiAnalyzeHost, type AiAnalyzeResult } from "../api/aiAnalyze";
import { getAlarmSummary, getAlarmTrend } from "../api/index";
import { getTsharkStatus, type TsharkRuntimeStatus } from "@pages/debug/src/api";
import { serverNodeSummary, subscribeServerStream, type ServerNodeSummary } from "@pages/server/src/api/serviceManage";
import { confirmThen } from "../utils/confirmThen";
import { metricLabel, statusOf } from "./alarm/alarmView";

const router = useRouter();
const socket = useSocketService();

const loading = ref(false);
const loadError = ref("");
const hostsError = ref("");
const alarmsError = ref("");
const hosts = ref<any[]>([]);
const events = ref<AlarmEvent[]>([]);
const lastRefresh = ref("");
/** 自动刷新开关：关闭后仍有 socket 推送与手动刷新 */
const autoRefresh = ref(true);
/** 秒级时钟：驱动刷新倒计时、趋势末桶标注与维护窗口判定 */
const nowTick = ref(Date.now());
/** 页面是否在后台（后台标签页不轮询） */
const pageHidden = ref(typeof document !== "undefined" ? document.hidden : false);
/** 主机健康卡：搜索与异常过滤（纯前端筛选，不额外请求） */
const hostQuery = ref("");
const onlyAbnormal = ref(false);
/** 维护窗口（后端为唯一判定方，这里只做提示） */
const alarmWindows = ref<AlarmMaintenanceWindow[]>([]);
/** 首屏静默探测得到的远控/文件能力（不进诊断抽屉，避免污染诊断摘要口径） */
const probedCaps = ref<Record<string, { ok: boolean; detail: string }>>({});

/** 后端告警统计（取代前端全量拉+分桶） */
interface AlarmStatsSummary {
  todayTotal: number;
  unprocessed: number;
  processed: number;
  falseAlarm: number;
  levelDistribution: Record<string, number>;
}
const alarmSummary = ref<AlarmStatsSummary | null>(null);
/** 统计接口失败（数值会退回事件列表口径，不阻塞最近告警表） */
const statsError = ref("");
/** 后端告警趋势：{ time, count }[]，后端按小时正序返回 */
const alarmTrendData = ref<{ time: string; count: number }[]>([]);

/** 服务节点运行态摘要 */
const nodesSummary = ref<ServerNodeSummary | null>(null);
const nodesLoadError = ref("");
let serverStreamHandle: { close: () => void } | undefined;

/** 告警处理弹窗（行内处理 / 误报） */
const handleVisible = ref(false);
const handleTarget = ref<AlarmEvent | null>(null);
const handleRemark = ref("");
const handleFalseAlarm = ref(false);
const handleSubmitting = ref(false);

const tsharkStatus = ref<TsharkRuntimeStatus | null>(null);
const tsharkError = ref("");

const diagOpen = ref(false);
const diagRunning = ref(false);
const diagAt = ref("");
const diagChecks = ref<DiagCheck[]>([]);
const checkingHosts = ref(false);

interface DiagCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
  ms: number;
  /** 失败后可前往处理的路由（没有对应页面时留空） */
  to?: string;
}

type HostMetric = ReturnType<typeof metricItems>[number];
type CapStatus = "ok" | "warn" | "error" | "unknown";
interface CapabilityChip {
  key: string;
  label: string;
  status: CapStatus;
  text: string;
  hint: string;
}

const LEVELS = ["P0", "P1", "P2", "P3", "P4"] as const;
const LEVEL_COLORS: Record<string, string> = {
  P0: "var(--sev-p0-text, var(--status-error))",
  P1: "var(--sev-p1-text, var(--status-warning))",
  P2: "var(--sev-p2-text, var(--status-warning))",
  P3: "var(--sev-p3-text, var(--text-tertiary))",
  P4: "var(--sev-p4-text, var(--text-tertiary))",
};
const LEVEL_LABELS: Record<string, string> = { P0: "严重", P1: "高", P2: "中", P3: "低", P4: "信息" };

const realtimeConnected = computed(() => Boolean(socket?.connected?.value));
/** 部署侧是否开启 socket（关闭时“未连接”是预期状态，不是故障） */
const socketEnabled = computed(() => getConfig()?.socket?.enable !== false);
/**
 * 实际解析出的 socket 目标地址。
 *
 * <p>地址可能来自后端 {@code /v2/setting/default}（SocketUrl），不一定等于当前站点；
 * 连不上时把它显示出来，才能直接判断是端口没开、隧道没转，还是代理指错。</p>
 */
const socketTarget = computed(() => {
  try {
    return getGlobalSocketConfig().urls.join(", ");
  } catch {
    return "";
  }
});

const enabledCount = computed(() => hosts.value.filter(h => Number(h.serverHostStatus) !== 0).length);
const onlineCount = computed(() => hosts.value.filter(h => Number(h.serverHostOnline) === 1).length);
/**
 * 统计三态（P0 假零修复）：
 * - hostsReady：主机接口已成功返回过。失败时 hosts 仍是初始 []，若直接渲染 hosts.length 会把故障伪装成「0 台资产」。
 * - alarmsReady：告警事件接口已成功返回过。失败时 events 仍是初始 []，不能借此渲染未处理/今日/分布的 0。
 * - statsReady：告警统计接口已成功返回过。失败时只能说明统计不可用，不能拿事件列表兜底冒充全表累计分布。
 * 首次 loading 时四项均为 false，卡片显示「—」，由 ReSkeleton 承担加载反馈；后续轮询失败保留最后一次真值，
 * 不用新错误清空已展示数据，也不把错误伪装成真零。
 */
const hostsReady = ref(false);
const alarmsReady = ref(false);
const statsReady = ref(false);
const unhandledCount = computed(() => alarmSummary.value?.unprocessed ?? events.value.filter(isUnhandled).length);
const totalAlarms = computed(() => alarmSummary.value?.todayTotal ?? events.value.length);
const levelCounts = computed(() => {
  const dist = alarmSummary.value?.levelDistribution;
  if (dist) return dist;
  // 后端统计接口不可用时退回事件列表口径：只影响首屏数字，不影响“统计走后端”的主路径
  const m: Record<string, number> = { P0: 0, P1: 0, P2: 0, P3: 0, P4: 0 };
  for (const e of events.value) m[alarmLevel(e)]++;
  return m;
});
/**
 * 级别分布总数。
 *
 * <p>后端 {@code levelDistribution} 是全表分布，而 {@code todayTotal} 只统计当日，
 * 两者不能混用；圆环占比统一按本值计算，避免跨天时占比超过 360°。</p>
 */
const levelTotal = computed(() => LEVELS.reduce((sum, lv) => sum + (levelCounts.value[lv] ?? 0), 0));
/**
 * 级别占比文案。
 *
 * <p>{@code levelDistribution} 是全表累计口径，「高危/中危」卡片必须显式标注
 * 「累计」并给出占累计比例，否则会和「未处理」「今日」混读。</p>
 *
 * @param n 该级别（或各级别之和）的累计条数
 * @returns 形如 "38%" 的占比，累计为 0 时返回 "0%"
 */
function shareOf(n: number): string {
  const total = levelTotal.value;
  if (!total) return "0%";
  return `${Math.round((n / total) * 100)}%`;
}
const highRiskCount = computed(() => (levelCounts.value.P0 ?? 0) + (levelCounts.value.P1 ?? 0));
const midRiskCount = computed(() => levelCounts.value.P2 ?? 0);
const highRiskShare = computed(() => shareOf(highRiskCount.value));
const midRiskShare = computed(() => shareOf(midRiskCount.value));
const donutStyle = computed(() => {
  const total = levelTotal.value;
  if (total === 0) return { background: "var(--border-subtle)" };
  let acc = 0;
  const stops: string[] = [];
  for (const lv of LEVELS) {
    const n = levelCounts.value[lv];
    if (!n) continue;
    const from = (acc / total) * 360;
    acc += n;
    stops.push(`${LEVEL_COLORS[lv]} ${from}deg ${(acc / total) * 360}deg`);
  }
  return { background: `conic-gradient(${stops.join(", ")})` };
});
const recentAlarms = computed(() =>
  [...events.value]
    .sort((a, b) => (b.msMonitorAlarmEventTriggerTime ?? "").localeCompare(a.msMonitorAlarmEventTriggerTime ?? ""))
    .slice(0, 5),
);

/** 主机是否需要关注：离线，或在线但采集数据已陈旧 */
function isHostAbnormal(h: any): boolean {
  return !isHostOnline(h) || Boolean(hostStaleText(h));
}
const abnormalHostCount = computed(() => {
  // 与 hostRows 同源读秒级时钟：数据陈旧满 5 分钟时，徽标计数要和列表同步变化
  void nowTick.value;
  return hosts.value.filter(isHostAbnormal).length;
});
const hostRows = computed(() => {
  // 读一次秒级时钟，让「数据 N 分钟未更新」的异常判定随轮询一起刷新
  void nowTick.value;
  let list = onlyAbnormal.value ? hosts.value.filter(isHostAbnormal) : [...hosts.value];
  const q = hostQuery.value.trim().toLowerCase();
  if (q) {
    list = list.filter(h =>
      [h.serverHostName, h.serverHostAddress, groupLabel(h)]
        .filter(Boolean)
        .some(s => String(s).toLowerCase().includes(q)),
    );
  }
  return list.sort((a, b) => {
    const ao = Number(a.serverHostOnline) === 1 ? 1 : 0;
    const bo = Number(b.serverHostOnline) === 1 ? 1 : 0;
    return bo - ao || String(a.serverHostName ?? "").localeCompare(String(b.serverHostName ?? ""));
  });
});
const avgDelay = computed(() => {
  const vals = hosts.value.map(h => Number(h.serverHostDelayMs)).filter(v => Number.isFinite(v) && v >= 0);
  return vals.length ? `${Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)} ms` : "—";
});
const hostOnline = computed(() => hosts.value.filter(h => Number(h.serverHostOnline) === 1).length);

/** 服务节点运行态汇总 */
const nodesTotal = computed(() => nodesSummary.value?.total ?? 0);
const nodesRunning = computed(() => nodesSummary.value?.running ?? 0);
const nodesStopped = computed(() => nodesSummary.value?.stopped ?? 0);
const nodesError = computed(() => nodesSummary.value?.error ?? 0);
const nodesUnknown = computed(() => nodesSummary.value?.unknown ?? 0);
const nodesPlugins = computed(() => nodesSummary.value?.plugins ?? 0);

/** 后端告警趋势（按后端返回的时间轴正序） */
const trendMax = computed(() => Math.max(1, ...alarmTrendData.value.map(b => b.count)));
const trendTotal = computed(() => alarmTrendData.value.reduce((sum, b) => sum + b.count, 0));
/** 峰值展示：真零时不显示 1/时（trendMax 的下限 1 仅用于柱高比例，不能冒充峰值） */
const trendPeakText = computed(() => (trendTotal.value > 0 ? `${trendMax.value}/时` : "—"));
const trendLabels = computed(() =>
  [0, 6, 12, 18, 23]
    .map(i => alarmTrendData.value[i])
    .filter(Boolean)
    .map(b => b!.time),
);
/** 趋势末桶是不完整的当前小时，必须标明「进行中」，否则会被读成整点掉量 */
const trendLastHint = computed(() => {
  const last = alarmTrendData.value[alarmTrendData.value.length - 1];
  if (!last) return "";
  const d = new Date(nowTick.value);
  return `${last.time} 起进行中 · 截至 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
});

/** 铃盘时间（秒级时钟驱动，轮询倒计时与维护窗口都基于它） */
const nowDate = computed(() => new Date(nowTick.value));

/**
 * "HH:mm" 解析为当日分钟数（与后端 {@code toDayMinutes} 同一口径）。
 *
 * @param hhmm 待解析时间串
 * @returns 分钟数，格式非法返回 null
 */
function toDayMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const parts = String(hhmm).trim().split(":");
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}
/**
 * 当前命中的维护窗口。
 *
 * <p>只做展示提示，判定口径与后端 {@code AlarmEngineServiceImpl#inMaintenanceWindow} 保持一致：
 * enabled=1；weekdays 逗号分隔 0~6（周日=0，空=每天）；start&lt;end 为同日区间，
 * 否则跨午夜；起止相同视为全天；级别空 = 全局静默。</p>
 */
const activeWindow = computed<AlarmMaintenanceWindow | null>(() => {
  const d = nowDate.value;
  const nowMinutes = d.getHours() * 60 + d.getMinutes();
  const weekday = String(d.getDay());
  for (const w of alarmWindows.value) {
    if (Number(w.msMonitorAlarmMaintenanceWindowEnabled) !== 1) continue;
    const wd = (w.weekdays ?? "").trim();
    if (wd && !wd.split(",").map(s => s.trim()).includes(weekday)) continue;
    const start = toDayMinutes(w.startTime);
    const end = toDayMinutes(w.endTime);
    if (start == null || end == null) continue;
    const inRange = start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end;
    if (inRange) return w;
  }
  return null;
});
const activeWindowText = computed(() => {
  const w = activeWindow.value;
  if (!w) return "";
  const scope = (w.msMonitorAlarmMaintenanceWindowLevel ?? "").trim();
  const range = w.startTime === w.endTime ? "全天" : `${w.startTime}–${w.endTime}`;
  return `${w.windowName || `窗口 #${w.id}`} · ${range} · ${scope || "全局静默"}：期间命中规则的告警不会产生新事件`;
});

/** 轮询倒计时（秒）：实时通道已连接或暂停时不显示 */
const nextRefreshIn = computed(() => {
  if (!autoRefresh.value || realtimeConnected.value || pageHidden.value) return 0;
  const elapsed = nowTick.value - lastPollAt;
  if (!lastPollAt || elapsed < 0) return Math.ceil(POLL_MS / 1000);
  return Math.max(0, Math.ceil((POLL_MS - elapsed) / 1000));
});
/** 状态带右侧的运行态说明 */
const railMetaText = computed(() => {
  if (pageHidden.value) return "页面在后台，暂停轮询";
  if (!autoRefresh.value) return "自动刷新已暂停";
  if (realtimeConnected.value) return "实时通道已连接，按推送更新";
  if (!socketEnabled.value) return `未启用实时通道，${nextRefreshIn.value}s 后轮询`;
  return `实时通道未连接，${nextRefreshIn.value}s 后轮询`;
});

function checkOf(key: string): DiagCheck | undefined {
  return diagChecks.value.find(c => c.key === key);
}
const capabilities = computed<CapabilityChip[]>(() => {
  const remote = checkOf("remote") ?? probedCaps.value.remote;
  const files = checkOf("files") ?? probedCaps.value.files;
  const t = tsharkStatus.value;
  return [
    {
      key: "realtime",
      label: "实时通道",
      status: realtimeConnected.value ? "ok" : socketEnabled.value ? "error" : "unknown",
      text: realtimeConnected.value ? "已连接" : socketEnabled.value ? "未连接" : "未启用",
      hint: realtimeConnected.value
        ? `Socket.IO 已连接（${socketTarget.value || "同源"}）：告警、主机指标按推送更新`
        : socketEnabled.value
          ? `Socket.IO 未连接（目标 ${socketTarget.value || "未解析"}）：数据每 30s 轮询。点此运行诊断，检查该端口/隧道是否可达`
          : "本部署未启用 socket 推送，数据每 30s 轮询；点此运行诊断查看其它能力",
    },
    {
      key: "tshark",
      label: "抓包",
      status: t ? (t.captureReady ? "ok" : t.ready ? "warn" : "error") : tsharkError.value ? "error" : "unknown",
      text: t ? (t.captureReady ? "可抓包" : t.ready ? "仅解析" : "未安装") : tsharkError.value ? "检测失败" : "检测中",
      hint: t?.message || tsharkError.value || "正在读取 tshark 运行时状态",
    },
    {
      key: "remote",
      label: "远控",
      status: remote ? (remote.ok ? "ok" : "error") : "unknown",
      text: remote ? (remote.ok ? "可用" : "不可用") : "点此检测",
      hint: remote?.detail || "点此运行诊断，检查 /control 远控模块是否挂载",
    },
    {
      key: "files",
      label: "文件存储",
      status: files ? (files.ok ? "ok" : "error") : "unknown",
      text: files ? (files.ok ? "可用" : "不可用") : "点此检测",
      hint: files?.detail || "点此运行诊断，检查 default 根目录/回收站",
    },
  ];
});
const diagSummary = computed(() => {
  if (!diagChecks.value.length) return "未检测";
  const ok = diagChecks.value.filter(c => c.ok).length;
  return `${ok}/${diagChecks.value.length} 正常`;
});
const headDescription = computed(
  () => `资产健康 · 最近更新 ${lastRefresh.value || "—"}`,
);

function stampClock(): void {
  const d = new Date();
  lastRefresh.value = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function describeError(e: unknown): string {
  const err = e as {
    message?: string;
    msg?: string;
    code?: string;
    status?: number;
    response?: { status?: number; data?: { msg?: string; message?: string } };
  };
  const status = err?.status ?? err?.response?.status;
  const bodyMsg = err?.response?.data?.msg ?? err?.response?.data?.message;
  const rawMsg = bodyMsg || err?.msg || err?.message || "";
  const msg = /^[A-Za-z]*Error$/.test(rawMsg.trim()) ? "" : rawMsg.trim();
  if (msg) return status ? `${status} ${msg}` : msg;
  if (status === 502 || status === 503 || status === 504) return `服务暂时不可用（HTTP ${status}），请确认对应后端服务已启动`;
  if (status) return `请求失败（HTTP ${status}）`;
  if (err?.code === "ERR_NETWORK") return "网络连接失败，请确认对应后端服务已启动";
  if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || err?.code === "ERR_TIMEOUT") return "请求超时，请稍后重试";
  return "数据加载失败，请稍后重试";
}
/**
 * 诊断项的可读失败原因。
 *
 * <p>axios 的原始文案只有 “Request failed with status code 404”，放在诊断结果里
 * 等于没说。这里补上被探测的路径与部署侧最常见的成因，用户才能直接去改配置。</p>
 *
 * @param e      捕获到的异常
 * @param path   被探测的接口路径
 * @param hint404 404 时的部署侧解释
 * @returns 可直接展示的一行原因
 */
function probeDetail(e: unknown, path: string, hint404: string): string {
  const err = e as { message?: string; status?: number; response?: { status?: number } };
  const status = err?.status ?? err?.response?.status;
  if (status === 404) return `404 ${path} — ${hint404}`;
  if (status) return `${status} ${path} — ${err?.message || "请求失败"}`;
  return `${path} — ${err?.message || String(e)}`;
}
function parseAlarmTime(s?: string): number | null {
  if (!s) return null;
  const t = new Date(s.replace(" ", "T")).getTime();
  return Number.isFinite(t) ? t : null;
}
function isHostOnline(h: any): boolean {
  return Number(h.serverHostOnline) === 1;
}
function isHostRemote(h: any): boolean {
  return Number(h.serverHostRemoteEnabled) === 1;
}
function groupLabel(h: any): string {
  return h.serverGroupId != null ? `组 #${h.serverGroupId}` : "未分组";
}
function delayText(h: any): string {
  const d = Number(h.serverHostDelayMs);
  return h.serverHostDelayMs == null || !Number.isFinite(d) ? "—" : `${Math.max(0, Math.round(d))} ms`;
}
function metricItems(h: any): { key: string; label: string; value: number; has: boolean }[] {
  return [
    { key: "cpu", label: "CPU", raw: h.serverHostCpuUsage },
    { key: "mem", label: "内存", raw: h.serverHostMemUsage },
    { key: "disk", label: "磁盘", raw: h.serverHostDiskUsage },
  ].map(d => {
    const n = Number(d.raw);
    // 0 是合法采集值（如空闲 CPU），不能当「未采集」隐藏；只有 null/NaN 才算无数据
    return { key: d.key, label: d.label, value: n, has: d.raw != null && Number.isFinite(n) };
  });
}

/** 主机轮询间隔：实时通道不可用时的兜底 */
const POLL_MS = 30_000;
/** 告警轮询间隔：全量事件列表比主机列表重得多，降频到 2 分钟 */
const ALARM_POLL_MS = 120_000;
/** 告警推送合并窗口：突发多条推送只触发一次补拉 */
const ALARM_DEBOUNCE_MS = 1_200;
/** 告警推送合并上限：持续推送时也必须定期刷新 */
const ALARM_MAX_WAIT_MS = 6_000;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let clockTimer: ReturnType<typeof setInterval> | undefined;
let alarmRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let alarmRefreshFirstAt = 0;
let lastPollAt = 0;
let lastAlarmPollAt = 0;
let hostsLoading = false;
let alarmsLoading = false;
/** 是否已完成过一次全量加载（避免 socket 首次连接时重复拉取） */
let hasFetched = false;

function startPolling(): void {
  if (pollTimer) return;
  lastPollAt = Date.now();
  pollTimer = setInterval(() => {
    lastPollAt = Date.now();
    // 后台标签页不轮询：监控页常驻时不该一直打后端。
    if (document.hidden || realtimeConnected.value || !autoRefresh.value) return;
    void loadHosts();
    if (Date.now() - lastAlarmPollAt >= ALARM_POLL_MS) {
      lastAlarmPollAt = Date.now();
      void Promise.all([loadAlarms(), loadAlarmStats()]);
    }
  }, POLL_MS);
}
function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
}
/** 秒级时钟：只在页面可见时跑，避免后台空转 */
function startClock(): void {
  if (clockTimer) return;
  nowTick.value = Date.now();
  clockTimer = setInterval(() => {
    if (document.hidden) return;
    nowTick.value = Date.now();
  }, 1_000);
}
function stopClock(): void {
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = undefined;
  }
}
/** 手动暂停/继续自动刷新（socket 推送不受影响） */
function toggleAutoRefresh(): void {
  autoRefresh.value = !autoRefresh.value;
  if (autoRefresh.value) {
    startPolling();
    void fetchAll(true);
    message.success("已恢复自动刷新");
  } else {
    stopPolling();
    message.info("已暂停自动刷新，仍可手动刷新");
  }
}
/**
 * 告警推送合并刷新。
 *
 * <p>推送载荷没有事件 id，既不能本地插入真实行（处理按钮会打错 id），
 * 也不能每条推送都全量重拉；这里做 trailing debounce + 上限：静默 1.2s 后补拉，
 * 但持续推送时最多 6s 一定补拉一次。</p>
 */
function scheduleAlarmRefresh(): void {
  const now = Date.now();
  if (!alarmRefreshFirstAt) alarmRefreshFirstAt = now;
  if (alarmRefreshTimer) clearTimeout(alarmRefreshTimer);
  const wait = Math.min(ALARM_DEBOUNCE_MS, Math.max(0, alarmRefreshFirstAt + ALARM_MAX_WAIT_MS - now));
  alarmRefreshTimer = setTimeout(() => {
    alarmRefreshTimer = undefined;
    alarmRefreshFirstAt = 0;
    void Promise.all([loadAlarms(), loadAlarmStats()]);
  }, wait);
}

/** 拉主机列表（独立节流，轮询与手动刷新互不打断） */
async function loadHosts(): Promise<void> {
  if (hostsLoading) return;
  hostsLoading = true;
  try {
    hosts.value = (await queryHosts({})) ?? [];
    hostsReady.value = true;
    hostsError.value = "";
    stampClock();
  } catch (e) {
    hostsError.value = describeError(e);
  } finally {
    hostsLoading = false;
  }
}

/** 拉告警事件（全量列表，按需触发） */
async function loadAlarms(): Promise<void> {
  if (alarmsLoading) return;
  alarmsLoading = true;
  try {
    events.value = (await fetchAlarmEvents()) ?? [];
    alarmsReady.value = true;
    alarmsError.value = "";
    stampClock();
  } catch (e) {
    alarmsError.value = describeError(e);
  } finally {
    alarmsLoading = false;
  }
}

/** 拉告警维护窗口：仅用于页面提示，其余判定已下沉到后端 */
async function loadAlarmWindows(): Promise<void> {
  try {
    alarmWindows.value = (await fetchAlarmWindows()) ?? [];
  } catch {
    alarmWindows.value = [];
  }
}

/** 首屏静默探测远控/文件能力：不弹错误提示，只把结果写入能力条 */
async function probeCapabilities(): Promise<void> {
  const next: Record<string, { ok: boolean; detail: string }> = {};
  await Promise.all([
    (async () => {
      try {
        const r = await http().get("/control/sessions").noToast(true).timeout(8000);
        const list = unwrapResult<any[]>(r);
        next.remote = { ok: true, detail: `${Array.isArray(list) ? list.length : 0} 个活跃会话，/control 已挂载` };
      } catch (e) {
        next.remote = { ok: false, detail: probeDetail(e, "/control/sessions", "远控模块未挂载 / 未引入 starter") };
      }
    })(),
    (async () => {
      try {
        await http().get("/fs/default").query({ format: "json" }).noToast(true).timeout(8000);
        next.files = { ok: true, detail: "default 根目录可访问" };
      } catch (e) {
        next.files = { ok: false, detail: probeDetail(e, "/fs/default", "文件服务未挂载或桶名不匹配") };
      }
    })(),
  ]);
  probedCaps.value = next;
}

/** 拉告警统计摘要（不遮挡事件列表） */
async function loadAlarmStats(): Promise<void> {
  try {
    const [summary, trend] = await Promise.all([getAlarmSummary(), getAlarmTrend(24)]);
    alarmSummary.value = summary;
    alarmTrendData.value = trend ?? [];
    statsReady.value = true;
    statsError.value = "";
  } catch (e) {
    // 统计是增强项：失败时保留事件列表口径的兜底数字，不遮挡最近告警表
    statsError.value = describeError(e);
  }
}

/** 服务节点运行态摘要 */
async function loadServerNodes(): Promise<void> {
  try {
    nodesSummary.value = await serverNodeSummary();
    nodesLoadError.value = "";
  } catch (e) {
    nodesLoadError.value = describeError(e);
  }
}

/** 订阅服务节点状态流：节点定义/运行态变更时静默重取摘要 */
function bindServerStream(): void {
  serverStreamHandle = subscribeServerStream({
    onChanged: () => void loadServerNodes(),
    onError: e => {
      nodesLoadError.value = describeError(e);
    },
  });
}

/** 把毫秒时长格式化为人类可读文本 */
function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec} 秒`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return `${min} 分${sec ? ` ${sec} 秒` : ""}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} 小时${m ? ` ${m} 分` : ""}`;
}

/** 主机离线时长文本（未在线且有最近在线时间时显示） */
function hostOfflineText(h: any): string {
  if (Number(h.serverHostOnline) === 1) return "在线";
  const t = parseAlarmTime(h.serverHostOnlineTime);
  if (t == null) return "离线";
  return `离线 ${formatDuration(Date.now() - t)}`;
}

/** 主机数据陈旧度文本（仅在线且超过 5 分钟未采集时提示；离线时长由延迟列表达） */
function hostStaleText(h: any): string {
  if (!isHostOnline(h)) return "";
  const t = parseAlarmTime(h.serverHostLastCollectTime);
  if (t == null) return "";
  const min = Math.floor((Date.now() - t) / 60_000);
  if (min < 5) return "";
  return `数据 ${min} 分钟未更新`;
}

/** 指标值的可读文本（整数原样，小数最多两位） */
function fmtNum(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** 告警处理耗时（MTTR）文本 */
function mttrText(row: AlarmEvent): string {
  const status = String(row.msMonitorAlarmEventStatus || "").toUpperCase();
  if (status === "NEW") return "处理中";
  const end = parseAlarmTime(row.msMonitorAlarmEventHandleTime as unknown as string);
  const start = parseAlarmTime(row.msMonitorAlarmEventTriggerTime);
  if (start == null || end == null) return "—";
  return formatDuration(end - start);
}

/** 告警处理态标签 */
function alarmStatusLabel(row: AlarmEvent): { label: string; tone: "ok" | "warn" | "error" | "mute" } {
  const s = statusOf(row.msMonitorAlarmEventStatus);
  switch (s) {
    case "new": return { label: "未处理", tone: "error" };
    case "processed": return { label: "已处理", tone: "ok" };
    case "false": return { label: "误报", tone: "mute" };
    default: return { label: "—", tone: "mute" };
  }
}

function openHost(h: any): void {
  // 深链到该主机的「指标监控」页签：只读，不会触发 SSH 会话
  router.push(`/assets?hostId=${h.id}&tab=metrics`);
}

// ===== AI 智能诊断（真实状态门控：后端 AI 不可用时整个入口不渲染，不做假按钮） =====
const aiReady = ref(false);
async function probeAiStatus(): Promise<void> {
  try {
    const status = await fetchAiStatus();
    aiReady.value = !!status?.enabled;
  } catch {
    aiReady.value = false;
  }
}

const aiDrawerVisible = ref(false);
const aiHost = ref<any>(null);
const aiLoading = ref(false);
const aiResult = ref<AiAnalyzeResult | null>(null);
const aiError = ref("");

/** 对指定主机发起 AI 诊断：真实调用 /ai/host/{id}/analyze，结论原样展示 */
async function runAiDiagnosis(h: any): Promise<void> {
  if (aiLoading.value) return;
  aiHost.value = h;
  aiResult.value = null;
  aiError.value = "";
  aiDrawerVisible.value = true;
  aiLoading.value = true;
  try {
    aiResult.value = await aiAnalyzeHost(h.id);
  } catch (e: any) {
    aiError.value = e?.message || String(e);
  } finally {
    aiLoading.value = false;
  }
}

function openHandle(row: AlarmEvent): void {
  const status = String(row.msMonitorAlarmEventStatus || "").toUpperCase();
  if (status !== "NEW") return;
  handleTarget.value = row;
  handleRemark.value = "";
  handleFalseAlarm.value = false;
  handleVisible.value = true;
}

/** 行内「误报」：与「处理」共用弹窗，只是预先勾上误报开关 */
function openFalseAlarm(row: AlarmEvent): void {
  const status = String(row.msMonitorAlarmEventStatus || "").toUpperCase();
  if (status !== "NEW") return;
  handleTarget.value = row;
  handleRemark.value = "";
  handleFalseAlarm.value = true;
  handleVisible.value = true;
}

/** 最近告警滚动带配置：≥3 条启动无缝滚动，hover 暂停便于点击 */
const alarmStripOption = { limitMoveNum: 3, step: 0.5, hoverStop: true };

/** 滚动带行点击（事件委托）：无缝滚动的复制行由 v-html 渲染、不带 Vue 事件，统一委托到外层容器 */
function onAlarmStripClick(e: MouseEvent): void {
  const el = (e.target as HTMLElement | null)?.closest?.("[data-action]") as HTMLElement | null;
  if (!el) return;
  const row = recentAlarms.value.find((r) => String(r.id) === el.dataset.id);
  if (!row) return;
  if (el.dataset.action === "handle") openHandle(row);
  else openFalseAlarm(row);
}

async function submitHandle(): Promise<void> {
  const row = handleTarget.value;
  if (!row) return;
  const ok = await confirmThen(
    message.confirm,
    `确定将「${row.msMonitorAlarmEventMetricName || String(row.id)}」标记为 ${handleFalseAlarm.value ? "误报" : "已处理"}？`,
    "处理告警",
  );
  if (!ok) return;
  handleSubmitting.value = true;
  try {
    await handleAlarmEvent(row.id, handleRemark.value || (handleFalseAlarm.value ? "误报" : "已处理"), handleFalseAlarm.value);
    handleVisible.value = false;
    await Promise.all([loadAlarms(), loadAlarmStats()]);
    message.success("处理完成");
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    handleSubmitting.value = false;
    handleTarget.value = null;
  }
}

async function fetchAll(silent = false): Promise<void> {
  if (!silent) loading.value = true;
  loadError.value = "";
  hostsError.value = "";
  alarmsError.value = "";
  statsError.value = "";
  nodesLoadError.value = "";
  await Promise.all([loadHosts(), loadAlarms(), loadAlarmStats(), loadServerNodes(), loadAlarmWindows()]);
  lastAlarmPollAt = Date.now();
  hasFetched = true;
  if (hostsError.value && alarmsError.value) {
    loadError.value = `概览数据加载失败：${hostsError.value}`;
  }
  if (!silent) loading.value = false;
}

async function loadTsharkStatus(): Promise<void> {
  try {
    tsharkStatus.value = await getTsharkStatus();
    tsharkError.value = "";
  } catch (e) {
    tsharkError.value = describeError(e);
  }
}

let unsubOnline: (() => void) | undefined;
let unsubMetrics: (() => void) | undefined;
let unsubAlarm: (() => void) | undefined;
function bindSocket(): void {
  if (!socket) return;
  unsubOnline = socket.subscribe("monitor", "host-online", (msg: any) => {
    try {
      const d = (msg.data ?? msg) as { hostId?: number; online?: number };
      const t = d?.hostId != null ? hosts.value.find(h => h.id === d.hostId) : null;
      if (t) t.serverHostOnline = d.online ? 1 : 0;
    } catch {
      /* 静默 */
    }
  });
  unsubMetrics = socket.subscribe("monitor", "host-metrics", (msg: any) => {
    try {
      const d = (msg.data ?? msg) as { hostId?: number; cpu?: number; mem?: number; disk?: number };
      const t = d?.hostId != null ? hosts.value.find(h => h.id === d.hostId) : null;
      if (t) {
        if (d.cpu != null) t.serverHostCpuUsage = Number(d.cpu);
        if (d.mem != null) t.serverHostMemUsage = Number(d.mem);
        if (d.disk != null) t.serverHostDiskUsage = Number(d.disk);
        stampClock();
      }
    } catch {
      /* 静默 */
    }
  });
  unsubAlarm = socket.subscribe("monitor", "alarm", () => {
    // 推送载荷没有事件 id，不能本地追加；合并去抖后补拉，避免突发推送打爆接口
    scheduleAlarmRefresh();
  });
}

/**
 * 限并发执行（连通性检测一次打所有主机会把 SSH 线程池占满）。
 *
 * @param items 待处理项
 * @param limit 并发上限
 * @param fn    单项处理函数
 * @returns 与 items 顺序一致的 settled 结果
 */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = { status: "fulfilled", value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

async function checkAllHosts(): Promise<void> {
  if (checkingHosts.value) return;
  if (!hosts.value.length) {
    message.info("暂无主机资产");
    return;
  }
  checkingHosts.value = true;
  const results = await mapLimit(hosts.value, 4, h => testConnectHost(Number(h.id)));
  const ok = results.filter(r => r.status === "fulfilled").length;
  const firstFail = results.find(r => r.status === "rejected") as PromiseRejectedResult | undefined;
  checkingHosts.value = false;
  if (ok === results.length) message.success(`连通性检测通过：${ok}/${results.length}`);
  else {
    message.warning(
      `连通性检测：${ok}/${results.length} 通过${firstFail ? `；首个失败：${describeError(firstFail.reason).slice(0, 80)}` : ""}`,
    );
  }
  await fetchAll(true);
}

async function runDiagnostics(): Promise<void> {
  if (diagRunning.value) return;
  diagRunning.value = true;
  diagChecks.value = [];
  const push = async (key: string, label: string, fn: () => Promise<string>, to?: string): Promise<void> => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      diagChecks.value.push({ key, label, ok: true, detail, ms: Math.round(performance.now() - t0), to });
    } catch (e) {
      diagChecks.value.push({ key, label, ok: false, detail: describeError(e), ms: Math.round(performance.now() - t0), to });
    }
  };
  await Promise.all([
    push("realtime", "实时通道", async () => {
      if (!socketEnabled.value) return "socket 未启用（部署配置关闭）：页面按 30s 轮询";
      if (!realtimeConnected.value) {
        throw new Error(`Socket.IO 未连接（目标 ${socketTarget.value || "未解析"}）`);
      }
      return `Socket.IO 已连接（${socketTarget.value || "同源"}）`;
    }),
    push("backend", "后端健康", async () => {
      try {
        const r = await http().get("/actuator/health");
        const b = ((r as any)?.data ?? r) as { status?: string };
        return `status=${b?.status ?? "UP"}`;
      } catch (e) {
        throw new Error(probeDetail(e, "/actuator/health", "actuator 未开放或网关未转发"));
      }
    }),
    push("remote", "远程控制", async () => {
      try {
        const r = await http().get("/control/sessions");
        const list = unwrapResult<any[]>(r);
        return `${Array.isArray(list) ? list.length : 0} 个活跃会话，/control 已挂载`;
      } catch (e) {
        throw new Error(probeDetail(e, "/control/sessions", "远控模块未挂载（control.webrtc.enabled=false 或未引入 starter）"));
      }
    }, "/control/remote"),
    push("tshark", "抓包能力", async () => {
      const s = await getTsharkStatus();
      tsharkStatus.value = s;
      if (!s.ready) throw new Error(s.message || `状态 ${s.state}`);
      return s.captureReady ? `可实时抓包 · ${s.version || s.source}` : `仅解析 pcap · ${s.version || s.source}`;
    }, "/tshark"),
    push("files", "文件存储", async () => {
      // 探桶根而不是 .recycle：回收站目录只在第一次删除时创建，
      // 用它做健康探针会在新部署上稳定误报 404（页面本身已改为先 ensure 再列表）。
      try {
        await http().get("/fs/default").query({ format: "json" });
        return "default 根目录可访问";
      } catch (e) {
        throw new Error(probeDetail(e, "/fs/default", "文件服务未挂载或桶名不匹配"));
      }
    }, "/files"),
  ]);
  // 并行探测的完成顺序不稳定；按固定顺序展示，便于两次诊断对照
  const order = ["realtime", "backend", "remote", "tshark", "files"];
  diagChecks.value.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  diagRunning.value = false;
  const d = new Date();
  diagAt.value = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function openDiagnostics(runFresh = false): void {
  diagOpen.value = true;
  if ((runFresh || !diagChecks.value.length) && !diagRunning.value) void runDiagnostics();
}

/** 从诊断结果跳转到对应处理页（抽屉先关，避免盖住目标页） */
function openDiagTarget(to: string): void {
  diagOpen.value = false;
  router.push(to);
}

/**
 * 复制文本（带 HTTP 部署兜底）。
 *
 * <p>navigator.clipboard 只在安全上下文（https / localhost）可用；监控平台常以内网
 * http 部署，那里直接调用会抛 NotAllowedError。兜底用隐藏 textarea + execCommand。</p>
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* 继续走兜底 */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

async function copyDiagnostics(): Promise<void> {
  if (!diagChecks.value.length) {
    message.info("请先运行诊断");
    return;
  }
  const text = [
    `监控概览运行诊断 ${diagAt.value}`,
    ...diagChecks.value.map(c => `[${c.ok ? "OK" : "FAIL"}] ${c.label} (${c.ms}ms): ${c.detail}`),
  ].join("\n");
  if (await copyText(text)) message.success("诊断结果已复制");
  else message.warning("复制失败，请手动选择文本");
}

/** 远控已收进「服务管理」（ROOM 协议节点），工作台不再保留跳转入口 */

/** 回到前台补一次数据，避免看到切走前的旧值 */
function onVisibility(): void {
  pageHidden.value = document.hidden;
  nowTick.value = Date.now();
  // 暂停自动刷新时，回到前台也不自动补拉，交由用户手动刷新
  if (!document.hidden && autoRefresh.value) void fetchAll(true);
}

onMounted(() => {
  void fetchAll();
  void loadTsharkStatus();
  void probeCapabilities();
  void loadAlarmWindows();
  void probeAiStatus();
  bindSocket();
  bindServerStream();
  startPolling();
  startClock();
  document.addEventListener("visibilitychange", onVisibility);
});
watch(realtimeConnected, connected => {
  if (connected) {
    stopPolling();
    // 断线期间漏掉的推送靠一次全量补齐；首次连接不重复拉（挂载时已拉过）。
    if (hasFetched) void fetchAll(true);
  } else {
    // 用户已暂停自动刷新时，断线不要偷偷恢复轮询
    if (autoRefresh.value) startPolling();
  }
});
onBeforeUnmount(() => {
  stopPolling();
  stopClock();
  document.removeEventListener("visibilitychange", onVisibility);
  clearTimeout(alarmRefreshTimer);
  unsubOnline?.();
  unsubMetrics?.();
  unsubAlarm?.();
  serverStreamHandle?.close();
});
</script>

<template>
  <div class="workbench-page">
    <ReSectionHead class="page-head" title="监控概览" :description="headDescription">
      <template #actions>
        <ReButton show-text icon="FirstAidKit" size="small" @click="openDiagnostics(true)">运行诊断</ReButton>
        <ReButton show-text icon="RefreshRight" size="small" :loading="loading" @click="fetchAll()">刷新</ReButton>
        <ReButton
          show-text
          icon="RefreshRight"
          size="small"
          @click="toggleAutoRefresh"
        >
          {{ autoRefresh ? "暂停刷新" : "恢复刷新" }}
        </ReButton>
        <ReButton show-text icon="Setting" type="primary" size="small" @click="router.push('/assets')">管理资产</ReButton>
      </template>
    </ReSectionHead>

    <ReErrorBar v-if="loadError" :message="loadError" retryText="重试" @retry="fetchAll" />

    <!-- 签名元素：运行状态带。每块能力都能戳开诊断，看到真实原因 -->
    <section class="status-rail" aria-label="运行状态">
      <button
        v-for="c in capabilities"
        :key="c.key"
        type="button"
        class="cap-chip"
        :class="`is-${c.status}`"
        :title="c.hint"
        @click="openDiagnostics(true)"
      >
        <span class="cap-dot" />
        <span class="cap-label">{{ c.label }}</span>
        <span class="cap-state">{{ c.text }}</span>
      </button>
      <span class="rail-meta">
        {{ lastRefresh ? `数据 ${lastRefresh}` : "数据 —" }}
        <span class="rail-sep">·</span>
        {{ railMetaText }}
      </span>
    </section>

    <ReSkeleton :loading="loading" :rows="2" :count="1" animated>
      <div class="stats-grid">
        <div
          class="stat-card is-clickable"
          style="--accent: var(--brand-500)"
          role="link"
          tabindex="0"
          @click="router.push('/assets')"
          @keydown.enter="router.push('/assets')"
        >
          <div class="stat-label">资产总数</div>
          <div class="stat-value"><ReCountup v-if="hostsReady" :value="hosts.length" /><span v-else>—</span></div>
          <div class="stat-trend">{{ hostsReady ? `已启用 ${enabledCount} · 在线 ${onlineCount}${lastRefresh ? ` · 更新于 ${lastRefresh}` : ""}` : "暂不可用" }}</div>
        </div>
        <div
          class="stat-card is-clickable"
          style="--accent: var(--status-error)"
          role="link"
          tabindex="0"
          title="未处理 = 事件状态为 NEW 的告警；今日新增 = 后端告警统计 todayTotal"
          @click="router.push('/alarms')"
          @keydown.enter="router.push('/alarms')"
        >
          <div class="stat-label">未处理告警</div>
          <div class="stat-value"><ReCountup v-if="alarmsReady || statsReady" :value="unhandledCount" /><span v-else>—</span></div>
          <div class="stat-trend">{{ alarmsReady || statsReady ? `累计待办 · 今日新增 ${totalAlarms}` : "暂不可用" }}</div>
        </div>
        <div
          class="stat-card is-clickable"
          style="--accent: var(--sev-p0-text, var(--status-error))"
          role="link"
          tabindex="0"
          title="级别分布是后端全表累计；高危口径 = P0 + P1 合并"
          @click="router.push('/alarms')"
          @keydown.enter="router.push('/alarms')"
        >
          <div class="stat-label">高危累计 P0+P1</div>
          <div class="stat-value"><ReCountup v-if="statsReady" :value="highRiskCount" /><span v-else>—</span></div>
          <div class="stat-trend">{{ statsReady ? `含已处理/误报 · 占累计 ${highRiskShare}` : "暂不可用" }}</div>
        </div>
        <div
          class="stat-card is-clickable"
          style="--accent: var(--sev-p2-text, var(--status-warning))"
          role="link"
          tabindex="0"
          title="级别分布是后端全表累计；中危口径 = P2"
          @click="router.push('/alarms')"
          @keydown.enter="router.push('/alarms')"
        >
          <div class="stat-label">中危累计 P2</div>
          <div class="stat-value"><ReCountup v-if="statsReady" :value="midRiskCount" /><span v-else>—</span></div>
          <div class="stat-trend">{{ statsReady ? `含已处理/误报 · 占累计 ${midRiskShare}` : "暂不可用" }}</div>
        </div>
      </div>
    </ReSkeleton>

    <!-- 维护窗口提示条：后端为唯一判定方，这里只做当前命中窗口的展示 -->
    <div v-if="activeWindowText" class="maintenance-banner" role="status">
      <span class="maintenance-banner-mark">静</span>
      <span class="maintenance-banner-body">
        <span class="maintenance-banner-name">维护窗口生效中</span>
        <span class="maintenance-banner-text">{{ activeWindowText }}</span>
      </span>
    </div>

    <div class="dash-grid">
      <!-- 主机健康：把已经取到、但原来只用来计数的字段真正展示出来 -->
      <section class="wb-card span-7">
        <header class="card-head">
          <div>
            <span class="card-title">主机健康</span>
            <span class="card-sub">{{ hostOnline }}/{{ hosts.length }} 在线 · 平均延迟 {{ avgDelay }}</span>
          </div>
          <ReButton text size="small" icon="ArrowRight" @click="router.push('/assets')">全部资产</ReButton>
        </header>
        <div v-if="hostsError" class="section-error">
          <span>{{ hostsError }}</span>
          <ReButton text size="small" type="primary" @click="fetchAll()">重试</ReButton>
        </div>
        <template v-else>
          <div class="host-tools">
            <div class="host-search">
              <ReInput
                v-model="hostQuery"
                size="small"
                clearable
                placeholder="搜索主机名 / 地址 / 分组"
              />
            </div>
            <ReButton
              v-if="hosts.length"
              text
              size="small"
              :class="{ 'is-on': onlyAbnormal }"
              title="只显示离线或数据已陈旧的主机"
              @click="onlyAbnormal = !onlyAbnormal"
            >
              只看异常 <span class="filter-count">{{ abnormalHostCount }}</span>
            </ReButton>
          </div>
          <ReSkeleton :loading="loading" :rows="2" :count="2" animated>
          <div v-if="!hosts.length" class="empty-state">
            <ReEmpty description="还没有主机资产，先添加一台主机" />
            <ReButton type="primary" size="small" icon="Plus" @click="router.push('/assets')">去添加主机</ReButton>
          </div>
          <div v-else-if="!hostRows.length" class="empty-state">
            <ReEmpty description="没有匹配的主机" />
            <ReButton text size="small" @click="hostQuery = ''; onlyAbnormal = false">清空筛选</ReButton>
          </div>
          <div v-else class="host-list">
            <button
              v-for="h in hostRows"
              :key="h.id"
              type="button"
              class="host-row"
              @click="openHost(h)"
            >
              <span class="host-dot" :class="isHostOnline(h) ? 'is-on' : 'is-off'" />
              <span class="host-avatar">{{ (h.serverHostName || "?").slice(0, 1).toUpperCase() }}</span>
              <span class="host-main">
                <span class="host-name">{{ h.serverHostName || "未命名主机" }}</span>
                <span class="host-meta">{{ h.serverHostAddress || "—" }}:{{ h.serverHostPort || "—" }} · {{ groupLabel(h) }}</span>
                <span v-if="hostStaleText(h)" class="host-stale">{{ hostStaleText(h) }}</span>
              </span>
              <span class="host-delay" :class="{ off: !isHostOnline(h) }">
                {{ isHostOnline(h) ? delayText(h) : hostOfflineText(h) }}
              </span>
              <span class="host-remote" :class="{ on: isHostRemote(h) }">{{ isHostRemote(h) ? "远控开" : "远控关" }}</span>
              <span class="host-metrics">
                <template v-if="metricItems(h).some((m: HostMetric) => m.has)">
                  <span
                    v-for="m in metricItems(h)"
                    :key="m.key"
                    class="metric"
                    :title="`${m.label} ${m.has ? Math.round(m.value) + '%' : '未采集'}`"
                  >
                    <span class="metric-label">{{ m.label }}</span>
                    <span class="metric-track">
                      <span class="metric-fill" :style="{ width: m.has ? `${Math.min(100, Math.max(0, m.value))}%` : '0%' }" />
                    </span>
                    <span class="metric-value">{{ m.has ? `${Math.round(m.value)}%` : "—" }}</span>
                  </span>
                </template>
                <span v-else class="metric-empty" title="该主机尚未上报 CPU / 内存 / 磁盘">指标未采集</span>
              </span>
              <span
                v-if="aiReady"
                class="host-ai-btn"
                role="button"
                title="AI 解读该主机最近指标"
                @click.stop="runAiDiagnosis(h)"
              >
                AI 诊断
              </span>
            </button>
          </div>
        </ReSkeleton>
        </template>
      </section>

      <!-- 告警构成 -->
      <section class="wb-card span-5">
        <header class="card-head">
          <div>
            <span class="card-title">告警构成</span>
            <span class="card-sub">{{ statsReady ? `未处理 ${unhandledCount} · 累计 ${levelTotal} · 今日 ${totalAlarms}` : "统计暂不可用" }}</span>
          </div>
          <ReButton text size="small" icon="ArrowRight" @click="router.push('/alarms')">告警中心</ReButton>
        </header>
        <div v-if="statsError" class="section-error">
          <span>统计接口暂不可用{{ statsReady ? "，以下保留上次成功数据" : "" }}：{{ statsError }}</span>
        </div>
        <div class="donut-wrap">
          <div class="donut" :style="donutStyle">
            <div class="donut-center">
              <div class="donut-value">{{ statsReady ? levelTotal : "—" }}</div>
            </div>
          </div>
          <div class="donut-legend">
            <div v-for="lv in LEVELS" :key="lv" class="legend-item">
              <span class="legend-dot" :style="{ background: LEVEL_COLORS[lv] }" />
              <span class="legend-label">{{ lv }} · {{ LEVEL_LABELS[lv] }}</span>
              <span class="tag" :class="`sev-${lv}`">{{ statsReady ? (levelCounts[lv] ?? 0) : "—" }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 告警趋势：过去 24 小时 -->
      <section class="wb-card span-5">
        <header class="card-head">
          <div>
            <span class="card-title">告警趋势</span>
            <span class="card-sub">{{ statsReady ? `近 24 小时 · ${trendTotal} 条 · 峰值 ${trendPeakText}` : "统计暂不可用" }}</span>
          </div>
        </header>
        <div v-if="statsError && !statsReady" class="section-error">
          <span>趋势统计暂不可用：{{ statsError }}</span>
        </div>
        <div v-else-if="statsError" class="section-error">
          <span>趋势统计更新失败，以下保留上次成功数据：{{ statsError }}</span>
        </div>
        <div v-else class="trend" :class="{ 'is-empty': statsReady && trendTotal === 0 }">
          <div class="trend-bars">
            <span
              v-for="(b, i) in alarmTrendData"
              :key="b.time ?? i"
              class="trend-bar"
              :class="{ 'is-current': i === alarmTrendData.length - 1, 'is-zero': b.count === 0 }"
              :style="{
                height: b.count ? `${Math.max(8, (b.count / trendMax) * 100)}%` : '3px',
              }"
              :title="`${b.time} · ${b.count} 条`"
            />
          </div>
          <div class="trend-axis">
            <span v-for="(l, i) in trendLabels" :key="i">{{ l }}</span>
          </div>
          <div class="trend-foot">
            <span class="trend-foot-note">{{ alarmTrendData.length ? trendLastHint : "" }}</span>
          </div>
          <div v-if="statsReady && trendTotal === 0" class="trend-empty">过去 24 小时无告警</div>
        </div>
      </section>

      <!-- 最近告警 -->
      <section class="wb-card span-7">
        <header class="card-head">
          <div>
            <span class="card-title">最近告警</span>
            <span class="card-sub">按触发时间倒序 · 最多 5 条</span>
          </div>
          <ReButton text size="small" icon="ArrowRight" @click="router.push('/alarms')">全部告警</ReButton>
        </header>
        <div v-if="alarmsError" class="section-error">
          <span>{{ alarmsError }}</span>
          <ReButton text size="small" type="primary" @click="fetchAll()">重试</ReButton>
        </div>
        <div v-else-if="!recentAlarms.length" class="empty-state">
          <ReEmpty description="暂无告警事件，系统运行平稳" />
        </div>
        <div v-else class="alarm-strip" @click="onAlarmStripClick">
          <ReSeamlessScroll :data="recentAlarms" :class-option="alarmStripOption">
            <div v-for="row in recentAlarms" :key="row.id" class="alarm-strip-row">
              <span class="tag" :class="`sev-${alarmLevel(row)}`">{{ alarmLevel(row) }}</span>
              <span class="strip-host" :title="row.msMonitorAlarmEventMonitorName || ''">{{ row.msMonitorAlarmEventMonitorName || "—" }}</span>
              <span class="strip-metric truncate" :title="metricLabel(row.msMonitorAlarmEventMetricName)">{{ metricLabel(row.msMonitorAlarmEventMetricName) }}</span>
              <span class="mono strip-val">{{ fmtNum(row.msMonitorAlarmEventAlarmValue) }}/{{ fmtNum(row.msMonitorAlarmEventThreshold) }}</span>
              <span class="tag" :class="`tone-${alarmStatusLabel(row).tone}`">{{ alarmStatusLabel(row).label }}</span>
              <span class="mono dim strip-mttr">{{ mttrText(row) }}</span>
              <span class="row-actions">
                <template v-if="isUnhandled(row)">
                  <button type="button" class="strip-btn is-primary" data-action="handle" :data-id="String(row.id)">处理</button>
                  <button type="button" class="strip-btn" data-action="false" :data-id="String(row.id)">误报</button>
                </template>
                <span v-else class="dim">—</span>
              </span>
            </div>
          </ReSeamlessScroll>
        </div>
      </section>

      <!-- 快捷操作：按能力可用性收敛 -->
      <section class="wb-card span-12">
        <header class="card-head">
          <div>
            <span class="card-title">快捷操作</span>
            <span class="card-sub">按当前能力可用性收敛</span>
          </div>
        </header>
        <div class="quick-grid">
          <ReButton
            class="quick-tile"
            icon="Connection"
            show-text
            :loading="checkingHosts"
            @click="checkAllHosts"
          >一键连通性检测</ReButton>
          <ReButton class="quick-tile" icon="RefreshRight" show-text :loading="loading" @click="fetchAll()">刷新概览</ReButton>
          <ReButton class="quick-tile" icon="Cpu" show-text @click="router.push('/monitor/server')">监控大屏</ReButton>
          <ReButton class="quick-tile" icon="Bell" show-text @click="router.push('/alarms')">告警中心</ReButton>
          <ReButton class="quick-tile" icon="Monitor" show-text @click="router.push('/assets')">主机资产</ReButton>
          <ReButton class="quick-tile" icon="SetUp" show-text @click="router.push('/services')">服务管理</ReButton>
        </div>
      </section>

      <!-- 服务节点运行态：协议服务端的整体存活面（运行/停止/异常/未知/插件） -->
      <section class="wb-card span-7">
        <header class="card-head">
          <div>
            <span class="card-title">服务节点</span>
            <span class="card-sub">{{ nodesRunning }}/{{ nodesTotal }} 运行中 · {{ nodesPlugins }} 个插件</span>
          </div>
          <ReButton text size="small" icon="ArrowRight" @click="router.push('/services')">服务管理</ReButton>
        </header>
        <!-- 流错误只在没有摘要可显示时占位；已有数字时保留卡片，避免推送抖动清空数据 -->
        <div v-if="nodesLoadError && !nodesTotal" class="section-error">
          <span>{{ nodesLoadError }}</span>
          <ReButton text size="small" type="primary" @click="fetchAll()">重试</ReButton>
        </div>
        <div v-else-if="!nodesTotal" class="empty-state">
          <ReEmpty description="还没有协议服务节点，去服务管理页创建" />
          <ReButton type="primary" size="small" icon="Plus" @click="router.push('/services')">去创建节点</ReButton>
        </div>
        <div v-else class="node-grid">
          <div class="node-cell">
            <span class="node-num">{{ nodesTotal }}</span>
            <span class="node-label">节点总数</span>
          </div>
          <div class="node-cell is-ok">
            <span class="node-num">{{ nodesRunning }}</span>
            <span class="node-label">运行中</span>
          </div>
          <div class="node-cell is-mute">
            <span class="node-num">{{ nodesStopped }}</span>
            <span class="node-label">已停止</span>
          </div>
          <div class="node-cell is-err">
            <span class="node-num">{{ nodesError }}</span>
            <span class="node-label">异常</span>
          </div>
          <div class="node-cell is-warn">
            <span class="node-num">{{ nodesUnknown }}</span>
            <span class="node-label">未知</span>
          </div>
          <div class="node-cell">
            <span class="node-num">{{ nodesPlugins }}</span>
            <span class="node-label">插件</span>
          </div>
        </div>
      </section>

      <!-- 诊断摘要 -->
      <section class="wb-card span-5 diag-card">
        <header class="card-head">
          <div>
            <span class="card-title">运行诊断</span>
            <span class="card-sub">{{ diagSummary }}</span>
          </div>
          <ReButton text size="small" icon="FirstAidKit" @click="openDiagnostics">打开</ReButton>
        </header>
        <div class="diag-mini">
          <template v-if="diagChecks.length">
            <div v-for="c in diagChecks.filter((x: DiagCheck) => !x.ok).slice(0, 3)" :key="c.key" class="diag-item is-fail">
              <span class="diag-dot is-fail" />
              <span class="diag-mini-label">{{ c.label }}</span>
              <span class="diag-mini-detail">{{ c.detail }}</span>
            </div>
            <div v-if="diagChecks.every((c: DiagCheck) => c.ok)" class="diag-hint is-ok">全部检查正常。</div>
          </template>
          <div v-else class="diag-hint">运行一次诊断，确认实时通道、远控、抓包、文件存储是否可用。</div>
        </div>
        <div class="diag-foot">
          <span v-if="diagAt" class="diag-time">上次 {{ diagAt }}</span>
          <ReButton text size="small" type="primary" @click="openDiagnostics">查看全部</ReButton>
        </div>
      </section>
    </div>

    <el-drawer v-model="diagOpen" title="运行诊断" size="440px" class="diag-drawer">
      <p class="drawer-intro">只读检查：实时通道、后端健康、远控模块、抓包能力、文件存储。不会安装依赖或修改数据。</p>
      <div v-if="diagRunning && !diagChecks.length" class="drawer-loading">正在检测…</div>
      <div class="drawer-checks">
        <div v-for="c in diagChecks" :key="c.key" class="diag-check" :class="{ 'is-fail': !c.ok }">
          <span class="diag-dot" :class="c.ok ? 'is-ok' : 'is-fail'" />
          <div class="diag-main">
            <div class="diag-line">
              <span class="diag-label">{{ c.label }}</span>
              <span class="diag-ms">{{ c.ms }} ms</span>
            </div>
            <div class="diag-detail">{{ c.detail }}</div>
            <ReButton
              v-if="!c.ok && c.to"
              text
              size="small"
              type="primary"
              class="diag-go"
              @click="openDiagTarget(c.to)"
            >前往处理</ReButton>
          </div>
        </div>
      </div>
      <div class="drawer-actions">
        <ReButton icon="RefreshRight" :loading="diagRunning" @click="runDiagnostics">重新检测</ReButton>
        <ReButton icon="CopyDocument" type="primary" @click="copyDiagnostics">复制诊断</ReButton>
      </div>
      <p v-if="diagAt" class="drawer-time">上次检测 {{ diagAt }}</p>
    </el-drawer>

    <!-- 告警处理弹窗：行内「处理 / 误报」共用，误报只是预勾选开关 -->
    <ReDialog v-model="handleVisible" title="处理告警事件" width="440px">
      <div v-if="handleTarget" class="dlg-meta">
        <span>
          <span class="dlg-level" :class="`sev-${alarmLevel(handleTarget)}`">{{ alarmLevel(handleTarget) }}</span>
          · <b>{{ handleTarget.msMonitorAlarmEventMonitorName || "—" }}</b>
        </span>
        <span class="dlg-dim">
          {{ metricLabel(handleTarget.msMonitorAlarmEventMetricName) }}
          = {{ fmtNum(handleTarget.msMonitorAlarmEventAlarmValue) }}
          （阈值 {{ fmtNum(handleTarget.msMonitorAlarmEventThreshold) }}）
          · {{ handleTarget.msMonitorAlarmEventTriggerTime || "—" }}
        </span>
      </div>
      <ReInput v-model="handleRemark" type="textarea" :rows="3" placeholder="处理备注（可留空）" />
      <ReSwitch v-model="handleFalseAlarm" active-text="标记为误报" style="margin-top: 10px" />
      <template #footer>
        <ReButton @click="handleVisible = false">取消</ReButton>
        <ReButton
          type="primary"
          icon="Check"
          show-text
          :loading="handleSubmitting"
          @click="submitHandle"
        >确认处理</ReButton>
      </template>
    </ReDialog>

    <!-- AI 智能诊断结果抽屉：结论来自后端 /ai/host/{id}/analyze 真实回包，前端不做加工 -->
    <el-drawer v-model="aiDrawerVisible" title="AI 智能诊断" size="440px" class="diag-drawer">
      <p class="drawer-intro">
        基于该主机最近上报的指标生成解读，仅供参考；结论由 {{ aiResult?.model || "AI 模型" }} 生成。
      </p>
      <div v-if="aiLoading" class="drawer-loading">AI 分析中，请稍候…</div>
      <template v-else-if="aiError">
        <div class="ai-error">{{ aiError }}</div>
        <div class="drawer-actions">
          <ReButton v-if="aiHost" icon="RefreshRight" @click="runAiDiagnosis(aiHost)">重试</ReButton>
        </div>
      </template>
      <template v-else-if="aiResult">
        <div class="ai-host-line">
          <span class="host-dot" :class="isHostOnline(aiHost) ? 'is-on' : 'is-off'" />
          <b>{{ aiHost?.serverHostName || "未命名主机" }}</b>
          <span class="ai-host-meta">{{ aiHost?.serverHostAddress || "—" }}:{{ aiHost?.serverHostPort || "—" }}</span>
        </div>
        <div class="ai-result">{{ aiResult.content }}</div>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.workbench-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 0;
}

.page-head { margin-bottom: 2px; }

/* ── 运行状态带 ─────────────────────────────────────── */
.status-rail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  padding: 8px 12px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  animation: wb-rise 0.32s var(--ease-out) both;
}
.cap-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
  cursor: pointer;
  transition: background 0.16s var(--ease-out);
}
.cap-chip:hover { background: var(--bg-hover); }
.cap-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-tertiary);
  flex-shrink: 0;
}
.cap-chip.is-ok .cap-dot { background: var(--status-success); }
.cap-chip.is-warn .cap-dot { background: var(--status-warning); }
.cap-chip.is-error .cap-dot { background: var(--status-error); }
.cap-chip.is-unknown .cap-dot { background: var(--text-tertiary); }
.cap-label { font-weight: 600; color: var(--text-primary); }
.cap-state { color: var(--text-tertiary); }
.cap-chip.is-error .cap-state { color: var(--status-error); }
.cap-chip.is-warn .cap-state { color: var(--status-warning); }
.cap-chip.is-ok .cap-state { color: var(--status-success); }
.rail-meta {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-tertiary);
  white-space: nowrap;
}
.rail-sep { margin: 0 4px; }

/* ── KPI ───────────────────────────────────────────── */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.stat-card {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 14px 18px;
  position: relative;
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  transition: box-shadow 0.2s var(--ease-out), transform 0.2s var(--ease-out);
  animation: wb-rise 0.3s var(--ease-out) both;
}
.stat-card.is-clickable { cursor: pointer; }
.stat-card.is-clickable:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.stat-card:hover { box-shadow: var(--shadow-md); transform: translateY(-1px); }
.stat-card::before {
  content: "";
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 3px;
  background: var(--accent, var(--brand-500));
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
}
.stat-label {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 500;
  margin-bottom: 6px;
  letter-spacing: 0.02em;
}
.stat-value {
  font-size: 26px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  line-height: 1.1;
  margin-bottom: 5px;
}
.stat-trend { font-size: 11px; color: var(--text-tertiary); font-weight: 500; }
.stat-trend.is-down { color: var(--status-error); }

/* ── 12 栏网格 ──────────────────────────────────────── */
.dash-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 14px;
}
.span-7 { grid-column: span 7; }
.span-5 { grid-column: span 5; }
.span-12 { grid-column: span 12; }

.wb-card {
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 14px 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  animation: wb-rise 0.34s var(--ease-out) both;
}
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.card-head > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.card-title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.card-sub { font-size: 11px; color: var(--text-tertiary); }

/* ── 主机健康 ───────────────────────────────────────── */
.host-list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow-y: auto;
}
.host-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.host-search { width: 200px; max-width: 100%; }
.filter-count { margin-left: 2px; color: var(--status-warning); font-variant-numeric: tabular-nums; }
/* 只看异常开关：选中态用主色描边，与「远控开」这类状态标签区分开 */
.host-tools .el-button.is-on {
  color: var(--brand-500);
  background: var(--brand-weak-bg, color-mix(in srgb, var(--brand-500) 10%, transparent));
}

/* ── 维护窗口提示条 ──────────────────────────────── */
.maintenance-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg-container);
  border: 1px solid color-mix(in srgb, var(--status-warning) 45%, var(--border-subtle));
  border-radius: var(--radius-md, 8px);
  font-size: 12px;
  color: var(--text-secondary);
}
.maintenance-banner-mark {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--status-warning) 16%, transparent);
  color: var(--status-warning);
  font-size: 11px;
  font-weight: 700;
}
.maintenance-banner-body { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; min-width: 0; flex: 1; }
.maintenance-banner-name { font-weight: 600; color: var(--status-warning); }
.maintenance-banner-text { color: var(--text-secondary); }
.host-row {
  display: grid;
  grid-template-columns: 8px 28px minmax(120px, 1.4fr) 58px 62px minmax(180px, 0.9fr);
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 4px;
  border: 0;
  border-bottom: 1px dashed var(--border-subtle);
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s var(--ease-out);
}
.host-row:last-child { border-bottom: 0; }
.host-row:hover { background: var(--bg-hover); }
.host-row:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
.host-dot { width: 7px; height: 7px; border-radius: 50%; }
.host-dot.is-on { background: var(--status-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-success) 18%, transparent); }
.host-dot.is-off { background: var(--text-tertiary); }
.host-avatar {
  width: 28px; height: 28px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--brand-weak-bg, color-mix(in srgb, var(--brand-500) 12%, transparent));
  color: var(--brand-500);
  font-size: 12px;
  font-weight: 700;
}
.host-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.host-name { font-size: 13px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.host-meta { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.host-delay { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text-secondary); text-align: right; }
.host-delay.off { color: var(--status-warning); }
.host-stale { font-size: 10px; color: var(--status-warning); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.host-remote {
  font-size: 10px; font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--text-tertiary);
  background: var(--bg-muted, rgba(0, 0, 0, 0.04));
  justify-self: start;
}
.host-remote.on { color: var(--status-success); background: color-mix(in srgb, var(--status-success) 12%, transparent); }
.host-metrics { display: flex; align-items: center; gap: 10px; min-width: 0; }
.metric { display: grid; grid-template-columns: 24px 1fr 30px; align-items: center; gap: 4px; flex: 1; min-width: 0; }
.metric-label { font-size: 11px; color: var(--text-tertiary); }
.metric-track { height: 6px; background: var(--border-subtle); border-radius: 999px; overflow: hidden; }
.metric-fill { display: block; height: 100%; border-radius: 999px; background: var(--brand-500); transition: width 0.4s var(--ease-out); }
.metric-value { font-size: 11px; color: var(--text-tertiary); text-align: right; font-variant-numeric: tabular-nums; }
.metric-empty { font-size: 11px; color: var(--text-tertiary); }
.host-ai-btn {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 4px 8px;
  border-radius: 999px;
  color: var(--brand-500);
  background: var(--brand-weak-bg, color-mix(in srgb, var(--brand-500) 12%, transparent));
  cursor: pointer;
  transition: background 0.16s var(--ease-out), color 0.16s var(--ease-out);
}
.host-ai-btn:hover {
  color: var(--brand-400, var(--brand-500));
  background: color-mix(in srgb, var(--brand-500) 22%, transparent);
}

/* ── 甜甜圈 ────────────────────────────────────────── */
.donut-wrap { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.donut { width: 104px; height: 104px; border-radius: 50%; position: relative; flex-shrink: 0; }
.donut-center { position: absolute; inset: 13px; background: var(--bg-container); border-radius: 50%; display: flex; align-items: center; justify-content: center; }
.donut-value { font-size: 20px; font-weight: 700; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.donut-legend { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 130px; }
.legend-item { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); }
.legend-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.legend-label { font-weight: 500; flex: 1; }
.tag { font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: var(--radius-sm); }
.sev-P0, .sev-P1 { color: var(--status-error); }
.sev-P2 { color: var(--status-warning); }
.sev-P3, .sev-P4 { color: var(--text-tertiary); }

/* ── 服务节点运行态 ──────────────────────────────── */
.node-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.node-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-muted, rgba(0, 0, 0, 0.02));
}
.node-num {
  font-size: 22px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  line-height: 1.1;
}
.node-cell.is-ok .node-num { color: var(--status-success); }
.node-cell.is-err .node-num { color: var(--status-error); }
.node-cell.is-warn .node-num { color: var(--status-warning); }
.node-cell.is-mute .node-num { color: var(--text-tertiary); }
.node-label { font-size: 11px; color: var(--text-tertiary); }

/* ── 告警处理态标签 ─────────────────────────────── */
.tone-ok { color: var(--status-success); }
.tone-error { color: var(--status-error); }
.tone-warn { color: var(--status-warning); }
.tone-mute { color: var(--text-tertiary); }
.row-actions { display: inline-flex; align-items: center; gap: 2px; }

/* ── 处理弹窗 ───────────────────────────────────── */
.dlg-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.7;
}
.dlg-meta b { color: var(--text-primary); }
.dlg-level { font-weight: 600; }
.dlg-dim { color: var(--text-tertiary); font-variant-numeric: tabular-nums; }

/* ── 告警趋势 ──────────────────────────────────────── */
.trend { position: relative; display: flex; flex-direction: column; gap: 6px; padding-top: 2px; flex: 1; }
.trend-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  flex: 1;
  min-height: 118px;
  border-bottom: 1px solid var(--border-subtle);
  padding-bottom: 2px;
}
.trend-bar {
  flex: 1;
  min-width: 2px;
  background: var(--brand-500);
  opacity: 0.8;
  border-radius: 2px 2px 0 0;
  transition: opacity 0.16s var(--ease-out), height 0.35s var(--ease-out);
}
.trend-bar:hover { opacity: 1; }
.trend-bar.is-zero { background: var(--border-subtle); opacity: 1; }
.trend-bar.is-current { opacity: 1; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-500) 45%, transparent); }
.trend-axis { display: flex; justify-content: space-between; font-size: 10px; color: var(--text-tertiary); }
.trend-foot { min-height: 14px; }
.trend-foot-note { font-size: 10px; color: var(--text-tertiary); }
.trend-empty {
  position: absolute;
  inset: 12px 0 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--text-tertiary);
  pointer-events: none;
}

/* ── 最近告警滚动带 ─────────────────────────────────── */
.alarm-strip { height: 146px; overflow: hidden; }
.alarm-strip-row {
  display: flex;
  gap: 10px;
  align-items: center;
  height: 32px;
  padding: 0 4px;
  font-size: 12px;
  border-radius: var(--radius-md, 8px);
}
.alarm-strip-row:hover { background: color-mix(in srgb, var(--brand-500) 6%, transparent); }
.strip-host { flex: 0 0 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary); }
.strip-metric { flex: 1 1 auto; min-width: 0; }
.strip-val { flex: 0 0 auto; color: var(--text-secondary); }
.strip-mttr { flex: 0 0 64px; text-align: right; }
.strip-btn {
  padding: 2px 8px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
}
.strip-btn.is-primary { color: var(--brand-500); border-color: color-mix(in srgb, var(--brand-500) 35%, transparent); }
.strip-btn:hover { color: var(--brand-500); border-color: var(--brand-500); }
.truncate { max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mono { font-family: monospace; }
.dim { color: var(--text-tertiary); }

/* ── 快捷操作 ──────────────────────────────────────── */
.quick-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.quick-tile { width: 100%; justify-content: flex-start; }

/* ── 诊断摘要 ──────────────────────────────────────── */
.diag-mini { display: flex; flex-direction: column; gap: 6px; min-height: 64px; }
.diag-item { display: flex; align-items: center; gap: 8px; font-size: 12px; min-width: 0; }
.diag-mini-label { font-weight: 600; color: var(--text-secondary); flex-shrink: 0; }
.diag-mini-detail { color: var(--status-error); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.diag-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: var(--text-tertiary); }
.diag-dot.is-ok { background: var(--status-success); }
.diag-dot.is-fail { background: var(--status-error); }
.diag-hint { font-size: 12px; color: var(--text-tertiary); line-height: 1.7; }
.diag-hint.is-ok { color: var(--status-success); }
.diag-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; }
.diag-time { font-size: 11px; color: var(--text-tertiary); }

/* ── 抽屉（teleport 到 body，壳样式用 :global） ─────── */
:global(.diag-drawer .el-drawer__body) { padding: 8px 20px 20px; }
.drawer-intro { margin: 0 0 14px; font-size: 12px; line-height: 1.7; color: var(--text-tertiary); }
.drawer-loading { padding: 24px 0; font-size: 13px; color: var(--text-tertiary); }
.drawer-checks { display: flex; flex-direction: column; gap: 10px; }
.diag-check { display: flex; gap: 10px; padding: 10px 12px; border: 1px solid var(--border-subtle); border-radius: var(--radius-md, 8px); }
.diag-check.is-fail { border-color: color-mix(in srgb, var(--status-error) 35%, var(--border-subtle)); background: color-mix(in srgb, var(--status-error) 4%, transparent); }
.diag-check .diag-dot { margin-top: 3px; }
.diag-main { flex: 1; min-width: 0; }
.diag-line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.diag-label { font-size: 13px; font-weight: 600; color: var(--text-primary); }
.diag-ms { font-size: 11px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.diag-detail { margin-top: 2px; font-size: 12px; line-height: 1.6; color: var(--text-secondary); overflow-wrap: anywhere; }
.diag-check.is-fail .diag-detail { color: var(--status-error); }
.diag-go { align-self: flex-start; margin-top: 2px; padding-left: 0; }
.drawer-actions { display: flex; gap: 8px; margin-top: 18px; }
.drawer-time { margin: 10px 0 0; font-size: 11px; color: var(--text-tertiary); }

/* ── AI 诊断抽屉 ─────────────────────────────────────── */
.ai-host-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--text-primary);
}
.ai-host-meta { font-size: 11px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.ai-result {
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-word;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-muted, color-mix(in srgb, var(--text-tertiary) 8%, transparent));
}
.ai-error {
  font-size: 13px;
  line-height: 1.7;
  color: var(--status-error);
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-error) 10%, transparent);
}

/* ── 通用 ──────────────────────────────────────────── */
.section-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--status-error) 30%, var(--border-subtle));
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--status-error) 4%, transparent);
  font-size: 12px;
  color: var(--status-error);
}
.empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 28px 0; }

@keyframes wb-rise {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}

@media (max-width: 1200px) {
  .span-7, .span-5 { grid-column: span 12; }
  .host-row { grid-template-columns: 8px 28px minmax(120px, 1fr) 58px 62px; }
  .host-metrics { grid-column: 1 / -1; padding-left: 44px; }
}
@media (max-width: 900px) {
  .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .quick-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rail-meta { margin-left: 0; width: 100%; }
}
@media (max-width: 640px) {
  .quick-grid { grid-template-columns: 1fr; }
  .host-row { grid-template-columns: 8px 28px minmax(100px, 1fr) 58px; }
  .host-remote { display: none; }
  .metric-label { display: none; }
  .metric { grid-template-columns: 1fr 30px; }
}
@media (prefers-reduced-motion: reduce) {
  .stat-card, .wb-card, .status-rail { animation: none; transition: none; }
  .trend-bar, .metric-fill { transition: none; }
}
</style>
