<script setup lang="ts">
/**
 * 主机底部状态栏 · 实时指标块（复刻 Argus 底栏右侧）。
 *
 * <p>四块：CPU / 内存 / 磁盘 / 网络。每块显示一个主读数与一个副读数；悬停或键盘聚焦
 * 时在上方弹出详情浮层（大读数 + 迷你趋势 + 处理器温度/频率/功耗 + 占用最高的进程 +
 * 跳转动作）。底栏高度不变，本组件只占右侧一小段。</p>
 *
 * <p>所有数值都来自父级已有的实时 ref；通道给不出的（如 GPU、每网卡速率）不臆造：
 * 浮层里对应项写「通道未提供」或整块不显示。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref } from "vue";
import { clampPct, fmt1, fmtRate, type PerfModel } from "./perf-detail/model";

const props = withDefaults(defineProps<{
  model: PerfModel;
  /** 当前进程快照（用于「占用最高」列表） */
  processes?: Record<string, any>[];
  /** 最近一次采集时刻文本 */
  lastCollectText?: string;
  /** 推送是否在跟随实时 */
  live?: boolean;
}>(), { processes: () => [], lastCollectText: "", live: false });

const emit = defineEmits<{
  (e: "open-performance"): void;
  (e: "open-history"): void;
}>();

type TileKey = "cpu" | "mem" | "disk" | "net";

const active = ref<TileKey | null>(null);
const popPos = ref({ left: 0, bottom: 0, width: 300 });

/** 打开浮层并把固定定位算到当前块上方（底栏贴底，必须向上弹出） */
function openTile(key: TileKey, event: Event): void {
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const width = 320;
  const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - width - 8));
  popPos.value = { left, bottom: window.innerHeight - r.top + 6, width };
  active.value = key;
}
function closeTile(): void {
  active.value = null;
}

/** 迷你趋势点（最近 48 个采样，归一化到 0-100） */
function sparkPoints(hist: number[] | undefined): string {
  const list = (hist ?? []).slice(-48);
  if (list.length < 2) return "";
  const max = Math.max(...list, 1);
  const step = 100 / (list.length - 1);
  return list
    .map((v, i) => `${(i * step).toFixed(1)},${(100 - Math.max(0, Math.min(100, (Number(v) / max) * 100))).toFixed(1)}`)
    .join(" ");
}

/** 进程读数取值（不同接口字段名不同，这里只认已存在的键） */
function procCpu(p: Record<string, any>): number {
  return Number(p.cpu ?? p.cpuPercent ?? 0) || 0;
}
function procMemMb(p: Record<string, any>): number {
  return Number(p.memory ?? p.memMb ?? 0) || 0;
}
function procDisk(p: Record<string, any>): number {
  return (Number(p.ioReadBytes ?? 0) || 0) + (Number(p.ioWriteBytes ?? 0) || 0);
}
function procNet(p: Record<string, any>): number {
  return (Number(p.netRxKb ?? 0) || 0) + (Number(p.netTxKb ?? 0) || 0);
}

/** 某一指标占用最高的前 N 个进程（同名合并）+ 其余合计 */
function topProcesses(key: TileKey, limit = 5): { rows: Array<{ name: string; count: number; value: string }>; restLabel: string; restValue: string } {
  const pick = key === "cpu" ? procCpu : key === "mem" ? procMemMb : key === "disk" ? procDisk : procNet;
  const buckets = new Map<string, { count: number; value: number }>();
  for (const p of props.processes || []) {
    const name = String(p.name ?? p.process ?? "").trim();
    if (!name) continue;
    // 「空闲进程」在任务管理器里不计入占用排行（它恒占满剩余 CPU），列进来会顶掉真实大户
    if (/^(idle|system idle process|系统空闲进程)$/i.test(name)) continue;
    const v = pick(p);
    if (!(v > 0)) continue;
    const cur = buckets.get(name);
    if (cur) {
      cur.count += 1;
      cur.value += v;
    } else {
      buckets.set(name, { count: 1, value: v });
    }
  }
  const sorted = [...buckets.entries()].sort((a, b) => b[1].value - a[1].value);
  const top = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  const fmt = (v: number): string =>
    key === "cpu" ? `${fmt1(v)}%` : key === "mem" ? `${fmt1(v / 1024)} GB` : fmtRate(v / 1024);
  const restSum = rest.reduce((s, [, b]) => s + b.value, 0);
  return {
    rows: top.map(([name, b]) => ({ name, count: b.count, value: fmt(b.value) })),
    restLabel: rest.length ? `其余 ${rest.length} 个进程` : "",
    restValue: rest.length ? fmt(restSum) : "",
  };
}

