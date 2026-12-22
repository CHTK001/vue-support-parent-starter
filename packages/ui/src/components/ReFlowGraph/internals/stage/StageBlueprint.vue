<script setup lang="ts">
/**
 * ReFlowGraph 舞台布局 · 蓝图 Blueprint（设计探索方案 04 真实复刻）
 *
 * 工程制图：细网格坐标纸 + 角标 + 图签 + 直角零件框（A 采集 / B 处理 / C 投递 / D 订阅）
 * + 正交带箭头导线 + 跨距尺寸标注；数字走 koi 令牌的等宽字体；支持实时进度着色。
 */
import { computed, ref } from "vue";
import type { FlowStageItem, FlowStageModel, FlowStageNodeState, FlowStageNodeStates } from "./types";
import { flowStageLetter, flowStageRole } from "./types";
import { useStageFrame } from "./useStageFrame";

const props = withDefaults(defineProps<{ model: FlowStageModel; states?: FlowStageNodeStates; pickedId?: string | null }>(), { states: () => ({}), pickedId: null });
const emit = defineEmits<{ (e: "node-click", item: FlowStageItem): void; (e: "add", stage?: string): void }>();

const flowEl = ref<HTMLElement | null>(null);
const { w, h } = useStageFrame(flowEl);

interface BpNode { item: FlowStageItem; x: number; y: number; cls: string; no: string; role: string; state?: FlowStageNodeState; }
interface BpWire { id: string; d: string; hot: boolean; dim: boolean; delay: number; endX: number; endY: number; startX: number; startY: number; state?: FlowStageNodeState; }

