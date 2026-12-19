<script setup lang="ts">
/**
 * 主机工作区底部通用栏（深色任务栏监控风格）。
 *
 * <p>左侧：当前主机（名称 / 地址 / 在线状态 / 协议 / 延迟）与概要浮层；
 * 右侧：{@link HostMetricsDock} 指标任务栏监控（CPU / 内存 / GPU / 磁盘 / 网络，四样式、
 * 详情弹层、读数自定义、调整位置与关闭，全部持久化）。</p>
 *
 * <p>指标数值来自父级推送的真实读数（未采到显示「—」，不伪造 0）；
 * 详情数据由指标块按需从真实画像接口补充。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import ReIcon from "@repo/ui/re-icon";
import type { MetricRow } from "./ScHostMetricsBar.types";
import { usageColor as barColor, usageLabel } from "../utils/hostMetricUi";
import HostMetricsDock from "./profile/HostMetricsDock.vue";

interface Props {
  /** 主机标识（任务栏监控详情取数用） */
  hostId?: number | null;
  /** 主机名 */
  hostName?: string;
  /** 地址:端口 */
  address?: string;
  /** 在线状态，null 表示当前尚未选择主机。 */
  online?: number | null;
  /** 延迟毫秒，null 未知，负数不可达 */
  delayMs?: number | null;
  /** 远控协议（SSH / RDP / VNC） */
  protocol?: string;
  /** CPU 使用率 % */
  cpu?: number;
  /** 内存使用率 % */
  mem?: number;
  /** 磁盘使用率 % */
  disk?: number;
  /** 内存总量 MB（概要里展示「已用 / 共」），0 表示未知 */
  memTotalMb?: number;
  /** 磁盘总量 GB（概要里展示「已用 / 共」），0 表示未知 */
  diskTotalGb?: number;
  /** 磁盘读取速率 KB/s */
  diskReadKbs?: number;
  /** 磁盘写入速率 KB/s */
  diskWriteKbs?: number;
  /** 网络接收速率 KB/s */
  netRxKbs?: number;
  /** 网络发送速率 KB/s */
  netTxKbs?: number;
  /** 是否已有 IO 数据（false 时显示「—」而不是 0） */
  hasIo?: boolean;
  /** 是否已有指标数据（false 时显示「等待采集」） */
  hasMetrics?: boolean;
  /** 系统句柄数（-1 表示取不到） */
  handleCount?: number;
  /** 根文件系统 inode 使用率（-1 表示取不到 / 平台不支持） */
  inodePercent?: number;
  /** 已用 inode 数 */
  inodeUsed?: number;
  /** 总 inode 数 */
  inodeTotal?: number;
  /** inode 统计所在的挂载点 */
  inodeMount?: string;
  /** 概要浮层内容 */
  rows?: MetricRow[];
  /** 最近真实推送或首帧采集值的来源提示。 */
  sourceText?: string;
  /** 当前主机已收到真实实时推送。 */
  sourceActive?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  hostId: null,
  hostName: "",
  address: "",
  online: 0,
  delayMs: null,
  protocol: "",
  cpu: 0,
  mem: 0,
  disk: 0,
  memTotalMb: 0,
  diskTotalGb: 0,
  diskReadKbs: 0,
  diskWriteKbs: 0,
  netRxKbs: 0,
  netTxKbs: 0,
  hasIo: false,
  hasMetrics: false,
  handleCount: -1,
  inodePercent: -1,
  inodeUsed: -1,
  inodeTotal: -1,
  inodeMount: "",
  rows: () => [],
  sourceText: "",
  sourceActive: false,
});

/** 指标被点击：交给外层打开「历史数据」（复用指标监控那套历史弹窗） */
const emit = defineEmits<{
  (e: "metric-click", kind: "cpu" | "mem" | "disk" | "diskio" | "net"): void;
}>();

/** 概要在浮层里的位置：向上展开，避免遮住状态条本身 */
const popVisible = ref(false);
const rootRef = ref<HTMLElement | null>(null);
let hideTimer: ReturnType<typeof setTimeout> | null = null;

