<script setup lang="ts">
/**
 * FlowNodeCard —— 画布节点的卡片体
 *
 * 对应 X6 官方 DAG 示例（https://x6.antv.antgroup.com/examples/showcase/practices/#dag ，
 * 源码 site/examples/showcase/practices/demo/dag.tsx）里的 `AlgoNode`：官方用
 * `@antv/x6-react-shape` 把节点体交给 React 组件渲染，本组件用 Vue 侧的对应物
 * `@antv/x6-vue-shape` 注册，视觉同样是一张 216×64 的横向卡片。
 *
 * 视觉口径（koi）：
 *   - 卡片 = 表面色 + 1px 细环（box-shadow 画，不吃盒模型）+ 轻投影，圆角 13px；
 *   - 左侧 30×30 彩色图标磁贴（节点类型色，白字图标），替代旧版左竖条；
 *   - 右侧状态环：待执行空心环 / 执行中转圈 / 完成对勾 / 异常感叹号；
 *   - 摘要行右侧挂角标（badges），完成后第二行显示耗时胶囊。
 *
 * 之所以自己订阅 `change:data` 而不等 vue-shape 重渲：`x6-vue-shape` 是用
 * `createApp` 把本组件挂到 `<foreignObject>` 里的，`node` 只是普通 prop、不是响应式，
 * 且 x6 的 `NodeView.confirmUpdate` 不会因为 `setData` 带上 `vue` action
 * （见 node_modules/@antv/x6-vue-shape/es/view.js 与 x6/es/view/node.js）。
 * 所以 `updateNode()` 改了 label / 颜色 / 图标后，必须靠这里的订阅把新值读进 state，
 * 否则画布上的名字不会跟着变。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Graph, Node } from "@antv/x6";

/** vue-shape 注入的 X6 节点实例 */
const props = defineProps<{ node: Node; graph: Graph }>();

/** 卡片上真正要显示的东西；每次 change:data 整体重算 */
interface CardState {
  /** 节点类型标识 */
  type: string;
  /** 显示名，用户可改 */
  label: string;
  /** 类型中文名，作为标签右侧的弱化说明 */
  typeLabel: string;
  /** 图标磁贴底色 */
  color: string;
  /** 24×24 描边 path */
  icon: string;
  /** 节点图片 URL；非空时优先于 icon 渲染 <img> */
  image: string;
  /** 回放/校验描边色；空串表示不启用状态描边 */
  strokeColor: string;
  /** 回放/校验描边粗细（px） */
  strokeWidth: number;
  /** 卡片第二行状态文本（重播时显示「开始时间 · 耗时」）；空串不渲染 */
  stateText: string;
  /** 正在循环/当前执行：主色状态环 + 呼吸投影 */
  looping: boolean;
  summary: string;
  badges: string[];
}

const state = ref<CardState>({
  type: "",
  label: "",
  typeLabel: "",
  color: "var(--brand-500)",
  icon: "",
  image: "",
  strokeColor: "",
  strokeWidth: 1.5,
  stateText: "",
  looping: false,
  summary: "",
  badges: [],
});

/** 从节点 data 读出卡片状态 */
function read(): CardState {
  const data = (props.node.getData() ?? {}) as {
    flowType?: string;
    flowLabel?: string;
    flowTypeLabel?: string;
    flowColor?: string;
    flowIcon?: string;
    flowImage?: string;
    flowStrokeColor?: string;
    flowStrokeWidth?: number;
    flowStateText?: string;
    flowLooping?: boolean;
    flowData?: { presentation?: { summary?: string; badges?: string[] } };
  };
  const presentation = data.flowData?.presentation;
  return {
    type: data.flowType ?? "default",
    label: data.flowLabel ?? "",
    typeLabel: data.flowTypeLabel ?? "",
    color: data.flowColor || "var(--brand-500)",
    icon: data.flowIcon || "",
    image: data.flowImage || "",
    strokeColor: data.flowStrokeColor ?? "",
    strokeWidth: data.flowStrokeWidth ?? 1.5,
    stateText: data.flowStateText ?? "",
    looping: Boolean(data.flowLooping),
    summary: presentation?.summary ?? "",
    badges: Array.isArray(presentation?.badges) ? presentation.badges : [],
  };
}

