<script setup lang="ts">
/**
 * 底部通用栏 · 指标详情弹层（CPU / 内存 / 磁盘 / 网络 / GPU）。
 *
 * <p>结构对齐参考图：标题（图标+名称+副标题）→ 主读数 + 迷你趋势 → 关键事实三项
 * → 占用最高进程排行（图标+名称+占比条）→ 其余进程 → 底部动作（仅保留 查看历史）。
 * 数据全部取自主机的真实画像与进程读数；通道未提供的字段如实显示「—」。 </p>
 *
 * @author CH
 * @since 4.0.0.59
 */
import { computed } from "vue";
import ReIcon from "@repo/ui/re-icon";
import { processBrandIcon } from "../../../utils/processBrand";
import { processGlyph } from "../../../utils/processIcon";
import { fmt1, fmtBytes, fmtFreq, fmtGbFromBytes, fmtMb, fmtPct, fmtRate } from "./format";
import type { DockAdapter, DockFeedState } from "./useDockFeed";
import type { DockPopKind } from "./types";

interface Props {
  kind: DockPopKind;
  info: Record<string, any>;
  perf: Record<string, any> | null;
  metrics: {
    cpu: number; mem: number; disk: number;
    diskRead: number; diskWrite: number; netRx: number; netTx: number;
    memTotalMb: number; hasMetrics: boolean; hasIo: boolean;
  };
  feed: DockFeedState;
  liveSeries: {
    cpu: number[]; mem: number[]; diskRead: number[]; diskWrite: number[];
    netRx: number[]; netTx: number[]; gpu: number[];
  };
  adapter: DockAdapter | null;
  processCount: number | null;
  left: number;
  bottom: number;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: "history", kind: "cpu" | "mem" | "disk" | "diskio" | "net"): void;
  (e: "retry-processes"): void;
  (e: "pointer-enter"): void;
  (e: "pointer-leave"): void;
}>();

const kind = computed(() => props.kind);

const ICON: Record<DockPopKind, string> = { cpu: "Cpu", mem: "Coin", disk: "Files", net: "Share", gpu: "Monitor" };

const TITLE = computed(() => ({ cpu: "CPU", mem: "内存", disk: "磁盘", net: "网络", gpu: "GPU" }[kind.value]));

const TONE_VAR: Record<DockPopKind, string> = {
  cpu: "var(--argus-cpu)",
  mem: "var(--argus-mem)",
  disk: "var(--argus-io)",
  net: "var(--argus-net)",
  gpu: "var(--argus-gpu)",
};
const tone = computed(() => TONE_VAR[kind.value]);

/** 历史 + 本页实时采样合并后的趋势数组（无数据时为空，渲染为平线） */
function mergeSeries(histVals: number[], liveVals: number[]): number[] {
  const out: number[] = [];
  for (const v of histVals) if (Number.isFinite(v)) out.push(v);
  for (const v of liveVals) if (Number.isFinite(v)) out.push(v);
  return out.slice(-60);
}

const series = computed<number[]>(() => {
  const h = props.feed.history ?? [];
  const lv = props.liveSeries;
  switch (kind.value) {
    case "cpu": {
      const hv = h.map(p => Number(p.cpuPercent)).filter(v => Number.isFinite(v));
      return mergeSeries(hv, lv.cpu);
    }
    case "mem": {
      const hv = h.map(p => Number(p.memPercent)).filter(v => Number.isFinite(v));
      return mergeSeries(hv, lv.mem);
    }
    case "disk": {
      const hv = h.map(p => (Number(p.diskReadKbs) || 0) + (Number(p.diskWriteKbs) || 0)).filter(v => Number.isFinite(v));
      return mergeSeries(hv, lv.diskRead.map((v, i) => v + (lv.diskWrite[i] ?? 0)));
    }
    case "net": {
      const hv = h.map(p => (Number(p.netRxKb) || 0) + (Number(p.netTxKb) || 0)).filter(v => Number.isFinite(v));
      return mergeSeries(hv, lv.netRx.map((v, i) => v + (lv.netTx[i] ?? 0)));
    }
    case "gpu": {
      const hv = h.map(p => Number(p.gpuPercent)).filter(v => Number.isFinite(v));
      return mergeSeries(hv, lv.gpu);
    }
    default: return [];
  }
});

