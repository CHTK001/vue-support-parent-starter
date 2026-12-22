<script setup lang="ts">
/**
 * 实时控制台：/v2/logger/stream（原生 EventSource，event = "log" / "heartbeat"）。
 *
 * - 级别 / 应用 / 实例 / 关键字过滤全部走服务端（变化时重建 EventSource 并清空旧缓冲，
 *   关键字 600ms 防抖后重连，避免逐键重建）；
 * - 缓冲上限 MAX_BUFFER = 1000，超出丢弃最旧；
 * - 原生 EventSource 断线自动重连；重连成功后弹出「已自动重连」提示；
 * - 暂停 = 主动 close，恢复 = 重建连接；恢复时提示暂停时长（期间日志未接收，存在空窗），
 *   空窗可「补拉」：按暂停起点 + 当前过滤条件调 /v2/logger/events 单页补录，前插并打「补录」徽标；
 * - ERROR 提醒：新错误到达累计角标（点任意行查看后清零），可开提示音（2s 节流，错误风暴不连续响）；
 *   「仅看 ERROR」开关：开启锁定级别过滤为 ERROR（级别多选禁用），关闭恢复原选择；
 * - 点击行展开详情（thread / instance / mdc / stacktrace），支持复制与跳转链路。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  LOG_LEVELS,
  clearEvents,
  fetchApps,
  fetchEvents,
  normLevel,
  openLogStream,
  type LoggerAppInfo,
  type LoggerEvent,
} from "../api/logger";
import { formatTs } from "../utils/format";
import { goTrace } from "../utils/navigation";
import { effectiveTraceId } from "../utils/traceId";
import TraceEventDetail from "../components/TraceEventDetail.vue";
import LevelTag from "../components/LevelTag.vue";
import { ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReSwitch from "@repo/ui/re-switch";
import ReErrorState from "@repo/ui/re-error-state";

/** 缓冲上限：超出丢弃最旧 */
const MAX_BUFFER = 1000;

/** 热力墙：24 小时 × 级别网格。桶大小 1 小时，前端按当前过滤收到的日志聚合。 */
const HEAT_HOURS = 24;
const HEAT_BUCKET_MS = 60 * 60 * 1000;
/** 热力墙只统计四个高优先级级别（TRACE 量级高、噪声大，不参与热力）。 */
const HEAT_LEVELS = ["ERROR", "WARN", "INFO", "DEBUG"] as const;

interface BufferItem {
  seq: number;
  event: LoggerEvent;
  /** 空窗补录行：前插的暂停期间漏收日志，行首打「补录」徽标 */
  backfill?: boolean;
}

/** 时间区间过滤：0 = 未设置（毫秒时间戳）。流本身不接受时间窗（后端 /stream 无 start/end），
 *  时间窗只对 /events 补拉生效 + 前端缓冲内过滤（收到窗口外的日志不入列）。 */
const startTs = ref(0);
const endTs = ref(0);

const router = useRouter();
const route = useRoute();
const buffer = ref<BufferItem[]>([]);
const appInfos = ref<LoggerAppInfo[]>([]);
/** 热力墙数据：按级别 → 24 桶计数（索引 0 = 24 小时前整点桶，索引 23 = 当前小时）。 */
const heatCounts = ref<Record<string, number[]>>({});
/** 贴底锁定：用户上滚即锁定（不自动滚），回到底部恢复自动跟随 */
const followBottom = ref(true);
/** 距底判定容差（px）：滚动位置在该范围内仍视为「在底部」 */
const BOTTOM_SNAP_PX = 24;
const levelFilter = ref<string[]>([]);
const appFilter = ref("");
const instanceFilter = ref("");
const keyword = ref("");
const traceFilter = ref("");
const autoScroll = ref(true);
const paused = ref(false);
const connected = ref(false);
const clearing = ref(false);
const streamError = ref("");
const expandedSeq = ref<number | null>(null);
const listBody = ref<HTMLElement | null>(null);

let seq = 0;
let stopStream: (() => void) | null = null;
let hadError = false;

/** ERROR 提醒：新错误角标计数（点任意行查看后清零）+ 可选提示音 */
const errorAlert = ref(true);
const soundAlert = ref(false);
const newErrorCount = ref(0);
/** 暂停空窗：暂停起点时间戳与待提示文案（恢复连接成功时消费） */
let pausedAt = 0;
let gapNotice = "";
/** 空窗补拉：暂停过且尚未补录时显示「补拉空窗」按钮；backfilling 防重入 */
const hasGap = ref(false);
const backfilling = ref(false);
/** 单页补拉上限（cursor 分页单页取这么多，超出部分不追） */
const BACKFILL_LIMIT = 200;
/** 仅看 ERROR：开启锁定级别过滤为 ERROR（级别多选禁用），关闭恢复原选择 */
const errorOnly = ref(false);
let prevLevels: string[] = [];