/** 图标磁贴色；同时给角标与状态环取色 */
const accentStyle = computed(() => ({ "--flow-node-accent": state.value.color }));

/**
 * 状态描边只改「环 + 光晕」，不改变节点白底和图标底色。
 *
 * 用 box-shadow 叠两层环而不是 border，避免状态切换时盒子尺寸变化导致
 * X6 里已经算好的连线端口位置抖动。
 */
const cardStyle = computed(() => {
  const style: Record<string, string> = {};
  const { strokeColor, strokeWidth } = state.value;
  if (strokeColor) {
    style.boxShadow = `0 0 0 ${Math.max(1, strokeWidth)}px ${strokeColor}, var(--shadow-md)`;
  } else if (state.value.looping) {
    style.boxShadow =
      "0 0 0 1.5px color-mix(in srgb, var(--brand-500) 78%, transparent), 0 12px 24px -14px color-mix(in srgb, var(--brand-500) 70%, transparent)";
  }
  return style;
});

/**
 * 状态环语义：error / done / running / idle。
 *
 * 引擎只给一个自由色值（宿主可能传 `var(--status-error)`、`#f46649`、`rgb(...)`），
 * 所以按字符串里的语义关键词判异常；判不出来的一律按「完成」画对勾 ——
 * 回放里绝大多数状态描边就是「这一步走完了」。
 */
const statusKind = computed<"error" | "done" | "running" | "idle">(() => {
  const raw = state.value.strokeColor.toLowerCase();
  if (raw) {
    return /error|danger|alarm|fail|red|p0|p1/.test(raw) ? "error" : "done";
  }
  return state.value.looping ? "running" : "idle";
});

state.value = read();

/**
 * 类型标签只在与显示名**不同**时才占位。
 *
 * 调色板里 `typeLabel` 多半就等于新建时的 label（如「HTTP 请求」），照原样再渲染一遍
 * 就是「HTTP 请求  HTTP 请求」的噪声；但用户改名后它又是唯一能看出节点类型的线索，
 * 所以判据是「不相等才显示」，不是「非空才显示」。
 */
function kindOf(): string {
  const s = state.value;
  if (!s.typeLabel || s.typeLabel === s.label) {
    return "";
  }
  return s.typeLabel;
}

/** 摘要行文案：业务摘要 > 类型名 > 空 */
const subline = computed(() => state.value.summary || kindOf() || state.value.typeLabel || "");

/** 角标最多渲染两个：节点只有 64px 高，再多会压掉摘要行 */
const badges = computed(() => state.value.badges.slice(0, 2));

/** data 变了就把新值读进 state，触发重绘 */
function sync() {
  const next = read();
  // 换图时要复位「加载失败」标记，否则上一张图裂了之后换张好图也永远显示不出来
  if (next.image !== state.value.image) {
    imageBroken.value = false;
  }
  state.value = next;
}

/** 图片 URL 是否已加载失败；失败则回落到 SVG path */
const imageBroken = ref(false);

// 首次挂载后订阅。onMounted 之前 getData 已可读，故 state 的初值在 setup 里就填好，
// 避免「先渲染空卡片再补数据」造成的一帧闪烁。
onMounted(() => {
  props.node.on("change:data", sync);
});

onBeforeUnmount(() => {
  props.node.off("change:data", sync);
});

// 兜底：若 vue-shape 未来改成把 node 换成新引用，靠 watch 也能补一次同步
watch(() => props.node, sync);
</script>

