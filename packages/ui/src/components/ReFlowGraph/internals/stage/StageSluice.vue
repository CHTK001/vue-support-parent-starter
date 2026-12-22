<script setup lang="ts">
/**
 * ReFlowGraph 舞台布局 · 水闸 Sluice（设计探索方案 06「水文剖面 / 水位联动」真实复刻）
 *
 * 横向剖面：采集闸 → 处理闸 → 泄洪口（Sink）→ 订阅端（水面下游）。闸墩是节点卡，
 * 闸墩下接一根入水的闸柱；水面高度随队列水位实时起伏，气泡上浮、订阅端泛涟漪，
 * 管路沿贝塞尔下泄。支持实时进度着色（已经过=绿 / 进行中=橙 / 有异常=黄 / 失败=红）、
 * 选中 / 停用 / 占位、窄屏自适应与 add 入口，与其它两种布局同一份 FlowStageModel。
 */
import { computed, ref } from "vue";
import type { FlowStageItem, FlowStageModel, FlowStageNodeState, FlowStageNodeStates } from "./types";
import { flowStageRole } from "./types";
import { useStageFrame } from "./useStageFrame";

const props = withDefaults(defineProps<{ model: FlowStageModel; states?: FlowStageNodeStates; pickedId?: string | null }>(), { states: () => ({}), pickedId: null });
const emit = defineEmits<{ (e: "node-click", item: FlowStageItem): void; (e: "add", stage?: string): void }>();

const root = ref<HTMLElement | null>(null);
const { w, h } = useStageFrame(root);

interface SluiceNode { item: FlowStageItem; x: number; y: number; cls: string; no: string; state?: FlowStageNodeState; }
interface SluicePipe { id: string; d: string; dim: boolean; delay: string; dur: string; stream: boolean; state?: FlowStageNodeState; }