/** 小型趋势图（viewBox 100×30，非等比拉伸） */
const spark = computed(() => {
  let vals = series.value.slice(-40);
  if (!vals.length) {
    const cur = currentValue.value;
    vals = cur == null ? [] : [cur, cur];
  } else if (vals.length === 1) vals = [vals[0], vals[0]];
  if (!vals.length) return { line: "", area: "" };
  const max = Math.max(...vals, 1) * 1.12;
  const n = vals.length;
  const pts = vals.map((v, i) => {
    const x = n === 1 ? 50 : (i / (n - 1)) * 100;
    const y = 30 - Math.max(0, Math.min(1, (Number(v) || 0) / max)) * 28 - 1;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  });
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  const area = `${line} L100,30 L0,30 Z`;
  return { line, area };
});

/** 用于无历史时定标形的当前值 */
const currentValue = computed<number | null>(() => {
  switch (kind.value) {
    case "cpu": return props.metrics.hasMetrics ? props.metrics.cpu : null;
    case "mem": return props.metrics.hasMetrics ? props.metrics.mem : null;
    case "disk": return props.metrics.hasIo ? props.metrics.diskRead + props.metrics.diskWrite : null;
    case "net": return (props.metrics.netRx || 0) + (props.metrics.netTx || 0);
    case "gpu": return gpuInfo.value?.usage ?? null;
    default: return null;
  }
});

/* ---------- 各指标详情内容 ---------- */

const cpuSub = computed(() => String(props.info.cpuName ?? "").trim()
  || (props.info.cpuCores || props.perf?.cpu?.logicalCores ? `${props.perf?.cpu?.logicalCores ?? props.info.cpuCores} 核处理器` : ""));

const cpuFacts = computed(() => {
  const powerW = props.info.cpuPowerW ?? props.perf?.cpu?.powerW ?? null;
  return [
    { label: "温度", value: props.info.cpuTempC == null ? "—" : `${fmt1(props.info.cpuTempC)} °C` },
    { label: "频率", value: props.info.cpuFreqMhz != null ? fmtFreq(props.info.cpuFreqMhz) : fmtFreq(props.perf?.cpu?.baseMhz) },
    { label: "功耗", value: powerW == null ? "—" : `${fmt1(powerW)} W` },
  ];
});

const memTotalMb = computed(() => Number(props.metrics.memTotalMb) || Number(props.info.memoryTotalMb) || 0);
const memUsedMb = computed(() => {
  const direct = Number(props.info.memoryUsedMb);
  if (Number.isFinite(direct) && direct >= 0) return direct;
  return memTotalMb.value > 0 ? (memTotalMb.value * Math.max(0, Math.min(100, props.metrics.mem))) / 100 : 0;
});
const memFacts = computed(() => {
  const pm = props.perf?.memory ?? null;
  const availBytes = Number(pm?.availableBytes);
  const committedBytes = Number(pm?.committedBytes);
  const avail = Number.isFinite(availBytes) && availBytes >= 0
    ? fmtGbFromBytes(availBytes)
    : (memTotalMb.value > 0 ? fmtMb(Math.max(0, memTotalMb.value - memUsedMb.value)) : "—");
  return [
    { label: "用量", value: memUsedMb.value ? fmtMb(memUsedMb.value) : "—" },
    { label: "可用", value: avail },
    { label: "已提交", value: Number.isFinite(committedBytes) && committedBytes > 0 ? fmtGbFromBytes(committedBytes) : "—" },
  ];
});