/** 调整位置模式：收起左侧信息，把整条宽度让给指标块自由拖动 */
const adjusting = ref(false);

function showPop(): void {
  if (adjusting.value) return;
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  popVisible.value = true;
}

/** 延迟收起：鼠标从概要区移到浮层之间有一小段空隙，立刻收起会闪 */
function hidePop(): void {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    popVisible.value = false;
  }, 160);
}

function onDockHistory(kind: "cpu" | "mem" | "disk" | "diskio" | "net"): void {
  emit("metric-click", kind);
}

function onAdjustChange(on: boolean): void {
  adjusting.value = on;
  if (on) {
    popVisible.value = false;
  } else {
    nextTick(() => {
      /* 显示/隐藏左侧内容后由指标块重新测量（ResizeObserver 触发） */
    });
  }
}

function onDocDown(e: MouseEvent): void {
  if (!popVisible.value) return;
  const el = rootRef.value;
  if (el && !el.contains(e.target as Node)) popVisible.value = false;
}

onMounted(() => document.addEventListener("mousedown", onDocDown));
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocDown);
  if (hideTimer) clearTimeout(hideTimer);
});

function pctText(v: number): string {
  return `${(Math.round((Number(v) || 0) * 10) / 10).toFixed(1)}%`;
}

const delayText = computed(() => {
  const ms = props.delayMs;
  if (ms == null) return "—";
  if (ms < 0) return "不可达";
  return `${ms} ms`;
});

const delayBad = computed(() => {
  const ms = props.delayMs;
  return ms != null && (ms < 0 || ms > 200);
});

const onlineText = computed(() => (props.online === 1 ? "在线" : props.online === 0 ? "离线" : "未选择"));

/** 句柄数：只在取得到时渲染，缺失时整项不出现（不写 0，也不占一个「—」） */
const handleText = computed(() => props.handleCount.toLocaleString());

/** inode 使用率：Windows 等平台没有 inode，取不到时整项不出现 */
const inodeText = computed(() => `${props.inodePercent.toFixed(1)}%`);

/** inode 明细（hover 看已用 / 总量 / 挂载点） */
const inodeTitle = computed(() => {
  const used = props.inodeUsed >= 0 ? props.inodeUsed.toLocaleString() : "—";
  const total = props.inodeTotal >= 0 ? props.inodeTotal.toLocaleString() : "—";
  return `iNode 使用率：${used} / ${total}（${props.inodeMount || "/"}）`;
});

const handleTitle = computed(() =>
  `系统句柄数：${props.handleCount.toLocaleString()}（POSIX 为打开的文件描述符数，Windows 为各进程 HandleCount 汇总）`);

/**
 * 端口明细按行拆分（中英文逗号都可能出现）。
 *
 * @param tip 端口明细串
 */
