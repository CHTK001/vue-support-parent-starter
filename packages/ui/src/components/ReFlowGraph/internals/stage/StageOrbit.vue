<script setup lang="ts">
/**
 * ReFlowGraph 舞台布局 · 星轨 Orbit（设计探索方案 02 真实复刻）
 *
 * 径向同心环：采集内环 → 处理中环 → Sink 外环 → 订阅卫星；中心是管线核心；扫掠弧光每 16s 一圈。
 * 消费 FlowStageModel（宿主整理的真实数据），节点点击抛 node-click，添加入口抛 add，
 * 并支持实时进度着色（已经过=绿 / 进行中=橙 / 有异常=黄 / 失败=红）。
 */
import { computed, ref } from "vue";
import type { FlowStageItem, FlowStageModel, FlowStageNodeState, FlowStageNodeStates } from "./types";
import { useStageFrame } from "./useStageFrame";

const props = withDefaults(defineProps<{ model: FlowStageModel; states?: FlowStageNodeStates; pickedId?: string | null }>(), { states: () => ({}), pickedId: null });
const emit = defineEmits<{ (e: "node-click", item: FlowStageItem): void; (e: "add", stage?: string): void }>();

const root = ref<HTMLElement | null>(null);
const { w, h } = useStageFrame(root);

const rad = (deg: number) => (deg * Math.PI) / 180;
const polar = (cx: number, cy: number, r: number, deg: number) => ({ x: cx + r * Math.cos(rad(deg)), y: cy + r * Math.sin(rad(deg)) });

interface OrbitNode { item: FlowStageItem; x: number; y: number; cls: string; deg: number; state?: FlowStageNodeState; }
interface OrbitEdge { id: string; d: string; hot: boolean; pulse: boolean; delay: string; dur: number; state?: FlowStageNodeState; }