const geo = computed(() => {
  const W = w.value || 1100;
  const H = h.value || 720;
  const m = props.model;
  const capY = Math.round(H * 0.42);
  const maxQueue = m.maxQueue ?? 16;
  const ratio = Math.max(0, Math.min(1, (m.queueDepth ?? 0) / (maxQueue || 16)));
  const waterBase = Math.round(H * 0.58);
  const waterTop = waterBase - Math.round(ratio * 46);

  const stateOf = (id: string): FlowStageNodeState | undefined => props.states?.[id];
  const edgeState = (from: string, to: string): FlowStageNodeState | undefined => {
    const a = stateOf(from);
    const b = stateOf(to);
    if (a === "failed" || b === "failed") return "failed";
    if (a === "active" || b === "active") return "active";
    if (a === "warn" || b === "warn") return "warn";
    if (b === "passed" || a === "passed") return "passed";
    return undefined;
  };

  const stageN = m.stageItems.length;
  const cols: Array<{ x: number; kind: FlowStageItem["kind"]; items: FlowStageItem[] }> = [];
  cols.push({ x: 0.075, kind: "collector", items: m.collectors });
  if (stageN === 1) cols.push({ x: 0.4, kind: "stage", items: m.stageItems });
  else m.stageItems.forEach((item, i) => cols.push({ x: 0.21 + (stageN > 1 ? (0.5 * i) / (stageN - 1) : 0.25), kind: "stage", items: [item] }));
  cols.push({ x: 0.79, kind: "sink", items: m.sinks });
  cols.push({ x: 0.908, kind: "subscriber", items: m.subscribers });

  const pos = new Map<string, { x: number; y: number }>();
  const nodes: SluiceNode[] = [];
  const counter = { collector: 0, sink: 0 };
  cols.forEach((col) => {
    const list = col.items;
    if (!list.length) return;
    const cx = Math.round(col.x * W);
    const n = list.length;
    const step = Math.min(col.kind === "sink" ? 84 : 104, (H - 250) / Math.max(1, n));
    list.forEach((item, i) => {
      const cy = Math.round((item.kind === "subscriber" ? waterTop + 74 : capY) + (i - (n - 1) / 2) * step);
      pos.set(item.id, { x: cx, y: cy });
      let no = "";
      if (item.kind === "collector") no = "IN-" + String(++counter.collector).padStart(2, "0");
      else if (item.kind === "sink") no = "OUT-" + String(++counter.sink).padStart(2, "0");
      else if (item.kind === "stage") no = flowStageRole(item);
      const cls =
        `is-${item.kind}` +
        (item.placeholder ? " is-ghost" : "") +
        (!item.enabled && !item.placeholder ? " is-off" : "") +
        (props.pickedId === item.id ? " is-picked" : "");
      nodes.push({ item, x: cx, y: cy, cls, no, state: stateOf(item.id) });
    });
  });

  // 管路：上游来水 → 各闸墩 → 泄洪口 → 订阅端
  const flat = m.stageItems;
  const chain: Array<{ from: string; to: string; dim: boolean }> = [];
  const firstStage = flat[0]?.id;
  const firstSink = m.sinks[0]?.id;
  for (const c of m.collectors) {
    if (firstStage) chain.push({ from: c.id, to: firstStage, dim: !!c.placeholder });
    else if (firstSink) chain.push({ from: c.id, to: firstSink, dim: !!c.placeholder });
  }
  for (let i = 0; i < flat.length - 1; i += 1) chain.push({ from: flat[i].id, to: flat[i + 1].id, dim: flat[i].placeholder || flat[i + 1].placeholder });
  if (flat.length) for (const s of m.sinks) chain.push({ from: flat[flat.length - 1].id, to: s.id, dim: !s.enabled || s.placeholder });
  if (!flat.length) for (const c of m.collectors) for (const s of m.sinks) chain.push({ from: c.id, to: s.id, dim: !s.enabled || s.placeholder });
  for (const e of m.edges) if (e.subscriber) chain.push({ from: e.from, to: e.to, dim: false });

  const byId = new Map(m.all.map((it) => [it.id, it]));
  const pipes: SluicePipe[] = [];
  chain.forEach((e, idx) => {
    const p1 = pos.get(e.from);
    const p2 = pos.get(e.to);
    if (!p1 || !p2) return;
    const fromItem = byId.get(e.from);
    const toItem = byId.get(e.to);
    if (!fromItem || !toItem) return;
    const subTarget = toItem.kind === "subscriber";
    const x1 = Math.round(p1.x + 42);
    const y1 = p1.y + 26;
    const x2 = Math.round(p2.x - 42);
    const y2 = p2.y + (subTarget ? 0 : 26);
    const midX = (x1 + x2) / 2;
    const d = `M${x1} ${y1} C ${midX.toFixed(1)} ${y1}, ${midX.toFixed(1)} ${y2}, ${x2} ${y2}`;
    const es = edgeState(e.from, e.to);
    pipes.push({ id: `slp${idx}`, d, dim: e.dim, delay: (idx * 0.45).toFixed(2), dur: (3.2 + (idx % 3) * 0.6).toFixed(1), stream: !e.dim && idx % 2 === 0, state: es });
  });

  // 气泡（水中上浮，确定性伪随机）
  const bubbles = Array.from({ length: 16 }, (_, b) => {
    const bx = (((b * 173 + 47) % 1000) / 1000) * W;
    const by = waterTop + 56 + ((b * 311) % 200);
    return { x: bx.toFixed(1), from: by, to: waterTop + 6, r: (1.6 + (b % 3) * 0.9).toFixed(1), dur: 4 + (b % 5), begin: ((b % 7) * 0.6).toFixed(1) };
  });
  const ripples = m.subscribers.filter((s) => s.enabled && !s.placeholder && pos.get(s.id)).map((s) => pos.get(s.id)!);
  const gaugeTop = waterTop - 52;
  const gaugeBot = H - 40;

  const add = { x: Math.round(0.66 * W), y: Math.round(capY - 58) };

  return { W, H, capY, waterTop, waterBase, nodes, pipes, bubbles, ripples, gaugeTop, gaugeBot, add, ratio };
});
</script>

