<!--
  调度总览：调度中心的落地页，只看「这一台节点在调度链路里的健康度」。

  数据全部来自现网接口：
  - 节点身份与计数取宿主配置的 jobApi 下 /summary 一份概览
  - 台账分页拉全后本地算「即将触发」（启用任务按 nextFireTime 升序取前 N）
  - 所选窗口的趋势走后端聚合，最近一页真实日志喂「最近派发」列表与图上标注
  - 执行器与处理器清单取 /nodes 与 /executors，两个辅助面板取数失败不影响整页

  与平台总览的分工：平台总览回答「采集平台整体怎么样」，本页只回答调度面——谁在派发、下一拍是什么、
  失败集中在哪个时段、哪些启用任务其实没有处理器。因此每个面板都带一个直达对应明细页的入口。
-->
<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useDataSource } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEcharts from "@repo/ui/re-echarts";
import ReIcon from "@repo/ui/re-icon";
import RePanelError from "@repo/ui/re-panel-error";
import type { PanelState } from "@repo/ui/re-panel-error";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import ReTime from "@repo/ui/re-time";
import type { ReTableColumn } from "@repo/ui/re-table";
import FireCountdown from "../components/FireCountdown.vue";
import OvSpark from "../components/OvSpark.vue";
import {
  getJobDurationStats,
  getJobFailureTop,
  getJobLogTrend,
  getLinkMetrics,
  getSummary,
  listExecutors,
  listNodes,
  pageJobLogs,
  pageJobs,
} from "../api/jobApi";
import { costMs, statusTagType, statusText } from "../constants/taskStatus";
import type {
  JobDurationStats,
  JobExecutor,
  JobFailureTopItem,
  JobLinkMetrics,
  JobLog,
  JobLogTrendPoint,
  JobNode,
  JobRuntime,
  JobSummary,
} from "../types/job";
import { errText } from "../composables/useCollectView";
import { cronDesc, isFlowRow, scheduleText } from "../utils/jobFormat";
import { fmtDuration, fmtFireShort, fmtMs } from "../utils/time";
import { resolveHostPath } from "../utils/hostPath";

/** ECharts 配置类型从组件实例的 props 反推：app 未直接依赖 echarts，不引它的类型入口 */
type ChartOption = InstanceType<typeof ReEcharts>["$props"]["option"];

defineOptions({ name: "CollectJobOverview" });

const router = useRouter();

/** 日志观测窗口与趋势分桶粒度 */
const HOUR_MS = 60 * 60 * 1000;
const windowHours = ref(24);
const windowEnd = ref(Date.now());
const observeWindow = computed(() => ({ startTime: windowEnd.value - windowHours.value * HOUR_MS, endTime: windowEnd.value }));
const windowOptions = [1, 6, 24, 72].map(value => ({ label: `${value}h`, value }));
let pageActive = true;

type ObserveWindow = { startTime: number; endTime: number };
type WindowResourceKey = "logs" | "trend" | "failureTop" | "duration";

/** 返回值与请求窗口一起落地；读取失败时旧结果继续使用它自己的时间边界。 */
function windowResource<T>(loader: (range: ObserveWindow) => Promise<T>) {
  return useDataSource(async () => {
    const range = { ...observeWindow.value };
    return { value: await loader(range), range };
  });
}

/** 台账分页拉全的页大小与页数上限（单页上限 500 由后端约定） */
const LEDGER_PAGE_SIZE = 500;
const LEDGER_MAX_PAGES = 20;

/** 最近派发样本的页大小：趋势已改走后端聚合，日志分页只喂列表与图上标注 */
const LOG_PAGE_SIZE = 500;

/** 每个接口独立落地；公共数据源保留上次成功结果并隔离过期响应。 */
const resources = {
  summary: useDataSource<JobSummary>(async () => {
    const value = await getSummary();
    if (!value || typeof value !== "object") throw new Error("调度概览返回的数据格式异常");
    return value;
  }),
  jobs: useDataSource<JobRuntime[]>(loadJobs),
  logs: windowResource(loadLogs),
  trend: windowResource<JobLogTrendPoint[]>(async range => {
    const value = await getJobLogTrend(range);
    if (!Array.isArray(value)) throw new Error("调度趋势返回的数据格式异常");
    return value;
  }),
  failureTop: windowResource<JobFailureTopItem[]>(async range => {
    const value = await getJobFailureTop({ ...range, limit: 8 });
    if (!Array.isArray(value)) throw new Error("失败任务排名返回的数据格式异常");
    return value.filter(item => Number(item.failures) > 0);
  }),
  duration: windowResource<JobDurationStats>(async range => {
    const value = await getJobDurationStats(range);
    if (!value || typeof value !== "object") throw new Error("执行耗时统计返回的数据格式异常");
    return value;
  }),
  nodes: useDataSource<JobNode[]>(async () => {
    const value = await listNodes();
    if (!Array.isArray(value)) throw new Error("执行节点返回的数据格式异常");
    return value;
  }),
  executors: useDataSource<JobExecutor[]>(async () => {
    const value = await listExecutors();
    if (!Array.isArray(value)) throw new Error("处理器清单返回的数据格式异常");
    return value;
  }),
  link: useDataSource<JobLinkMetrics>(async () => {
    const value = await getLinkMetrics();
    if (!value || typeof value !== "object") throw new Error("传输链路指标返回的数据格式异常");
    return value;
  }),
};
type ResourceKey = keyof typeof resources;
const resourceKeys = Object.keys(resources) as ResourceKey[];
const states = computed(() => Object.fromEntries(resourceKeys.map(key => {
  const resource = resources[key];
  return [key, resource.error.value ? "error" : resource.loading.value && resource.data.value === null ? "loading" : "ready"];
})) as Record<ResourceKey, PanelState>);
const errors = computed(() => Object.fromEntries(resourceKeys.map(key => {
  const resource = resources[key];
  return [key, resource.error.value
    ? `${errText(resource.error.value)}；${resource.data.value === null ? "尚未取得数据" : "正在显示上次成功结果"}`
    : ""];
})) as Record<ResourceKey, string>);
const summary = resources.summary.data;
const linkMetrics = resources.link.data;
const jobs = computed(() => resources.jobs.data.value ?? []);
const logs = computed(() => resources.logs.data.value?.value.rows ?? []);
const logTruncated = computed(() => resources.logs.data.value?.value.truncated ?? false);
const trend = computed(() => resources.trend.data.value?.value ?? []);
const failureTop = computed(() => resources.failureTop.data.value?.value ?? []);
const durationStats = computed(() => resources.duration.data.value?.value ?? null);
const nodes = computed(() => resources.nodes.data.value ?? []);
const executors = computed(() => resources.executors.data.value ?? []);
const loading = computed(() => resourceKeys.some(key => resources[key].loading.value));
const hasResourceError = computed(() => resourceKeys.some(key => states.value[key] === "error"));
const updatedAt = ref("");
const autoRefresh = ref(true);
let timer: ReturnType<typeof setInterval> | null = null;

function resourceWindow(key: WindowResourceKey): ObserveWindow {
  return resources[key].data.value?.range ?? observeWindow.value;
}

function sameWindow(left: ObserveWindow, right: ObserveWindow): boolean {
  return left.startTime === right.startTime && left.endTime === right.endTime;
}

function windowLabelFor(key: WindowResourceKey): string {
  const range = resourceWindow(key);
  const hours = Math.round((range.endTime - range.startTime) / HOUR_MS);
  return sameWindow(range, observeWindow.value) ? `近 ${hours} 小时` : `上次 ${hours} 小时窗口`;
}