const geo = computed(() => {
  const W = w.value || 1000;
  const H = h.value || 800;
  const cx = Math.round(W * 0.5);
  const cy = Math.round(H * 0.5) + 4;
  const R = Math.max(220, Math.min(W * 0.5, H * 0.5) - 70);
  const rings = { r1: R * 0.34, r2: R * 0.62, r3: R * 0.88, r4: R + 20 };
  const pos = new Map<string, { x: number; y: number }>();
  const items: OrbitNode[] = [];
  const m = props.model;
  const stateOf = (id: string): FlowStageNodeState | undefined => props.states?.[id];
  // 连线状态取两端节点：失败 > 进行中 > 有异常 > 已通过（终点已通过说明这条边刚走完）
  const edgeState = (from: string, to: string): FlowStageNodeState | undefined => {
    const a = stateOf(from);
    const b = stateOf(to);
    if (a === "failed" || b === "failed") return "failed";
    if (a === "active" || b === "active") return "active";
    if (a === "warn" || b === "warn") return "warn";
    if (b === "passed" || a === "passed") return "passed";
    return undefined;
  };

  const place = (item: FlowStageItem, deg: number, r: number) => {
    const p = polar(cx, cy, r, deg);
    pos.set(item.id, p);
    const dx = Math.cos(rad(deg));
    const dy = Math.sin(rad(deg));
    let side = "";
    if (item.kind === "subscriber") side = dx > -0.25 ? " is-right" : " is-left";
    else if (dx > 0.5) side = " is-right";
    else if (dx < -0.5) side = " is-left";
    else side = dy < 0 ? " is-top" : " is-bottom";
    const cls =
      `is-${item.kind}${side}` +
      (item.placeholder ? " is-ghost" : "") +
      (!item.enabled ? " is-off" : "") +
      (item.kind === "subscriber" && item.enabled && !item.placeholder ? " is-on" : "") +
      (props.pickedId === item.id ? " is-picked" : "");
    items.push({ item, x: p.x, y: p.y, cls, deg: ((deg % 360) + 360) % 360, state: stateOf(item.id) });
  };

  const cDegs = [-170, -128, -86, -44, -8];
  m.collectors.forEach((item, i) => place(item, cDegs[i % cDegs.length], rings.r1));

  const stTotal = m.stageItems.length;
  m.stageItems.forEach((item, i) => {
    const a = stTotal <= 1 ? -10 : -68 + (120 * i) / Math.max(1, stTotal - 1);
    place(item, a, rings.r2);
  });

  const sinkDegs = [98, 130, 162, 196, 228];
  m.sinks.forEach((item, i) => place(item, sinkDegs[i % sinkDegs.length], rings.r3));

  const subDegs = [62, 78, 126, 142, 94, 158];
  m.subscribers.forEach((item, i) => place(item, subDegs[i % subDegs.length], rings.r4));

  // 边：按圆弧外侧弯曲的二次贝塞尔
  const edges: OrbitEdge[] = [];
  const flat = m.stageItems;
  const chain: Array<{ from: string; to: string; hot: boolean }> = [];
  const firstStage = flat[0]?.id;
  const firstSink = m.sinks[0]?.id;
  for (const c of m.collectors) {
    if (firstStage) chain.push({ from: c.id, to: firstStage, hot: true });
    else if (firstSink) chain.push({ from: c.id, to: firstSink, hot: true });
  }
  for (let i = 0; i < flat.length - 1; i += 1) chain.push({ from: flat[i].id, to: flat[i + 1].id, hot: true });
  if (flat.length) {
    for (const s of m.sinks) chain.push({ from: flat[flat.length - 1].id, to: s.id, hot: s.enabled });
  }
  if (!flat.length) {
    for (const c of m.collectors) for (const s of m.sinks) chain.push({ from: c.id, to: s.id, hot: s.enabled });
  }
  for (const e of m.edges) if (e.subscriber) chain.push({ from: e.from, to: e.to, hot: true });

  chain.forEach((e, idx) => {
    const p1 = pos.get(e.from);
    const p2 = pos.get(e.to);
    if (!p1 || !p2) return;
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const ox = mx - cx;
    const oy = my - cy;
    const len = Math.sqrt(ox * ox + oy * oy) || 1;
    const bend = 16 + len * 0.16;
    const cxp = mx + (ox / len) * bend;
    const cyp = my + (oy / len) * bend;
    const es = edgeState(e.from, e.to);
    edges.push({
      id: `soe${idx}`,
      d: `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q${cxp.toFixed(1)} ${cyp.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
      hot: e.hot,
      pulse: es !== undefined || (e.hot && idx % 3 === 0),
      delay: es !== undefined ? "0s" : (idx * 0.4).toFixed(1),
      dur: es !== undefined ? 1.8 : 2.8 + (idx % 3) * 0.6,
      state: es,
    });
  });

  // 星点（确定性伪随机，不随布局抖动）
  const stars = Array.from({ length: 34 }, (_, i) => ({
    x: (((i * 7919 + 131) % 1000) / 1000) * W,
    y: (((i * 104729 + 73) % 1000) / 1000) * H,
    r: i % 3 === 0 ? 1.3 : 0.9,
    o: 0.18 + (i % 5) * 0.08,
  }));
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = i * 5;
    const p1 = polar(cx, cy, R + (i % 6 === 0 ? 50 : 54), a);
    const p2 = polar(cx, cy, R + 58, a);
    return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  });

  const add = polar(cx, cy, (rings.r2 + rings.r3) / 2 + 10, 64);
  const sweepArcX = cx + (R + 60) * Math.cos(rad(38));
  const sweepArcY = cy + (R + 60) * Math.sin(rad(38));

  return { W, H, cx, cy, R, rings, items, edges, stars, ticks, add, sweepArcX, sweepArcY };
});
</script>

<template>
  <div ref="root" class="so">
    <svg class="so-svg" :viewBox="`0 0 ${geo.W} ${geo.H}`" :width="geo.W" :height="geo.H" aria-hidden="true">
      <defs>
        <linearGradient id="soSweep" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="var(--brand-400)" stop-opacity="0" />
          <stop offset="100%" stop-color="var(--brand-400)" stop-opacity="0.22" />
        </linearGradient>
      </defs>

      <circle v-for="(s, i) in geo.stars" :key="`star${i}`" class="so-star" :cx="s.x.toFixed(0)" :cy="s.y.toFixed(0)" :r="s.r" :opacity="s.o" />

      <g class="so-sweep-g" :style="{ transformOrigin: `${geo.cx}px ${geo.cy}px` }">
        <path class="so-sweep" :d="`M${geo.cx} ${geo.cy} L${geo.cx + geo.R + 60} ${geo.cy} A${geo.R + 60} ${geo.R + 60} 0 0 1 ${geo.sweepArcX.toFixed(1)} ${geo.sweepArcY.toFixed(1)} Z`" />
      </g>

      <circle v-for="(r, i) in [geo.rings.r1, geo.rings.r2, geo.rings.r3, geo.rings.r4]" :key="`ring${i}`" class="so-ring" :cx="geo.cx" :cy="geo.cy" :r="r.toFixed(1)" />
      <circle class="so-ring so-ring--solid" :cx="geo.cx" :cy="geo.cy" :r="(geo.R + 58).toFixed(1)" />
      <line v-for="(t, i) in geo.ticks" :key="`tick${i}`" class="so-tick" :x1="t.x1.toFixed(1)" :y1="t.y1.toFixed(1)" :x2="t.x2.toFixed(1)" :y2="t.y2.toFixed(1)" />

      <circle class="so-core-halo2" :cx="geo.cx" :cy="geo.cy" :r="(geo.rings.r1 - 30).toFixed(1)" />
      <circle class="so-core-pulse" :class="{ 'is-on': model.running }" :cx="geo.cx" :cy="geo.cy" r="34" />
      <circle class="so-core-fill" :cx="geo.cx" :cy="geo.cy" r="38" />
      <text class="so-core-text" :x="geo.cx" :y="geo.cy - 3" text-anchor="middle" font-size="11px">{{ model.pipelineId || "未绑定管线" }}</text>
      <text class="so-core-sub" :x="geo.cx" :y="geo.cy + 13" text-anchor="middle" font-size="9px">{{ model.running ? "运行中 · 核心" : "已停止 · 核心" }}</text>

      <template v-for="e in geo.edges" :key="e.id">
        <path :id="e.id" class="so-edge" :class="[e.hot ? 'is-bright' : 'is-dim', e.state ? `is-s-${e.state}` : '']" :d="e.d" />
        <circle v-if="e.pulse" class="so-spark" :class="e.state ? `is-s-${e.state}` : ''" r="2.2">
          <animateMotion :dur="`${e.dur}s`" :begin="`${e.delay}s`" repeatCount="indefinite">
            <mpath :href="`#${e.id}`" />
          </animateMotion>
        </circle>
      </template>
    </svg>

    <button
      v-for="p in geo.items"
      :key="p.item.id"
      type="button"
      class="so-node"
      :class="[p.cls, p.state ? `is-s-${p.state}` : '']"
      :style="{ left: `${p.x.toFixed(1)}px`, top: `${p.y.toFixed(1)}px` }"
      :data-node-id="p.item.id"
      :data-node-state="p.state || 'idle'"
      :title="`${p.item.label}${p.item.impl ? ' · ' + p.item.impl : ''}${p.item.summary ? ' · ' + p.item.summary : ''}`"
      :aria-label="p.item.label"
      @click="emit('node-click', p.item)"
    >
      <span class="so-body">{{ p.item.kind === "subscriber" ? "◦" : p.item.glyph }}</span>
      <span class="so-txt">
        <span class="so-name">{{ p.item.label }}</span>
        <span class="so-impl">{{ p.item.impl }}</span>
      </span>
    </button>

    <button type="button" class="so-add" data-add-node :style="{ left: `${geo.add.x.toFixed(1)}px`, top: `${geo.add.y.toFixed(1)}px` }" title="添加处理节点（打开 ReDrawer 新建）" @click="emit('add', 'cleaner')">
      <i>＋</i>添加节点
    </button>
  </div>
</template>

<style scoped>
.so { position: absolute; inset: 0; overflow: hidden; }
.so-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.so-ring { fill: none; stroke: var(--border-default); stroke-width: 1; stroke-dasharray: 2 7; opacity: 0.8; }
.so-ring--solid { stroke-dasharray: none; stroke: var(--border-subtle); opacity: 0.9; }
.so-tick { stroke: var(--border-default); stroke-width: 1; opacity: 0.7; }
.so-edge { fill: none; stroke: var(--brand-400); stroke-width: 1.4; opacity: 0.85; }
.so-edge.is-dim { stroke: var(--border-strong); stroke-dasharray: 3 5; opacity: 0.9; }
.so-edge.is-bright { stroke: var(--brand-500); opacity: 0.95; }
/* 实时进度连线：经过（绿）/ 进行中（橙，流动）/ 有异常（黄）/ 失败（红） */
.so-edge.is-s-passed { stroke: var(--status-success); stroke-width: 1.8; opacity: 1; }
.so-edge.is-s-active { stroke: var(--pulse-unknown); stroke-width: 2; stroke-dasharray: 5 4; opacity: 1; animation: so-edge-flow 0.6s linear infinite; }
.so-edge.is-s-warn { stroke: var(--sev-p2-text); stroke-width: 1.8; stroke-dasharray: 2 4; opacity: 1; }
.so-edge.is-s-failed { stroke: var(--status-error); stroke-width: 2; opacity: 1; }
@keyframes so-edge-flow { to { stroke-dashoffset: -18; } }
.so-spark { fill: var(--brand-400); }
.so-spark.is-s-passed { fill: var(--status-success); }
.so-spark.is-s-active { fill: var(--pulse-unknown); }
.so-spark.is-s-warn { fill: var(--sev-p2-text); }
.so-spark.is-s-failed { fill: var(--status-error); }
.so-star { fill: var(--text-tertiary); }
.so-sweep-g { animation: so-rotate 16s linear infinite; }
@keyframes so-rotate { to { transform: rotate(360deg); } }
.so-sweep { fill: url(#soSweep); }
.so-core-halo2 { fill: none; stroke: var(--brand-300); stroke-width: 1; opacity: 0.25; }
.so-core-fill { fill: var(--bg-container); stroke: var(--brand-400); stroke-width: 1.2; }
.so-core-pulse { fill: none; stroke: var(--brand-500); stroke-width: 1; opacity: 0.45; transform-origin: center; transform-box: fill-box; }
.so-core-pulse.is-on { animation: so-ping 1.6s var(--ease-out) infinite; opacity: 0.8; }
@keyframes so-ping { 0% { transform: scale(0.78); opacity: 0.8; } 100% { transform: scale(1.24); opacity: 0; } }
/* 字号必须带 px：宿主全局样式存在对无单位 SVG 字号属性的放大（实测 font-size="11" → 44px），带单位后稳定 11px / 9px */
.so-core-text { fill: var(--text-primary); font-family: var(--font-family-mono); font-size: 11px; font-weight: 700; }
.so-core-sub { fill: var(--text-tertiary); font-family: var(--font-family-mono); font-size: 9px; }

.so-node {
  position: absolute; transform: translate(-50%, -50%);
  width: 46px; height: 46px; padding: 0; border: 0; background: transparent;
  color: var(--text-primary); cursor: pointer;
}
.so-node.is-subscriber { width: 24px; height: 24px; }
.so-node:focus-visible { outline: none; }
.so-node:focus-visible .so-body { box-shadow: var(--focus-ring); }
.so-body {
  position: absolute; inset: 0; display: grid; place-items: center;
  width: 100%; height: 100%;
  border-radius: 50%;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  color: var(--text-secondary);
  font-size: 14px; font-weight: 700;
  box-shadow: var(--shadow-md);
  transition: transform var(--duration-fast) var(--ease-spring), border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.so-body::before { content: ""; position: absolute; inset: -7px; border-radius: 50%; border: 1px solid var(--border-subtle); opacity: 0.8; }
.so-node:hover .so-body { transform: scale(1.1); border-color: var(--brand-400); color: var(--brand-500); box-shadow: var(--shadow-brand); }
.so-node.is-collector .so-body { border-color: var(--brand-400); color: var(--brand-500); background: var(--brand-50); }
.so-node.is-stage .so-body { border-radius: 14px; }
.so-node.is-stage .so-body::before { border-radius: 18px; }
.so-node.is-sink .so-body { border-color: var(--brand-300); color: var(--brand-600); }
.so-node.is-sink.is-off .so-body { border-style: dashed; border-color: var(--border-default); color: var(--text-tertiary); background: var(--bg-fill); }
.so-node.is-ghost .so-body { border-style: dashed; border-color: var(--border-strong); color: var(--text-tertiary); background: transparent; box-shadow: none; }
.so-node.is-ghost .so-body::before { display: none; }
.so-node.is-off .so-body { opacity: 0.62; }
.so-node.is-subscriber .so-body { width: 24px; height: 24px; font-size: 9px; border-color: var(--border-default); color: var(--text-tertiary); background: var(--bg-elevated); box-shadow: var(--shadow-sm); }
.so-node.is-subscriber .so-body::before { inset: -4px; }
.so-node.is-subscriber.is-on .so-body { border-color: var(--pulse-online); color: var(--pulse-online); }
.so-node.is-subscriber.is-ghost .so-body { border-style: dashed; }
.so-node.is-picked .so-body { border-color: var(--brand-500); box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand-500) 26%, transparent); color: var(--brand-500); outline: 2px solid var(--brand-500); outline-offset: 2px; }
/* 实时进度节点：经过（绿）/ 进行中（橙，带呼吸环）/ 有异常（黄）/ 失败（红）——放在选中样式之后，进度色优先，选中态由 outline 保留 */
.so-node.is-s-passed .so-body, .so-node.is-subscriber.is-s-passed .so-body { border-color: var(--status-success); color: var(--status-success); background: color-mix(in srgb, var(--status-success) 14%, var(--bg-container)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-success) 22%, transparent), var(--shadow-md); opacity: 1; }
.so-node.is-s-passed .so-body::before { border-color: color-mix(in srgb, var(--status-success) 45%, transparent); opacity: 1; }
.so-node.is-s-active .so-body, .so-node.is-subscriber.is-s-active .so-body { border-color: var(--pulse-unknown); color: var(--pulse-unknown); background: color-mix(in srgb, var(--pulse-unknown) 18%, var(--bg-container)); box-shadow: 0 0 0 4px color-mix(in srgb, var(--pulse-unknown) 28%, transparent), var(--shadow-md); animation: so-progress-pulse 1s var(--ease-out) infinite; opacity: 1; }
.so-node.is-s-active .so-body::before { border-color: color-mix(in srgb, var(--pulse-unknown) 55%, transparent); opacity: 1; }
.so-node.is-s-warn .so-body, .so-node.is-subscriber.is-s-warn .so-body { border-color: var(--sev-p2-text); color: var(--sev-p2-text); background: var(--sev-p2-bg); box-shadow: 0 0 0 3px var(--sev-p2-border), var(--shadow-md); opacity: 1; }
.so-node.is-s-warn .so-body::before { border-color: var(--sev-p2-border); opacity: 1; }
.so-node.is-s-failed .so-body, .so-node.is-subscriber.is-s-failed .so-body { border-color: var(--status-error); color: var(--status-error); background: color-mix(in srgb, var(--status-error) 16%, var(--bg-container)); box-shadow: 0 0 0 5px color-mix(in srgb, var(--status-error) 28%, transparent), var(--shadow-md); opacity: 1; }
.so-node.is-s-failed .so-body::before { border-color: color-mix(in srgb, var(--status-error) 55%, transparent); opacity: 1; }
@keyframes so-progress-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.12); } }
.so-node.is-s-passed .so-name { color: var(--status-success); }
.so-node.is-s-passed .so-impl { color: color-mix(in srgb, var(--status-success) 78%, var(--text-primary)); }
.so-node.is-s-active .so-name { color: var(--pulse-unknown); }
.so-node.is-s-active .so-impl { color: color-mix(in srgb, var(--pulse-unknown) 72%, var(--text-primary)); }
.so-node.is-s-warn .so-name { color: var(--sev-p2-text); }
.so-node.is-s-warn .so-impl { color: var(--sev-p2-text); opacity: 0.82; }
.so-node.is-s-failed .so-name { color: var(--status-error); }
.so-node.is-s-failed .so-impl { color: var(--status-error); opacity: 0.82; }

.so-txt {
  position: absolute; left: 50%; top: calc(100% + 9px); transform: translateX(-50%);
  width: 128px; text-align: center;
  display: flex; flex-direction: column; align-items: center; gap: 1px;
  pointer-events: none;
}
.so-node.is-top .so-txt { top: auto; bottom: calc(100% + 9px); }
.so-node.is-right .so-txt { left: calc(100% + 11px); top: 50%; transform: translateY(-50%); width: auto; align-items: flex-start; text-align: left; white-space: nowrap; }
.so-node.is-left .so-txt { left: auto; right: calc(100% + 11px); top: 50%; transform: translateY(-50%); width: auto; align-items: flex-end; text-align: right; white-space: nowrap; }
.so-node.is-subscriber .so-txt { top: calc(100% + 5px); }
.so-node.is-subscriber.is-top .so-txt { top: auto; bottom: calc(100% + 5px); }
.so-node.is-subscriber.is-right .so-txt { left: calc(100% + 8px); top: 50%; }
.so-node.is-subscriber.is-left .so-txt { right: calc(100% + 8px); top: 50%; }
.so-name { font-size: 11.5px; font-weight: 650; line-height: 1.25; white-space: nowrap; max-width: 128px; overflow: hidden; text-overflow: ellipsis; color: var(--text-primary); }
.so-impl { font-family: var(--font-family-mono); font-size: 10px; color: var(--text-tertiary); white-space: nowrap; }
.so-node.is-ghost .so-name, .so-node.is-off .so-name { color: var(--text-tertiary); }

.so-add {
  position: absolute; transform: translate(-50%, -50%);
  display: inline-flex; align-items: center; gap: 5px;
  height: 28px; padding: 0 10px 0 7px;
  border-radius: 999px; border: 1px dashed var(--brand-400);
  background: var(--bg-container); color: var(--brand-500);
  font-size: 11px; font-weight: 650; cursor: pointer;
  box-shadow: var(--shadow-md);
  transition: background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
}
.so-add:hover { background: var(--brand-50); transform: translate(-50%, -50%) scale(1.05); }
.so-add i { font-style: normal; display: grid; place-items: center; width: 15px; height: 15px; border-radius: 50%; border: 1px solid currentColor; font-size: 11px; }

@media (prefers-reduced-motion: reduce) {
  .so-sweep-g, .so-core-pulse, .so-node.is-s-active .so-body, .so-edge.is-s-active { animation: none; }
}
</style>
