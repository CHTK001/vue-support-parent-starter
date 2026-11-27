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
import { useRouter } from "vue-router";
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
import CopyButton from "../components/CopyButton.vue";
import LevelTag from "../components/LevelTag.vue";
import { ReOption, ReLink } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";

/** 缓冲上限：超出丢弃最旧 */
const MAX_BUFFER = 1000;

interface BufferItem {
  seq: number;
  event: LoggerEvent;
  /** 空窗补录行：前插的暂停期间漏收日志，行首打「补录」徽标 */
  backfill?: boolean;
}

const router = useRouter();
const buffer = ref<BufferItem[]>([]);
const appInfos = ref<LoggerAppInfo[]>([]);
const levelFilter = ref<string[]>([]);
const appFilter = ref("");
const instanceFilter = ref("");
const keyword = ref("");
const autoScroll = ref(true);
const paused = ref(false);
const connected = ref(false);
const clearing = ref(false);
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
  buffer.value.push({ seq: ++seq, event });
  if (buffer.value.length > MAX_BUFFER) {
    buffer.value.splice(0, buffer.value.length - MAX_BUFFER);
  }
  if (errorAlert.value && normLevel(event.level) === "ERROR") {
    newErrorCount.value++;
    if (soundAlert.value) playBeep();
  }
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
    onEvent: pushEvent,
    onHeartbeat: () => {
      connected.value = true;
    },
    onOpen: () => {
      connected.value = true;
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
    },
  });
}

/** 服务端过滤条件变化：清空旧缓冲并重建流；应用变化收窄实例选项，失效实例过滤复位 */
watch([levelFilter, appFilter, instanceFilter], () => {
  if (instanceFilter.value && !instanceOptions.value.includes(instanceFilter.value)) {
    instanceFilter.value = "";
    return; // 复位会再次触发本 watch，由下一次触发完成重建
  }
  buffer.value = [];
  expandedSeq.value = null;
  newErrorCount.value = 0;
  startStream();
});

/** 关键字防抖重建流：600ms 内连续输入只重连一次 */
let keywordTimer: ReturnType<typeof setTimeout> | null = null;
watch(keyword, () => {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = setTimeout(() => {
    keywordTimer = null;
    if (!paused.value) {
      buffer.value = [];
      expandedSeq.value = null;
      newErrorCount.value = 0;
      startStream();
    }
  }, 600);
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

/** 详情面板跳链路追踪页（?traceId= 直达） */
function openTrace(traceId: unknown): void {
  goTrace(router, String(traceId ?? ""));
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
        <el-select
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
        </el-select>
      </div>
      <div class="toolbar-field">
        <span class="field-label">应用</span>
        <el-select v-model="appFilter" clearable filterable placeholder="全部应用" class="field-mid">
          <ReOption v-for="app in appOptions" :key="app" :label="app" :value="app" />
        </el-select>
      </div>
      <div class="toolbar-field">
        <span class="field-label">实例</span>
        <el-select v-model="instanceFilter" clearable filterable placeholder="全部实例" class="field-mid">
          <ReOption v-for="ins in instanceOptions" :key="ins" :label="ins" :value="ins" />
        </el-select>
      </div>
      <div class="toolbar-field">
        <span class="field-label">关键字</span>
        <el-input v-model="keyword" clearable placeholder="服务端过滤：消息 / logger" class="field-wide" />
      </div>
      <div class="toolbar-field toolbar-switch">
        <el-switch v-model="errorOnly" />
        <span class="field-label">仅看 ERROR</span>
      </div>
      <div class="toolbar-field toolbar-switch">
        <el-switch v-model="autoScroll" />
        <span class="field-label">自动滚动</span>
      </div>
      <div class="toolbar-field toolbar-switch">
        <el-switch v-model="errorAlert" />
        <span class="field-label">ERROR 提醒</span>
      </div>
      <div v-if="errorAlert" class="toolbar-field toolbar-switch">
        <el-switch v-model="soundAlert" />
        <span class="field-label">提示音</span>
      </div>
      <div class="toolbar-actions">
        <span class="conn-state" :class="connected ? 'is-on' : 'is-off'">
          <span class="conn-dot"></span>
          {{ connected ? "实时接收中" : paused ? "已暂停·漏收中" : "等待连接…" }}
        </span>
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
      <div ref="listBody" class="log-list">
        <ReEmpty v-if="filteredItems.length === 0" description="暂无日志，等待推送…" :image-size="72" class="log-empty" />
        <div
          v-for="item in filteredItems"
          :key="item.seq"
          class="log-row"
          :class="[`log-row--${normLevel(item.event.level).toLowerCase()}`, { 'is-expanded': expandedSeq === item.seq }]"
          @click="toggleExpand(item.seq)"
        >
          <div class="log-line">
            <span v-if="item.backfill" class="backfill-badge" title="暂停空窗补录">补录</span>
            <span class="log-ts">{{ formatTs(item.event.ts) }}</span>
            <LevelTag :level="item.event.level" />
            <span class="log-app">{{ item.event.app || "-" }}</span>
            <span class="log-logger" :title="item.event.logger">{{ item.event.logger || "-" }}</span>
            <span class="log-msg" :title="item.event.message">{{ item.event.message || "-" }}</span>
          </div>
          <div v-if="expandedSeq === item.seq" class="log-detail" @click.stop>
            <div class="detail-grid">
              <div class="detail-cell"><label>时间</label><span>{{ formatTs(item.event.ts, true) }}</span></div>
              <div class="detail-cell"><label>级别</label><span>{{ normLevel(item.event.level) }}</span></div>
              <div class="detail-cell"><label>应用</label><span>{{ item.event.app || "-" }}</span></div>
              <div class="detail-cell"><label>实例</label><span>{{ item.event.instance || "-" }}</span></div>
              <div class="detail-cell"><label>线程</label><span>{{ item.event.thread || "-" }}</span></div>
              <div class="detail-cell"><label>Logger</label><span>{{ item.event.logger || "-" }}</span></div>
              <div class="detail-cell detail-cell--trace">
                <label>链路 traceId</label>
                <span class="trace-id">{{ item.event.traceId || "-" }}</span>
                <ReLink
                  v-if="item.event.traceId"
                  type="primary"
                  :underline="false"
                  class="trace-link"
                  @click="openTrace(item.event.traceId)"
                >
                  查看链路
                </ReLink>
              </div>
            </div>
            <div class="detail-block">
              <label>消息</label>
              <pre>{{ item.event.message || "-" }}</pre>
              <CopyButton :text="item.event.message || ''" label="消息" />
            </div>
            <div v-if="item.event.stacktrace" class="detail-block">
              <label>堆栈</label>
              <pre class="detail-stack">{{ item.event.stacktrace }}</pre>
              <CopyButton :text="item.event.stacktrace || ''" label="堆栈" />
            </div>
            <div v-if="item.event.mdc && Object.keys(item.event.mdc).length > 0" class="detail-block">
              <label>MDC</label>
              <pre>{{ JSON.stringify(item.event.mdc, null, 2) }}</pre>
            </div>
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