function windowRangeText(key: WindowResourceKey): string {
  const range = resourceWindow(key);
  return `统计区间：${fmtMs(range.startTime)} — ${fmtMs(range.endTime)}`;
}

const dispatchMatchesTrend = computed(() => resources.logs.data.value !== null
  && resources.trend.data.value !== null
  && sameWindow(resourceWindow("logs"), resourceWindow("trend")));

/** 台账分页拉全，供「即将触发」排序与启停计数 */
async function loadJobs(): Promise<JobRuntime[]> {
  const all: JobRuntime[] = [];
  for (let pageNum = 1; pageNum <= LEDGER_MAX_PAGES; pageNum++) {
    const page = await pageJobs({ pageNum, pageSize: LEDGER_PAGE_SIZE });
    if (!page || !Array.isArray(page.data) || !Number.isFinite(page.total)) {
      throw new Error("调度作业返回的数据格式异常");
    }
    const rows = page.data;
    all.push(...rows);
    const total = Number(page?.total ?? 0);
    if (rows.length < LEDGER_PAGE_SIZE || pageNum * LEDGER_PAGE_SIZE >= total) {
      break;
    }
  }
  return all;
}

/**
 * 最近派发样本（单页，最新在前）：喂「最近派发」列表与趋势图上的任务标注。
 *
 * 趋势数据改由后端按小时聚合（loadTrend），不再把窗口内日志整表拉回浏览器；
 * 这里的样本只保证「最近派发」列表与标注有真实数据，样本外不参与统计。
 */
async function loadLogs(range: ObserveWindow): Promise<{ rows: JobLog[]; truncated: boolean }> {
  const page = await pageJobLogs({ pageNum: 1, pageSize: LOG_PAGE_SIZE, ...range });
  if (!page || !Array.isArray(page.data) || !Number.isFinite(page.total)) {
    throw new Error("最近派发返回的数据格式异常");
  }
  return { rows: page.data, truncated: page.total > page.data.length };
}

async function retryResource(key: ResourceKey): Promise<void> {
  if (!resources[key].loading.value) await resources[key].reload();
}

async function reload(): Promise<void> {
  if (loading.value) return;
  windowEnd.value = Date.now();
  await Promise.all(resourceKeys.map(retryResource));
}

function selectWindow(value: string | number | boolean): void {
  const hours = Number(value);
  if (loading.value || ![1, 6, 24, 72].includes(hours) || hours === windowHours.value) return;
  windowHours.value = hours;
  void reload();
}

function openWindowLogs(source: WindowResourceKey, executeCode?: string, jobKey?: string): void {
  const range = resourceWindow(source);
  void router.push({ path: resolveHostPath(router, "/collect/job-log"), query: {
    ...(jobKey ? { jobKey } : {}), ...(executeCode ? { executeCode } : {}),
    startTime: String(range.startTime), endTime: String(range.endTime),
  } });
}

function openFailureLogs(jobKey?: string, source: WindowResourceKey = "trend"): void {
  openWindowLogs(source, "FAILURE", jobKey);
}

watch(() => resourceKeys.map(key => resources[key].data.value), () => {
  updatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour12: false });
});

/** keep-alive 命中后挂载只跑一次，重进页面靠激活钩子重取 */
let firstActivation = true;
onActivated(() => {
  pageActive = true;
  resumeAutoRefresh();
  if (firstActivation) {
    firstActivation = false;
    return;
  }
  void reload();
  resumeAutoRefresh();
});
onDeactivated(() => { pageActive = false; pauseAutoRefresh(); });

/* ============ 图表配色：canvas 不认 CSS 变量，读真实色值 ============ */

/** 暗色类名变化时重算图表配色 */
const themeTick = ref(0);
let themeObserver: MutationObserver | null = null;