<template>
  <!--
    宽度/高度必须写死成 100%：foreignObject 内的根元素要铺满 X6 给的 216×64 盒子。
    状态类名（is-running / is-done / is-error）供样式层画状态环与投影。
  -->
  <div
    class="flow-node-card"
    :class="[
      `is-${statusKind}`,
      { 'flow-node-card--looping': state.looping, 'has-state-text': !!state.stateText },
    ]"
    :style="[accentStyle, cardStyle]"
  >
    <span class="flow-node-icon">
      <!--
        图片优先于 SVG path：内部业务图（应用/处理器图标）用 <img> 比硬凑 24×24
        path 方便得多。object-fit: contain 保证非方图不撑破圆角块。
        加载失败（onerror）时回落到 path —— 图标 URL 挂了不应该让节点变成空白。
      -->
      <img
        v-if="state.image && !imageBroken"
        class="flow-node-img"
        :src="state.image"
        alt=""
        @error="imageBroken = true"
      />
      <svg
        v-else
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path :d="state.icon" />
      </svg>
    </span>

    <div class="flow-node-content">
      <span class="flow-node-label" :title="state.label">{{ state.label }}</span>
      <span class="flow-node-summary" :title="subline">{{ subline }}</span>
    </div>

    <span class="flow-node-aside">
      <span class="flow-node-badges" v-if="badges.length">
        <small v-for="badge in badges" :key="badge">{{ badge }}</small>
      </span>
      <span class="flow-node-status" :class="`is-${statusKind}`" aria-hidden="true">
        <svg v-if="statusKind === 'error'" viewBox="0 0 10 10" width="8" height="8">
          <path d="M5 1.6v4.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          <circle cx="5" cy="8.1" r="0.95" fill="currentColor" />
        </svg>
      </span>
    </span>

    <span v-if="state.stateText" class="flow-node-state" :title="state.stateText">{{ state.stateText }}</span>
  </div>
</template>

<style scoped>
/*
 * 尺寸刻意不写固定数值，而是 100%：X6 会按 register 时给的 width/height 建 foreignObject，
 * 卡片跟着走，以后调 shapes.ts 里的 NODE_WIDTH/NODE_HEIGHT 不必再回来改这里。
 */
.flow-node-card {
  --flow-node-accent: var(--brand-500);
  position: relative;
  display: grid;
  grid-template-areas:
    "icon content aside"
    "state state state";
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 8px 10px;
  column-gap: 9px;
  row-gap: 2px;
  overflow: hidden;
  background:
    linear-gradient(180deg, color-mix(in srgb, var(--flow-node-accent) 4%, var(--bg-container)) 0%, var(--bg-container) 58%);
  border-radius: 13px;
  /* 1px 细环用 box-shadow 画：不占盒模型，状态切换时端口位置不抖 */
  box-shadow: 0 0 0 1px var(--border-subtle), var(--shadow-sm);
  font-family: var(--flow-font, inherit);
  cursor: grab;
  user-select: none;
  transition:
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-normal) var(--ease-out);
}
.flow-node-card:active {
  cursor: grabbing;
}
.has-state-text {
  grid-template-rows: minmax(0, 1fr) auto;
}