/* ---------- 四块的读数与浮层内容 ---------- */

const cpu = computed(() => ({
  pct: props.model.cpuUsage == null ? null : clampPct(props.model.cpuUsage),
  temp: props.model.cpuTempC,
  freq: props.model.cpuFreqMhz,
  power: props.model.cpuPowerW,
  core: props.model.cpuCores,
}));

const mem = computed(() => ({
  pct: props.model.memPercent == null ? null : clampPct(props.model.memPercent),
  used: props.model.memUsedMb,
  total: props.model.memTotalMb,
}));

const disk = computed(() => ({ read: props.model.diskReadKbs, write: props.model.diskWriteKbs }));
const net = computed(() => ({ rx: props.model.netRxKb, tx: props.model.netTxKb }));

const tiles = computed<Array<{ key: TileKey; label: string; value: string; sub: string; tone: "" | "warn" | "bad" }>>(() => {
  const toneOf = (pct: number | null): "" | "warn" | "bad" => (pct == null ? "" : pct >= 95 ? "bad" : pct >= 85 ? "warn" : "");
  return [
    { key: "cpu", label: "CPU", value: cpu.value.pct == null ? "—" : `${fmt1(cpu.value.pct)}%`, sub: "", tone: toneOf(cpu.value.pct) },
    {
      key: "mem",
      label: "内存",
      value: mem.value.pct == null ? "—" : `${fmt1(mem.value.pct)}%`,
      sub: mem.value.total ? `${fmt1((mem.value.used ?? 0) / 1024)} / ${fmt1(mem.value.total / 1024)} GB` : "",
      tone: toneOf(mem.value.pct),
    },
    { key: "disk", label: "磁盘", value: `读 ${fmtRate(disk.value.read)}`, sub: `写 ${fmtRate(disk.value.write)}`, tone: "" },
    { key: "net", label: "网络", value: `收 ${fmtRate(net.value.rx)}`, sub: `发 ${fmtRate(net.value.tx)}`, tone: "" },
  ];
});

/** 浮层标题与主读数 */
const popTitle = computed(() => {
  switch (active.value) {
    case "cpu": return "CPU";
    case "mem": return "内存";
    case "disk": return "磁盘";
    case "net": return "网络";
    default: return "";
  }
});
const popBig = computed(() => {
  switch (active.value) {
    case "cpu": return cpu.value.pct == null ? "—" : `${fmt1(cpu.value.pct)}%`;
    case "mem": return mem.value.pct == null ? "—" : `${fmt1(mem.value.pct)}%`;
    case "disk": return fmtRate(disk.value.read);
    case "net": return fmtRate(net.value.rx);
    default: return "";
  }
});
const popSub = computed(() => {
  switch (active.value) {
    case "cpu": return "利用率";
    case "mem": return mem.value.total ? `已用 ${fmt1((mem.value.used ?? 0) / 1024)} / ${fmt1(mem.value.total / 1024)} GB` : "总量未采集";
    case "disk": return `写入 ${fmtRate(disk.value.write)}`;
    case "net": return `发送 ${fmtRate(net.value.tx)}`;
    default: return "";
  }
});
const popHist = computed<number[]>(() => {
  switch (active.value) {
    case "cpu": return props.model.cpuHist;
    case "mem": return props.model.memHist;
    case "disk": return props.model.diskReadHist;
    case "net": return props.model.netTxHist;
    default: return [];
  }
});
const popTop = computed(() => (active.value ? topProcesses(active.value, 5) : { rows: [], restLabel: "", restValue: "" }));
const topLabel = computed(() => (active.value === "cpu" ? "占用最高" : "使用最高"));
</script>