onMounted(() => {
  if (typeof MutationObserver === "undefined") {
    return;
  }
  themeObserver = new MutationObserver(() => {
    themeTick.value += 1;
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});

onUnmounted(() => {
  themeObserver?.disconnect();
  themeObserver = null;
});

/** 读 koi 令牌的真实值（canvas 用）；按「koi 令牌 → --el-* 映射」链兜底，不在 JS 里写死色值 */
function koiColor(...names: string[]): string {
  const style = getComputedStyle(document.documentElement);
  for (const name of names) {
    const value = style.getPropertyValue(name).trim();
    if (value) return value;
  }
  return "";
}

const chartPalette = computed(() => {
  void themeTick.value; // 建立依赖：暗色类名变化时整体重算
  return {
    brand: koiColor("--brand-500", "--el-color-primary"),
    error: koiColor("--status-error", "--el-color-danger"),
    axis: koiColor("--text-secondary", "--el-text-color-regular"),
    axisLine: koiColor("--border-default", "--el-border-color"),
    split: koiColor("--border-subtle", "--el-border-color-lighter"),
    tipBg: koiColor("--bg-elevated", "--el-bg-color-overlay"),
    tipText: koiColor("--text-primary", "--el-text-color-primary"),
  };
});

/* ============ KPI ============ */

interface KpiPart {
  label: string;
  value: number;
  color: string;
}

interface Kpi {
  key: string;
  resource?: "summary" | "trend";
  title: string;
  value: string;
  desc: string;
  icon: string;
  tone: "brand" | "success" | "warning" | "error";
  path: string;
  visual:
    | { kind: "ratio"; parts: KpiPart[]; gradient: string }
    | { kind: "spark"; values: number[]; color: string };
}

const kpis = computed<Kpi[]>(() => {
  const s = summary.value;
  const h = hourly.value;
  const num = (value: number | undefined) => (value ?? 0).toLocaleString("zh-CN");
  const running = s?.runningJobs ?? 0;
  const stopped = s?.stoppedJobs ?? 0;
  const local = s?.localJobs ?? 0;
  const remote = s?.remoteJobs ?? 0;
  const unreg = s?.unregisteredJobs ?? 0;
  const handlers = s?.registeredHandlers ?? 0;
  const covered = Math.max(running - unreg, 0);
  const ratio = (parts: KpiPart[]) => ({
    kind: "ratio" as const,
    parts,
    gradient: ratioGradient(parts),
  });
  const cards: Kpi[] = [
    {
      key: "total",
      title: "台账任务",
      value: num(s?.totalJobs),
      desc: `启用 ${running} · 停用 ${stopped}`,
      icon: "AlarmClock",
      tone: "brand",
      path: "/collect/job",
      visual: ratio([
        { label: "启用", value: running, color: "var(--brand-500)" },
        { label: "停用", value: stopped, color: "var(--border-default)" },
      ]),
    },
    {
      key: "dispatch",
      title: "本地 / 远程",
      value: `${local} / ${remote}`,
      desc: s?.remoteDispatchOwnedByMe
        ? "远程行由本节点下发"
        : `本机不领取 ${s?.unclaimedRemoteJobs ?? 0} 个`,
      icon: "Connection",
      tone: "brand",
      path: "/collect/job",
      visual: ratio([
        { label: "本地", value: local, color: "var(--brand-500)" },
        { label: "远程", value: remote, color: "var(--metric-net)" },
      ]),
    },
    {
      key: "fail",
      title: `${windowLabelFor("trend")}失败`,
      value: num(h.totalFailure),
      desc: h.totalFailure > 0 ? "看「最近派发」定位" : "暂无失败派发",
      icon: "WarningFilled",
      tone: h.totalFailure > 0 ? "error" : "success",
      path: "/collect/job-log",
      visual: { kind: "spark", values: h.failure, color: "var(--status-error)" },
    },
    {
      key: "unregistered",
      title: "未注册处理器",
      value: num(unreg),
      desc: unreg > 0
        ? "这些任务每一拍都会被跳过"
        : `启用任务都有同名处理器（${handlers} 个）`,
      icon: "Cpu",
      tone: unreg > 0 ? "warning" : "success",
      path: "/collect/job",
      visual: ratio([
        { label: "已覆盖", value: covered, color: "var(--status-success)" },
        { label: "未注册", value: unreg, color: "var(--status-warning)" },
      ]),
    },
  ];
  return cards.map(card => {
    const key = card.key === "fail" ? "trend" : "summary";
    const resource = resources[key];
    if (resource.data.value !== null) return { ...card, resource: key,
      desc: resource.error.value ? "本次读取失败，显示上次成功统计" : card.desc };
    return { ...card, resource: key, value: "—", tone: "brand",
      desc: resource.error.value ? "数据获取失败，可在下方重试" : "正在加载…" };
  });
});

/* ============ 状态卡 ============ */

/**
 * 概览事实：拆成「标签 + 值」的小卡片，而不是挤在一条横杠里。
 *
 * <p>原先是一条绿底横条、四段文字用竖线分隔（"本节点 Leader | 扫描节奏 1000ms |
 * 已注册处理器 3 个 | 在线执行器 0 个"），与上方 KPI 卡、下方面板卡片不是一个
 * 视觉语汇，看着像后来贴上去的一条。拆成小卡片后与全页统一，且每项的值可以
 * 单独对齐、单独强调（正常 / 0 个这类值一眼能扫到）。</p>
 */
const facts = computed<{ label: string; value: string }[]>(() => {
  const s = summary.value;
  if (!s) {
    return [];
  }
  return [
    { label: "节点角色", value: `${s.role ?? "—"}${s.leader ? " · Leader" : " · Follower"}` },
    { label: "扫描节奏", value: `${s.scanIntervalMs}ms` },
    { label: "已注册处理器", value: `${s.registeredHandlers} 个` },
    { label: "在线执行器", value: `${s.onlineExecutors.length} 个` },
    { label: "24h 失败 / 跳过", value: `${(s.recentFailures ?? 0).toLocaleString("zh-CN")} / ${(s.recentSkipped ?? 0).toLocaleString("zh-CN")}` },
  ];
});

/**
 * 异常提醒：只在真有问题时出现，正常时整条不渲染。
 *
 * <p>原先把提醒和事实混在同一个数组里（提醒排在第一段），于是正常时也得占着
 * 一整条横杠。拆出来后正常态只剩四张事实卡，异常时才多出一行警示。</p>
 */
const stripAlert = computed<string>(() => {
  const s = summary.value;
  if (!s) {
    return "";
  }
  if (!s.leader) {
    return `${s.role ?? "—"} 角色 · 本节点不是 Leader，到点任务不会被派发`;
  }
  if (s.unregisteredJobs > 0) {
    return `${s.unregisteredJobs} 个启用任务没有同名处理器，每一拍都会被跳过`;
  }
  if (s.unclaimedRemoteJobs > 0) {
    return `${s.unclaimedRemoteJobs} 个启用的远程任务本节点不领取，只由调度中心节点下发`;
  }
  return "";
});

/**
 * 传输链路健康的展示行：把链路计数翻译成带单位与上下文的文案。
 *
 * <p>执行器侧三项计数只有在本进程真的装配了执行器时才有意义（纯调度中心角色下
 * executorOnline=false），这时不展示，避免读出一排无意义的 0。</p>
 */
const linkRows = computed<{ label: string; value: string }[]>(() => {
  const m = linkMetrics.value;
  if (!m) {
    return [];
  }
  const num = (v: number | undefined) => (v ?? 0).toLocaleString("zh-CN");
  const rows = [
    { label: "补偿重放帧数", value: num(m.replayedCommands) },
    { label: "命令缓冲水位", value: `${num(m.commandBufferWatermark)} / ${num(m.commandBufferCapacity)} 条` },
    { label: "丢单补记条数", value: num(m.missedDispatchRecords) },
    { label: "执行器去重命中", value: num(m.executorDedupHits) },
    { label: "执行器连接成功", value: num(m.executorConnects) },
    { label: "日志队列丢弃", value: num(m.logQueueDrops) },
  ];
  if (m.executorOnline) {
    rows.push(
      { label: "已处理 / 丢弃", value: `${num(m.executorProcessed)} / ${num(m.executorDropped)}` },
      { label: "并发跳过", value: num(m.executorConcurrentSkipped) },
    );
  }
  return rows;
});

/* ============ 即将触发 ============ */

const upcoming = computed(() => jobs.value
  .filter(job => job.enabled && job.nextFireTime)
  .sort((a, b) => Number(a.nextFireTime) - Number(b.nextFireTime))
  .slice(0, 10));

const stoppedHint = computed(() => {
  const stopped = summary.value?.stoppedJobs ?? 0;
  return stopped > 0 ? `另有 ${stopped} 个任务已停用，不参与调度` : "";
});

/* ============ 最近派发 ============ */

const recentDispatches = computed(() => logs.value.slice(0, 10));

/* ============ 日志分桶与趋势 ============ */

/** jobKey → 台账名，供派发列表与图上标注显示任务名 */
const jobNames = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {};
  for (const job of jobs.value) {
    if (job.jobKey) {
      map[job.jobKey] = job.jobName || job.jobKey;
    }
  }
  return map;
});

/**
 * 按已成功读取的滚动窗口铺出整点桶，保留两端的不足一小时区间。
 *
 * 分桶数据来自后端聚合（trend，桶起点 = 整点毫秒），这里只负责：
 * 1. 从起点所在整点到终点所在整点（闭区间），只对已取得的聚合结果补零；
 * 2. 保持「派发 = SUCCESS + FAILURE」的旧口径 —— SKIPPED 等其它状态不计入派发，
 *    否则「未注册处理器」的跳过行会把派发数撑大。
 */
const hourly = computed(() => {
  const range = resourceWindow("trend");
  const base = Math.floor(range.startTime / HOUR_MS) * HOUR_MS;
  const bucketCount = Math.floor(range.endTime / HOUR_MS) - Math.floor(range.startTime / HOUR_MS) + 1;
  const labels: string[] = [];
  const dispatch: number[] = [];
  const failure: number[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const hour = new Date(base + i * HOUR_MS);
    labels.push(`${bucketCount > 25 ? `${hour.getMonth() + 1}/${hour.getDate()} ` : ""}${String(hour.getHours()).padStart(2, "0")}:00`);
    dispatch.push(0);
    failure.push(0);
  }
  for (const point of trend.value) {
    const index = Math.floor((Number(point.time) - base) / HOUR_MS);
    if (index < 0 || index >= dispatch.length) {
      continue;
    }
    dispatch[index] += Number(point.success ?? 0) + Number(point.failure ?? 0);
    failure[index] += Number(point.failure ?? 0);
  }
  let cumDispatch = 0;
  let cumFailure = 0;
  const cumD: number[] = [];
  const cumF: number[] = [];
  for (let i = 0; i < bucketCount; i++) {
    cumDispatch += dispatch[i];
    cumFailure += failure[i];
    cumD.push(cumDispatch);
    cumF.push(cumFailure);
  }
  return { labels, dispatch, failure, cumDispatch: cumD, cumFailure: cumF, totalDispatch: cumDispatch, totalFailure: cumFailure };
});