<template>
  <div ref="root" class="sl">
    <svg class="sl-svg" :viewBox="`0 0 ${geo.W} ${geo.H}`" :width="geo.W" :height="geo.H" aria-hidden="true">
      <defs>
        <linearGradient id="slStem" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--brand-500)" stop-opacity="0.34" />
          <stop offset="100%" stop-color="var(--brand-500)" stop-opacity="0" />
        </linearGradient>
      </defs>

      <!-- 深水区 -->
      <path class="sl-water-deep" :d="`M0 ${geo.waterTop + 70} C ${geo.W * 0.25} ${geo.waterTop + 50}, ${geo.W * 0.5} ${geo.waterTop + 92}, ${geo.W} ${geo.waterTop + 66} L${geo.W} ${geo.H} L0 ${geo.H} Z`" />
      <!-- 上层水体（带波峰） -->
      <path class="sl-water-top" :d="`M0 ${geo.waterTop + 14} C ${geo.W * 0.12} ${geo.waterTop - 6}, ${geo.W * 0.22} ${geo.waterTop + 30}, ${geo.W * 0.36} ${geo.waterTop + 12} S ${geo.W * 0.58} ${geo.waterTop - 4}, ${geo.W * 0.72} ${geo.waterTop + 16} S ${geo.W * 0.9} ${geo.waterTop + 28}, ${geo.W} ${geo.waterTop + 10} L${geo.W} ${geo.H} L0 ${geo.H} Z`" />
      <path class="sl-wave" :d="`M0 ${geo.waterTop + 14} C ${geo.W * 0.12} ${geo.waterTop - 6}, ${geo.W * 0.22} ${geo.waterTop + 30}, ${geo.W * 0.36} ${geo.waterTop + 12} S ${geo.W * 0.58} ${geo.waterTop - 4}, ${geo.W * 0.72} ${geo.waterTop + 16} S ${geo.W * 0.9} ${geo.waterTop + 28}, ${geo.W} ${geo.waterTop + 10}`" />
      <line class="sl-bed" :x1="0" :y1="geo.H - 26" :x2="geo.W" :y2="geo.H - 26" />
      <text class="sl-bed-text" x="14" :y="geo.H - 34">河床 · 水面随队列水位实时起伏</text>

      <!-- 水位尺 -->
      <line class="sl-gauge-line" x1="22" :y1="geo.gaugeTop" x2="22" :y2="geo.gaugeBot" />
      <line v-for="g in 9" :key="`g${g}`" class="sl-gauge-line" x1="22" :y1="geo.gaugeTop + (geo.gaugeBot - geo.gaugeTop) * (g - 1) / 8" :x2="22 + ((g - 1) % 2 === 0 ? 10 : 6)" :y2="geo.gaugeTop + (geo.gaugeBot - geo.gaugeTop) * (g - 1) / 8" />

      <!-- 下泄管路 -->
      <template v-for="p in geo.pipes" :key="p.id">
        <path :id="p.id" class="sl-pipe" :class="[{ 'is-dim': p.dim }, p.state ? `is-s-${p.state}` : '']" :d="p.d" />
        <circle v-if="p.stream" class="sl-drop" :class="p.state ? `is-s-${p.state}` : ''" r="3">
          <animateMotion :dur="`${p.dur}s`" :begin="`${p.delay}s`" repeatCount="indefinite"><mpath :href="`#${p.id}`" /></animateMotion>
        </circle>
      </template>

      <!-- 气泡 -->
      <circle v-for="(b, i) in geo.bubbles" :key="`b${i}`" class="sl-bubble" :cx="b.x" :cy="b.from" :r="b.r">
        <animate attributeName="cy" :values="`${b.from};${b.to}`" :dur="`${b.dur}s`" :begin="`${b.begin}s`" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0;0.75;0" :dur="`${b.dur}s`" :begin="`${b.begin}s`" repeatCount="indefinite" />
      </circle>

      <!-- 订阅端涟漪 -->
      <circle v-for="(rp, i) in geo.ripples" :key="`r${i}`" class="sl-ripple" :cx="rp.x + 52" :cy="rp.y" r="12" />
    </svg>

    <button
      v-for="p in geo.nodes"
      :key="p.item.id"
      type="button"
      class="sl-pier"
      :class="[p.cls, p.state ? `is-s-${p.state}` : '']"
      :style="{ left: `${p.x}px`, top: `${p.y}px` }"
      :data-node-id="p.item.id"
      :data-node-state="p.state || 'idle'"
      :title="`${p.item.label} · ${p.item.summary || p.item.impl}`"
      :aria-label="p.item.label"
      @click="emit('node-click', p.item)"
    >
      <span v-if="p.item.kind === 'subscriber'" class="sl-cap sl-cap--sub">
        <span class="sl-dot" /><span class="sl-name">{{ p.item.label }}</span>
      </span>
      <template v-else>
        <span class="sl-cap">
          <span class="sl-no"><span>{{ p.no }}</span><i>{{ p.item.kind === "collector" ? p.item.glyph : p.item.kind === "sink" ? p.item.glyph : p.item.glyph }}</i></span>
          <span class="sl-name">{{ p.item.label }}</span>
          <span class="sl-impl">{{ p.item.kind === "collector" ? flowStageRole(p.item) : p.item.impl }}</span>
        </span>
        <span class="sl-stem" />
      </template>
    </button>

    <button type="button" class="sl-add" data-add-node :style="{ left: `${geo.add.x}px`, top: `${geo.add.y}px` }" title="添加处理节点（打开 ReDrawer 新建）" @click="emit('add', 'cleaner')">
      <i>＋</i>加闸
    </button>
  </div>
</template>