const diskInfo = computed(() => {
  const list: any[] = Array.isArray(props.perf?.disks) ? props.perf!.disks : [];
  if (!list.length) return null;
  return [...list].sort((a, b) => (Number(b?.activePercent) || 0) - (Number(a?.activePercent) || 0))[0];
});
const diskSub = computed(() => {
  const d = diskInfo.value;
  if (!d) return "";
  const vols = Array.isArray(d.volumes) ? d.volumes.filter(Boolean).slice(0, 6).join(" ") : "";
  const model = String(d.model ?? "").trim();
  if (vols && model) return `最繁忙: ${vols} · ${model}`;
  return vols ? `最繁忙: ${vols}` : model ? String(model) : "";
});
const diskFacts = computed(() => {
  const temp = diskInfo.value?.temperatureC;
  return [
    { label: "读取", value: fmtRate(props.metrics.hasIo ? props.metrics.diskRead : null) },
    { label: "写入", value: fmtRate(props.metrics.hasIo ? props.metrics.diskWrite : null) },
    { label: "温度", value: temp == null ? "—" : `${fmt1(temp)} °C` },
  ];
});

const netAdapter = computed<DockAdapter | null>(() => props.adapter);
const netLabel = computed(() => netAdapter.value?.label || "网络");
const netFacts = computed(() => {
  const a = netAdapter.value;
  const typeText = a
    ? (a.label.startsWith("WLAN") ? "无线局域网" : a.label.startsWith("以太网") ? "有线以太网" : a.label)
    : "全部网卡";
  return [
    { label: "连接", value: a?.label ?? "全部网卡" },
    { label: "类型", value: typeText },
    { label: "链路速度", value: a?.speed ? a.speed : "—" },
  ];
});

const gpuInfo = computed<{ name: string; usage: number | null; vmem: number | null; driver: string } | null>(() => {
  const g: any = Array.isArray(props.perf?.gpus) ? props.perf!.gpus[0] : null;
  const name = String(g?.name ?? props.info.gpu ?? "").trim();
  if (!g && !name) return null;
  const usageNum = g?.usagePercent ?? props.info.gpuPercent ?? null;
  const used = g?.memoryUsed;
  const shared = g?.sharedUsed;
  const vmem = (Number.isFinite(Number(used)) || Number.isFinite(Number(shared)))
    ? (Number(used) || 0) + (Number(shared) || 0)
    : null;
  return {
    name: name || "GPU",
    usage: usageNum == null || !Number.isFinite(Number(usageNum)) ? null : Number(usageNum),
    vmem,
    driver: String(g?.driverVersion ?? "").trim(),
  };
});
const gpuFacts = computed(() => {
  const g = gpuInfo.value;
  const engines: any[] = Array.isArray((props.perf?.gpus as any[])?.[0]?.engines) ? (props.perf!.gpus[0].engines as any[]) : [];
  const top = [...engines].sort((a, b) => (Number(b?.utilization) || 0) - (Number(a?.utilization) || 0))[0];
  return [
    { label: "显存", value: g?.vmem == null ? "—" : fmtBytes(g.vmem) },
    { label: "引擎", value: top ? `${top.type ?? ""} ${fmtPct(top.utilization)}`.trim() : "—" },
    { label: "驱动", value: g?.driver || "—" },
  ];
});

/* ---------- 主读数 ---------- */
const big = computed(() => {
  switch (kind.value) {
    case "cpu": return { value: props.metrics.hasMetrics ? fmtPct(props.metrics.cpu) : "—", unit: "利用率" };
    case "mem": return { value: props.metrics.hasMetrics ? fmtPct(props.metrics.mem) : "—", unit: "占比" };
    case "disk": return {
      value: diskInfo.value?.activePercent == null ? "—" : fmtPct(diskInfo.value.activePercent),
      unit: "活动时间",
    };
    case "net": return { value: `↓ ${fmtRate(props.metrics.netRx)}`, unit: `↑ ${fmtRate(props.metrics.netTx)}` };
    case "gpu": return { value: gpuInfo.value?.usage == null ? "—" : fmtPct(gpuInfo.value.usage), unit: "利用率" };
    default: return { value: "—", unit: "" };
  }
});