/** 控制台密度：紧凑时隐藏次要列（应用/Logger），只保留时间/级别/消息 */
const consoleDensity = ref<"comfortable" | "compact">("comfortable");
const CONSOLE_DENSITY_KEY = "logger:console:density";
try {
  const saved = localStorage.getItem(CONSOLE_DENSITY_KEY);
  if (saved === "compact" || saved === "comfortable") consoleDensity.value = saved;
} catch {
  // localStorage 不可用时保持默认密度
}
watch(consoleDensity, (value) => {
  try {
    localStorage.setItem(CONSOLE_DENSITY_KEY, value);
  } catch {
    // 隐私模式等场景下静默忽略
  }
});

/** 筛选条件 URL 回写：刷新/分享可还原；replace 不产生历史记录，也不触发再次重连 */
let syncingFromRoute = false;
function syncConsoleQueryToUrl(): void {
  if (syncingFromRoute) return;
  const query: Record<string, string> = {};
  if (appFilter.value) query.app = appFilter.value;
  if (instanceFilter.value) query.instance = instanceFilter.value;
  if (levelFilter.value.length > 0) query.level = levelFilter.value.join(",");
  const kw = keyword.value.trim();
  if (kw) query.keyword = kw;
  const tid = traceFilter.value.trim();
  if (tid) query.traceId = tid;
  if (startTs.value > 0) query.startTs = String(startTs.value);
  if (endTs.value > 0) query.endTs = String(endTs.value);
  void router.replace({ query }).catch(() => {});
}

function presetConsoleFromRoute(): void {
  syncingFromRoute = true;
  try {
    const query = route.query;
    appFilter.value = String(query.app ?? "");
    instanceFilter.value = String(query.instance ?? "");
    levelFilter.value = String(query.level ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => LOG_LEVELS.includes(item));
    keyword.value = String(query.keyword ?? "");
    traceFilter.value = String(query.traceId ?? "");
    const start = Number(query.startTs ?? 0);
    const end = Number(query.endTs ?? 0);
    startTs.value = Number.isFinite(start) && start > 0 ? start : 0;
    endTs.value = Number.isFinite(end) && end > 0 ? end : 0;
  } finally {
    syncingFromRoute = false;
  }
}
presetConsoleFromRoute();

let audioCtx: AudioContext | null = null;
/** 提示音最小间隔：错误风暴时 2s 内不重复响 */
const BEEP_INTERVAL_MS = 2000;
let lastBeepAt = 0;
/** 短促提示音（Web Audio 本地合成，无外部资源）；浏览器不支持时静默跳过 */
function playBeep(): void {
  const now = Date.now();
  if (now - lastBeepAt < BEEP_INTERVAL_MS) return;
  lastBeepAt = now;
  try {
    const scope = window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!Ctor) return;
    const ctx = audioCtx ?? new Ctor();
    audioCtx = ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    osc.start(now);
    osc.stop(now + 0.25);
  } catch {
    // 音频不可用时静默跳过，不影响日志接收
  }
}

function pushEvent(event: LoggerEvent): void {
  // 时间窗过滤：窗口外事件不进缓冲（也计入热力前的过滤，口径一致）
  const ts = Number(event.ts ?? 0);
  if (startTs.value > 0 && ts > 0 && ts < startTs.value) return;
  if (endTs.value > 0 && ts > 0 && ts > endTs.value) return;
  bumpHeat(event);
  buffer.value.push({ seq: ++seq, event });
  if (buffer.value.length > MAX_BUFFER) {
    buffer.value.splice(0, buffer.value.length - MAX_BUFFER);
  }
  if (errorAlert.value && normLevel(event.level) === "ERROR") {
    newErrorCount.value++;
    if (soundAlert.value) playBeep();
  }
}