<template>
  <div class="hsm" role="group" aria-label="主机实时指标">
    <button
      v-for="t in tiles"
      :key="t.key"
      type="button"
      :class="['hsm-tile', `t-${t.tone || 'ok'}`, { on: active === t.key }]"
      :aria-label="`${t.label} ${t.value}${t.sub ? ' ' + t.sub : ''}`"
      :aria-expanded="active === t.key"
      @mouseenter="openTile(t.key, $event)"
      @mouseleave="closeTile"
      @focus="openTile(t.key, $event)"
      @blur="closeTile"
      @keydown.escape="closeTile"
    >
      <span class="hsm-tile__label">{{ t.label }}</span>
      <b class="hsm-tile__value pf-mono">{{ t.value }}</b>
      <span v-if="t.sub" class="hsm-tile__sub pf-mono">{{ t.sub }}</span>
    </button>

    <span class="hsm-live" :class="{ on: live }" :title="live ? '实时推送中' : '实时推送已暂停'" aria-hidden="true"></span>

    <Teleport to="body">
      <div
        v-if="active"
        class="hsm-pop"
        role="dialog"
        :aria-label="`${popTitle} 详情`"
        :style="{ left: popPos.left + 'px', bottom: popPos.bottom + 'px', width: popPos.width + 'px' }"
        @mouseleave="closeTile"
      >
        <header class="hsm-pop__head">
          <ReIcon :name="active === 'cpu' ? 'Cpu' : active === 'mem' ? 'Coin' : active === 'disk' ? 'Files' : 'Connection'" :size="15" />
          <strong>{{ popTitle }}</strong>
          <span v-if="active === 'cpu' && cpu.core" class="hsm-pop__hint">{{ cpu.core }} 个逻辑处理器</span>
        </header>

        <div class="hsm-pop__big">
          <b class="pf-mono">{{ popBig }}</b>
          <span>{{ popSub }}</span>
          <svg class="hsm-spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline v-if="sparkPoints(popHist)" :points="sparkPoints(popHist)" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" />
          </svg>
        </div>

        <dl v-if="active === 'cpu'" class="hsm-pop__facts">
          <div><dt>温度</dt><dd class="pf-mono">{{ cpu.temp == null ? "—" : `${fmt1(cpu.temp)} ℃` }}</dd></div>
          <div><dt>频率</dt><dd class="pf-mono">{{ cpu.freq == null ? "—" : `${fmt1(cpu.freq / 1000)} GHz` }}</dd></div>
          <div><dt>功耗</dt><dd class="pf-mono">{{ cpu.power == null ? "—" : `${fmt1(cpu.power)} W` }}</dd></div>
        </dl>

        <section class="hsm-pop__top">
          <header><span>{{ topLabel }}</span><span class="hsm-pop__col">当前</span></header>
          <ul>
            <li v-for="r in popTop.rows" :key="r.name">
              <span class="hsm-pop__name" :title="r.name">{{ r.name }}<small v-if="r.count > 1"> ×{{ r.count }}</small></span>
              <b class="pf-mono">{{ r.value }}</b>
            </li>
            <li v-if="popTop.restLabel" class="is-rest"><span>{{ popTop.restLabel }}</span><b class="pf-mono">{{ popTop.restValue }}</b></li>
            <li v-if="!popTop.rows.length" class="is-rest"><span>暂无进程读数</span></li>
          </ul>
        </section>

        <footer class="hsm-pop__foot">
          <button type="button" class="hsm-pop__act" @click="emit('open-performance'); closeTile()">
            <ReIcon name="TrendCharts" :size="14" />在性能页打开
          </button>
          <button type="button" class="hsm-pop__act" @click="emit('open-history'); closeTile()">
            <ReIcon name="Clock" :size="14" />查看历史
          </button>
          <span class="hsm-pop__meta">{{ lastCollectText ? `最近采集 ${lastCollectText}` : "" }}</span>
        </footer>
      </div>
    </Teleport>
  </div>