/* ---------- 占用最高（进程排行） ---------- */

function procIcon(name: string): string {
  const brand = processBrandIcon(name);
  if (brand) return brand;
  const glyph = processGlyph(name);
  if (glyph) return glyph;
  return "";
}
function procInitial(name: string): string {
  return (name || "?").trim().charAt(0).toUpperCase() || "?";
}

interface TopRow {
  name: string;
  count: number;
  valueText: string;
  readText?: string;
  writeText?: string;
  barPct: number;
  twoCols: boolean;
}

const topTitle = computed(() => {
  switch (kind.value) {
    case "disk": return { left: "占用最高", right: ["读取", "写入"] };
    case "net": return { left: "占用最高", right: ["接收", "发送"] };
    case "mem": return { left: "占用最高", right: ["内存"] };
    default: return { left: "占用最高", right: ["CPU"] };
  }
});

const topBlock = computed<{
  rows: TopRow[];
  restLabel: string;
  restText: string;
  note: string;
  loading: boolean;
  error: string;
}>(() => {
  const loading = props.feed.processesLoading && !props.feed.processes.length;
  const error = props.feed.processesError && !props.feed.processes.length ? props.feed.processesError : "";
  const base = { rows: [] as TopRow[], restLabel: "", restText: "", note: "", loading, error };
  if (loading || error) return base;
  const procs = props.feed.processes || [];
  if (!procs.length) return { ...base, note: props.feed.processesLoading ? "" : "暂无进程读数" };

  // 网络：只有在进程读数真的带分进程网络字段时才排行，否则如实说明通道未提供
  if (kind.value === "net") {
    const hasNet = procs.some(p => Number.isFinite(Number(p.networkRxKb)) && p.networkRxKb != null
      || Number.isFinite(Number(p.networkTxKb)) && p.networkTxKb != null);
    if (!hasNet) {
      return { ...base, note: "当前采集通道未提供进程级网络速率（仅整机合计）" };
    }
  }
  if (kind.value === "gpu") {
    return { ...base, note: "当前采集通道未提供进程级 GPU 利用率" };
  }

  const bucket = new Map<string, { name: string; count: number; cpu: number; mem: number; r: number; w: number; nRx: number; nTx: number }>();
  for (const p of procs) {
    const name = String(p.name ?? p.process ?? "").trim();
    if (!name) continue;
    if (/^(idle|system idle process|系统空闲进程)$/i.test(name)) continue;
    let b = bucket.get(name);
    if (!b) {
      b = { name, count: 0, cpu: 0, mem: 0, r: 0, w: 0, nRx: 0, nTx: 0 };
      bucket.set(name, b);
    }
    b.count += 1;
    if (kind.value === "cpu") b.cpu += Number(p.cpu ?? p.cpuPercent ?? 0) || 0;
    else if (kind.value === "mem") b.mem += Number(p.memory ?? p.memMb ?? 0) || 0;
    else if (kind.value === "disk") {
      b.r += Number(p.ioReadBytes ?? 0) || 0;
      b.w += Number(p.ioWriteBytes ?? 0) || 0;
    } else if (kind.value === "net") {
      b.nRx += Number(p.networkRxKb ?? 0) || 0;
      b.nTx += Number(p.networkTxKb ?? 0) || 0;
    }
  }
  const items = [...bucket.values()];
  const weight = (b: typeof items[number]): number => {
    switch (kind.value) {
      case "cpu": return b.cpu;
      case "mem": return b.mem;
      case "disk": return b.r + b.w;
      case "net": return b.nRx + b.nTx;
      default: return 0;
    }
  };
  const sorted = items.filter(b => weight(b) > 0).sort((a, b) => weight(b) - weight(a));
  const top = sorted.slice(0, 5);
  const rest = sorted.slice(5);
  const maxW = top.length ? weight(top[0]) : 0;
  const totalCount = Math.max(Number(props.processCount) || 0, sorted.length);
  const fmtVal = (b: typeof items[number]): string => {
    switch (kind.value) {
      case "cpu": return fmtPct(b.cpu);
      case "mem": return fmtMb(b.mem);
      default: return "";
    }
  };
  const rows: TopRow[] = top.map(b => ({
    name: b.name,
    count: b.count,
    valueText: fmtVal(b),
    readText: kind.value === "disk" ? fmtBytes(b.r) : kind.value === "net" ? fmtRate(b.nRx) : undefined,
    writeText: kind.value === "disk" ? fmtBytes(b.w) : kind.value === "net" ? fmtRate(b.nTx) : undefined,
    barPct: maxW > 0 ? Math.max(3, Math.round((weight(b) / maxW) * 100)) : 0,
    twoCols: kind.value === "disk" || kind.value === "net",
  }));

  let restText = "";
  if (rest.length) {
    if (kind.value === "cpu") restText = fmtPct(rest.reduce((s, b) => s + b.cpu, 0));
    else if (kind.value === "mem") {
      // 优先用整机已用内存减去前 5 名之和，口径与任务管理器一致；否则用其余进程读数之和
      const topSum = top.reduce((s, b) => s + b.mem, 0);
      const restMb = memUsedMb.value > 0 ? Math.max(0, memUsedMb.value - topSum) : rest.reduce((s, b) => s + b.mem, 0);
      restText = fmtMb(restMb);
    } else if (kind.value === "disk") restText = fmtBytes(rest.reduce((s, b) => s + b.r + b.w, 0));
    else if (kind.value === "net") restText = fmtRate(rest.reduce((s, b) => s + b.nRx + b.nTx, 0));
  }
  const restCount = Math.max(0, totalCount - top.length);
  const restLabel = restCount > 0 && restText ? `其余 ${restCount} 个进程` : "";
  return {
    rows,
    restLabel,
    restText,
    note: kind.value === "net" ? "应用速率按全部网卡合计。" : "",
    loading: false,
    error: "",
  };
});