/** 触发时刻落在哪个桶；窗口外返回 -1 */
function hourIndexAt(time: number): number {
  const range = resourceWindow("trend");
  if (time < range.startTime || time > range.endTime) return -1;
  return Math.floor(time / HOUR_MS) - Math.floor(range.startTime / HOUR_MS);
}

/**
 * 图上标注：最近派发样本里出现次数最多的前 2 个任务，标它们最后一次触发的时刻。
 *
 * 标注点全部来自真实日志（触发时刻 + jobKey），没有可标的就不画，不编造示例。
 * 样本口径：logs 现在只拉最近一页（趋势已走后端聚合），标注反映的是这一页样本。
 */
const notableFires = computed(() => {
  if (!dispatchMatchesTrend.value) return [];
  const counts = new Map<string, { count: number; last: number }>();
  for (const log of logs.value) {
    const key = log.jobKey ?? "";
    const time = Number(log.triggerTime ?? 0);
    if (!key || !time) {
      continue;
    }
    const entry = counts.get(key) ?? { count: 0, last: 0 };
    entry.count += 1;
    entry.last = Math.max(entry.last, time);
    counts.set(key, entry);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 2)
    .map(([key, entry]) => ({ key, name: jobNames.value[key] || key, at: entry.last, count: entry.count }));
});

const trendOption = computed<ChartOption>(() => {
  const p = chartPalette.value;
  const h = hourly.value;
  const marks = notableFires.value
    .map(fire => ({ fire, index: hourIndexAt(fire.at) }))
    .filter(item => item.index >= 0)
    .map(item => ({
      name: item.fire.name,
      coord: [h.labels[item.index], h.cumDispatch[item.index]] as [string, number],
    }));
  return {
    grid: { left: 38, right: 14, top: 22, bottom: 24 },
    tooltip: {
      trigger: "axis",
      backgroundColor: p.tipBg,
      borderColor: p.axisLine,
      borderWidth: 1,
      padding: [6, 10],
      textStyle: { color: p.tipText, fontSize: 12 },
      axisPointer: { type: "line", lineStyle: { color: p.axisLine, type: "dashed" } },
      valueFormatter: (value) => `${value} 次`,
    },
    xAxis: {
      type: "category",
      data: h.labels,
      boundaryGap: false,
      axisLabel: { color: p.axis, fontSize: 10, interval: 2, hideOverlap: true },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: p.axisLine } },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { color: p.axis, fontSize: 10 },
      splitLine: { lineStyle: { color: p.split, type: "dashed" } },
    },
    series: [
      {
        name: "累计派发",
        type: "line",
        smooth: true,
        symbol: "circle",
        symbolSize: 5,
        showSymbol: false,
        data: h.cumDispatch,
        lineStyle: { width: 2, color: p.brand },
        itemStyle: { color: p.brand },
        areaStyle: { color: p.brand, opacity: 0.14 },
        markPoint: marks.length
          ? {
              symbol: "circle",
              symbolSize: 7,
              itemStyle: { color: p.brand, borderColor: p.tipBg, borderWidth: 2 },
              label: {
                show: true,
                formatter: "{b}",
                position: "top",
                distance: 8,
                color: p.axis,
                fontSize: 10,
              },
              data: marks,
            }
          : undefined,
        z: 2,
      },
      {
        name: "累计失败",
        type: "line",
        smooth: false,
        symbol: "none",
        data: h.cumFailure,
        lineStyle: { width: 1.5, type: "dashed", color: p.error },
        itemStyle: { color: p.error },
        z: 3,
      },
    ],
  };
});

/* ============ 观测增强：失败 TopN 与耗时统计 ============ */

/**
 * 耗时毫秒 → 人话文案：不足 1 秒保留毫秒精度（P95 落在亚秒级时「0秒」没有信息量），
 * 其余复用倒计时的分档格式（小时/分钟档），与页面其它耗时展示同一套语汇。
 */
function fmtCost(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) {
    return "—";
  }
  const ms = Math.round(Number(value));
  return ms < 1000 ? `${ms} ms` : fmtDuration(ms);
}

/* ============ 运行时参数 ============ */

const runtimeRows = computed<{ label: string; value: string }[]>(() => {
  const s = summary.value;
  if (!s) {
    return [];
  }
  return [
    { label: "角色", value: `${s.role ?? "—"}${s.leader ? " · Leader" : " · Follower"}` },
    { label: "节点", value: s.nodeId ?? "—" },
    { label: "分组", value: s.group || "—" },
    { label: "扫描节奏", value: `每 ${s.scanIntervalMs}ms · 预读 ${s.preReadMs}ms` },
    { label: "分发", value: `本地 ${s.localJobs} · 远程 ${s.remoteJobs}` },
  ];
});

/* ============ 表格列 ============ */

const upcomingColumns: ReTableColumn[] = [
  { prop: "jobName", label: "任务", minWidth: 150, slot: "name", showOverflowTooltip: true },
  { prop: "scheduleTime", label: "调度", minWidth: 150, slot: "schedule" },
  { prop: "nextFireTime", label: "下次触发", width: 132, slot: "next" },
  { prop: "countdown", label: "倒计时", width: 108, slot: "countdown" },
];

const dispatchColumns: ReTableColumn[] = [
  { prop: "triggerTime", label: "触发时刻", width: 148, slot: "time" },
  { prop: "jobKey", label: "任务", minWidth: 130, slot: "job", showOverflowTooltip: true },
  { prop: "nodeId", label: "执行器", minWidth: 120, slot: "executor", showOverflowTooltip: true },
  { prop: "costMs", label: "耗时", width: 92, slot: "cost" },
  { prop: "executeCode", label: "状态", width: 82, slot: "status" },
];

/** 调度列文案：cron 表达式 + 人话描述（解析不出时只显示表达式） */
function scheduleCellText(row: JobRuntime): string {
  if (row.scheduleType === "NONE" || !row.scheduleTime) {
    return "不自动调度";
  }
  if (row.scheduleType === "CRON") {
    const desc = cronDesc(row.scheduleTime);
    return desc ? `${row.scheduleTime} · ${desc}` : row.scheduleTime;
  }
  return `${row.scheduleType} · ${row.scheduleTime}ms`;
}

/**
 * 构成条的 CSS 渐变（硬边分段，用单个元素承载，避免为每段单独建节点）。
 *
 * 总量为 0 时整条留给最后一段，避免出现空条。
 */