/** 热力墙计数：把一条日志放进「级别 × 小时桶」；窗口滚动按当前时间重算（过旧桶自然被挤掉）。 */
function bumpHeat(event: LoggerEvent): void {
  const level = normLevel(event.level);
  if (!HEAT_LEVELS.includes(level as (typeof HEAT_LEVELS)[number])) return;
  const ts = Number(event.ts ?? 0);
  if (!Number.isFinite(ts) || ts <= 0) return;
  const now = Date.now();
  const age = now - ts;
  if (age < 0 || age >= HEAT_HOURS * HEAT_BUCKET_MS) return; // 未来的（时钟漂移容忍为当前桶）与超过 24h 的不进热力
  const bucketIdx = HEAT_HOURS - 1 - Math.floor(age / HEAT_BUCKET_MS);
  const next = { ...heatCounts.value };
  const row = next[level] ?? Array.from({ length: HEAT_HOURS }, () => 0);
  row[bucketIdx] = (row[bucketIdx] ?? 0) + 1;
  next[level] = row;
  heatCounts.value = next;
}

/**
 * 热力墙行数据：固定 24 桶，随「当前小时」滚动对齐；
 * 每次访问重算桶边界会导致全表重排，这里用 5 分钟粒度的「桶纪元」减少重排频率——
 * 桶仍按 1 小时聚合，只是纪元切换（跨小时）时才整体平移一次。
 */
const heatEpochHour = ref(currentHourIndex());
function currentHourIndex(): number {
  return Math.floor(Date.now() / HEAT_BUCKET_MS);
}
watch(heatEpochHour, () => {
  // 跨小时：整体右移一格（最旧桶丢弃），保持 24 桶窗口对齐当前小时
  const next: Record<string, number[]> = {};
  for (const [level, row] of Object.entries(heatCounts.value)) {
    next[level] = [...row.slice(1), 0];
  }
  heatCounts.value = next;
});
let heatTimer: ReturnType<typeof setInterval> | null = null;

/** 热力墙展示行：级别 × 24 桶（含归一化强度，供模板直接消费） */
const heatRows = computed(() => {
  return HEAT_LEVELS.map((level) => {
    const row = heatCounts.value[level] ?? Array.from({ length: HEAT_HOURS }, () => 0);
    const max = Math.max(...row, 1);
    return {
      level,
      cells: row.map((count, i) => {
        const ratio = count / max;
        return { count, ratio, hour: heatAxisLabel(i) };
      }),
    };
  });
});

/** 桶 i 的小时标签（轴 + tooltip 共用）：i=23 是当前小时。 */
function heatAxisLabel(bucketIdx: number): string {
  const baseHour = heatEpochHour.value - (HEAT_HOURS - 1 - bucketIdx);
  // 用当天 0 点起算的偏移，跨天也稳定显示 HH:00
  const label = new Date(baseHour * HEAT_BUCKET_MS);
  return `${String(label.getHours()).padStart(2, "0")}:00`;
}