const canHistory = computed(() => kind.value !== "gpu");
const historyKind = computed<"cpu" | "mem" | "disk" | "diskio" | "net">(() => {
  switch (kind.value) {
    case "cpu": return "cpu";
    case "mem": return "mem";
    case "disk": return "diskio";
    case "net": return "net";
    default: return "cpu";
  }
});
</script>

<template>
  <div
    class="mdp"
    role="dialog"
    :aria-label="`${TITLE} 详情`"
    :style="{ left: left + 'px', bottom: bottom + 'px', '--mdp-tone': tone }"
    @mouseenter="emit('pointer-enter')"
    @mouseleave="emit('pointer-leave')"
  >
    <header class="mdp__head">
      <ReIcon :name="ICON[kind]" :size="15" class="mdp__ico" />
      <strong class="mdp__title">{{ TITLE }}</strong>
      <span class="mdp__sub" :title="kind === 'cpu' ? cpuSub : kind === 'mem' ? '' : kind === 'disk' ? diskSub : kind === 'net' ? (netAdapter?.fullName ?? '全部网卡') : gpuInfo?.name">
        {{ kind === 'cpu' ? cpuSub : kind === 'mem' ? '' : kind === 'disk' ? diskSub : kind === 'net' ? (netAdapter?.fullName ?? '全部网卡') : gpuInfo?.name }}
      </span>
      <span v-if="kind === 'mem' && memTotalMb > 0" class="mdp__unit">{{ fmtMb(memTotalMb) }}</span>
    </header>

    <div class="mdp__big">
      <div class="mdp__big-text">
        <b class="mdp__big-val pf-mono">{{ big.value }}</b>
        <span class="mdp__big-unit">{{ big.unit }}</span>
      </div>
      <svg class="mdp__spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
        <path v-if="spark.area" :d="spark.area" class="mdp__spark-area" />
        <path v-if="spark.line" :d="spark.line" class="mdp__spark-line" />
      </svg>
    </div>

    <dl class="mdp__facts">
      <div v-for="f in (kind === 'cpu' ? cpuFacts : kind === 'mem' ? memFacts : kind === 'disk' ? diskFacts : kind === 'net' ? netFacts : gpuFacts)" :key="f.label">
        <dt>{{ f.label }}</dt>
        <dd class="pf-mono" :title="f.value">{{ f.value }}</dd>
      </div>
    </dl>

    <section class="mdp-top">
      <header class="mdp-top__head">
        <span>{{ topTitle.left }}</span>
        <span class="mdp-top__cols">
          <template v-if="topTitle.right.length === 2">
            <span>{{ topTitle.right[0] }}</span><span>{{ topTitle.right[1] }}</span>
          </template>
          <template v-else>{{ topTitle.right[0] }}</template>
        </span>
      </header>
      <p v-if="topBlock.note" class="mdp-top__note">{{ topBlock.note }}</p>

      <div v-if="topBlock.loading" class="mdp-top__skeleton" aria-busy="true">
        <i v-for="n in 4" :key="n" />
        <span>正在读取进程列表…</span>
      </div>
      <div v-else-if="topBlock.error" class="mdp-top__msg">
        进程读数读取失败：{{ topBlock.error }}
        <button type="button" class="mdp-link" @click="emit('retry-processes')">重试</button>
      </div>
      <template v-else>
        <ul v-if="topBlock.rows.length" class="mdp-top__list">
          <li v-for="r in topBlock.rows" :key="r.name" class="mdp-top__row">
            <span class="mdp-top__ico" :title="r.name">
              <span v-if="procIcon(r.name)" class="mdp-top__ico-svg" v-html="procIcon(r.name)" />
              <template v-else>{{ procInitial(r.name) }}</template>
            </span>
            <div class="mdp-top__main">
              <div class="mdp-top__line">
                <span class="mdp-top__name" :title="r.name">{{ r.name }}<small v-if="r.count > 1"> ×{{ r.count }}</small></span>
                <span v-if="r.twoCols" class="mdp-top__vals">
                  <b class="pf-mono">{{ r.readText }}</b><b class="pf-mono">{{ r.writeText }}</b>
                </span>
                <b v-else class="mdp-top__val pf-mono">{{ r.valueText }}</b>
              </div>
              <span class="mdp-top__track"><i :style="{ width: r.barPct + '%' }" /></span>
            </div>
          </li>
        </ul>
        <p v-else-if="topBlock.note === ''" class="mdp-top__msg">暂无进程读数</p>
        <div v-if="topBlock.restLabel" class="mdp-top__rest">
          <span>{{ topBlock.restLabel }}</span><span class="pf-mono">{{ topBlock.restText }}</span>
        </div>
      </template>
    </section>

    <footer v-if="canHistory" class="mdp__foot">
      <button type="button" class="mdp__act" @click="emit('history', historyKind)">
        <ReIcon name="Clock" :size="14" />查看历史
      </button>
      <span class="mdp__meta">{{ feed.processesLoading && feed.processes.length ? '进程读数更新中…' : '' }}</span>
    </footer>
  </div>