const geo = computed(() => {
  const W = w.value || 1000;
  const H = h.value || 700;
  const m = props.model;
  const baseY = Math.round(H * 0.46);
  const pos = new Map<string, { x: number; y: number }>();
  const nodes: BpNode[] = [];
  const stateOf = (id: string): FlowStageNodeState | undefined => props.states?.[id];
  // 画线状态取两端节点：失败 > 进行中 > 有异常 > 已通过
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
  const stageLo = 0.215;
  const stageHi = 0.655;
  const spacing = stageN > 1 ? ((stageHi - stageLo) * W) / (stageN - 1) : 999;
  // 宽度跟随处理段列距收缩（列距减 10px 留出导线与箭头），5 段处理节点在 1280 视口下不再互相叠压；
  // 窄列时由根节点 .is-dense 同步收紧字号与内边距，长实现名改为两行折行显示（不再被省略号截断）
  const nodeW = Math.round(Math.max(68, Math.min(134, spacing - 10)));
  const subW = Math.round(Math.max(70, Math.min(104, nodeW + 2)));
  const dense = nodeW < 86;
  const halfOf = (item: FlowStageItem) => (item.kind === "subscriber" ? subW / 2 : nodeW / 2);

  const cols: Array<{ x: number; spread: number; items: FlowStageItem[] }> = [];
  cols.push({ x: 0.085, spread: 92, items: m.collectors });
  if (stageN === 1) cols.push({ x: 0.44, spread: 84, items: m.stageItems });
  else m.stageItems.forEach((item, i) => cols.push({ x: stageLo + ((stageHi - stageLo) * i) / Math.max(1, stageN - 1), spread: 84, items: [item] }));
  cols.push({ x: 0.8, spread: 86, items: m.sinks });
  // 订阅端允许两行折行后更高，列距从 72 放宽到 82，避免上下卡片相碰
  cols.push({ x: 0.92, spread: 82, items: m.subscribers });

  const counter = { A: 0, B: 0, C: 0, D: 0 };
  cols.forEach((col) => {
    const list = col.items;
    if (!list.length) return;
    const cx = Math.round(col.x * W);
    const n = list.length;
    const step = Math.min(col.spread, (H - 210) / Math.max(1, n));
    list.forEach((item, i) => {
      const cy = Math.round(baseY + (i - (n - 1) / 2) * step);
      pos.set(item.id, { x: cx, y: cy });
      // 头部编号行只写「序号 · 角色」（统一 2~3 字，窄节点下也不会被省略号截断）；具体类型 / 阶段在 name 与 impl 行里
      const role = flowStageRole(item);
      const letter = flowStageLetter(item.kind);
      counter[letter as "A" | "B" | "C" | "D"] += 1;
      const cls =
        `is-${item.kind}` +
        (item.placeholder ? " is-ghost" : "") +
        (item.kind === "sink" && !item.registered && !item.placeholder ? " is-off" : "") +
        (item.kind === "subscriber" && !item.enabled && !item.placeholder ? " is-off" : "") +
        (props.pickedId === item.id ? " is-picked" : "");
      nodes.push({ item, x: cx, y: cy, cls, no: `${letter}${counter[letter as "A" | "B" | "C" | "D"]}`, role, state: stateOf(item.id) });
    });
  });

  // 导线：正交折线（横 → 竖 → 横），与旧版蓝图样张一致
  const flat = m.stageItems;
  const chain: Array<{ from: string; to: string; hot: boolean }> = [];
  const firstStage = flat[0]?.id;
  const firstSink = m.sinks[0]?.id;
  for (const c of m.collectors) {
    if (firstStage) chain.push({ from: c.id, to: firstStage, hot: !c.placeholder });
    else if (firstSink) chain.push({ from: c.id, to: firstSink, hot: !c.placeholder });
  }
  for (let i = 0; i < flat.length - 1; i += 1) chain.push({ from: flat[i].id, to: flat[i + 1].id, hot: !flat[i].placeholder && !flat[i + 1].placeholder });
  if (flat.length) for (const s of m.sinks) chain.push({ from: flat[flat.length - 1].id, to: s.id, hot: s.enabled && !s.placeholder });
  if (!flat.length) for (const c of m.collectors) for (const s of m.sinks) chain.push({ from: c.id, to: s.id, hot: s.enabled && !s.placeholder });
  for (const e of m.edges) if (e.subscriber) chain.push({ from: e.from, to: e.to, hot: true });

  const byId = new Map(m.all.map((it) => [it.id, it]));
  const wires: BpWire[] = [];
  chain.forEach((e, idx) => {
    const p1 = pos.get(e.from);
    const p2 = pos.get(e.to);
    if (!p1 || !p2) return;
    const fromItem = byId.get(e.from);
    const toItem = byId.get(e.to);
    if (!fromItem || !toItem) return;
    const half1 = halfOf(fromItem);
    const half2 = halfOf(toItem);
    const x1 = Math.round(p1.x + half1);
    const y1 = p1.y;
    const x2 = Math.round(p2.x - half2 - 2);
    const y2 = p2.y;
    const midX = Math.round((x1 + x2) / 2);
    const d = Math.abs(y1 - y2) < 1 ? `M${x1} ${y1} L${x2} ${y2}` : `M${x1} ${y1} L${midX} ${y1} L${midX} ${y2} L${x2} ${y2}`;
    wires.push({ id: `bpw${idx}`, d, hot: e.hot, dim: !e.hot, delay: Math.min(idx * 55, 520), endX: x2, endY: y2, startX: x1, startY: y1, state: edgeState(e.from, e.to) });
  });
  const mainWire = wires.filter((x) => x.hot).sort((a, b) => b.d.length - a.d.length)[0] ?? null;

  // 尺寸标注线（处理段跨距）
  const x0 = Math.round((stageN > 1 ? stageLo : 0.44) * W);
  const x1d = Math.round((stageN > 1 ? stageHi : 0.44) * W);
  const dimY = Math.round(baseY + Math.min(H * 0.32, 232));
  const dimMid = Math.round((x0 + x1d) / 2);

  // 添加按钮放在跨距尺寸线正下方居中：不再压到右侧 Sink 列（列位置随 W 变化，原先定在 0.712W 会与 4 个 Sink 重叠）
  const addX = dimMid;
  const addY = Math.round(dimY + 36);

  return { W, H, baseY, nodes, wires, nodeW, subW, dense, mainWire, x0, x1d, dimY, dimMid, addX, addY, stageN };
});
</script>

