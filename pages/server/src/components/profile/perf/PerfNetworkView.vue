<script setup lang="ts">
/**
 * 网卡视图（参考图 7）：吞吐量曲线（接收实线 / 发送虚线）+ 接收 / 发送 / 连接类型 /
 * 链路速度 / IPv4 / IPv6 / 物理地址。
 *
 * <p>数据来源：perf 性能扩展快照的 nets（Win32_PerfFormattedData_Tcpip_NetworkInterface 每接口收发速率，
 * 按接口名对齐）+ 采样缓冲的每接口历史（hist.netRxByName / netTxByName）；没有该接口计数时，
 * 主网卡退回整机速率并注明「全机合计」，其余网卡显示「—」；未连接的网卡不显示吞吐量。</p>
 */
import { computed, ref } from "vue";
import { message } from "@repo/core";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries } from "./types";
import type { PerfHist, PerfInfo, PerfNetDetail, PerfNicRow, PerfSample, PerfSnapshot } from "./usePerfFeed";
import {
  MISSING,
  fin,
  fmtAgo,
  fmtBitrate,
  fmtLinkSpeed,
  fmtMac,
  fmtRate,
  fmtSpan,
  niceTop,
} from "./format";

const props = withDefaults(defineProps<{
  nic: PerfNicRow;
  titleText: string;
  primary?: boolean;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  /** perf 性能扩展快照（nets：每接口收发速率） */
  snap?: PerfSnapshot | null;
}>(), { primary: false, snap: null });

const spanText = computed(() => fmtSpan(props.spanSec));
const model = computed(() => String(props.nic.displayName || props.nic.name || "").trim());
const up = computed(() => String(props.nic.status ?? "").toUpperCase() === "UP");

/** 快照里当前网卡的计数器行（按接口名对齐 displayName） */
const ownNet = computed<PerfNetDetail | null>(() => {
  const key = model.value.trim().toLowerCase();
  if (!key) return null;
  for (const n of props.snap?.nets ?? []) {
    if (String(n?.name ?? "").trim().toLowerCase() === key) return n;
  }
  return null;
});
/** 采样缓冲里当前网卡的历史键（没有则空串） */
const ownKey = computed(() => {
  const key = model.value.trim().toLowerCase();
  if (!key) return "";
  for (const k of Object.keys(props.hist.netRxByName)) {
    if (k.trim().toLowerCase() === key) return k;
  }
  return "";
});

/** 曲线数据源：本网卡历史优先；没有本网卡计数的主网卡退回整机历史；其余为空（不画假曲线） */
const rxHist = computed<PerfSample[]>(() => {
  if (ownKey.value) return props.hist.netRxByName[ownKey.value] ?? [];
  if (!ownNet.value && props.primary) return props.hist.netRx;
  return [];
});
const txHist = computed<PerfSample[]>(() => {
  if (ownKey.value) return props.hist.netTxByName[ownKey.value] ?? [];
  if (!ownNet.value && props.primary) return props.hist.netTx;
  return [];
});

/** 吞吐量口径题注：单网卡计数 / 全机合计 */
const scopeText = computed(() => {
  if (ownNet.value || ownKey.value) return "单网卡计数";
  return props.primary ? "全机合计" : "";
});

/** 当前读数：未连接不显示；有单卡计数用单卡，否则主网卡用整机速率兜底 */
const rx = computed<number | null>(() => {
  if (!up.value) return null;
  if (ownNet.value && fin(ownNet.value.rxKbps)) return ownNet.value.rxKbps;
  if (!ownKey.value && props.primary && fin(props.info.networkRxKb)) return props.info.networkRxKb;
  return null;
});
const tx = computed<number | null>(() => {
  if (!up.value) return null;
  if (ownNet.value && fin(ownNet.value.txKbps)) return ownNet.value.txKbps;
  if (!ownKey.value && props.primary && fin(props.info.networkTxKb)) return props.info.networkTxKb;
  return null;
});
const hasTraffic = computed(() => up.value && (rxHist.value.length > 0 || txHist.value.length > 0));

const connType = computed(() => {
  const name = model.value;
  if (/wi-fi direct/i.test(name)) return "虚拟网卡";
  if (/wireless|wlan|wi-fi|802\.11/i.test(name)) return "WLAN";
  if (/bluetooth/i.test(name)) return "蓝牙网络";
  if (/vpn/i.test(name)) return "VPN";
  if (/gbe|ethernet|以太网/i.test(name)) return "以太网";
  return MISSING;
});

const link = computed(() => fmtLinkSpeed(props.nic.speed));

const series = computed<ChartSeries[]>(() => [
  { values: rxHist.value.map(s => s.v), color: "var(--argus-net)", fill: true },
  { values: txHist.value.map(s => s.v), color: "var(--argus-net)", dashed: true, fill: false },
]);

/** 量程上限（与曲线同一口径：按数据峰值取整） */
const yMaxText = computed(() => {
  if (!hasTraffic.value) return "";
  let peak = 0;
  for (const s of rxHist.value) if (s.v != null) peak = Math.max(peak, s.v);
  for (const s of txHist.value) if (s.v != null) peak = Math.max(peak, s.v);
  return fmtRate(niceTop(peak * 1.05));
});

function netTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const r = rxHist.value[idx]?.v;
  const t = txHist.value[idx]?.v;
  return [
    ago,
    `— 接收 ${fin(r) ? `${fmtRate(r)} (${fmtBitrate(r)})` : MISSING}`,
    `-- 发送 ${fin(t) ? `${fmtRate(t)} (${fmtBitrate(t)})` : MISSING}`,
  ];
}

const stats = computed(() => [
  { title: "接收", value: rx.value != null ? fmtRate(rx.value) : MISSING, note: rx.value != null ? fmtBitrate(rx.value) : "", cls: "" },
  { title: "发送", value: tx.value != null ? fmtRate(tx.value) : MISSING, note: tx.value != null ? fmtBitrate(tx.value) : "", cls: "" },
  { title: "连接类型", value: connType.value, note: up.value ? "" : "已断开", cls: "" },
  { title: "链路速度", value: link.value.main, note: link.value.note, cls: "" },
  { title: "IPv4 地址", value: String(props.nic.ipv4 || "").trim() || MISSING, note: "", cls: "is-addr" },
  { title: "IPv6 地址", value: String(props.nic.ipv6 || "").trim() || MISSING, note: "", cls: "is-long" },
  { title: "物理地址", value: fmtMac(props.nic.mac), note: "", cls: "is-addr", copy: fmtMac(props.nic.mac) },
]);

const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

/** 复制物理地址（剪贴板不可用时提示手动选择） */
async function onCopy(text: string): Promise<void> {
  if (!text || text === MISSING) return;
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copied.value = false; }, 1200);
    message.success("已复制物理地址");
  } catch {
    message.warning("复制失败，请手动选择文本复制");
  }
}
</script>

<template>
  <div class="pv net-view">
    <PerfHead :title="titleText" :model="model" />

    <!-- 吞吐量 -->
    <div class="pv-frame net-chart" :style="{ '--tone': 'var(--argus-net)' }">
      <div class="pv-frame__cap">
        <span class="pv-frame__label">吞吐量<small v-if="scopeText">{{ scopeText }}</small></span>
        <span class="pv-frame__value">{{ rx != null ? fmtRate(rx) : MISSING }}<small v-if="rx != null">接收</small></span>
      </div>
      <div v-if="hasTraffic" class="pv-plot">
        <span v-if="yMaxText" class="pv-frame__ymax">{{ yMaxText }}</span>
        <PerfChart
          :series="series"
          :times="hist.times"
          :height="186"
          :tooltip="netTip"
          aria-label="网卡吞吐量曲线"
        />
        <div class="pv-frame__axis">
          <span>{{ spanText }}</span>
          <span class="pv-frame__legend">
            <span><i :style="{ color: 'var(--argus-net)' }"></i>接收</span>
            <span><i class="is-dashed" :style="{ color: 'var(--argus-net)' }"></i>发送</span>
          </span>
        </div>
      </div>
      <template v-else>
        <p class="pv-empty net-empty">{{ up ? "通道未提供单网卡吞吐量" : "网卡未连接，无吞吐量" }}</p>
        <div class="pv-frame__axis">
          <span>{{ spanText }}</span>
          <span class="pv-frame__legend">
            <span><i :style="{ color: 'var(--argus-net)' }"></i>接收</span>
            <span><i class="is-dashed" :style="{ color: 'var(--argus-net)' }"></i>发送</span>
          </span>
        </div>
      </template>
    </div>

    <!-- 读数 -->
    <div class="pv-stats">
      <div class="pv-figures net-figures">
        <div v-for="s in stats" :key="s.title" class="pv-stat">
          <span class="pv-stat__title">{{ s.title }}</span>
          <span class="pv-stat__value" :class="s.cls">
            {{ s.value }}<small v-if="s.copy && s.copy !== MISSING && s.value !== MISSING" class="net-copy-wrap">
              <button type="button" class="pv-copy" :title="copied ? '已复制' : '复制物理地址'" aria-label="复制物理地址" @click="onCopy(s.copy)">
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <rect x="5.2" y="5.2" width="8" height="8" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3" />
                  <path d="M3 10.6V4.2c0-.9.7-1.6 1.6-1.6h6.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
                </svg>
              </button>
            </small>
          </span>
          <span v-if="s.note" class="pv-stat__note">{{ s.note }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

.net-chart { margin-bottom: 2px; }
.net-empty { min-height: 150px; }
.net-figures { grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); }
.net-figures .pv-stat__value.is-addr { font-size: 16px; letter-spacing: 0.01em; }
.net-figures .pv-stat__value.is-long {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  white-space: normal;
  overflow-wrap: anywhere;
  padding-top: 4px;
}
.net-copy-wrap { display: inline-flex; align-items: center; }
.net-copy-wrap .pv-copy { width: 18px; height: 18px; margin-left: 2px; }
</style>