function splitPortTip(tip: string): string[] {
  return String(tip || "")
    .split(/[,，]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * 环形图用量说明（概要里的占用率行使用）。
 *
 * @param key 指标
 */
function ringDetail(key: "cpu" | "mem" | "disk"): string {
  if (key === "mem" && props.memTotalMb > 0) {
    const total = props.memTotalMb;
    const used = (total * clampPct(props.mem)) / 100;
    return `${fmtSize(used, "MB")} / ${fmtSize(total, "MB")}`;
  }
  if (key === "disk" && props.diskTotalGb > 0) {
    const total = props.diskTotalGb;
    const used = (total * clampPct(props.disk)) / 100;
    return `${used.toFixed(1)} GB / ${total.toFixed(1)} GB`;
  }
  return key === "cpu" ? "整机平均使用率" : "";
}

/**
 * MB / GB 友好展示。
 *
 * @param v    数值
 * @param unit 原单位
 */
function fmtSize(v: number, unit: "MB" | "GB"): string {
  if (unit === "MB") {
    return v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${v.toFixed(0)} MB`;
  }
  return `${v.toFixed(1)} GB`;
}

/**
 * 百分比收敛到 0-100。
 *
 * @param v 原值
 */
function clampPct(v: number): number {
  return Math.max(0, Math.min(100, Number(v) || 0));
}

void ringDetail;
void pctText;
void usageLabel;
void barColor;
</script>

<template>
  <div ref="rootRef" class="hmb" :class="{ 'is-adjusting': adjusting }">
    <!-- 概要入口：hover 浮出原画像左侧的概要信息 -->
    <div class="hmb__summary" @mouseenter="showPop" @mouseleave="hidePop" @focusin="showPop" @focusout="hidePop">
      <span class="hmb__dot" :class="online === 1 ? 'is-on' : online === 0 ? 'is-off' : 'is-unknown'" />
      <b class="hmb__name">{{ hostName || '未选择主机' }}</b>
      <span v-if="address" class="hmb__addr">{{ address }}</span>
      <ReIcon name="InfoFilled" :size="12" class="hmb__info" />

      <transition name="hmb-pop">
        <div v-if="popVisible" class="hmb__pop" @mouseenter="showPop" @mouseleave="hidePop">
          <div class="hmb__pop-head">
            <span class="hmb__pop-title">概要信息</span>
            <span class="hmb__pop-sub">{{ hostName }}</span>
          </div>
          <div v-if="rows.length" class="hmb__pop-rows">
            <div v-for="r in rows" :key="r.label" class="hmb__pop-row" :class="{ 'is-barred': r.percent != null }">
              <span class="hmb__pop-label">{{ r.label }}</span>
              <span v-if="r.percent == null" class="hmb__pop-val" :class="{ 'is-multiline': r.value.includes('\n'), 'is-mono': r.mono, 'is-dim': r.value === '—' }">{{ r.value }}</span>
              <el-popover
                v-if="r.tip"
                placement="top"
                :width="320"
                :show-after="250"
                trigger="hover"
                popper-class="hmb-port-pop"
              >
                <template #reference>
                  <ReIcon name="View" :size="12" class="hmb__tip-ico" />
                </template>
                <div class="hmb__port-list">
                  <b>已扫描端口明细</b>
                  <p v-for="(it, i) in splitPortTip(r.tip)" :key="i">{{ it }}</p>
                </div>
              </el-popover>
              <div v-if="r.percent != null" class="hmb__pop-bar">
                <span class="hmb__pop-bar-track">
                  <i :style="{ transform: `scaleX(${clampPct(r.percent) / 100})`, background: barColor(r.percent) }" />
                </span>
                <span class="hmb__pop-bar-text" :style="{ color: barColor(r.percent) }">{{ r.percentText || pctText(r.percent) }}</span>
              </div>
            </div>
          </div>
          <div v-else class="hmb__pop-empty">暂无概要数据（等待采集通道返回）</div>
        </div>
      </transition>
    </div>

    <!-- 连接信息（隐藏于调整位置模式） -->
    <div class="hmb__meta">
      <span v-if="handleCount >= 0" class="hmb__pill is-res" :title="handleTitle">句柄 <b class="hmb__res pf-mono">{{ handleText }}</b></span>
      <span v-if="inodePercent >= 0" class="hmb__pill is-res" :title="inodeTitle">iNode <b class="hmb__res pf-mono">{{ inodeText }}</b></span>
      <span class="hmb__pill" :class="online === 1 ? 'is-ok' : online === 0 ? 'is-bad' : 'is-unknown'">{{ onlineText }}</span>
      <span class="hmb__pill" :class="{ 'is-warn': delayBad }">{{ delayText }}</span>
      <span v-if="protocol" class="hmb__pill is-proto">{{ protocol.toUpperCase() }}</span>
    </div>
    <span v-if="sourceText" class="hmb__source" :class="{ 'is-active': sourceActive }" :title="sourceText">
      <i aria-hidden="true" />{{ sourceText }}
    </span>

    <span class="hmb__spacer" />

    <!-- 右侧：任务栏监控（四样式 + 详情弹层 + 自定义 + 调整位置） -->
    <HostMetricsDock
      :host-id="hostId"
      :cpu="cpu"
      :mem="mem"
      :disk="disk"
      :mem-total-mb="memTotalMb"
      :disk-total-gb="diskTotalGb"
      :disk-read-kbs="diskReadKbs"
      :disk-write-kbs="diskWriteKbs"
      :net-rx-kbs="netRxKbs"
      :net-tx-kbs="netTxKbs"
      :has-io="hasIo"
      :has-metrics="hasMetrics"
      @history="onDockHistory"
      @adjust-change="onAdjustChange"
    />
  </div>
</template>

<style scoped>
/* 常驻状态条：贴在工作区底部（深色任务栏监控底），不与内容抢空间。
   flex-wrap: nowrap 做容器级兜底，white-space: nowrap 向下继承。 */
.hmb {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: nowrap;
  white-space: nowrap;
  min-width: 0;
  min-height: 46px;
  padding: 0 2px 0 14px;
  /* 不能用 overflow: hidden：概要浮层 .hmb__pop 是子元素，向上弹出会被整条裁掉 */
  overflow: visible;
  background: transparent;
  font-size: 12px;
  color: var(--text-primary);
}
/* 调整位置模式：左侧信息让位，指标块占用整条宽度自由拖动 */
.hmb.is-adjusting { padding-left: 6px; }
.hmb.is-adjusting .hmb__summary,
.hmb.is-adjusting .hmb__meta,
.hmb.is-adjusting .hmb__source,
.hmb.is-adjusting .hmb__spacer {
  display: none;
}

/* ===== 概要入口 ===== */
.hmb__summary {
  position: relative;
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 4px 8px;
  margin-left: -8px;
  border-radius: var(--radius-md);
  cursor: default;
  transition: background-color var(--duration-fast) var(--ease-out);
}

.hmb__summary:hover {
  background: var(--bg-hover);
}

.hmb__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: var(--el-radius-full);
}

.hmb__dot.is-on {
  background: var(--status-success);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-success) 22%, transparent);
}

.hmb__dot.is-off {
  background: var(--text-tertiary);
}

.hmb__dot.is-unknown {
  background: var(--status-warning);
}

.hmb__name {
  min-width: 0;
  overflow: hidden;
  flex: 0 1 auto;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hmb__addr {
  min-width: 0;
  overflow: hidden;
  flex: 0 100 auto;
  font-family: var(--font-mono, ui-monospace, Consolas, monospace);
  font-size: 11.5px;
  color: var(--text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hmb__info {
  flex: none;
  color: var(--text-tertiary);
}

/* ===== 概要浮层（浅色弹层，跟随主题） ===== */
.hmb__pop {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 20;
  width: 340px;
  max-height: 60vh;
  overflow-y: auto;
  padding: 12px 14px;
  background: var(--el-bg-color-overlay, var(--bg-container));
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  color: var(--el-text-color-primary, var(--text-primary));
  cursor: default;
}

.hmb__pop-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--el-border-color-lighter, var(--border-subtle));
}

.hmb__pop-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-primary, var(--text-primary));
}

.hmb__pop-sub {
  overflow: hidden;
  font-size: 11.5px;
  color: var(--el-text-color-placeholder, var(--text-tertiary));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hmb__pop-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.hmb__pop-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.hmb__pop-label {
  flex: none;
  width: 66px;
  font-size: 11.5px;
  color: var(--el-text-color-placeholder, var(--text-tertiary));
}

.hmb__pop-val {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-primary, var(--text-primary));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hmb__pop-val.is-mono { font-family: var(--font-mono, ui-monospace, Consolas, monospace); }
.hmb__pop-val.is-dim { color: var(--el-text-color-placeholder, var(--text-tertiary)); }
.hmb__pop-val.is-multiline { white-space: pre-line; text-overflow: clip; max-height: 5.6em; line-height: 1.6; }

.hmb__pop-row.is-barred { flex-wrap: nowrap; align-items: center; }

.hmb__pop-bar { display: flex; flex: 1 1 auto; min-width: 0; align-items: center; gap: 8px; }
.hmb__pop-bar-track {
  display: block;
  flex: 1 1 auto;
  min-width: 0;
  height: 7px;
  padding: 1px;
  overflow: hidden;
  background: var(--el-fill-color-light, var(--bg-fill));
  border: 1px solid var(--el-border-color-lighter, var(--border-subtle));
  border-radius: var(--el-radius-full);
}
.hmb__pop-bar-track i {
  display: block;
  width: 100%;
  height: 100%;
  transform-origin: left;
  border-radius: inherit;
  transition: transform var(--duration-metric, 0.3s) var(--ease-out), background-color var(--duration-metric, 0.3s) var(--ease-out);
}
.hmb__pop-bar-text {
  flex: none;
  font-family: var(--font-mono, ui-monospace, Consolas, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--el-text-color-secondary, var(--text-secondary));
}

.hmb__tip-ico { flex: none; cursor: help; color: var(--el-text-color-placeholder, var(--text-tertiary)); transition: color var(--duration-fast) var(--ease-out); }
.hmb__tip-ico:hover { color: var(--brand-600); }

:global(.hmb-port-pop) { max-width: 340px; }
:global(.hmb__port-list) {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--el-text-color-regular, var(--text-secondary));
  word-break: break-all;
}
:global(.hmb__port-list b) {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary, var(--text-primary));
  padding-bottom: 4px;
  border-bottom: 1px solid var(--el-border-color-lighter, var(--border-subtle));
}

.hmb__pop-empty { padding: 10px 0; font-size: 12px; color: var(--el-text-color-placeholder, var(--text-tertiary)); }

.hmb-pop-enter-active,
.hmb-pop-leave-active {
  transition: opacity var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.hmb-pop-enter-from,
.hmb-pop-leave-to { opacity: 0; transform: translateY(4px); }

/* ===== 连接信息胶囊（koi 语义令牌，明暗自适应） ===== */
.hmb__meta {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding-left: 12px;
  border-left: 1px solid var(--border-subtle);
}
.hmb__pill {
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
  border: 1px solid var(--border-subtle);
  border-radius: var(--el-radius-full);
  background: var(--bg-fill);
  color: var(--text-secondary);
}
.hmb__pill.is-ok { color: var(--status-success); }
.hmb__pill.is-bad { color: var(--status-error); }
.hmb__pill.is-warn { color: var(--status-warning); }
.hmb__pill.is-unknown { color: var(--text-tertiary); }
.hmb__pill.is-proto { color: var(--brand-600); }
.hmb__pill.is-res { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; }
.hmb__res { font-family: var(--font-mono, ui-monospace, Consolas, monospace); font-size: 11px; font-weight: 600; color: var(--text-primary); }

/* 推送状态与采集时刻 */
.hmb__source {
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption, 11px);
  font-variant-numeric: tabular-nums;
}
.hmb__source i {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--status-warning);
}
.hmb__source.is-active i { background: var(--status-success); }

/* 概要区自己吃满剩余宽度，spacer 只作固定缝 */
.hmb__spacer { flex: 0 0 auto; min-width: 4px; }

/* ===== 窄容器降级（隐藏次要信息，保住主机名与指标块，禁止溢出） ===== */
@container (max-width: 1280px) {
  .hmb__source { display: none; }
}
@container (max-width: 1180px) {
  .hmb__meta .hmb__pill.is-res { display: none; }
}
@container (max-width: 1100px) {
  .hmb__meta .hmb__pill.is-agent,
  .hmb__meta .hmb__pill.is-mute,
  .hmb__meta .hmb__pill.is-proto { display: none; }
}
@container (max-width: 1040px) {
  .hmb__meta { display: none; }
}
@container (max-width: 860px) {
  .hmb__addr { display: none; }
}
@container (max-width: 780px) {
  .hmb__summary, .hmb__spacer { display: none; }
  .hmb { padding-left: 10px; gap: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .hmb__summary, .hmb__dot, .hmb__pop-bar-track i { transition: none; }
}
</style>