<template>
  <div class="bp" :class="{ 'is-dense': geo.dense }">
    <span class="bp-corner is-tl" /><span class="bp-corner is-tr" /><span class="bp-corner is-bl" /><span class="bp-corner is-br" />

    <!-- 图签：图纸的一部分（不是页面页头） -->
    <div class="bp-titleblock" aria-label="图签">
      <div class="bp-tb-cell"><span>项目 / 服务</span><b>{{ model.serviceName }} <em>· {{ model.serviceId }}</em></b></div>
      <div class="bp-tb-cell"><span>图号 / 管线</span><b>DL-{{ (model.pipelineId || "none").toUpperCase() }} <em>· {{ model.pipelineId || "未绑定" }}</em></b></div>
      <div class="bp-tb-cell"><span>规模</span><b>{{ model.all.filter((x) => !x.placeholder).length }} 节点 <em>· {{ model.sinks.length }} Sink</em></b></div>
      <div class="bp-tb-cell">
        <span>状态</span>
        <b>
          <span class="bp-tb-live" :class="{ 'is-warn': model.degraded, 'is-off': !model.running }"><i class="bp-dot" :class="model.degraded ? 'is-warn' : model.running ? 'is-on' : ''" />{{ model.degraded ? "部分失败" : model.running ? "运行中" : "已停止" }}</span>
        </b>
      </div>
    </div>

    <div ref="flowEl" class="bp-flow" :style="{ '--bp-w': `${geo.nodeW}px`, '--bp-subw': `${geo.subW}px` }">
      <svg class="bp-svg" :viewBox="`0 0 ${geo.W} ${geo.H}`" :width="geo.W" :height="geo.H" aria-hidden="true">
        <template v-for="wire in geo.wires" :key="wire.id">
          <path class="bp-wire" :class="[{ 'is-dim': wire.dim }, wire.state ? `is-s-${wire.state}` : '']" :d="wire.d" :style="{ animationDelay: `${wire.delay}ms` }" />
          <path class="bp-arrow" :class="[{ 'is-dim': wire.dim }, wire.state ? `is-s-${wire.state}` : '']" :d="`M${wire.endX + 1} ${wire.endY} l-7 -3.6 v7.2 z`" />
          <circle class="bp-junction" :class="wire.state ? `is-s-${wire.state}` : ''" :cx="wire.startX" :cy="wire.startY" r="2.6" />
        </template>
        <template v-if="geo.mainWire">
          <path :id="geo.mainWire.id + '-motion'" :d="geo.mainWire.d" fill="none" stroke="none" />
          <rect class="bp-packet" width="6" height="6" x="-3" y="-3">
            <animateMotion dur="6s" repeatCount="indefinite"><mpath :href="`#${geo.mainWire.id}-motion`" /></animateMotion>
          </rect>
          <rect class="bp-packet" width="5" height="5" x="-2.5" y="-2.5" opacity="0.7">
            <animateMotion dur="6s" begin="2.4s" repeatCount="indefinite"><mpath :href="`#${geo.mainWire.id}-motion`" /></animateMotion>
          </rect>
        </template>

        <!-- 跨距尺寸标注 -->
        <line class="bp-dim" :x1="geo.x0" :y1="geo.dimY" :x2="geo.x1d" :y2="geo.dimY" />
        <line class="bp-dim" :x1="geo.x0" :y1="geo.dimY - 8" :x2="geo.x0" :y2="geo.dimY + 8" />
        <line class="bp-dim" :x1="geo.x1d" :y1="geo.dimY - 8" :x2="geo.x1d" :y2="geo.dimY + 8" />
        <rect :x="geo.dimMid - 84" :y="geo.dimY - 9" width="168" height="18" fill="var(--bg-page)" />
        <text class="bp-dim-text" :x="geo.dimMid" :y="geo.dimY + 4" text-anchor="middle">处理段跨距 · {{ geo.stageN }} 站 · 基准 4px</text>
      </svg>

      <button
        v-for="p in geo.nodes"
        :key="p.item.id"
        type="button"
        class="bp-node"
        :class="[p.cls, p.state ? `is-s-${p.state}` : '']"
        :style="{ left: `${p.x}px`, top: `${p.y}px` }"
        :data-node-id="p.item.id"
        :data-node-state="p.state || 'idle'"
        :title="`${p.item.label} · ${p.item.summary || p.item.impl}`"
        :aria-label="p.item.label"
        @click="emit('node-click', p.item)"
      >
        <span class="bp-node-top"><span>{{ p.no }} · {{ p.role }}</span><i>{{ p.item.kind === "subscriber" ? "◦" : p.item.glyph }}</i></span>
        <span class="bp-node-name">{{ p.item.label }}</span>
        <span class="bp-node-impl">{{ p.item.impl }}</span>
      </button>

      <button type="button" class="bp-add" data-add-node :style="{ left: `${geo.addX}px`, top: `${geo.addY}px` }" title="添加处理节点（打开 ReDrawer 新建）" @click="emit('add', 'cleaner')">
        <i>＋</i>添加节点
      </button>

      <span class="bp-note">注：网格基准 4px · 所有区块间距取 4px（--space-1）· 卡片宽高比 1.618 : 1</span>
    </div>
  </div>
</template>