<style scoped>
.sl { position: absolute; inset: 0; overflow: hidden; }
.sl-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.sl-water-deep { fill: color-mix(in srgb, var(--brand-500) 16%, var(--bg-page)); }
.sl-water-top { fill: color-mix(in srgb, var(--brand-500) 9%, var(--bg-page)); }
.sl-wave { fill: none; stroke: var(--brand-400); stroke-width: 1.4; opacity: 0.55; }
.sl-bed { stroke: var(--border-default); stroke-width: 1; stroke-dasharray: 2 6; }
.sl-bed-text { fill: var(--text-tertiary); font-family: var(--font-family-mono); font-size: 9.5px; letter-spacing: 0.12em; }
.sl-gauge-line { stroke: var(--brand-600); stroke-width: 1; opacity: 0.7; }
.sl-bubble { fill: none; stroke: var(--bg-container); stroke-width: 1.2; opacity: 0.7; }
.sl-ripple { fill: none; stroke: var(--pulse-online); stroke-width: 1; opacity: 0.5; transform-origin: center; transform-box: fill-box; animation: sl-ripple 2.8s var(--ease-out) infinite; }
@keyframes sl-ripple { 0% { transform: scale(0.4); opacity: 0.75; } 100% { transform: scale(1.9); opacity: 0; } }

.sl-pipe { fill: none; stroke: var(--brand-500); stroke-width: 4; stroke-linecap: round; opacity: 0.5; }
.sl-pipe.is-dim { stroke: var(--text-tertiary); stroke-dasharray: 3 7; stroke-width: 2; opacity: 0.55; }
.sl-drop { fill: var(--bg-container); stroke: var(--brand-500); stroke-width: 1; }
/* 实时进度连线 */
.sl-pipe.is-s-passed { stroke: var(--status-success); opacity: 0.7; }
.sl-pipe.is-s-active { stroke: var(--pulse-unknown); opacity: 0.9; stroke-dasharray: 10 8; animation: sl-flow 0.9s linear infinite; }
.sl-pipe.is-s-warn { stroke: var(--sev-p2-text); opacity: 0.75; }
.sl-pipe.is-s-failed { stroke: var(--status-error); opacity: 0.9; }
@keyframes sl-flow { to { stroke-dashoffset: -36; } }
.sl-drop.is-s-passed { fill: var(--status-success); }
.sl-drop.is-s-active { fill: var(--pulse-unknown); }
.sl-drop.is-s-warn { fill: var(--sev-p2-text); }
.sl-drop.is-s-failed { fill: var(--status-error); }

.sl-pier {
  position: absolute; transform: translate(-50%, -50%);
  width: 116px; padding: 0; border: 0; background: transparent; cursor: pointer;
  color: var(--text-primary); text-align: left;
}
.sl-pier:focus-visible { outline: none; }
.sl-pier:focus-visible .sl-cap { box-shadow: var(--focus-ring); }
.sl-cap {
  position: relative; display: flex; flex-direction: column; gap: 2px;
  padding: 8px 10px 9px 12px;
  border-radius: var(--radius-lg) var(--radius-lg) 4px 4px;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-bottom: 3px solid var(--brand-500);
  box-shadow: var(--shadow-md);
  transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.sl-cap::before { content: ""; position: absolute; left: 10px; right: 10px; top: 4px; height: 2px; border-radius: 2px; background: var(--border-subtle); }
.sl-pier:hover .sl-cap { border-color: var(--brand-400); border-bottom-color: var(--brand-500); transform: translateY(-3px); box-shadow: var(--shadow-lg); }
.sl-no { display: flex; align-items: center; justify-content: space-between; font-family: var(--font-family-mono); font-size: 9px; letter-spacing: 0.1em; color: var(--brand-600); font-weight: 700; margin-top: 2px; }
.sl-no i { font-style: normal; display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--brand-50); border: 1px solid var(--brand-300); font-size: 10px; letter-spacing: 0; }
.sl-name { font-size: 12px; font-weight: 700; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-impl { font-family: var(--font-family-mono); font-size: 9.5px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sl-stem { position: absolute; left: 50%; top: 100%; width: 14px; height: 84px; transform: translateX(-50%); background: linear-gradient(to bottom, color-mix(in srgb, var(--brand-500) 34%, var(--bg-container)), color-mix(in srgb, var(--brand-500) 12%, transparent)); border-left: 1px solid var(--brand-300); border-right: 1px solid var(--brand-300); pointer-events: none; }
.sl-stem::after { content: ""; position: absolute; left: 50%; bottom: -4px; width: 34px; height: 8px; transform: translateX(-50%); border-radius: 50%; background: color-mix(in srgb, var(--brand-500) 26%, transparent); }
.sl-pier.is-collector .sl-cap { border-bottom-color: var(--brand-400); background: var(--brand-50); }
.sl-pier.is-sink .sl-cap { border-bottom-color: var(--brand-500); }
.sl-pier.is-sink.is-off .sl-cap, .sl-pier.is-ghost .sl-cap { border-style: dashed; border-bottom-style: dashed; border-bottom-width: 1px; background: var(--bg-fill); }
.sl-pier.is-sink.is-off .sl-name, .sl-pier.is-sink.is-off .sl-no, .sl-pier.is-ghost .sl-name, .sl-pier.is-ghost .sl-no { color: var(--text-tertiary); }
.sl-pier.is-sink.is-off .sl-stem, .sl-pier.is-ghost .sl-stem { opacity: 0.3; }
.sl-pier.is-off { opacity: 0.82; }

.sl-cap--sub { width: 128px; flex-direction: row; align-items: center; gap: 7px; border-radius: 999px; padding: 5px 12px 5px 10px; border-bottom-width: 1px; background: var(--bg-container); }
.sl-cap--sub::before { display: none; }
.sl-cap--sub .sl-name { font-family: var(--font-family-mono); font-size: 10.5px; }
.sl-pier.is-subscriber.is-off .sl-cap { border-style: dashed; }
.sl-pier.is-subscriber.is-off .sl-name { color: var(--text-tertiary); }
.sl-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.sl-pier.is-subscriber.is-off .sl-dot { background: var(--text-tertiary); }
.sl-pier.is-picked .sl-cap { border-color: var(--brand-500); border-bottom-color: var(--brand-500); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-500) 24%, transparent); outline: 2px solid var(--brand-500); outline-offset: 2px; }