</template>

<style scoped lang="scss">
.mdp {
  position: fixed;
  z-index: 3200;
  width: 320px;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  padding: 12px 14px 10px;
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: 10px;
  background: var(--el-bg-color-overlay, var(--bg-container));
  box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 0.18));
  color: var(--el-text-color-primary, var(--text-primary));
  font-size: 12px;
}

.mdp__head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.mdp__ico { color: var(--mdp-tone); flex: none; }
.mdp__title { font-size: 13px; font-weight: 600; flex: none; }
.mdp__sub {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary, var(--text-secondary));
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mdp__unit { margin-left: auto; flex: none; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 11px; }

.mdp__big {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin-top: 8px;
}
.mdp__big-text { display: flex; align-items: baseline; gap: 6px; flex: 0 0 auto; }
.mdp__big-val { font-size: 26px; font-weight: 700; line-height: 1; letter-spacing: -0.01em; }
.mdp__big-unit { color: var(--el-text-color-secondary, var(--text-secondary)); font-size: 11.5px; white-space: nowrap; }
.mdp__spark { flex: 1 1 auto; min-width: 64px; height: 34px; overflow: visible; }
.mdp__spark-line { fill: none; stroke: var(--mdp-tone); stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.mdp__spark-area { fill: var(--mdp-tone); opacity: 0.16; stroke: none; }

.mdp__facts {
  display: flex;
  gap: 6px;
  margin: 10px 0 0;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--el-border-color-lighter, var(--border-subtle));
}
.mdp__facts > div { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mdp__facts dt { font-size: 11px; color: var(--el-text-color-placeholder, var(--text-tertiary)); white-space: nowrap; }
.mdp__facts dd { margin: 0; font-size: 12px; font-weight: 600; color: var(--el-text-color-primary, var(--text-primary)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.mdp-top { padding-top: 8px; }
.mdp-top__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--el-text-color-secondary, var(--text-secondary));
  font-size: 11.5px;
  font-weight: 600;
}
.mdp-top__cols { display: inline-flex; gap: 12px; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-weight: 400; }
.mdp-top__cols span { min-width: 46px; text-align: right; }
.mdp-top__note { margin: 4px 0 0; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 11px; }

.mdp-top__skeleton { display: flex; flex-direction: column; gap: 6px; padding: 8px 0 2px; }
.mdp-top__skeleton i { display: block; height: 22px; border-radius: 6px; background: var(--el-fill-color-light, var(--bg-subtle)); }
.mdp-top__skeleton span { color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 11px; }
.mdp-top__msg { margin: 8px 0 0; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 11.5px; line-height: 1.6; }
.mdp-link { margin-left: 4px; padding: 0; border: 0; background: transparent; color: var(--brand-600, var(--el-color-primary)); font: inherit; cursor: pointer; text-decoration: underline; }

.mdp-top__list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.mdp-top__row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mdp-top__ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  overflow: hidden;
  color: var(--el-text-color-secondary, var(--text-secondary));
  font-size: 11px;
  font-weight: 600;
}
.mdp-top__ico :deep(svg) { width: 16px; height: 16px; }
.mdp-top__main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.mdp-top__line { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.mdp-top__name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--el-text-color-primary, var(--text-primary)); }
.mdp-top__name small { color: var(--el-text-color-placeholder, var(--text-tertiary)); }
.mdp-top__val { flex: none; font-size: 11.5px; font-weight: 600; color: var(--el-text-color-primary, var(--text-primary)); }
.mdp-top__vals { flex: none; display: inline-flex; gap: 12px; }
.mdp-top__vals b { min-width: 46px; text-align: right; font-size: 11px; font-weight: 600; color: var(--el-text-color-primary, var(--text-primary)); }
.mdp-top__track { display: block; height: 3px; border-radius: 999px; background: var(--el-fill-color, var(--bg-subtle)); overflow: hidden; }
.mdp-top__track i { display: block; height: 100%; border-radius: inherit; background: var(--mdp-tone); transition: width 0.2s ease; }
.mdp-top__rest { display: flex; justify-content: space-between; margin-top: 8px; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 11.5px; }

.mdp__foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--el-border-color-lighter, var(--border-subtle));
}
.mdp__act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--el-text-color-secondary, var(--text-secondary));
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.mdp__act:hover { color: var(--brand-600, var(--el-color-primary)); }
.mdp__meta { margin-left: auto; color: var(--el-text-color-placeholder, var(--text-tertiary)); font-size: 10.5px; }
</style>