<style scoped>
.bp {
  position: absolute; inset: 0; overflow: hidden;
  display: flex; flex-direction: column;
  background-color: var(--bg-page);
  background-image:
    linear-gradient(to right, color-mix(in srgb, var(--brand-500) 9%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in srgb, var(--brand-500) 9%, transparent) 1px, transparent 1px),
    linear-gradient(to right, color-mix(in srgb, var(--brand-500) 4%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in srgb, var(--brand-500) 4%, transparent) 1px, transparent 1px);
  background-size: 80px 80px, 80px 80px, 16px 16px, 16px 16px;
  border: 1px solid var(--brand-300);
  border-radius: var(--radius-sm);
}
.bp-corner { position: absolute; width: 14px; height: 14px; border: 1.5px solid var(--brand-500); pointer-events: none; z-index: 3; }
.bp-corner.is-tl { left: -1px; top: -1px; border-right: 0; border-bottom: 0; }
.bp-corner.is-tr { right: -1px; top: -1px; border-left: 0; border-bottom: 0; }
.bp-corner.is-bl { left: -1px; bottom: -1px; border-right: 0; border-top: 0; }
.bp-corner.is-br { right: -1px; bottom: -1px; border-left: 0; border-top: 0; }

.bp-titleblock {
  flex: 0 0 auto; position: relative; z-index: 2;
  display: flex; align-items: stretch;
  margin: 10px 12px 0; width: fit-content; max-width: calc(100% - 24px);
  border: 1px solid var(--brand-500);
  font-family: var(--font-family-mono);
  background: color-mix(in srgb, var(--bg-page) 72%, transparent);
}
.bp-tb-cell { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 5px 10px 4px; border-right: 1px solid var(--brand-300); min-width: 0; text-align: left; }
.bp-tb-cell:last-child { border-right: 0; }
.bp-tb-cell > span { font-size: 9px; letter-spacing: 0.14em; color: var(--brand-600); text-transform: uppercase; white-space: nowrap; text-align: left; }
.bp-tb-cell b { font-size: 11.5px; font-weight: 700; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; text-align: left; }
.bp-tb-cell b em { font-style: normal; color: var(--text-tertiary); font-weight: 500; }
.bp-tb-live { display: inline-flex; align-items: center; gap: 5px; font-family: var(--font-family-base); font-size: 11px; font-weight: 650; color: var(--status-success); letter-spacing: 0; }
.bp-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-offline); flex: 0 0 auto; }
.bp-dot.is-on { background: var(--pulse-online); }
.bp-dot.is-warn { background: var(--status-warning); }
.bp-tb-live.is-warn { color: var(--status-warning); }
.bp-tb-live.is-off { color: var(--text-tertiary); }

.bp-flow { position: relative; flex: 1 1 auto; min-height: 0; margin-top: 4px; }
.bp-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.bp-wire { fill: none; stroke: var(--brand-500); stroke-width: 1.4; stroke-linejoin: miter; stroke-dasharray: 520; stroke-dashoffset: 520; animation: bp-draw 1.2s var(--ease-out) forwards; }
.bp-wire.is-dim { stroke: var(--text-tertiary); stroke-dasharray: 4 4; stroke-dashoffset: 0; animation: none; opacity: 0.7; }
@keyframes bp-draw { to { stroke-dashoffset: 0; } }
/* 实时进度导线：经过（绿）/ 进行中（橙，流动）/ 有异常（黄）/ 失败（红） */
.bp-wire.is-s-passed { stroke: var(--status-success); stroke-width: 1.8; stroke-dasharray: none; stroke-dashoffset: 0; animation: none; opacity: 1; }
.bp-wire.is-s-active { stroke: var(--pulse-unknown); stroke-width: 2.2; stroke-dasharray: 7 5; stroke-dashoffset: 0; animation: bp-flow 0.7s linear infinite; opacity: 1; }
.bp-wire.is-s-warn { stroke: var(--sev-p2-text); stroke-width: 1.8; stroke-dasharray: 3 4; stroke-dashoffset: 0; animation: none; opacity: 1; }
.bp-wire.is-s-failed { stroke: var(--status-error); stroke-width: 2.2; stroke-dasharray: none; stroke-dashoffset: 0; animation: none; opacity: 1; }
@keyframes bp-flow { to { stroke-dashoffset: -24; } }
.bp-arrow { fill: var(--brand-500); }
.bp-arrow.is-dim { fill: var(--text-tertiary); }
.bp-arrow.is-s-passed { fill: var(--status-success); }
.bp-arrow.is-s-active { fill: var(--pulse-unknown); }
.bp-arrow.is-s-warn { fill: var(--sev-p2-text); }
.bp-arrow.is-s-failed { fill: var(--status-error); }
.bp-junction { fill: var(--bg-page); stroke: var(--brand-500); stroke-width: 1.4; }
.bp-junction.is-s-passed { stroke: var(--status-success); }
.bp-junction.is-s-active { stroke: var(--pulse-unknown); }
.bp-junction.is-s-warn { stroke: var(--sev-p2-text); }
.bp-junction.is-s-failed { stroke: var(--status-error); }
.bp-packet { fill: var(--brand-500); }
.bp-dim { stroke: var(--brand-600); stroke-width: 1; opacity: 0.85; }
.bp-dim-text { fill: var(--brand-600); font-family: var(--font-family-mono); font-size: 10px; letter-spacing: 0.08em; }