function ratioGradient(parts: KpiPart[]): string {
  const total = parts.reduce((sum, item) => sum + Math.max(item.value, 0), 0);
  const stops: string[] = [];
  let from = 0;
  for (const part of parts) {
    const pct =
      total <= 0
        ? part === parts[parts.length - 1]
          ? 100
          : 0
        : (Math.max(part.value, 0) / total) * 100;
    const to = from + pct;
    stops.push(`${part.color} ${from}%`, `${part.color} ${to}%`);
    from = to;
  }
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

function jobNameOf(row: JobLog): string {
  const key = row.jobKey ?? "";
  return jobNames.value[key] || key || "—";
}

function executorOf(row: JobLog): string {
  return row.nodeId || row.address || "—";
}

/** 暂停当前页面的定时器，保留用户选择的自动刷新偏好。 */
function pauseAutoRefresh(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** 页面激活时恢复定时器；慢请求未结束时跳过本拍，避免周期刷新重叠。 */
function resumeAutoRefresh(): void {
  pauseAutoRefresh();
  if (autoRefresh.value && pageActive && !document.hidden) {
    timer = setInterval(() => {
      if (!loading.value) {
        void reload();
      }
    }, 30000);
  }
}

/** 同步受控开关与用户偏好，再按当前偏好起停定时器。 */
function toggleAuto(value: string | number | boolean): void {
  autoRefresh.value = value === true;
  resumeAutoRefresh();
}

onMounted(() => { document.addEventListener("visibilitychange", resumeAutoRefresh); resumeAutoRefresh(); });
onUnmounted(() => { pageActive = false; document.removeEventListener("visibilitychange", resumeAutoRefresh); pauseAutoRefresh(); });

/**
 * 跳到指定页面。
 *
 * @param path 目标路由
 */
function go(path: string): void {
  void router.push(resolveHostPath(router, path));
}
</script>

<template>
  <div class="collect-page sched-center ov-page">
    <div class="ov-body">
    <!-- 页头：标题 / 数据时间 / 自动刷新开关（.ov-head 系列样式此前已定义但模板一直没渲染） -->
    <header class="ov-head">
      <div>
        <div class="ov-head__row">
          <h1 class="ov-head__title">调度总览</h1>
          <span v-if="stripAlert || hasResourceError" class="ov-badge is-warn">有异常</span>
        </div>
        <p class="ov-head__sub">
          <template v-if="updatedAt">数据更新于 {{ updatedAt }}</template>
          <template v-else>尚未取得数据</template>
        </p>
      </div>
      <div class="ov-head__actions">
        <ReSegmented :model-value="windowHours" :options="windowOptions" :disabled="loading" aria-label="日志观测时间窗" @update:model-value="selectWindow" />
        <ReButton text icon="Refresh" :loading="loading" @click="reload">刷新</ReButton>
        <span class="ov-head__sub">自动刷新（30s）</span>
        <ReSegmented :model-value="autoRefresh" :options="[{ label: '开启', value: true }, { label: '关闭', value: false }]" aria-label="概览自动刷新" @update:model-value="toggleAuto"/>
      </div>
    </header>

    <RePanelError v-if="states.summary === 'error'" state="error" title="调度概览获取失败"
      :message="errors.summary" :retry-loading="resources.summary.loading.value" compact @retry="retryResource('summary')" />

    <!-- 异常提醒条：只在真有问题时出现，正常时整行不渲染 -->
    <p v-if="!resources.summary.error.value && stripAlert" class="ov-alert">{{ stripAlert }}</p>

    <!-- KPI -->
    <div class="ov-kpis">
      <button
        v-for="kpi in kpis"
        :key="kpi.key"
        type="button"
        class="ov-kpi"
        :title="`查看${kpi.title}`"
        @click="kpi.key === 'fail' ? openFailureLogs() : go(kpi.path)"
      >
        <span class="ov-kpi__top">
          <span class="ov-kpi__icon" :class="`is-${kpi.tone}`">
            <ReIcon :name="kpi.icon" :size="15"/>
          </span>
          <ReSkeleton v-if="kpi.resource && states[kpi.resource] === 'loading'" :rows="1" :animated="false" loading />
          <span v-else class="ov-kpi__value">{{ kpi.value }}</span>
        </span>
        <span class="ov-kpi__title">{{ kpi.title }}</span>
        <span class="ov-kpi__desc">{{ kpi.desc }}</span>
        <span v-if="kpi.resource && resources[kpi.resource].data.value !== null" class="ov-kpi__visual">
          <OvSpark
            v-if="kpi.visual.kind === 'spark'"
            :values="kpi.visual.values"
            :style="{ color: kpi.visual.color }"
          />
          <span v-else class="ov-ratio" :style="{ background: kpi.visual.gradient }" />
        </span>
      </button>
    </div>

    <!-- 状态卡：事实项用小卡片，异常时另起一行警示 -->
    <div v-if="facts.length" class="ov-facts">
      <div v-for="fact in facts" :key="fact.label" class="ov-fact">
        <span class="ov-fact__label">{{ fact.label }}</span>
        <span class="ov-fact__value">{{ fact.value }}</span>
      </div>
    </div>

    <!-- 主区：趋势 + 右栏 -->
    <div class="ov-main">
      <section class="ov-panel">
        <header class="ov-panel__head">
          <ReIcon name="TrendCharts" :size="14" class="ov-panel__icon"/>
          <h2 class="ov-panel__title" :title="windowRangeText('trend')">{{ windowLabelFor('trend') }}调度趋势</h2>
          <span class="ov-panel__spacer"/>
          <span v-if="resources.trend.data.value !== null" class="ov-legend">
            <span class="ov-legend__item">
              <i class="ov-legend__dot is-brand"/>累计派发 <b>{{ hourly.totalDispatch }}</b>
            </span>
            <span class="ov-legend__item">
              <i class="ov-legend__dot is-error"/>累计失败 <b>{{ hourly.totalFailure }}</b>
            </span>
          </span>
          <ReButton text class="ov-link" @click="openWindowLogs('trend')">
            作业日志 <ReIcon name="Right" :size="12"/>
          </ReButton>
        </header>
        <RePanelError :state="states.trend" title="调度趋势获取失败" :message="errors.trend"
          :retry-loading="resources.trend.loading.value" :animated="false" compact @retry="retryResource('trend')" />
        <div v-if="resources.trend.data.value !== null" class="ov-chart">
          <!-- 高度交给容器（见 .ov-chart）：写死 240px 会让这一块比同排面板矮一截 -->
          <ReEcharts :option="trendOption" height="100%"/>
        </div>
        <p v-if="resources.trend.data.value !== null" class="ov-panel__note">{{ windowRangeText('trend') }}</p>
        <p v-if="logTruncated" class="ov-panel__note">
          {{ windowLabelFor('logs') }}日志超过 {{ LOG_PAGE_SIZE }} 条，「最近派发」列表只展示最新一批；趋势计数为后端全量聚合，不受影响。
        </p>
      </section>

      <div class="ov-rail">
        <!-- 运行时参数 -->
        <section class="ov-panel">
          <header class="ov-panel__head">
            <ReIcon name="Setting" :size="14" class="ov-panel__icon"/>
            <h2 class="ov-panel__title">运行时参数</h2>
          </header>
          <div class="ov-panel__body">
            <RePanelError :state="states.summary" title="运行时参数获取失败" :message="errors.summary"
              :retry-loading="resources.summary.loading.value" :animated="false" compact @retry="retryResource('summary')" />
            <dl v-if="runtimeRows.length" class="ov-kv">
              <template v-for="item in runtimeRows" :key="item.label">
                <dt>{{ item.label }}</dt>
                <dd>{{ item.value }}</dd>
              </template>
            </dl>
          </div>
        </section>

        <!-- 传输链路健康：命令从调度中心到执行器这一段的自愈与损耗计数 -->
        <section class="ov-panel">
          <header class="ov-panel__head">
            <ReIcon name="Link" :size="14" class="ov-panel__icon"/>
            <h2 class="ov-panel__title">传输链路健康</h2>
          </header>
          <div class="ov-panel__body">
            <RePanelError :state="states.link" title="传输链路指标获取失败" :message="errors.link"
              :retry-loading="resources.link.loading.value" :animated="false" compact @retry="retryResource('link')" />
            <dl v-if="linkRows.length" class="ov-kv">
              <template v-for="item in linkRows" :key="item.label">
                <dt>{{ item.label }}</dt>
                <dd>{{ item.value }}</dd>
              </template>
            </dl>
          </div>
        </section>

        <!-- 执行器 -->
        <section class="ov-panel">
          <header class="ov-panel__head">
            <ReIcon name="Connection" :size="14" class="ov-panel__icon"/>
            <h2 class="ov-panel__title">执行器</h2>
          </header>
          <div class="ov-panel__body">
            <RePanelError :state="states.nodes" title="执行器清单获取失败" :message="errors.nodes"
              :retry-loading="resources.nodes.loading.value" :animated="false" compact @retry="retryResource('nodes')" />
            <ul v-if="nodes.length" class="ov-exec">
              <li v-for="node in nodes" :key="node.clientId" class="ov-exec__row">
                <i class="ov-exec__dot" :class="node.online ? 'is-online' : 'is-offline'"/>
                <span class="ov-exec__name" :title="node.nodeId || node.clientId">
                  {{ node.nodeId || node.clientId }}
                </span>
                <span class="ov-exec__meta">{{ node.role ?? "EXECUTOR" }} · {{ node.handlerCount }} 个处理器</span>
              </li>
            </ul>
            <p v-else-if="resources.nodes.data.value !== null" class="collect-hint collect-hint--muted">
              暂无在线远程执行器。执行器以 EXECUTOR 角色启动并连上本调度中心后出现在这里。
            </p>
            <button type="button" class="ov-dashed" @click="go('/collect/remote-node')">
              <ReIcon name="Plus" :size="13"/>接入远程执行器
            </button>
          </div>
        </section>

        <!-- 已注册处理器 -->
        <section class="ov-panel">
          <header class="ov-panel__head">
            <ReIcon name="Cpu" :size="14" class="ov-panel__icon"/>
            <h2 class="ov-panel__title">已注册处理器<span v-if="resources.executors.data.value !== null"> · {{ executors.length }}</span></h2>
          </header>
          <div class="ov-panel__body">
            <RePanelError :state="states.executors" title="处理器清单获取失败" :message="errors.executors"
              :retry-loading="resources.executors.loading.value" :animated="false" compact @retry="retryResource('executors')" />
            <div v-if="executors.length" class="ov-chips">
              <span
                v-for="executor in executors.slice(0, 14)"
                :key="executor.name"
                class="ov-chip"
                :class="{ 'is-remote': executor.source === 'REMOTE' }"
                :title="executor.desc || executor.handlerClass || executor.name"
              >
                {{ executor.name }}
              </span>
              <span v-if="executors.length > 14" class="ov-chip ov-chip--more">
                等 {{ executors.length }} 个
              </span>
            </div>
            <p v-else-if="resources.executors.data.value !== null" class="collect-hint collect-hint--muted">本节点没有已注册处理器。</p>
          </div>
        </section>
      </div>
    </div>

    <!-- 观测增强：失败 TopN + 耗时统计（数据来自后端聚合端点，与趋势图同一窗口） -->
    <div class="ov-mid">
      <section class="ov-panel">
        <header class="ov-panel__head">
          <ReIcon name="WarningFilled" :size="14" class="ov-panel__icon"/>
          <h2 class="ov-panel__title">失败任务 Top N</h2>
          <span class="ov-panel__spacer"/>
          <span class="collect-hint collect-hint--muted" :title="windowRangeText('failureTop')">{{ windowLabelFor('failureTop') }} · 按失败次数排序</span>
          <ReButton text class="ov-link" @click="openFailureLogs(undefined, 'failureTop')">
            作业日志 <ReIcon name="Right" :size="12"/>
          </ReButton>
        </header>
        <div class="ov-panel__body">
          <RePanelError :state="states.failureTop" title="失败任务排名获取失败" :message="errors.failureTop"
            :retry-loading="resources.failureTop.loading.value" :animated="false" compact @retry="retryResource('failureTop')" />
          <ol v-if="failureTop.length" class="ov-top">
            <li v-for="(item, index) in failureTop" :key="item.jobKey" class="ov-top__row">
              <span class="ov-top__rank" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
              <ReButton text class="ov-top__name" :title="item.jobKey" :aria-label="`查看${jobNames[item.jobKey] || item.jobKey}失败日志`" @click="openFailureLogs(item.jobKey, 'failureTop')">
                {{ jobNames[item.jobKey] || item.jobKey }}
              </ReButton>
              <span class="ov-top__time">{{ item.lastFailureTime ? fmtMs(item.lastFailureTime) : "—" }}</span>
              <span class="ov-top__count">{{ item.failures }} 次</span>
            </li>
          </ol>
          <p v-else-if="resources.failureTop.data.value !== null" class="collect-hint collect-hint--muted">{{ windowLabelFor('failureTop') }}没有失败派发。</p>
          <p v-if="resources.failureTop.data.value !== null" class="ov-panel__note">{{ windowRangeText('failureTop') }}</p>
        </div>
      </section>

      <section class="ov-panel">
        <header class="ov-panel__head">
          <ReIcon name="Timer" :size="14" class="ov-panel__icon"/>
          <h2 class="ov-panel__title">执行耗时统计</h2>
          <span class="ov-panel__spacer"/>
          <span v-if="durationStats" class="collect-hint collect-hint--muted" :title="windowRangeText('duration')">{{ windowLabelFor('duration') }} · {{ durationStats.total }} 条日志</span>
        </header>
        <div class="ov-panel__body">
          <RePanelError :state="states.duration" title="执行耗时统计获取失败" :message="errors.duration"
            :retry-loading="resources.duration.loading.value" :animated="false" compact @retry="retryResource('duration')" />
          <div v-if="durationStats && durationStats.avgCostMs != null" class="ov-dur">
            <div class="ov-dur__item">
              <span class="ov-dur__label">平均耗时</span>
              <span class="ov-dur__value">{{ fmtCost(durationStats.avgCostMs) }}</span>
            </div>
            <div class="ov-dur__item">
              <span class="ov-dur__label">P95 耗时</span>
              <span class="ov-dur__value">{{ fmtCost(durationStats.p95CostMs) }}</span>
            </div>
            <div class="ov-dur__item">
              <span class="ov-dur__label">最大耗时</span>
              <span class="ov-dur__value" :class="{ 'is-slow': (durationStats.maxCostMs ?? 0) > 60000 }">
                {{ fmtCost(durationStats.maxCostMs) }}
              </span>
            </div>
          </div>
          <p v-else-if="durationStats" class="collect-hint collect-hint--muted">窗口内没有记录耗时的日志。</p>
          <p v-if="durationStats" class="ov-panel__note">{{ windowRangeText('duration') }}</p>
        </div>
      </section>
    </div>

    <!-- 底部：即将触发 + 最近派发 -->
    <div class="ov-bottom">
      <section class="ov-panel">
        <header class="ov-panel__head">
          <ReIcon name="AlarmClock" :size="14" class="ov-panel__icon"/>
          <h2 class="ov-panel__title">即将触发</h2>
          <span class="ov-panel__spacer"/>
          <button type="button" class="ov-link" @click="go('/collect/job')">
            调度工作台 <ReIcon name="Right" :size="12"/>
          </button>
        </header>
        <RePanelError :state="states.jobs" title="即将触发任务获取失败" :message="errors.jobs"
          :retry-loading="resources.jobs.loading.value" :animated="false" compact @retry="retryResource('jobs')" />
        <ReTable
          v-if="resources.jobs.data.value !== null"
          :data="upcoming as unknown as Record<string, unknown>[]"
          :columns="upcomingColumns"
          row-key="jobKey"
          :layout-table="{ minHeight: 0 }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
        >
          <template #empty>
            <div class="page-empty">
              <span class="page-empty__icon"><ReIcon name="AlarmClock" :size="22"/></span>
              <span class="page-empty__title">没有启用的定时任务</span>
              <span class="page-empty__desc">这里只列启用中、且算得出下次触发时刻的任务；到工作台启用一个，或在流程设计页给流程配 cron。</span>
              <span class="page-empty__actions">
                <ReButton icon="Refresh" @click="reload">刷新</ReButton>
              </span>
            </div>
          </template>
          <template #name="{ row }">
            <span>{{ row.jobName || row.jobKey }}</span>
            <ReTag
              v-if="isFlowRow(row as unknown as JobRuntime)"
              class="collect-tag-inline"
              type="primary"
              effect="plain"
              size="small"
            >
              采集流程
            </ReTag>
          </template>
          <template #schedule="{ row }">
            <span class="collect-cell-mono collect-cell-ellipsis">
              {{ scheduleCellText(row as unknown as JobRuntime) }}
            </span>
          </template>
          <template #next="{ row }">
            <span class="collect-num">{{ fmtFireShort(row.nextFireTime) }}</span>
          </template>
          <template #countdown="{ row }">
            <span class="ov-cd">
              <FireCountdown :at="row.nextFireTime" bare/>
            </span>
          </template>
        </ReTable>
        <p v-if="stoppedHint" class="ov-panel__foot">{{ stoppedHint }}</p>
      </section>

      <section class="ov-panel">
        <header class="ov-panel__head">
          <ReIcon name="Tickets" :size="14" class="ov-panel__icon"/>
          <h2 class="ov-panel__title">最近派发记录</h2>
          <span class="ov-panel__spacer"/>
          <span v-if="resources.logs.data.value !== null" class="collect-hint collect-hint--muted" :title="windowRangeText('logs')">
            {{ windowLabelFor('logs') }}<template v-if="dispatchMatchesTrend"> · {{ hourly.totalFailure > 0 ? `${hourly.totalFailure} 次失败` : hourly.totalDispatch > 0 ? "全部成功" : "没有派发记录" }}</template>
          </span>
          <ReButton v-if="dispatchMatchesTrend && hourly.totalFailure > 0" text class="ov-link" @click="openFailureLogs(undefined, 'logs')">
            查看失败
          </ReButton>
        </header>
        <RePanelError :state="states.logs" title="最近派发记录获取失败" :message="errors.logs"
          :retry-loading="resources.logs.loading.value" :animated="false" compact @retry="retryResource('logs')" />
        <ReTable
          v-if="resources.logs.data.value !== null"
          :data="recentDispatches as unknown as Record<string, unknown>[]"
          :columns="dispatchColumns"
          row-key="logId"
          :layout-table="{ minHeight: 0 }"
          :empty-text="`${windowLabelFor('logs')}没有派发记录`"
          :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
        >
          <template #time="{ row }">
            <span class="collect-num">{{ fmtMs(row.triggerTime) }}</span>
          </template>
          <template #job="{ row }">{{ jobNameOf(row as unknown as JobLog) }}</template>
          <template #executor="{ row }">
            <span class="collect-cell-ellipsis">{{ executorOf(row as unknown as JobLog) }}</span>
          </template>
          <template #cost="{ row }">
            <ReTime :value="costMs(row.costMs)" format="duration" placeholder="—"/>
          </template>
          <template #status="{ row }">
            <ReTag :type="statusTagType(row.executeCode)" effect="plain" size="small">
              {{ statusText(row.executeCode) }}
            </ReTag>
          </template>
        </ReTable>
      </section>
    </div>
    </div>
  </div>
</template>

<style scoped>
/* ============ 设计令牌来源 ============
 * 颜色 / 阴影 / 圆角 / 缓动一律取 koi 共享令牌（@repo/theme 的 tokens.css，
 * 由 @repo/app 统一注入，monitor 与 collect-scheduler 两个宿主 app 共享），
 * 不写死十六进制，暗色主题自动跟随。
 *
 * 调度页使用 scheduler.css 在 .sched-center 上声明的 --sched-gap 系列 koi 令牌，
 * pages/job 可独立挂载，不依赖 pages/collect 的样式副作用；这样 KPI 栅格与三栏主区
 * 在不同宿主中保持同一节奏。
 * 缓动直接用 koi 的 --ease-out（与 --cc-ease 同值）。
 * ==================================== */

/* 卡片纵向节奏：页头/KPI/事实卡/各面板行之间统一留白，避免卡片贴边连成一片 */
.ov-body {
  display: flex;
  flex-direction: column;
  gap: var(--sched-gap);
}

/* ============ 页头 ============ */
.ov-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--sched-gap);
  flex-wrap: wrap;
}