/** 关键字命中切片（与检索页同口径，纯文本切片不用 v-html） */
function highlightSegments(text: unknown): Array<{ text: string; hit: boolean }> {
  const raw = String(text ?? "");
  const kw = keyword.value.trim();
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

function shortTraceId(value: string): string {
  if (value.length <= 14) return value;
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

/** 过滤已全部下沉服务端：缓冲区即展示列表（关键字 600ms 防抖后由服务端过滤） */
const filteredItems = computed<BufferItem[]>(() => buffer.value);

/** 应用选项（去重） */
const appOptions = computed<string[]>(() =>
  Array.from(new Set(appInfos.value.map((item) => item.app || "").filter(Boolean))),
);

/** 实例选项：选中应用时只列该应用实例，未选应用时列全部 */
const instanceOptions = computed<string[]>(() => {
  const list = appFilter.value
    ? appInfos.value.filter((item) => item.app === appFilter.value)
    : appInfos.value;
  return Array.from(new Set(list.map((item) => item.instance || "").filter(Boolean)));
});

function startStream(): void {
  stopStream?.();
  stopStream = null;
  if (paused.value) return;
  stopStream = openLogStream({
    app: appFilter.value || undefined,
    instance: instanceFilter.value || undefined,
    level: levelFilter.value.length > 0 ? levelFilter.value : undefined,
    keyword: keyword.value.trim() || undefined,
    traceId: traceFilter.value.trim() || undefined,
    onEvent: pushEvent,
    onHeartbeat: () => {
      connected.value = true;
    },
    onOpen: () => {
      connected.value = true;
      streamError.value = "";
      if (gapNotice) {
        ElMessage.info(`已恢复接收。${gapNotice}`);
        gapNotice = "";
      }
      if (hadError) {
        hadError = false;
        ElMessage.info("连接中断，已自动重连");
      }
    },
    onError: () => {
      hadError = true;
      connected.value = false;
      streamError.value = paused.value ? "" : "实时连接已断开，正在自动重连；也可点重试立即重连。";
    },
  });
}

/** 服务端过滤条件变化：清空旧缓冲并重建流；应用变化收窄实例选项，失效实例过滤复位 */
function resetStreamState(): void {
  buffer.value = [];
  expandedSeq.value = null;
  newErrorCount.value = 0;
  heatCounts.value = {};
  heatEpochHour.value = currentHourIndex();
  // 重建流/清空缓冲时默认回到贴底跟随，避免用户此前上滚留下「锁定」状态
  followBottom.value = true;
}

watch([levelFilter, appFilter, instanceFilter], () => {
  if (syncingFromRoute) return;
  if (instanceFilter.value && !instanceOptions.value.includes(instanceFilter.value)) {
    instanceFilter.value = "";
    return; // 复位会再次触发本 watch，由下一次触发完成重建
  }
  resetStreamState();
  syncConsoleQueryToUrl();
  startStream();
});

/** 关键字 + traceId + 时间区间：600ms 防抖重建流（traceId 走服务端过滤；时间区间仅前端过滤 + 补拉） */
let keywordTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleFilterRebuild(): void {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = setTimeout(() => {
    keywordTimer = null;
    if (!paused.value) {
      resetStreamState();
      syncConsoleQueryToUrl();
      startStream();
    }
  }, 600);
}
watch(keyword, () => {
  if (syncingFromRoute) return;
  scheduleFilterRebuild();
});
watch(traceFilter, () => {
  if (syncingFromRoute) return;
  scheduleFilterRebuild();
});
watch([startTs, endTs], () => {
  if (syncingFromRoute) return;
  syncConsoleQueryToUrl();
  // 时间窗不重建流（/stream 不接受时间参数），只在缓冲里立刻生效
  const now = Date.now();
  buffer.value = buffer.value.filter((it) => {
    const ts = Number(it.event.ts ?? 0);
    if (!Number.isFinite(ts) || ts <= 0) return true;
    if (startTs.value > 0 && ts < startTs.value) return false;
    if (endTs.value > 0 && ts > endTs.value) return false;
    return true;
  });
});

function togglePause(): void {
  paused.value = !paused.value;
  if (paused.value) {
    pausedAt = Date.now();
    gapNotice = "";
    hasGap.value = true;
    stopStream?.();
    stopStream = null;
    connected.value = false;
  } else {
    if (pausedAt > 0) {
      const secs = Math.max(1, Math.round((Date.now() - pausedAt) / 1000));
      gapNotice = secs >= 60 ? `暂停约 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒，期间的日志未接收` : `暂停约 ${secs} 秒，期间的日志未接收`;
    }
    startStream();
  }
}

/**
 * 补拉空窗：按「暂停起点 → 当前时刻」+ 当前过滤条件，调 /v2/logger/events 单页补录漏收日志。
 * 结果按 ts 升序前插到缓冲区头部，与已有日志按 ts+logger+message 去重，行首打「补录」徽标。
 */
async function backfillGap(): Promise<void> {
  if (backfilling.value || pausedAt <= 0) return;
  backfilling.value = true;
  try {
    const resp = await fetchEvents({
      cursor: "",
      limit: BACKFILL_LIMIT,
      app: appFilter.value || undefined,
      instance: instanceFilter.value || undefined,
      level: levelFilter.value,
      keyword: keyword.value.trim() || undefined,
      startTs: pausedAt,
      endTs: Date.now(),
    });
    const keyOf = (ev: LoggerEvent): string => `${ev.ts}|${ev.logger}|${ev.message}`;
    const seen = new Set(buffer.value.map((it) => keyOf(it.event)));
    const picked: BufferItem[] = [];
    for (const ev of resp.items ?? []) {
      const key = keyOf(ev);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push({ seq: ++seq, event: ev, backfill: true });
    }
    picked.sort((a, b) => Number(a.event.ts) - Number(b.event.ts));
    buffer.value = [...picked, ...buffer.value];
    if (buffer.value.length > MAX_BUFFER) {
      buffer.value.splice(0, buffer.value.length - MAX_BUFFER);
    }
    hasGap.value = false;
    ElMessage.success(`已补录空窗日志 ${picked.length} 条`);
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    backfilling.value = false;
  }
}

/** 仅看 ERROR：开启时记住原级别选择并锁定为 ERROR；关闭时恢复（走服务端过滤重建流） */
watch(errorOnly, (on) => {
  if (on) {
    prevLevels = [...levelFilter.value];
    levelFilter.value = ["ERROR"];
  } else {
    levelFilter.value = prevLevels;
  }
});

function clearBuffer(): void {
  buffer.value = [];
  expandedSeq.value = null;
  newErrorCount.value = 0;
}

async function clearServerEvents(): Promise<void> {
  clearing.value = true;
  try {
    await clearEvents({
      app: appFilter.value || undefined,
      instance: instanceFilter.value || undefined,
      level: levelFilter.value,
    });
    buffer.value = [];
    expandedSeq.value = null;
    ElMessage.success("服务端日志已清除");
  } catch {
    // 错误提示由 http 层统一弹出
  } finally {
    clearing.value = false;
  }
}

/** 删除类操作：必须经确认框，点取消不动数据 */
async function confirmClearServer(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      "将删除服务端日志事件（受当前应用/实例/级别过滤影响），该操作不可恢复。是否继续？",
      "清空服务端日志",
      { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  await clearServerEvents();
}

function toggleExpand(itemSeq: number): void {
  expandedSeq.value = expandedSeq.value === itemSeq ? null : itemSeq;
  // 用户已点开日志行查看：新错误角标视为已读
  newErrorCount.value = 0;
}

/** 键盘可达：行获焦后 Enter/Space 展开/收起（避免输入控件内触发） */
function onRowKeydown(event: KeyboardEvent, itemSeq: number): void {
  if (event.key !== "Enter" && event.key !== " ") return;
  const target = event.target as HTMLElement;
  if (target.closest("a, button, input, select, textarea, [contenteditable]")) return;
  event.preventDefault();
  toggleExpand(itemSeq);
}

/** 详情面板跳链路追踪页（?traceId= 直达；入参为 effectiveTraceId 口径） */
function openTrace(traceId: string): void {
  const id = traceId?.trim() ?? "";
  if (id) goTrace(router, id);
}

/** 新日志到达后按开关自动滚动到底部 */
watch(
  () => filteredItems.value.length,
  async () => {
    if (!autoScroll.value) return;
    await nextTick();
    const el = listBody.value;
    if (el) el.scrollTop = el.scrollHeight;
  },
);

onMounted(async () => {
  startStream();
  try {
    appInfos.value = (await fetchApps()) ?? [];
  } catch {
    // 错误提示由 http 层统一弹出
  }
});

onBeforeUnmount(() => {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = null;
  stopStream?.();
  stopStream = null;
});
</script>

<template>
  <div class="console-view logger-scope">
    <!-- 工具条：级别/应用/实例/关键字（全部服务端过滤）+ 自动滚动/暂停/清空 -->
    <div class="logger-card console-toolbar">
      <div class="toolbar-field">
        <span class="field-label">级别</span>
        <ReSelect
          v-model="levelFilter"
          multiple
          collapse-tags
          collapse-tags-tooltip
          clearable
          :disabled="errorOnly"
          placeholder="全部级别"
          class="field-wide"
        >
          <ReOption v-for="lv in LOG_LEVELS" :key="lv" :label="lv" :value="lv" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">应用</span>
        <ReSelect v-model="appFilter" clearable filterable placeholder="全部应用" class="field-mid">
          <ReOption v-for="app in appOptions" :key="app" :label="app" :value="app" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">实例</span>
        <ReSelect v-model="instanceFilter" clearable filterable placeholder="全部实例" class="field-mid">
          <ReOption v-for="ins in instanceOptions" :key="ins" :label="ins" :value="ins" />
        </ReSelect>
      </div>
      <div class="toolbar-field">
        <span class="field-label">关键字</span>
        <ReInput v-model="keyword" clearable placeholder="服务端过滤：消息 / logger" class="field-wide" />
      </div>
      <div class="toolbar-field toolbar-switch">
        <ReSwitch v-model="errorOnly" />
        <span class="field-label">仅看 ERROR</span>
      </div>
      <div class="toolbar-field toolbar-switch">
        <ReSwitch v-model="autoScroll" />
        <span class="field-label">自动滚动</span>
      </div>
      <div class="toolbar-field toolbar-switch">
        <ReSwitch v-model="errorAlert" />
        <span class="field-label">ERROR 提醒</span>
      </div>
      <div v-if="errorAlert" class="toolbar-field toolbar-switch">
        <ReSwitch v-model="soundAlert" />
        <span class="field-label">提示音</span>
      </div>
      <div class="toolbar-field">
        <ReButton size="small" plain :title="consoleDensity === 'compact' ? '切到舒适密度' : '切到紧凑密度'" @click="consoleDensity = consoleDensity === 'compact' ? 'comfortable' : 'compact'">{{ consoleDensity === 'compact' ? '舒适密度' : '紧凑密度' }}</ReButton>
      </div>
      <div class="toolbar-actions">
        <span class="conn-state" role="status" :aria-label="connected ? '实时接收中' : paused ? '已暂停，日志未接收' : '等待连接'" :class="connected ? 'is-on' : 'is-off'">
          <span class="conn-dot"></span>
          {{ connected ? "实时接收中" : paused ? "已暂停·漏收中" : "等待连接…" }}
        </span>
        <span v-if="paused" class="conn-gap-hint" role="status">{{ hasGap ? "暂停期间有空窗，可补拉" : "暂停中，恢复后不含空窗内容" }}</span>
        <span v-if="errorAlert && newErrorCount > 0" class="err-alert-chip" title="暂停/上次查看以来新到达的 ERROR 条数，点任意日志行后清零">
          新错误 {{ newErrorCount > 99 ? "99+" : newErrorCount }}
        </span>
        <ReButton
          v-if="hasGap"
          size="small"
          type="primary"
          plain
          :loading="backfilling"
          title="按暂停起点到当前时刻，单页补录暂停期间漏收的日志"
          @click="backfillGap"
        >
          补拉空窗
        </ReButton>
        <ReButton size="small" :type="paused ? 'primary' : 'warning'" plain @click="togglePause">
          {{ paused ? "恢复接收" : "暂停接收" }}
        </ReButton>
        <ReButton size="small" plain @click="clearBuffer">清空缓冲</ReButton>
        <ReButton size="small" type="danger" plain :loading="clearing" @click="confirmClearServer">
          清空服务端
        </ReButton>
      </div>
    </div>

    <!-- 日志流列表 -->
    <div class="logger-card console-panel">
      <ReErrorState
        v-if="streamError && !paused"
        size="compact"
        :description="streamError"
        retry-text="立即重连"
        @retry="startStream"
      />
      <div ref="listBody" class="log-list">
        <ReEmpty v-if="filteredItems.length === 0" layout="el" description="暂无日志，等待推送…" :image-size="72" class="log-empty" />
        <div
          v-for="item in filteredItems"
          :key="item.seq"
          class="log-row"
          :class="[`log-row--${normLevel(item.event.level).toLowerCase()}`, { 'is-expanded': expandedSeq === item.seq }]"
          tabindex="0"
          role="button"
          :aria-expanded="expandedSeq === item.seq"
          :aria-label="`日志行：${item.event.logger || ''} ${item.event.message || ''}`"
          @click="toggleExpand(item.seq)"
          @keydown="onRowKeydown($event, item.seq)"
        >
          <div class="log-line" :class="{ 'is-compact': consoleDensity === 'compact' }">
            <span v-if="item.backfill" class="backfill-badge" title="暂停空窗补录">补录</span>
            <span class="log-ts">{{ formatTs(item.event.ts) }}</span>
            <LevelTag :level="item.event.level" />
            <span v-if="consoleDensity !== 'compact'" class="log-app">{{ item.event.app || "-" }}</span>
            <span v-if="consoleDensity !== 'compact'" class="log-logger" :title="item.event.logger">{{ item.event.logger || "-" }}</span>
            <span class="log-msg" :title="item.event.message">
              <template v-for="(seg, segIndex) in highlightSegments(item.event.message)" :key="segIndex"><mark v-if="seg.hit" class="log-hit">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template>
            </span>
            <span v-if="effectiveTraceId(item.event)" class="log-trace-chip" :title="`有效链路：${effectiveTraceId(item.event)}`">#{{ shortTraceId(effectiveTraceId(item.event)) }}</span>
          </div>
          <div v-if="expandedSeq === item.seq" class="log-detail" @click.stop>
            <TraceEventDetail :event="item.event" :on-open-trace="openTrace" />
          </div>
        </div>
      </div>
      <div class="console-footer">
        <span>前端显示 {{ filteredItems.length }} 条</span>
        <span>缓冲 {{ buffer.length }} / {{ MAX_BUFFER }}（超出丢弃最旧）</span>
        <span>点击行可展开详情</span>
        <span v-if="paused" class="footer-gap-hint">暂停期间日志未接收，恢复后此处不含空窗内容</span>
      </div>
    </div>
  </div>
</template>