.bp-node {
  position: absolute; transform: translate(-50%, -50%);
  width: var(--bp-w); padding: 7px 8px 8px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
  border: 1px solid var(--brand-500);
  border-radius: 3px;
  background: var(--bg-page);
  color: var(--text-primary);
  text-align: left; cursor: pointer;
  box-shadow: 3px 3px 0 color-mix(in srgb, var(--brand-500) 16%, transparent);
  transition: box-shadow var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
}
.bp-node:hover { transform: translate(-50%, -50%) translate(-1px, -1px); box-shadow: 5px 5px 0 color-mix(in srgb, var(--brand-500) 22%, transparent); }
.bp-node:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.bp-node-top { display: flex; align-items: center; justify-content: flex-start; align-self: stretch; font-family: var(--font-family-mono); font-size: 9.5px; letter-spacing: 0.06em; color: var(--brand-600); gap: 4px; text-align: left; }
.bp-node-top > span { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
/* 字形徽标改为钉在卡片右上角的「零件气泡」：不再和编号行抢宽度（5 段处理节点时卡片仅 76px 宽，放同一行会把「B1 · 处理段」截断） */
.bp-node-top i { position: absolute; right: 7px; top: -12px; font-style: normal; display: inline-grid; place-items: center; width: 20px; height: 20px; border: 1px solid currentColor; border-radius: 50%; background: var(--bg-page); font-size: 10.5px; font-weight: 700; letter-spacing: 0; }
/* 三行文本统一贴同一条左基准线：主标签允许在窄卡片里折成两行（长实现名 quality-gate / search-indexer 不再被省略号截断），超过两行才裁切 */
.bp-node-name {
  align-self: stretch; min-width: 0;
  font-size: 12px; font-weight: 700; line-height: 1.22;
  white-space: normal; overflow-wrap: anywhere; text-align: left;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
.bp-node-impl { align-self: stretch; min-width: 0; font-family: var(--font-family-mono); font-size: 10px; line-height: 1.2; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
/* 窄列紧凑档（1280 视口 / 5 段处理节点）：卡片 76px，内边距 6px，编号行仍完整显示 */
.bp.is-dense .bp-node { padding: 6px 6px 7px; gap: 2px; }
.bp.is-dense .bp-node-top { font-size: 9px; letter-spacing: 0.02em; gap: 0; }
.bp.is-dense .bp-node-top i { right: 5px; top: -10px; width: 18px; height: 18px; font-size: 9.5px; }
.bp.is-dense .bp-node-name { font-size: 11px; line-height: 1.2; }
.bp.is-dense .bp-node-impl { font-size: 9.5px; }
.bp-node.is-collector { border-color: var(--brand-600); }
/* Sink 默认不再用绿色（绿色只表达进度「已经过」），改用品牌色区分类型 */
.bp-node.is-sink { border-color: var(--brand-400); box-shadow: 3px 3px 0 color-mix(in srgb, var(--brand-400) 18%, transparent); }
.bp-node.is-sink .bp-node-top { color: var(--brand-600); }
.bp-node.is-sink.is-off, .bp-node.is-ghost { border-color: var(--text-tertiary); border-style: dashed; box-shadow: none; }
.bp-node.is-sink.is-off .bp-node-top, .bp-node.is-ghost .bp-node-top { color: var(--text-tertiary); }
.bp-node.is-subscriber { width: var(--bp-subw); padding: 5px 8px 6px; border-style: dashed; border-color: var(--border-strong); box-shadow: none; background: color-mix(in srgb, var(--bg-page) 62%, transparent); }
.bp-node.is-subscriber .bp-node-top { color: var(--text-tertiary); }
.bp-node.is-subscriber .bp-node-name { font-size: 11px; font-weight: 600; line-height: 1.2; }
.bp.is-dense .bp-node.is-subscriber { padding: 4px 6px 5px; }
.bp.is-dense .bp-node.is-subscriber .bp-node-name { font-size: 10.5px; }
.bp-node.is-subscriber.is-off { border-color: var(--text-tertiary); }
.bp-node.is-ghost .bp-node-name, .bp-node.is-off .bp-node-name { color: var(--text-tertiary); }
.bp-node.is-picked { border-color: var(--brand-500); border-style: solid; box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-500) 25%, transparent), 4px 4px 0 color-mix(in srgb, var(--brand-500) 20%, transparent); outline: 2px solid var(--brand-500); outline-offset: 2px; }
/* 实时进度节点：经过（绿）/ 进行中（橙，呼吸环）/ 有异常（黄）/ 失败（红）——放在选中样式之后，进度色优先，选中态由 outline 保留 */
.bp-node.is-s-passed { border-color: var(--status-success); border-style: solid; background: color-mix(in srgb, var(--status-success) 10%, var(--bg-page)); box-shadow: 3px 3px 0 color-mix(in srgb, var(--status-success) 24%, transparent); }
.bp-node.is-s-passed .bp-node-top, .bp-node.is-s-passed .bp-node-name { color: var(--status-success); }
.bp-node.is-s-passed .bp-node-impl { color: color-mix(in srgb, var(--status-success) 74%, var(--text-primary)); }
.bp-node.is-s-active { border-color: var(--pulse-unknown); border-style: solid; background: color-mix(in srgb, var(--pulse-unknown) 14%, var(--bg-page)); animation: bp-progress-pulse 1s var(--ease-out) infinite; }
.bp-node.is-s-active .bp-node-top, .bp-node.is-s-active .bp-node-name { color: var(--pulse-unknown); }
.bp-node.is-s-active .bp-node-impl { color: color-mix(in srgb, var(--pulse-unknown) 76%, var(--text-primary)); }
.bp-node.is-s-warn { border-color: var(--sev-p2-text); border-style: solid; background: var(--sev-p2-bg); box-shadow: 3px 3px 0 var(--sev-p2-border); }
.bp-node.is-s-warn .bp-node-top, .bp-node.is-s-warn .bp-node-name { color: var(--sev-p2-text); }
.bp-node.is-s-warn .bp-node-impl { color: var(--sev-p2-text); opacity: 0.82; }
.bp-node.is-s-failed { border-color: var(--status-error); border-style: solid; background: color-mix(in srgb, var(--status-error) 12%, var(--bg-page)); box-shadow: 4px 4px 0 color-mix(in srgb, var(--status-error) 24%, transparent), 0 0 0 3px color-mix(in srgb, var(--status-error) 22%, transparent); }
.bp-node.is-s-failed .bp-node-top, .bp-node.is-s-failed .bp-node-name { color: var(--status-error); }
.bp-node.is-s-failed .bp-node-impl { color: var(--status-error); opacity: 0.82; }
@keyframes bp-progress-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--pulse-unknown) 50%, transparent), 3px 3px 0 color-mix(in srgb, var(--pulse-unknown) 22%, transparent); }
  50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--pulse-unknown) 16%, transparent), 3px 3px 0 color-mix(in srgb, var(--pulse-unknown) 22%, transparent); }
}

.bp-add {
  position: absolute; transform: translate(-50%, -50%);
  display: inline-flex; align-items: center; gap: 5px;
  height: 30px; padding: 0 10px 0 8px;
  border: 1px dashed var(--brand-500); border-radius: 3px;
  background: var(--bg-page); color: var(--brand-600);
  font-family: var(--font-family-mono); font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em;
  cursor: pointer; transition: background var(--duration-fast) var(--ease-out);
}
.bp-add:hover { background: color-mix(in srgb, var(--brand-500) 10%, var(--bg-page)); }
.bp-add i { font-style: normal; font-size: 13px; }
.bp-note { position: absolute; left: 14px; bottom: 6px; font-family: var(--font-family-mono); font-size: 10px; letter-spacing: 0.06em; color: var(--text-tertiary); pointer-events: none; }

@media (prefers-reduced-motion: reduce) {
  .bp-wire, .bp-wire.is-s-active, .bp-node.is-s-active { animation: none; stroke-dashoffset: 0; }
  .bp-packet { display: none; }
}
</style>