</template>

<style scoped lang="scss">
.hsm {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: none;
  max-height: 40px;
}
.hsm-tile {
  display: grid;
  grid-template-columns: auto auto;
  grid-template-rows: auto auto;
  align-content: center;
  align-self: center;
  align-items: baseline;
  gap: 0 var(--space-2);
  max-height: 36px;
  padding: 2px var(--space-2);
  border: 0;
  border-left: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
  line-height: 1.25;
  cursor: default;
  text-align: left;
}
.hsm-tile__label {
  grid-column: 1;
  font-size: 10.5px;
  color: var(--text-tertiary);
}
.hsm-tile__value {
  grid-column: 1;
  font-size: var(--font-size-small);
  color: var(--text-primary);
  white-space: nowrap;
}
.hsm-tile__sub {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
  font-size: 10.5px;
  color: var(--text-tertiary);
  white-space: nowrap;
}
.hsm-tile:hover,
.hsm-tile.on {
  background: var(--bg-hover);
}
.hsm-tile.t-warn .hsm-tile__value { color: var(--sev-p2-text); }
.hsm-tile.t-bad .hsm-tile__value { color: var(--sev-p1-text); }
.hsm-tile:focus-visible {
  outline: var(--focus-ring);
  outline-offset: -2px;
}
.hsm-live {
  align-self: center;
  width: 7px;
  height: 7px;
  margin-left: var(--space-1);
  border-radius: 50%;
  background: var(--pulse-offline);
}
.hsm-live.on {
  background: var(--pulse-online);
}

/* ---------- 浮层 ---------- */
.hsm-pop {
  position: fixed;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  box-shadow: var(--shadow-lg);
  color: var(--text-secondary);
  max-height: calc(100vh - 24px);
  overflow: hidden;
}
.hsm-pop__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-small);
  color: var(--text-primary);
}
.hsm-pop__hint {
  margin-left: auto;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hsm-pop__big {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}
.hsm-pop__big b {
  font-size: 28px;
  font-weight: 650;
  line-height: 1;
  color: var(--text-primary);
}
.hsm-pop__big span {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.hsm-spark {
  flex: 1 1 auto;
  min-width: 60px;
  height: 44px;
  color: var(--metric-cpu);
  overflow: visible;
}
.hsm-pop__facts {
  display: flex;
  gap: var(--space-4);
  margin: 0;
}
.hsm-pop__facts > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.hsm-pop__facts dt {
  font-size: 10.5px;
  color: var(--text-tertiary);
}
.hsm-pop__facts dd {
  margin: 0;
  font-size: var(--font-size-small);
  color: var(--text-primary);
}
.hsm-pop__top {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border-top: 1px solid var(--border-subtle);
  padding-top: var(--space-2);
}
.hsm-pop__top > header {
  display: flex;
  justify-content: space-between;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.hsm-pop__top ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hsm-pop__top li {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  font-size: var(--font-size-small);
}
.hsm-pop__name {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hsm-pop__name small {
  color: var(--text-tertiary);
}
.hsm-pop__top b {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.hsm-pop__top li.is-rest {
  color: var(--text-tertiary);
}
.hsm-pop__top li.is-rest b {
  color: var(--text-tertiary);
}
.hsm-pop__foot {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  border-top: 1px solid var(--border-subtle);
  padding-top: var(--space-2);
}
.hsm-pop__act {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 2px var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
  cursor: pointer;
}
.hsm-pop__act:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.hsm-pop__act:focus-visible {
  outline: var(--focus-ring);
  outline-offset: -2px;
}
.hsm-pop__meta {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-tertiary);
  white-space: nowrap;
}
@media (max-width: 900px) {
  .hsm-tile__sub { display: none; }
}
</style>