/* 图标磁贴：节点类型色实底 + 白字图标 + 同色柔光 */
.flow-node-icon {
  grid-area: icon;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: none;
  color: var(--text-inverse);
  background: var(--flow-node-accent);
  border-radius: 9px;
  box-shadow: 0 6px 12px -8px color-mix(in srgb, var(--flow-node-accent) 85%, transparent);
  overflow: hidden;
  transition: box-shadow var(--duration-normal) var(--ease-out);
}
/* 图片铺满图标块并保持比例：非方图直接 width/height 100% 会被拉变形 */
.flow-node-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.flow-node-content {
  grid-area: content;
  display: grid;
  gap: 2px;
  min-width: 0;
}
.flow-node-label {
  display: block;
  min-width: 0;
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: 0.1px;
  color: var(--text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flow-node-summary {
  overflow: hidden;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.is-done .flow-node-summary,
.is-error .flow-node-summary {
  color: var(--text-secondary);
}

/* 右侧停靠区：角标在上、状态环在下 */
.flow-node-aside {
  grid-area: aside;
  display: grid;
  justify-items: end;
  gap: 3px;
  align-self: start;
  padding-top: 1px;
}
.flow-node-badges {
  display: flex;
  gap: 3px;
  max-width: 86px;
  overflow: hidden;
}
.flow-node-badges small {
  padding: 1px 4px;
  font-size: 9px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-secondary);
  white-space: nowrap;
  background: var(--bg-fill);
  border-radius: 5px;
}

/*
 * 状态环：14px 圆环，待机空心、执行中转圈、完成对勾、异常感叹号。
 * 环在卡片右上角，不占内容宽度，也不随 label 长度漂移。
 */
.flow-node-status {
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  box-sizing: border-box;
  border-radius: 50%;
  color: var(--text-inverse);
  box-shadow: inset 0 0 0 1.5px var(--border-default);
  transition:
    background-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);
}
.flow-node-status.is-running {
  border: 2px solid transparent;
  border-top-color: var(--brand-500);
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--brand-500) 20%, transparent);
  animation: flow-node-spin 0.72s linear infinite;
}
.flow-node-status.is-done {
  background: var(--status-success);
  box-shadow: none;
}
.flow-node-status.is-done::after {
  content: "";
  width: 3.5px;
  height: 6.5px;
  margin-top: -1.5px;
  border: solid var(--text-inverse);
  border-width: 0 1.6px 1.6px 0;
  transform: rotate(45deg);
}
.flow-node-status.is-error {
  background: var(--status-error);
  box-shadow: none;
}
@keyframes flow-node-spin {
  to {
    transform: rotate(360deg);
  }
}

/* 执行中：卡片轻微浮起 + 主色呼吸光，回放时一眼定位当前步 */
.flow-node-card.is-running {
  transform: translateY(-1px);
}
.flow-node-card.is-running .flow-node-icon {
  box-shadow:
    0 6px 12px -6px color-mix(in srgb, var(--flow-node-accent) 90%, transparent),
    0 0 0 3px color-mix(in srgb, var(--flow-node-accent) 14%, transparent);
}
/* 流光扫过：执行中的卡片有一道极淡的主色高光横向掠过，替代旧版整体透明度闪烁 */
.flow-node-card.is-running::after,
.flow-node-card.flow-node-card--looping::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  background: linear-gradient(
    105deg,
    transparent 34%,
    color-mix(in srgb, var(--brand-500) 13%, transparent) 50%,
    transparent 66%
  );
  transform: translateX(-110%);
  animation: flow-node-sheen 2.4s var(--ease-out) infinite;
}
@keyframes flow-node-sheen {
  to {
    transform: translateX(110%);
  }
}

/*
 * 状态文本：重播时在卡片第二行显示「开始时间 · 耗时」，等宽字体 + 胶囊底，
 * 与摘要行区分开；36px 高度塞不下，X6 容器会按 stateText 加高。
 */
.flow-node-state {
  grid-area: state;
  justify-self: start;
  min-width: 0;
  max-width: 100%;
  margin-top: 1px;
  padding: 1px 5px;
  overflow: hidden;
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  white-space: nowrap;
  text-overflow: ellipsis;
  background: var(--bg-fill);
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}

/* 旧类名保留：外部宿主可能按压 typeLabel 渲染过自定义节点体，样式仍可用 */
.flow-node-kind {
  flex: none;
  max-width: 56px;
  margin-left: 6px;
  overflow: hidden;
  font-size: 11px;
  color: var(--text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .flow-node-card,
  .flow-node-status,
  .flow-node-icon {
    transition: none;
  }
  .flow-node-status.is-running,
  .flow-node-card--looping {
    animation: none;
  }
  .flow-node-card.is-running::after,
  .flow-node-card.flow-node-card--looping::after {
    display: none;
  }
  .flow-node-card.is-running {
    transform: none;
  }
}
</style>