.ov-head__row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ov-head__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.2px;
  color: var(--text-primary);
}

.ov-head__sub {
  margin: 3px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.ov-head__actions {
  display: flex;
  align-items: center;
  gap: var(--sched-gap-sm);
}

.ov-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  border: 1px solid transparent;
}

.ov-badge.is-ok {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--status-success) 30%, transparent);
}

.ov-badge.is-warn {
  color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--status-warning) 30%, transparent);
}

.ov-badge__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

/* ============ KPI ============ */
.ov-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sched-gap);
}

@media (max-width: 1280px) {
  .ov-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.ov-kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  transition: transform var(--cc-duration, 180ms) var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1)),
    box-shadow var(--cc-duration, 180ms) var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1)),
    border-color var(--cc-duration, 180ms) var(--ease-out, cubic-bezier(0.4, 0, 0.2, 1));
}

.ov-kpi:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
  border-color: color-mix(in srgb, var(--brand-500) 35%, transparent);
}

.ov-kpi__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ov-kpi__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-md);
  flex: none;
}

.ov-kpi__icon.is-brand {
  color: var(--brand-500);
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
}

.ov-kpi__icon.is-success {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
}

.ov-kpi__icon.is-warning {
  color: var(--status-warning);
  background: color-mix(in srgb, var(--status-warning) 14%, transparent);
}