/* 实时进度闸墩：经过（绿）/ 进行中（橙）/ 有异常（黄）/ 失败（红） */
.sl-pier.is-s-passed .sl-cap { border-color: var(--status-success); border-bottom-color: var(--status-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-success) 20%, transparent), var(--shadow-md); }
.sl-pier.is-s-passed .sl-no, .sl-pier.is-s-passed .sl-name { color: var(--status-success); }
.sl-pier.is-s-passed .sl-impl { color: color-mix(in srgb, var(--status-success) 74%, var(--text-primary)); }
.sl-pier.is-s-passed .sl-stem { background: linear-gradient(to bottom, color-mix(in srgb, var(--status-success) 34%, var(--bg-container)), color-mix(in srgb, var(--status-success) 10%, transparent)); }
.sl-pier.is-s-active .sl-cap { border-color: var(--pulse-unknown); border-bottom-color: var(--pulse-unknown); box-shadow: 0 0 0 4px color-mix(in srgb, var(--pulse-unknown) 26%, transparent), var(--shadow-md); animation: sl-rise 1s var(--ease-out) infinite; }
.sl-pier.is-s-active .sl-no, .sl-pier.is-s-active .sl-name { color: var(--pulse-unknown); }
.sl-pier.is-s-warn .sl-cap { border-color: var(--sev-p2-text); border-bottom-color: var(--sev-p2-text); background: var(--sev-p2-bg); box-shadow: 0 0 0 3px var(--sev-p2-border); }
.sl-pier.is-s-warn .sl-no, .sl-pier.is-s-warn .sl-name { color: var(--sev-p2-text); }
.sl-pier.is-s-failed .sl-cap { border-color: var(--status-error); border-bottom-color: var(--status-error); box-shadow: 0 0 0 4px color-mix(in srgb, var(--status-error) 26%, transparent), var(--shadow-md); }
.sl-pier.is-s-failed .sl-no, .sl-pier.is-s-failed .sl-name { color: var(--status-error); }
@keyframes sl-rise { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }

.sl-add {
  position: absolute; transform: translate(-50%, -50%);
  display: inline-flex; align-items: center; gap: 5px;
  height: 30px; padding: 0 11px 0 8px;
  border: 1px dashed var(--brand-400); border-radius: 999px;
  background: var(--bg-container); color: var(--brand-600);
  font-size: 11px; font-weight: 650; cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.sl-add:hover { background: var(--brand-50); transform: translate(-50%, -50%) scale(1.05); }
.sl-add i { font-style: normal; display: grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: var(--brand-50); font-size: 12px; }

@media (prefers-reduced-motion: reduce) {
  .sl-ripple, .sl-pipe.is-s-active, .sl-pier.is-s-active .sl-cap { animation: none; }
}
</style>