.ov-kpi__icon.is-error {
  color: var(--status-error);
  background: color-mix(in srgb, var(--status-error) 12%, transparent);
}

.ov-kpi__value {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.1;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.ov-kpi__title {
  font-size: 12.5px;
  color: var(--text-secondary);
}

.ov-kpi__desc {
  font-size: 12px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-kpi__visual {
  display: flex;
  align-items: center;
  margin-top: 6px;
  height: 30px;
}

/* 构成条：单元素承载，分段由 computed 产出的 CSS 渐变绘制（见 ratioGradient） */
.ov-ratio {
  display: block;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--bg-fill);
}

/* ============ 状态卡 ============ */
/*
 * 事实卡：外壳沿用面板那一套令牌（--bg-container / --border-subtle / --radius-lg /
 * --shadow-sm），只是内距更小、字号更轻 —— 与全页卡片同一套语汇，只是信息密度更低。
 * 四张等宽平铺：标签在上、值在下，值左对齐等宽，扫一眼就能横向比大小。
 */
.ov-facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sched-gap);
}

.ov-fact {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 9px 14px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.ov-fact__label {
  color: var(--text-tertiary);
  font-size: 11.5px;
  line-height: 1.4;
}

/* 值不换行也不截断：这几项都是短值（Leader / 1000ms / 3 个），换行反而把卡片撑散 */
.ov-fact__value {
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 异常提醒：正常时整行不渲染，出问题时是一句独立警示，不与事实卡混排 */
.ov-alert {
  margin: 0;
  padding: 8px 14px;
  border: 1px solid color-mix(in srgb, var(--status-warning) 30%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-warning) 10%, var(--bg-container));
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}

/* 窄屏：四张卡横向会被压扁（"已注册处理器" 这种六字标签放不下），退成两列 */
@media (max-width: 900px) {
  .ov-facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* ============ 面板 ============ */
/*
 * align-items 用 stretch（默认）而不是 start：同一排的面板必须等高。
 * start 下各卡片按自身内容收缩，实测「近 24 小时调度趋势」(285px) 与右栏
 * (168+130=310px)、「即将触发」(191px) 与「最近派发记录」(184px) 顶底都对不齐，
 * 一眼看过去就是"两块牌子不在一条线上"。拉伸后多出来的高度交给内部
 * 弹性内容（图表 / 表格，见 .ov-chart / .ov-table）吃掉，卡片内不留空档。
 */
.ov-main {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: var(--sched-gap);
}

.ov-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: var(--sched-gap);
}

/* 观测增强行：失败 TopN 与耗时统计，分栏比例与底部一致（宽列放排名列表） */
.ov-mid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: var(--sched-gap);
}

@media (max-width: 1280px) {
  .ov-main,
  .ov-mid,
  .ov-bottom {
    grid-template-columns: minmax(0, 1fr);
  }
}

/*
 * 右栏随左栏一起被拉高，两个面板按内容比例分摊多余高度（flex: 1），
 * 否则栅格拉伸只作用到 .ov-rail 本身，它内部两块仍然各自贴顶、底下留白。
 */
.ov-rail {
  display: flex;
  flex-direction: column;
  gap: var(--sched-gap);
  min-width: 0;
}

.ov-rail > .ov-panel {
  flex: 1 1 auto;
}

.ov-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.ov-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 8px;
}

.ov-panel__icon {
  color: var(--brand-500);
  flex: none;
}

.ov-panel__title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.ov-panel__spacer {
  flex: 1 1 auto;
}

.ov-panel__body {
  padding: 0 14px 12px;
}

.ov-panel__note {
  margin: 0 14px 10px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.ov-panel__foot {
  margin: 0;
  padding: 0 14px 10px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}

/* ============ 图例与链接 ============ */
.ov-legend {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--text-secondary);
}

.ov-legend__item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.ov-legend__dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex: none;
}

.ov-legend__dot.is-brand {
  background: var(--brand-500);
}

.ov-legend__dot.is-error {
  background: var(--status-error);
}

.ov-legend b {
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.ov-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  font-size: 12px;
  color: var(--brand-500);
  white-space: nowrap;
}

.ov-link:hover {
  color: var(--brand-600);
  text-decoration: underline;
}

/* ============ 图表与表格 ============ */
/*
 * 图表容器跟着面板一起长高：面板被栅格拉伸后，多出来的高度如果没人吃，
 * 卡片底部会空出一块。与其写死 240px（那正是两排对不齐的根源），
 * 不如给它一个下限高度、再让它吃满剩余空间。
 */
.ov-chart {
  display: flex;
  flex: 1 1 auto;
  min-height: 240px;
  padding: 0 6px 6px;
}

.ov-chart :deep(.re-echarts) {
  flex: 1 1 auto;
  min-height: 0;
}

/* 表格同理：面板撑高后表格区跟着长高，行多时填满而不是留白 */
.ov-table {
  flex: 1 1 auto;
}

/* ReTable 自带卡片外壳（描边/圆角/投影），本面板已有一层壳，这里把内层壳拆掉避免双边框 */
.ov-table :deep(.re-table) {
  padding: 0 12px 10px;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

/* ============ 运行时参数 ============ */
.ov-kv {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 8px 12px;
  margin: 0;
  font-size: 12.5px;
}

.ov-kv dt {
  color: var(--text-tertiary);
}

.ov-kv dd {
  margin: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

/* ============ 失败 TopN ============ */
.ov-top {
  list-style: none;
  margin: 0;
  padding: 0;
}

.ov-top__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  font-size: 12.5px;
}

/* 名次徽标：前三名用警示色点出「最常坏的任务」 */
.ov-top__rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex: none;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-tertiary);
  background: var(--bg-fill);
}

.ov-top__rank.is-top {
  color: var(--status-error);
  background: color-mix(in srgb, var(--status-error) 12%, transparent);
}

.ov-top__name {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-family: var(--cc-font-num, ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-top__time {
  margin-left: auto;
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}

.ov-top__count {
  flex: none;
  min-width: 52px;
  text-align: right;
  color: var(--status-error);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* ============ 耗时统计 ============ */
.ov-dur {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--sched-gap-sm);
}

.ov-dur__item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 12px;
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.ov-dur__label {
  font-size: 11.5px;
  color: var(--text-tertiary);
}

.ov-dur__value {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

/* 最大耗时超过 1 分钟用警示色点出：这一档通常意味着任务卡住或外部依赖变慢 */
.ov-dur__value.is-slow {
  color: var(--status-warning);
}

/* ============ 执行器 ============ */
.ov-exec {
  list-style: none;
  margin: 0;
  padding: 0;
}

.ov-exec__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  font-size: 12.5px;
}

.ov-exec__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}

.ov-exec__dot.is-online {
  background: var(--pulse-online);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse-online) 22%, transparent);
}

.ov-exec__dot.is-offline {
  background: var(--pulse-offline);
}

.ov-exec__name {
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ov-exec__meta {
  margin-left: auto;
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}

.ov-dashed {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  margin-top: 10px;
  padding: 7px 0;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.ov-dashed:hover {
  color: var(--brand-500);
  border-color: color-mix(in srgb, var(--brand-500) 45%, transparent);
  background: var(--brand-50);
}

/* ============ 处理器芯片 ============ */
.ov-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ov-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  font-family: var(--cc-font-num, ui-monospace, SFMono-Regular, Consolas, "Courier New", monospace);
}

.ov-chip.is-remote {
  color: var(--brand-600);
  background: var(--brand-50);
  border-color: color-mix(in srgb, var(--brand-500) 22%, transparent);
}

.ov-chip--more {
  color: var(--text-tertiary);
}

/* ============ 倒计时芯片 ============ */
.ov-cd {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--brand-600);
  background: var(--brand-50);
  border: 1px solid color-mix(in srgb, var(--brand-500) 20%, transparent);
}

.ov-cd :deep(.fire-cell__left) {
  color: var(--brand-600);
}

/* ============ 可操作空态 ============
   .page-empty 系列的定义在 pages/system/src/styles/system-page.css，那是 system 包的
   全局 css（随宿主一次性加载）；job 包只有 scheduler.css，未收录这一组类名，
   且本页样式是 scoped 的，拿不到别的包的全局类，所以此处自带一份最小必要样式，
   取值与 system 包逐条对齐，换包不会走样。 */
.page-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 28px 16px;
  text-align: center;
}

.page-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
  color: var(--brand-500);
}

.page-empty__title {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-primary);
}

.page-empty__desc {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.page-empty__actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .ov-kpi {
    transition: none;
  }

  .ov-kpi:hover {
    transform: none;
  }
}

/* 首屏骨架占位：给足高度，避免数据到达时整页跳动 */
.ov-boot {
  min-height: 460px;
}
</style>
