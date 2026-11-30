/**
 * FlowGraphEngine —— ReFlowGraph 的 X6 内核
 *
 * 面向"流程设计器"（不是图查看器）：横向卡片节点 + 正交彩色连线 + 四向磁吸 +
 * 拖拽入板 + 框选 + 辅助线 + 撤销重做 + 就地改名 + 结构自检。
 * 观感与交互对齐 X6 官方 DAG 示例，业务差异全部走 data，不注册新图形。
 *
 * 节点体是 Vue 组件（见 shapes.ts 与 FlowNodeCard.vue），连线仍是自绘 SVG 图形。
 * 因此**节点的一切变化都必须落在 data 上**：attrs 里写 `label` / `badge` / `icon`
 * 在卡片节点上不会报错也不会生效（没有这几个选择器），是最难查的静默失效。
 *
 * 画布交互基于 X6 官方 DAG 示例（https://x6.antv.antgroup.com/examples/showcase/practices/#dag），
 * 并按数据中心等只读场景调整：空白处左键拖动用于平移，节点拖动由独立开关控制，
 * 普通滚轮缩放可按需允许；编辑时按 Shift 拖动框选，只读时关闭框选。
 *
 * 有意偏离官方的一处连接校验，理由如下：
 *
 * 1. 官方 `connecting.validateMagnet` 写作 `port-group !== 'top'`，本组件**不照抄**。
 *    官方之所以能禁掉 top，是因为它用 `anchor:'center'` + `connectionPoint:'anchor'`，
 *    连线端点落在节点中心锚上、**根本不走端口**（端口只参与高亮）；而本组件走
 *    `bottom → top` 端口连线，照抄会直接禁掉正常流程的落点，主交互被打断。
 *    改在 `validateConnection` 上落地同一语义：`top` 只作入边、`bottom` 只作出边
 *    —— 该回调带 `sourcePort`/`targetPort`，能真正区分方向（`validateMagnet` 的
 *    签名只有 `{cell, view, magnet, e}`，拿不到方向，物理上表达不了这条规则）。
 *    规则本体抽在 dagRules.ts（零 X6 依赖的纯函数），此处只做接线。
 */
import { Graph, Shape, Node as X6Node, Edge as X6Edge, Cell } from "@antv/x6";
import { Snapline } from "@antv/x6-plugin-snapline";
import { Selection } from "@antv/x6-plugin-selection";
import { Keyboard } from "@antv/x6-plugin-keyboard";
import { Clipboard } from "@antv/x6-plugin-clipboard";
import { History } from "@antv/x6-plugin-history";
import { MiniMap } from "@antv/x6-plugin-minimap";
import { Export } from "@antv/x6-plugin-export";
import type {
  FlowEdgeCreatePatch,
  FlowEdgeUpdatePatch,
  FlowEngineOptions,
  FlowGraphEngine as FlowGraphEngineContract,
  FlowInteractionPatch,
} from "./engine-types";
export type { FlowEngineHandlers, FlowEngineOptions, FlowInteractionPatch } from "./engine-types";
import { collectTraceEdgeIds, findFlowCycle, isDagTerminalAllowed } from "./dagRules";
import { flowLayers } from "./layout";
import { createCourierTrackId, createSquirrelCourier, observeCourierVisibility } from "./squirrelCourier";
import {
  DEFAULT_DIAMOND_TYPES,
  DEFAULT_NODE_COLOR,
  FLOW_EDGE_SHAPE,
  FLOW_NODE_SHAPE,
  FLOW_DIAMOND_SHAPE,
  NODE_HEIGHT,
  NODE_WIDTH,
  TIDY_GAP_X,
  TIDY_GAP_Y,
  buildFlowEdgeMetadata,
  buildFlowNodeMetadata,
  ensureFlowRegistered,
  flowEdgeAttrs,
  flowNodeShapeSpec,
  isDiamondType,
  pickFlowPorts,
  resolveFlowType,
} from "./shapes";
import type {
  FlowAlignMode,
  FlowEdge,
  FlowEdgeKind,
  FlowGraphData,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
} from "./types";

/**
 * 从 X6 事件参数里稳妥取原生 MouseEvent。
 *
 * X6 各处传的事件包装不一致（有 `originalEvent`、有 `e`），这里统一兜住；
 * 兜底构造一个空 MouseEvent 而不是抛错，让上层 `preventDefault?.()` 这类可选调用安全。
 *
 * @param e X6 事件参数
 * @returns 原生 MouseEvent；取不到时返回空事件对象
 */
function nativeEvent(e: unknown): MouseEvent {
  const box = e as { originalEvent?: MouseEvent; e?: MouseEvent };
  return ((box?.originalEvent ?? box?.e) as MouseEvent) || new MouseEvent("click");
}

/**
 * 生成带时间戳的短 id。
 *
 * @param prefix id 前缀（如 `node` / `edge`）
 * @returns 形如 `node-m0abc-x7f2q` 的唯一 id
 */
function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * X6 节点 → 业务 `FlowNode`。
 *
 * @param cell 画布上的节点
 * @returns 业务节点；坐标取整、data 里的显示字段（颜色/图标）不外泄
 */
function readFlowNode(cell: X6Node): FlowNode {
  const data = (cell.getData() ?? {}) as {
    flowType?: string;
    flowLabel?: string;
    flowData?: Record<string, unknown>;
  };
  const pos = cell.getPosition();
  return {
    id: cell.id,
    type: data.flowType ?? "default",
    label: data.flowLabel ?? "",
    x: Math.round(pos.x),
    y: Math.round(pos.y),
    data: data.flowData ?? {},
  };
}

function readFlowEdge(cell: X6Edge): FlowEdge {
  const data = (cell.getData() ?? {}) as {
    flowKind?: FlowEdgeKind;
    flowTransfer?: boolean;
    flowData?: Record<string, unknown>;
  };
  const source = cell.getSource() as { cell?: string; port?: string };
  const target = cell.getTarget() as { cell?: string; port?: string };
  const labels = cell.getLabels() as Array<{ attrs?: { label?: { text?: string } } }>;
  return {
    id: cell.id,
    from: source.cell ?? "",
    to: target.cell ?? "",
    fromPort: source.port,
    toPort: target.port,
    kind: data.flowKind ?? "normal",
    label: labels[0]?.attrs?.label?.text ?? "",
    transfer: data.flowTransfer !== false,
    data: data.flowData ?? {},
  };
}

/**
 * 只读时强制关掉的交互项。
 *
 * 单独抽成常量而不是内联在构造参数里：构造期与运行期（{@link FlowGraphEngine.setReadonly}）
 * 必须是同一份，否则会出现「建图时只读所以拖不动，切回可编辑后仍然拖不动」——
 * 两处各写一遍，早晚会对不上。
 *
 * 刻意**不包含** panning / zoom：只读视图照样要能平移和缩放去看布局，
 * 只读限制的是「改内容」，不是「看内容」。
 */
const READONLY_INTERACTING: Record<string, boolean> = {
  nodeMovable: false,
  edgeMovable: false,
  edgeLabelMovable: false,
  arrowheadMovable: false,
  vertexMovable: false,
  vertexAddable: false,
  vertexDeletable: false,
  magnetConnectable: false,
};

/** SVG 命名空间：X6 画布里的元素必须用它创建，否则只当未知 HTML 标签处理 */
const SVG_NS = "http://www.w3.org/2000/svg";

/** 小鸟完成一轮「叼取 → 运送 → 放入」的时长（秒） */
const BIRD_CYCLE_SECONDS = 3.6;

/**
 * 造一个 SVG 元素并一次性写属性。
 *
 * @param tag   标签名
 * @param attrs 属性表（值为 null/undefined 时跳过）
 * @returns 建好的元素
 */
function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | undefined | null> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v !== null && v !== undefined) {
      el.setAttribute(k, String(v));
    }
  });
  return el;
}

/**
 * 判断连线整体是否「自右向左」。
 *
 * <p>{@code rotate="auto"} 会让鸟头始终指向前进方向，左向路径上就成了倒着飞；
 * 这里取首尾两点判方向，左向时把整只鸟竖向镜像一次，视觉上始终正立。
 * 拖动节点后路径会变，但两端节点的相对左右关系通常不变，够用。</p>
 *
 * @param path 连线可视路径
 * @returns 终点在起点左侧时返回 true
 */
function pointsLeftward(path: SVGPathElement): boolean {
  try {
    const total = path.getTotalLength();
    if (!Number.isFinite(total) || total <= 0) {
      return false;
    }
    const start = path.getPointAtLength(0);
    const end = path.getPointAtLength(total);
    return end.x < start.x - 1;
  } catch {
    return false;
  }
}

/**
 * 构造「叼取 → 运送 → 放入」三段式动画。
 *
 * <p>一个周期被切成三段，靠 {@code keyTimes} 让运动只占中间一段，两端各留停顿 ——</p>
 *
 * <ol>
 *   <li><b>叼取</b>（0–18%）：鸟停在起点，起点处的包裹原样躺着；约 18% 时包裹消失、
 *       改由小鸟叼着；</li>
 *   <li><b>运送</b>（18–78%）：小鸟带着包裹沿连线飞；</li>
 *   <li><b>放入</b>（78–100%）：鸟停在终点，包裹从鸟身上消失、出现在目标端并停留，
 *       同时扩散一圈涟漪作为「已送达」的收束；随后整段淡出，进入下一轮。</li>
 * </ol>
 *
 * <p>两端包裹用 {@code keyPoints="0;0"} / {@code "1;1"} 钉在路径首尾，这样节点被拖动、
 * X6 重算 {@code d} 时它们会自动跟到新的端点，不需要我们记坐标。</p>
 *
 * @param trackId 连线 path 的元素 id，供 {@code mpath} 引用
 * @param seed    用于算相位偏移的稳定字符串（一般传连线 id）
 * @param flipY   是否竖向镜像（左向连线用）
 * @returns 挂好动画的 {@code <g>}
 */
function buildEdgeBird(trackId: string, seed: string, flipY = false): SVGGElement {
  const root = svgEl("g", { class: "flow-edge-bird", "aria-hidden": "true" });

  // 相位差：多条线同时推进时小鸟不要齐步走，否则看着像整体抖动
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 1000;
  }
  const begin = `-${((hash % 360) / 100).toFixed(2)}s`;
  const dur = `${BIRD_CYCLE_SECONDS}s`;

  // ---- 起点包裹：叼取前躺在源节点这一端 ----
  const srcParcel = svgEl("g", { class: "flow-edge-parcel flow-edge-parcel-src" });
  srcParcel.appendChild(pinToEnd(trackId, 0, dur, begin));
  srcParcel.appendChild(parcelBody());
  srcParcel.appendChild(fade("1;1;0;0", "0;0.14;0.20;1", dur, begin));
  root.appendChild(srcParcel);

  // ---- 终点包裹：放入后落在目标节点这一端 ----
  const dstParcel = svgEl("g", { class: "flow-edge-parcel flow-edge-parcel-dst" });
  dstParcel.appendChild(pinToEnd(trackId, 1, dur, begin));
  dstParcel.appendChild(parcelBody());
  dstParcel.appendChild(fade("0;0;1;1;0", "0;0.76;0.82;0.94;1", dur, begin));
  root.appendChild(dstParcel);

  // ---- 送达涟漪：包裹落到终点时扩散一圈，明确「东西放进去了」 ----
  const landing = svgEl("g", { class: "flow-edge-landing" });
  landing.appendChild(pinToEnd(trackId, 1, dur, begin));
  const ring = svgEl("circle", { class: "flow-edge-landing-ring", r: 2 });
  ring.appendChild(svgEl("animate", {
    attributeName: "r",
    values: "2;2;13;13",
    keyTimes: "0;0.82;0.94;1",
    dur,
    begin,
    repeatCount: "indefinite",
  }));
  ring.appendChild(svgEl("animate", {
    attributeName: "opacity",
    // keyTimes 必须以 1 收尾：不以 1 结尾时 Chromium 把整条动画当非法丢弃，
    // 表现为「属性一直停在初值」且控制台不报错（实测踩过）。
    values: "0;0;0.5;0;0",
    keyTimes: "0;0.82;0.85;0.94;1",
    dur,
    begin,
    repeatCount: "indefinite",
  }));
  landing.appendChild(ring);
  root.appendChild(landing);

  // ---- 小鸟本体：两端停顿 + 中间飞行 ----
  const carrier = svgEl("g", { class: "flow-edge-carrier" });
  carrier.appendChild(
    motionOnPath(trackId, {
      dur,
      begin,
      rotate: true,
      // 0–18% 停在起点（叼取），18–78% 飞行，78–100% 停在终点（放入）
      keyPoints: "0;0;1;1",
      keyTimes: "0;0.18;0.78;1",
    }),
  );
  // 一轮结束回起点是瞬移，用极短的淡出淡入盖掉这一跳
  carrier.appendChild(fade("0;1;1;0", "0;0.05;0.93;1", dur, begin));

  // 左向连线时整只鸟竖向镜像，否则 rotate="auto" 会把它倒过来飞
  const visual = svgEl("g", { class: "flow-bird-visual" });
  if (flipY) {
    visual.setAttribute("transform", "scale(1,-1)");
  }

  // 插画风小鸟：分层平涂（尾羽/躯干/头 → 肚皮 → 喙/眼 → 翅膀），
  // 头身比约 1:1.6、燕式分叉尾，造型参考设计稿里「叼信封的蓝雀」
  const body = svgEl("g", { class: "flow-bird-body" });
  body.appendChild(
    svgEl("path", {
      class: "flow-bird-tail",
      d: "M -6.2 -1.6 L -13.8 -5.8 L -11.2 -0.4 L -13.6 4.2 L -6.4 1.6 Z",
    }),
  );
  body.appendChild(svgEl("ellipse", { class: "flow-bird-torso", cx: -2.2, cy: 0.4, rx: 7.6, ry: 5 }));
  body.appendChild(svgEl("circle", { class: "flow-bird-head", cx: 5, cy: -2.4, r: 4.7 }));
  body.appendChild(svgEl("ellipse", { class: "flow-bird-belly", cx: -1.6, cy: 2.6, rx: 5, ry: 2.9 }));
  body.appendChild(
    svgEl("path", { class: "flow-bird-beak", d: "M 9.2 -3.4 L 13 -2.1 L 9.2 -0.7 L 9.9 -2.05 Z" }),
  );
  body.appendChild(svgEl("circle", { class: "flow-bird-eye", cx: 5.9, cy: -3.3, r: 1.55 }));
  body.appendChild(svgEl("circle", { class: "flow-bird-pupil", cx: 6.35, cy: -3.3, r: 0.85 }));
  body.appendChild(svgEl("circle", { class: "flow-bird-glint", cx: 6.7, cy: -3.75, r: 0.3 }));
  body.appendChild(
    svgEl("path", {
      class: "flow-bird-wing",
      d: "M 1.6 -1.4 C 0.6 -6.2, -3.2 -9.4, -8.6 -9.6 C -7.2 -8.3, -6.9 -7.2, -7.3 -5.9 C -5.8 -6.7, -4.6 -6.4, -3.7 -5.2 C -4.7 -4, -4.9 -2.7, -4.3 -1.5 C -2.4 -2.2, -0.4 -2, 1.6 -1.4 Z",
    }),
  );
  visual.appendChild(body);

  // 鸟爪下拎着的信封：只在运送段可见，与起点/终点包裹的显隐严格衔接；
  // 挂在腹下而不是压在身体上，飞行时才像「拎着东西」
  const carried = parcelBody();
  carried.setAttribute("class", "flow-edge-parcel flow-edge-carried");
  carried.setAttribute("transform", "translate(0.6, 8.6)");
  carried.appendChild(fade("0;0;1;1;0;0", "0;0.14;0.21;0.72;0.78;1", dur, begin));
  visual.appendChild(carried);

  carrier.appendChild(visual);
  root.appendChild(carrier);
  return root;
}

/**
 * 生成一个沿路径运动、且只覆盖 keyPoints 指定位置段的 {@code animateMotion}。
 *
 * @param trackId   连线 path 的 id
 * @param opts      时长、起始、是否随切线旋转、keyPoints/keyTimes
 * @returns 已挂好 {@code mpath} 的 animateMotion
 */
function motionOnPath(
  trackId: string,
  opts: {
    dur: string;
    begin: string;
    rotate?: boolean;
    keyPoints?: string;
    keyTimes?: string;
  },
): SVGAnimateMotionElement {
  const motion = svgEl("animateMotion", {
    dur: opts.dur,
    begin: opts.begin,
    repeatCount: "indefinite",
    ...(opts.rotate ? { rotate: "auto" } : {}),
    ...(opts.keyPoints ? { keyPoints: opts.keyPoints } : {}),
    ...(opts.keyTimes ? { keyTimes: opts.keyTimes } : {}),
  });
  const mpath = svgEl("mpath", { href: `#${trackId}` });
  // 旧 Chromium / Safari 只认 xlink:href；两个都写，互不影响
  mpath.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", `#${trackId}`);
  motion.appendChild(mpath);
  return motion;
}

/**
 * 把元素钉在路径的首端或末端。
 *
 * <p>用 {@code keyPoints="0;0"} 而不是自己算坐标：节点拖动时 X6 会重写连线的
 * {@code d}，钉在路径上的元素会自动跟到新端点，算出来的坐标则会留在原地。</p>
 *
 * @param trackId 连线 path 的 id
 * @param at      0=首端，1=末端
 * @param dur     周期
 * @param begin   起始偏移
 * @returns animateMotion
 */
function pinToEnd(trackId: string, at: 0 | 1, dur: string, begin: string): SVGAnimateMotionElement {
  return motionOnPath(trackId, {
    dur,
    begin,
    keyPoints: `${at};${at}`,
    keyTimes: "0;1",
  });
}

/**
 * 一个数据包裹的几何（以自身中心为原点，便于被 animateMotion 直接搬运）。
 *
 * <p>画成信封：封体 + 折盖线 + 火漆印；起点、叼着、终点三份共用。</p>
 *
 * @returns {@code <g>}，内含信封封体、折盖与封印
 */
function parcelBody(): SVGGElement {
  const g = svgEl("g", { class: "flow-edge-parcel-body" });
  g.appendChild(svgEl("rect", { class: "flow-parcel-fill", x: -4.4, y: -3.1, width: 8.8, height: 6.2, rx: 1.3 }));
  g.appendChild(svgEl("path", { class: "flow-parcel-flap", d: "M -4.4 -2.4 L 0 0.4 L 4.4 -2.4" }));
  g.appendChild(svgEl("circle", { class: "flow-parcel-seal", cx: 0, cy: 1.9, r: 1.05 }));
  return g;
}

/**
 * 透明度关键帧。
 *
 * @param values   分号分隔的透明度序列
 * @param keyTimes 分号分隔的时间点（0–1）
 * @param dur      周期
 * @param begin    起始偏移
 * @returns {@code <animate>}
 */
function fade(values: string, keyTimes: string, dur: string, begin: string): SVGAnimateElement {
  return svgEl("animate", {
    attributeName: "opacity",
    values,
    keyTimes,
    dur,
    begin,
    repeatCount: "indefinite",
  });
}

export class FlowGraphEngine implements FlowGraphEngineContract {
  graph: Graph;
  private opts: FlowEngineOptions;
  /** setData 期间抑制 change 事件，避免上层拿到半成品 */
  private loading = false;
  /**
   * 已挂上的小鸟（连线 id → 元素）。
   *
   * 必须自己记账：鸟挂在画布顶层的特效层里，不在连线视图容器内，
   * 用 {@code querySelector} 反查要么扫全图、要么在连线被删后留下孤儿。
   */
  private edgeBirds = new Map<string, SVGGElement>();
  private edgeSquirrels = new Map<string, SVGGElement>();
  private squirrelAnimation = false;
  private courierVisibility?: ReturnType<typeof observeCourierVisibility>;
  private types: FlowNodeTypeDef[];
  /**
   * 本实例建节点用的形状名。
   *
   * 存成实例字段而不是全局变量：同一页面可以同时开「内置卡片」和「自定义组件」
   * 两个画布，全局状态会让后建的把先建的形状一起换掉（实测会串）。
   */
  private nodeShape: string;
  /**
   * 走菱形的类型名单。
   *
   * 存成实例字段而不是直接读全局常量：宿主可以只给某一个画布换名单，
   * 同一页面两个画布用不同类型体系时互不影响。
   */
  private diamondTypes: readonly string[];
  /**
   * 非只读状态下宿主要求的 `interacting`。
   *
   * 必须留底：只读是「整体替换」，退出只读时要恢复成宿主当初的意图，
   * 而不是恢复成「全部可拖」—— 宿主传了 `nodeDraggable=false` 就不该被只读切换顶掉。
   * 没被宿主显式设过的键不写进这个对象，交给 X6 走默认值。
   */
  private interactingOn: Record<string, boolean> = {};
  /**
   * 框选插件实例。
   *
   * 存成字段不是为了用它的能力，而是为了 {@link togglePanning} 能临时把它关掉 ——
   * 原因见该方法的注释。
   */
  private selection: Selection;
  /** 链路追踪开关（traceOnSelect） */
  private traceOn = false;
  /** 当前被追踪高亮的边 id；clearTrace 按这份清单摘 class */
  private traced: { up: string[]; down: string[] } = { up: [], down: [] };

  constructor(options: FlowEngineOptions) {
    this.nodeShape = ensureFlowRegistered(options.nodeComponent);
    this.diamondTypes = options.diamondTypes ?? DEFAULT_DIAMOND_TYPES;
    this.opts = options;
    this.squirrelAnimation = options.squirrelAnimation ?? false;
    this.types = options.nodeTypes ?? [];
    this.traceOn = options.traceOnSelect ?? false;

    const readonly = !!options.readonly;
    // nodeDraggable 缺省 true；readonly 仍然一票否决（只读视图不该能拖）
    const nodeDraggable = !readonly && options.nodeDraggable !== false;
    this.graph = new Graph({
      container: options.container,
      autoResize: true,
      background: { color: "transparent" },
      grid: options.grid === false
        ? false
        : {
            visible: true,
            type: "dot",
            args: [
              { color: getComputedStyle(options.container).getPropertyValue("--border-default").trim(), thickness: 1 },
              { color: getComputedStyle(options.container).getPropertyValue("--border-subtle").trim(), thickness: 1, factor: 4 },
            ],
          },
      // factor 1.1 / 缩放区间取自官方 DAG 示例；modifiers 放宽到 meta 以兼容 mac
      mousewheel: {
        enabled: options.zoom !== false,
        modifiers: options.wheelZoomRequiresModifier === false ? null : ["ctrl", "meta"],
        factor: 1.1,
        minScale: 0.5,
        maxScale: 1.5,
      },
      // 拖拽画面：直接左键拖空白区即为平移，不再要求按空格（默认 leftMouseDown）
      panning: { enabled: options.panning !== false },
      connecting: {
        router: { name: "manhattan", args: { padding: 12, step: 10 } },
        connector: { name: "rounded", args: { radius: 8 } },
        anchor: "center",
        connectionPoint: "boundary",
        allowBlank: false,
        allowNode: true,
        allowEdge: false,
        allowLoop: false,
        allowMulti: false,
        highlight: true,
        snap: { radius: 24 },
        // 官方 DAG 同款：拖拽中的预览线走虚线并压到节点下层，松手前不遮挡节点
        createEdge() {
          return this.createEdge({
            shape: FLOW_EDGE_SHAPE,
            zIndex: -1,
            attrs: {
              line: {
                ...flowEdgeAttrs("normal", true).line,
                strokeDasharray: "5 5",
                targetMarker: null,
              },
            },
            data: { flowKind: "normal", flowTransfer: true, flowData: {} },
          });
        },
        // DAG 方向约束：top 是入边锚、bottom 是出边锚。此处而非 validateMagnet，
        // 因为只有本回调能拿到 sourcePort/targetPort（理由见文件头）
        validateConnection: ({ sourceCell, targetCell, sourcePort, targetPort }) => {
          if (!sourceCell || !targetCell || sourceCell === targetCell) {
            return false;
          }
          if (!isDagTerminalAllowed(sourcePort, targetPort)) {
            return false;
          }
          // 判断节点的每个出边锚只允许一条线：菱形只有 right（真）/ bottom（假）两个出边锚，
          // 不限的话能拉三条线，「一入两出」就只是画得像。存量连线同样占名额。
          // 取边走 graph.getEdges() 而不是 cell.getEdges()：后者不在 Cell 的类型面上。
          const sourceType = (sourceCell.getData() as { flowType?: string } | undefined)?.flowType;
          if (sourcePort && isDiamondType(sourceType, this.diamondTypes)) {
            const used = this.graph
              .getEdges()
              .some((e) => {
                const src = e.getSource() as { cell?: string; port?: string } | undefined;
                return src?.cell === sourceCell.id && src.port === sourcePort;
              });
            if (used) {
              return false;
            }
          }
          // 业务校验钩子：内置规则全过后再问宿主，宿主说不行就不连
          if (this.opts.canConnect) {
            const ok = this.opts.canConnect({
              from: readFlowNode(sourceCell as X6Node),
              to: readFlowNode(targetCell as X6Node),
              fromPort: sourcePort ?? undefined,
              toPort: targetPort ?? undefined,
            });
            if (!ok) {
              return false;
            }
          }
          return true;
        },
      },
      highlighting: {
        magnetAvailable: {
          name: "stroke",
          args: { padding: 4, attrs: { strokeWidth: 1.5, stroke: "var(--brand-500)" } },
        },
        // 磁吸命中态：官方 DAG 用青色 + 4px 描边并补 fill，未命中时锚点会"实心塌陷"
        magnetAdsorbed: {
          name: "stroke",
          args: { padding: 4, attrs: { fill: "var(--bg-container)", strokeWidth: 4, stroke: "var(--status-success)" } },
        },
        nodeAvailable: {
          name: "stroke",
          args: { padding: 4, attrs: { strokeWidth: 1.5, stroke: "var(--brand-500)" } },
        },
      },
      interacting: readonly
        ? { ...READONLY_INTERACTING }
        : {
            // nodeMovable 受 nodeDraggable 单独控制（见 FlowEngineOptions 的说明）
            nodeMovable: nodeDraggable,
            edgeMovable: true,
            edgeLabelMovable: true,
            arrowheadMovable: true,
            vertexMovable: true,
            vertexAddable: true,
            vertexDeletable: true,
            magnetConnectable: true,
          },
    });
    this.courierVisibility = observeCourierVisibility(options.container, () => this.graph.container?.querySelector("svg") ?? null);

    // 留一份底，供 setReadonly 退出只读时恢复；未显式设过的键不写进去，走 X6 默认
    if (!readonly) {
      this.interactingOn = { nodeMovable: nodeDraggable };
    }

    this.selection = new Selection({
      enabled: true,
      multiple: true,
      rubberband: !readonly,
      // 无修饰键的左键拖动留给平移；Shift 框选时 X6 平移管理器会让位。
      modifiers: "shift",
      // 官方 DAG 同款：框选时把节点/连线一起纳入选区
      rubberNode: true,
      rubberEdge: true,
      showNodeSelectionBox: true,
      // 选中框盖在节点上，若吃指针事件就从端口拖不出线了
      pointerEvents: "none",
    });

    this.graph
      .use(new Snapline({ enabled: true }))
      .use(this.selection)
      .use(new Keyboard({ enabled: true }))
      .use(new Clipboard({ enabled: true }))
      .use(new History({ enabled: true }))
      .use(new Export());

    if (options.minimapContainer) {
      this.graph.use(
        new MiniMap({ container: options.minimapContainer, width: 184, height: 124, padding: 8 }),
      );
    }

    this.bindEvents();
    if (!readonly) {
      this.bindKeys();
    }
    options.handlers?.onReady?.(this);
  }

  // ------------------------------------------------------------
  // 事件
  // ------------------------------------------------------------

  /**
   * 挂载画布事件到 handlers 回调。
   *
   * `fire` 同时驱动 `change` 与 `history-change`：两者都从「当前图 + 当前撤销栈」派生，
   * 分成两个监听器会因事件到达顺序不同而短暂不同步。
   */
  private bindEvents() {
    const h = this.opts.handlers ?? {};
    this.graph.on("scale", ({ sx }) => h.onScale?.(sx));
    this.graph.on("node:click", ({ node, e }) => {
      h.onNodeClick?.(readFlowNode(node), nativeEvent(e));
    });
    this.graph.on("node:dblclick", ({ node, e }) => {
      h.onNodeDblClick?.(readFlowNode(node), nativeEvent(e));
    });
    this.graph.on("node:contextmenu", ({ node, e }) => {
      const ev = nativeEvent(e);
      ev.preventDefault?.();
      h.onNodeContextMenu?.(readFlowNode(node), ev);
    });
    this.graph.on("edge:contextmenu", ({ edge, e }) => {
      const ev = nativeEvent(e);
      ev.preventDefault?.();
      h.onEdgeContextMenu?.(readFlowEdge(edge), ev);
    });
    this.graph.on("blank:contextmenu", ({ e }) => {
      const ev = nativeEvent(e);
      ev.preventDefault?.();
      h.onBlankContextMenu?.(ev);
    });
    this.graph.on("edge:click", ({ edge, e }) => {
      h.onEdgeClick?.(readFlowEdge(edge), nativeEvent(e));
      this.showEdgeTools(edge.id);
    });
    this.graph.on("blank:click", () => {
      this.graph.cleanSelection();
      this.clearEdgeTools();
    });
    this.graph.on("edge:connected", ({ edge, isNew }) => {
      // 官方 DAG 在此把预览虚线抹掉。本组件不能直接清 strokeDasharray ——
      // 虚线在本组件有第二重语义：「不传递变量」的连线本来就该虚线（见 flowEdgeAttrs），
      // 无脑清会把它们误改成实线。故按语义整体重绘，顺带把预览期的 zIndex:-1 复位。
      // 注意必须靠 flowEdgeAttrs 返回空串来清，不能返回 undefined：X6 的 setAttrs 是深合并，
      // undefined 的键删不掉已有的 "5 5"，实测每条新连的线都残留一段预览虚线。
      // 该陷阱与修法记在 shapes.ts 的 flowEdgeAttrs 上，回归断言见 pw-dag-practice.mjs 第 3 节。
      const data = (edge.getData() ?? {}) as { flowKind?: FlowEdgeKind; flowTransfer?: boolean };
      edge.setAttrs(flowEdgeAttrs(data.flowKind, data.flowTransfer));
      edge.setZIndex(0);
      if (!isNew) {
        return;
      }
      h.onEdgeConnected?.(readFlowEdge(edge));
      this.showEdgeTools(edge.id);
    });
    this.graph.on("selection:changed", ({ selected }) => {
      // 链路追踪：选中变化即重算上下游高亮（内部自带「多选/清空即恢复」）
      this.applyTrace(selected);
      const first = selected[0];
      if (!first) {
        h.onSelect?.(null);
        return;
      }
      if (first.isNode()) {
        h.onSelect?.({ kind: "node", node: readFlowNode(first as X6Node) });
      } else {
        h.onSelect?.({ kind: "edge", edge: readFlowEdge(first as X6Edge) });
      }
    });
    const fire = () => {
      if (this.loading) {
        return;
      }
      h.onChange?.(this.getData());
      h.onHistoryChange?.({ canUndo: this.canUndo(), canRedo: this.canRedo() });
    };
    this.graph.on("cell:added", fire);
    this.graph.on("cell:removed", fire);
    this.graph.on("edge:removed", ({ edge }) => {
      this.edgeBirds.get(edge.id)?.remove();
      this.edgeBirds.delete(edge.id);
      this.edgeSquirrels.get(edge.id)?.remove();
      this.edgeSquirrels.delete(edge.id);
    });
    this.graph.on("cell:changed", fire);
    this.graph.on("node:moved", fire);
    // 批量操作（batchUpdate）里 cell:changed 在 batch:stop 之前触发，
    // 此刻 History 条目尚未入栈，canUndo() 仍是旧值，工具条撤销按钮会
    // 停在禁用态（实测「整理布局」后撤销不可点）。History 插件每次
    // 入栈 / 出栈后触发 history:change，补一个监听把撤销态同步回来。
    this.graph.on("history:change", () => {
      if (this.loading) {
        return;
      }
      h.onHistoryChange?.({ canUndo: this.canUndo(), canRedo: this.canRedo() });
    });
  }

  /**
   * 绑定画布级快捷键。
   *
   * 只读模式下不绑（构造时已判过），避免只读画布也能被删改。
   * 键位同时给 ctrl 与 meta 两套，兼容 Windows 与 macOS。
   */
  private bindKeys() {
    this.graph.bindKey(["delete", "backspace"], () => this.removeSelected());
    this.graph.bindKey(["ctrl+z", "meta+z"], () => this.undo());
    this.graph.bindKey(["ctrl+shift+z", "meta+shift+z", "ctrl+y"], () => this.redo());
    this.graph.bindKey(["ctrl+c", "meta+c"], () => this.copySelected(false));
    this.graph.bindKey(["ctrl+x", "meta+x"], () => this.copySelected(true));
    this.graph.bindKey(["ctrl+v", "meta+v"], () => this.paste());
    // 克隆 = 复制 + 立即粘贴：比 ctrl+c → ctrl+v 少一步，编排时高频用
    this.graph.bindKey(["ctrl+d", "meta+d"], () => {
      this.copySelected(false);
      this.paste();
    });
    this.graph.bindKey(["ctrl+a", "meta+a"], () => {
      this.graph.select(this.graph.getCells());
    });
    // 方向键微移选中节点：默认 10px，按住 shift 加速到 40px。
    // X6 的 keyboard 插件在输入框聚焦时不触发（mousetrap 语义），不会打断就地改名。
    // 没有选中节点时不吃掉默认行为，页面/画布滚动照常。
    const nudge = (dx: number, dy: number, e: { preventDefault: () => void; shiftKey?: boolean }) => {
      if (this.opts.readonly) {
        return;
      }
      const nodes = this.graph.getSelectedCells().filter((c): c is X6Node => c.isNode());
      if (!nodes.length) {
        return;
      }
      e.preventDefault();
      const step = e.shiftKey ? 40 : 10;
      this.graph.startBatch("nudge");
      nodes.forEach((n) => {
        const p = n.getPosition();
        n.setPosition(Math.round(p.x + dx * step), Math.round(p.y + dy * step));
      });
      this.graph.stopBatch("nudge");
    };
    this.graph.bindKey("up", (e) => nudge(0, -1, e));
    this.graph.bindKey("down", (e) => nudge(0, 1, e));
    this.graph.bindKey("left", (e) => nudge(-1, 0, e));
    this.graph.bindKey("right", (e) => nudge(1, 0, e));
    this.graph.bindKey("esc", () => {
      this.graph.cleanSelection();
      this.clearEdgeTools();
    });
  }

  // ------------------------------------------------------------
  // 数据
  // ------------------------------------------------------------

  /**
   * 运行时改交互开关，prop 变化时由组件调用。
   *
   * 三个开关各有各的官方入口，不能一律改 `options`：
   * - 平移 / 滚轮：走 `togglePanning` / `toggleMouseWheel`，它们直接切插件的
   *   disabled 标志；改 `options` 不生效（`panning.enabled` 只在构造时读一次）。
   * - 节点拖动：`CellView.can('nodeMovable')` **每次**都实时读
   *   `graph.options.interacting`，所以直接改这个对象即可（已在 x6 源码
   *   `src/view/cell.ts` 的 `can()` 里核对过，不是猜的）。
   *
   * 只读一票否决的**只有节点拖动**：`nodeDraggable` 改成 true 也拖不动
   * （由 {@link syncInteracting} 兜）。平移与缩放不受只读限制 ——
   * 「只读但允许挪位置看布局」是真实需求，只读限制的是改内容，不是看内容。
   *
   * @param patch 待改开关；缺省的键保持原值
   */
  applyInteraction(patch: FlowInteractionPatch): void {
    if (patch.panning != null) {
      this.togglePanning(patch.panning);
    }
    if (patch.zoom != null) {
      this.graph.toggleMouseWheel(patch.zoom);
    }
    if (patch.wheelZoomRequiresModifier != null) {
      this.graph.options.mousewheel.modifiers = patch.wheelZoomRequiresModifier ? ["ctrl", "meta"] : null;
    }
    if (patch.nodeDraggable != null) {
      this.interactingOn.nodeMovable = patch.nodeDraggable;
      this.syncInteracting();
    }
  }

  /**
   * 运行期开关画布平移，并绕开 X6 2.19.2 的一个上游缺陷。
   *
   * 缺陷（`@antv/x6@2.19.2` 的 `es/graph/panning.js`）：
   * `enablePanning()` / `disablePanning()` 都是**无参**调 `updateClassName()`（第 180/186 行），
   * 而 `updateClassName` 第 91 行 `selection.allowRubberband(e, true)` 直接用这个 `e`，
   * `allowRubberband` 内部 `ModifierKey.isMatch(e, ...)` 会读 `e.altKey` —— `e` 是
   * `undefined`，直接 `TypeError: Cannot read properties of undefined (reading 'altKey')`。
   * 上一行 `allowPanning(e)` 作者自己写了 `e ?? {}` 兜底，可见是漏改。
   *
   * `graph.togglePanning()` 走的正是 `enablePanning/disablePanning`，所以**只要装了框选插件
   * 就必现**（`init()` 里第 21 行那次无参调用不炸，因为那时 selection 还没装上）。
   * 实测在 Playwright 里被 pageerror 抓到，不是推测。
   *
   * 绕法：调用期间把框选关掉。`allowRubberband` 写成
   * `!this.rubberbandDisabled && ModifierKey.isMatch(e, ...)`，`&&` 短路后压根不碰 `e`，
   * 崩点就绕过去了；退出时按原值恢复。用的是公开 API，没去改 `protected` 方法。
   *
   * @param enabled true 表示允许平移
   */
  private togglePanning(enabled: boolean): void {
    const rubberbandOn = this.selection.isRubberbandEnabled();
    if (rubberbandOn) {
      this.selection.disableRubberband();
    }
    try {
      this.graph.togglePanning(enabled);
    } finally {
      if (rubberbandOn) {
        this.selection.enableRubberband();
      }
    }
  }

  /**
   * 运行时切换只读。
   *
   * 之前 `readonly` 只在构造期生效：组件的 prop 变了但 `opts.readonly` 永远停在
   * 建图那一刻，于是宿主做「查看 / 编辑」切换时画布照样能拖 —— 实测确认过。
   * 这里让 prop 能真正切过来，并在退出只读时按 {@link interactingOn} 恢复。
   *
   * @param readonly true 表示只读
   */
  setReadonly(readonly: boolean): void {
    if (this.opts.readonly === readonly) {
      return;
    }
    this.opts.readonly = readonly;
    this.selection.toggleRubberband(!readonly);
    this.syncInteracting();
  }

  /**
   * 把 `interactingOn` 落到 graph 上；只读时整体换成 {@link READONLY_INTERACTING}。
   *
   * 整体替换而不是逐键改：逐键改会漏 —— 只读要关的是 8 项，逐项维护清单迟早对不上。
   * X6 的默认值等价于 `{}`，所以未设过的键不写进去是安全的。
   */
  private syncInteracting(): void {
    const movable = !this.opts.readonly && this.interactingOn.nodeMovable !== false;
    this.graph.options.interacting = this.opts.readonly ? { ...READONLY_INTERACTING } : { ...this.interactingOn };
    this.refreshNodeMovableClass(movable);
  }

  /**
   * 补刷节点容器上的 `x6-node-immovable` 类。
   *
   * X6 只在 `NodeView.render()` 里算这个类（`getContainerClassName()` / `empty()`），
   * 改 `interacting` 不会让它重算，于是运行期切只读后节点光标仍是 `move`，
   * 看着像能拖、实际拖不动（这个类唯一的 CSS 作用就是 `.x6-node-immovable{cursor:default}`）。
   *
   * 为什么不用 `view.render()` 重算：X6 没有公开的「只重算类名」入口，
   * `render()` 会 `empty()` 掉容器 —— 对 `vue-shape` 那等于把 Vue 组件的挂载点
   * 从 DOM 上摘下来，节点直接白掉。这里只动这一个类，不碰节点内容。
   *
   * 范围说明：只刷 `node-immovable`，因为只有 `nodeMovable` 是本组件对外暴露的开关
   * （`nodeDraggable`）。只读集里另外 7 项（端口不可连线、顶点不可增删等）没有公开
   * 的类名刷新入口，且它们的类在首次渲染时算的就是只读值，通常不会与本组件冲突。
   *
   * @param movable true 表示节点当前可拖动
   */
  private refreshNodeMovableClass(movable: boolean): void {
    // 前缀从 X6 自己取，不写死 'x6-node-immovable'：宿主若改 prefixClassName 也不会错位
    const cls = this.graph.view.prefixClassName("node-immovable");
    this.graph.getNodes().forEach((node) => {
      const el = this.graph.findViewByCell(node)?.container;
      if (el) {
        el.classList.toggle(cls, !movable);
      }
    });
  }

  /**
   * 用业务数据整体覆盖画布。
   *
   * 先关历史再灌图，避免「载入一次」塞满撤销栈；期间 `loading` 抑制逐 cell 的
   * `change`，只在末尾统一抛一次，避免上层拿到半成品图。
   *
   * @param data 整图数据；`nodes` / `edges` 缺省按空数组处理
   */
  setData(data: FlowGraphData) {
    this.loading = true;
    this.graph.disableHistory();
    this.graph.clearCells();
    // 端口选向要用节点坐标与类型，先记一份 id → 几何 + 规格
    const positions = new Map<string, { x: number; y: number; type: string; width: number; height: number }>();
    (data.nodes ?? []).forEach((node) => {
      const def = resolveFlowType(this.types, node.type);
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const spec = this.shapeSpec(node.type);
      positions.set(node.id, { x, y, type: node.type, width: spec.width, height: spec.height });
      this.graph.addNode(
        buildFlowNodeMetadata({
          id: node.id,
          type: node.type,
          label: node.label || def.label,
          typeLabel: def.label,
          x,
          y,
          color: def.color ?? DEFAULT_NODE_COLOR,
          iconPath: def.path,
          image: def.image,
          shape: spec.shape,
          width: spec.width,
          height: spec.height,
          diamond: spec.diamond,
          data: node.data,
        }),
      );
    });
    (data.edges ?? []).forEach((edge) => {
      // 端口按两节点相对位置自动选向：数据里没显式写端口时，
      // 横向布局走 右→左 而不是写死的 下→上（写死会让线贴着目标卡片底边走，见 pickFlowPorts）。
      // 两端是不是菱形要一起给：菱形没有 left 端口，横向落进菱形时首选方向会落空。
      const src = positions.get(edge.from) ?? { x: 0, y: 0, type: "", width: NODE_WIDTH, height: NODE_HEIGHT };
      const dst = positions.get(edge.to) ?? { x: 0, y: 0, type: "", width: NODE_WIDTH, height: NODE_HEIGHT };
      const ports = pickFlowPorts(
        { x: src.x, y: src.y },
        { x: dst.x, y: dst.y },
        edge.fromPort,
        edge.toPort,
        {
          fromType: src.type,
          toType: dst.type,
          diamondTypes: this.diamondTypes,
          fromSize: { width: src.width, height: src.height },
          toSize: { width: dst.width, height: dst.height },
        },
      );
      this.graph.addEdge(
        buildFlowEdgeMetadata({
          id: edge.id,
          from: edge.from,
          to: edge.to,
          fromPort: ports.fromPort,
          toPort: ports.toPort,
          kind: edge.kind,
          label: edge.label,
          transfer: edge.transfer,
          data: edge.data,
        }),
      );
    });
    this.graph.cleanHistory();
    this.graph.enableHistory();
    this.loading = false;
    this.opts.handlers?.onChange?.(this.getData());
    // 灌图会整体重建 cell，旧的高亮类随旧 view 一起消失；
    // 若追踪开着且选中还在（X6 的 selection 不随 clearCells 清空），重放一次。
    if (this.traceOn) {
      this.applyTrace(this.graph.getSelectedCells());
    }
  }

  /**
   * 读出当前整图的业务数据。
   *
   * @returns 与 {@link setData} 对称的 `FlowGraphData`（坐标取整、不含 X6 内部字段）
   */
  getData(): FlowGraphData {
    return {
      nodes: this.graph.getNodes().map(readFlowNode),
      edges: this.graph.getEdges().map(readFlowEdge),
    };
  }

  /**
   * 调色板落点：拖拽或点击新增一个节点。
   *
   * @param type 节点类型标识，须能在 `nodeTypes` 里查到
   * @param x 可选的画布局部横坐标；缺省时自动找空位
   * @param y 可选的画布局部纵坐标；缺省时自动找空位
   * @returns 新节点的业务数据；只读模式或命中固定类型时返回 null
   */
  addNode(type: string, x?: number, y?: number): FlowNode | null {
    if (this.opts.readonly) {
      return null;
    }
    const def = resolveFlowType(this.types, type);
    const same = this.graph
      .getNodes()
      .filter((n) => (n.getData() as { flowType?: string })?.flowType === type).length;
    // 落点由鼠标给出时按节点中心对齐，X6 的 x/y 是左上角：216×64 的卡片不居中的话
    // 光标会明显偏在左上（原来 40×40 时偏差看不出来）。菱形 96×96 用同一套逻辑。
    const spec = this.shapeSpec(type);
    const at = x == null || y == null
      ? this.cascadeSpot({ width: spec.width, height: spec.height })
      : { x, y };
    const node = this.graph.addNode(
      buildFlowNodeMetadata({
        id: uid("node"),
        type,
        label: same > 0 ? `${def.label} ${same + 1}` : def.label,
        typeLabel: def.label,
        x: Math.round(at.x - spec.width / 2),
        y: Math.round(at.y - spec.height / 2),
        color: def.color ?? DEFAULT_NODE_COLOR,
        iconPath: def.path,
        image: def.image,
        shape: spec.shape,
        width: spec.width,
        height: spec.height,
        diamond: spec.diamond,
        data: {},
      }),
    );
    this.selectNode(node.id);
    return readFlowNode(node);
  }

  /**
   * 在两个已有节点之间建立一条连线（脚本化建图，供「追加步骤 / 插入步骤」用）。
   *
   * <p>端点端口缺省时按两端相对位置与节点形状选择（与 {@link setData} 同一套规则）；
   * 方向不合法（源 top / 目标 bottom）或两端不是节点时返回 {@code null}。</p>
   *
   * @param patch 连线业务参数
   * @returns 新建连线的业务数据；只读模式或校验不通过时返回 null
   */
  addEdge(patch: FlowEdgeCreatePatch): FlowEdge | null {
    if (this.opts.readonly || patch.from === patch.to) {
      return null;
    }
    const source = this.graph.getCellById(patch.from);
    const target = this.graph.getCellById(patch.to);
    if (!source?.isNode() || !target?.isNode()) {
      return null;
    }
    const src = source as X6Node;
    const dst = target as X6Node;
    const ports = pickFlowPorts(
      { x: src.position().x, y: src.position().y },
      { x: dst.position().x, y: dst.position().y },
      patch.fromPort,
      patch.toPort,
      {
        fromType: (src.getData() as { flowType?: string } | undefined)?.flowType,
        toType: (dst.getData() as { flowType?: string } | undefined)?.flowType,
        diamondTypes: this.diamondTypes,
        fromSize: src.size(),
        toSize: dst.size(),
      },
    );
    if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) {
      return null;
    }
    const edge = this.graph.addEdge(
      buildFlowEdgeMetadata({
        id: patch.id ?? uid("edge"),
        from: patch.from,
        to: patch.to,
        fromPort: ports.fromPort,
        toPort: ports.toPort,
        kind: patch.kind,
        label: patch.label,
        transfer: patch.transfer,
        data: patch.data,
      }),
    );
    return readFlowEdge(edge);
  }

  /**
   * 把一组操作并入同一次撤销记录（X6 走 History 插件的 batch 分组）。
   *
   * @param name batch 名称（X6 历史面板里可辨识）
   * @param fn 批量操作
   */
  batchUpdate(name: string, fn: () => void): void {
    this.graph.batchUpdate(name, fn);
  }

  /**
   * 浏览器 client 坐标 → 画布局部坐标。
   *
   * 调色板的 HTML5 `dragover/drop` 给的是 client 坐标，必须过这一层换算；
   * 注意此时画布可能带平移与缩放，不能直接减容器 offset。
   *
   * @param clientX 浏览器 client 横坐标
   * @param clientY 浏览器 client 纵坐标
   * @returns 对应的画布局部坐标（画布左上角为原点）
   */
  toLocalPoint(clientX: number, clientY: number): { x: number; y: number } {
    const p = this.graph.clientToLocal(clientX, clientY);
    return { x: p.x, y: p.y };
  }

  /**
   * 某类型节点该用的图形与尺寸。
   *
   * 载入存量节点与新建节点都必须走这里 —— 两处各写一份判断必然漂移。
   *
   * @param type 节点类型标识
   * @returns 图形名、宽高与是否菱形
   */
  private shapeSpec(type: string) {
    return flowNodeShapeSpec(type, this.nodeShape, this.diamondTypes);
  }

  /** 视口中心（新增节点的默认落位） */
  private blankCenter(): { x: number; y: number } {
    const area = this.graph.getGraphArea();
    return { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  }

  /**
   * 从视口中心向外一圈圈找空位，连续点击调色板时节点不会叠成一堆。
   *
   * 环形步长与重叠判据都跟着节点尺寸走：节点从 40×40 变成 216×64 之后，
   * 沿用原来的 180/120 步长会让同环的卡片横向压在一起，而 170/120 的重叠判据
   * 形同虚设。所以这里按尺寸推导，不再写死魔法数。
   *
   * <p>两种尺寸并存（卡片 216×64 / 菱形 96×96）后判据必须用「两个节点各自的半宽之和」：
   * 仍按卡片尺寸算的话，96 宽的菱形会被判成「不重叠」而压在卡片上。</p>
   *
   * @param size 待放入节点的尺寸，缺省按卡片 216×64
   * @returns 一个不与现有节点重叠的画布局部坐标；8 圈都找不到时退回视口中心
   */
  private cascadeSpot(size?: { width: number; height: number }): { x: number; y: number } {
    const base = this.blankCenter();
    const w = size?.width ?? NODE_WIDTH;
    const h = size?.height ?? NODE_HEIGHT;
    const taken = this.graph.getNodes().map((node) => {
      const box = node.getBBox();
      return { x: box.center.x, y: box.center.y, width: box.width, height: box.height };
    });
    const fits = (p: { x: number; y: number }) =>
      !taken.some(
        (q) => Math.abs(q.x - p.x) < (q.width + w) / 2 + 24 && Math.abs(q.y - p.y) < (q.height + h) / 2 + 24,
      );
    // 步长取两类节点里更大的那个，菱形才不会落到卡片那一圈的空位上
    const stepX = Math.max(NODE_WIDTH, w) + 60;
    const stepY = Math.max(NODE_HEIGHT, h) + 70;
    for (let ring = 0; ring < 8; ring += 1) {
      const spots = ring === 0
        ? [base]
        : Array.from({ length: 8 }, (_, k) => {
            const angle = (Math.PI / 4) * k;
            return {
              x: base.x + Math.cos(angle) * stepX * ring,
              y: base.y + Math.sin(angle) * stepY * ring,
            };
          });
      const free = spots.find(fits);
      if (free) {
        return free;
      }
    }
    return base;
  }

  /**
   * 局部更新一个节点。
   *
   * 全部字段都写 **data** 而非 attrs：节点体是 Vue 组件（`FlowNodeCard`），
   * 只认 data 里的 flowLabel / flowColor / flowIcon。旧实现往 `attrs.badge.fill`、
   * `attrs.icon.d` 上写，那是自绘 SVG 徽章时代的残留 —— 卡片节点既没有 `badge` 也没有
   * `icon` 选择器，写了不报错也不生效，是最难查的一类静默失效。
   *
   * @param id 节点 id
   * @param patch 待改字段；`label` 改显示名，`color` / `iconPath` 改类型外观，
   *              `image` 传空串表示去掉图片回到 SVG 图标，
   *              `data` 整体替换业务参数
   */
  updateNode(
    id: string,
    patch: {
      label?: string;
      data?: Record<string, unknown>;
      color?: string;
      iconPath?: string;
      image?: string;
      strokeColor?: string;
      strokeWidth?: number;
      /** 卡片第二行状态文本（重播时显示「开始时间 · 耗时」）；空串清除 */
      stateText?: string;
      /** 是否「正在循环/当前执行」：卡片渲染蓝色虚线动画边框 */
      looping?: boolean;
    },
  ) {
    const cell = this.graph.getCellById(id);
    if (!cell?.isNode()) {
      return;
    }
    const node = cell as X6Node;
    const data = (node.getData() ?? {}) as {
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
      flowData?: Record<string, unknown>;
    };
    // 一次 setData 收齐所有字段：卡片组件订阅的是 change:data，
    // 分多次 setData 会触发多次重渲，改名 + 换色时肉眼可见闪一下
    const next = { ...data };
    if (patch.label != null) {
      next.flowLabel = patch.label;
    }
    if (patch.color) {
      next.flowColor = patch.color;
    }
    if (patch.iconPath) {
      next.flowIcon = patch.iconPath;
    }
    // 用 != null 而不是真值判断：空串是「显式去掉图片」的合法意图
    if (patch.image != null) {
      next.flowImage = patch.image;
    }
    if (patch.strokeColor != null) {
      next.flowStrokeColor = patch.strokeColor;
    }
    if (patch.strokeWidth != null) {
      next.flowStrokeWidth = patch.strokeWidth;
    }
    // 空串是「清除状态文本」，必须走 != null
    if (patch.stateText != null) {
      next.flowStateText = patch.stateText;
    }
    if (patch.looping != null) {
      next.flowLooping = patch.looping;
    }
    if (patch.data) {
      next.flowData = patch.data;
    }
    // 菱形是原生 SVG，不走 FlowNodeCard；状态加粗直接镜像到 body attrs。
    if (node.shape === FLOW_DIAMOND_SHAPE) {
      const body: Record<string, unknown> = {};
      if (patch.strokeColor != null) body.stroke = patch.strokeColor;
      if (patch.strokeWidth != null) body.strokeWidth = patch.strokeWidth;
      if (Object.keys(body).length) {
        node.setAttrs({ body } as never);
      }
      if (patch.label != null) {
        node.setAttrs({ label: { text: patch.label } });
      }
    } else if (patch.stateText != null) {
      // 卡片型节点：有状态文本时加高一行，否则收回默认高度（重播信息不能被 36px 裁掉）
      const target = patch.stateText ? NODE_HEIGHT + 18 : NODE_HEIGHT;
      const size = node.getSize();
      if (size.height !== target) {
        node.resize(size.width, target);
      }
    }
    // next 已保留未修改字段；整体替换避免深合并残留已清空的数组或业务参数。
    node.setData(next, { overwrite: true });
  }

  /**
   * 局部更新一条连线：改语义色、标签、虚实（是否传递变量）、业务参数或端点。
   *
   * <p>改端点（`from` / `to`）会按两端新位置重新选端口；只改端口（`fromPort` /
   * `toPort`）时保留另一端当前端口。端点不合法时整次更新不生效。</p>
   *
   * @param id 连线 id
   * @param patch 待改字段；未给的字段沿用线上的既有值
   */
  updateEdge(
    id: string,
    patch: FlowEdgeUpdatePatch,
  ) {
    const cell = this.graph.getCellById(id);
    if (!cell?.isEdge()) {
      return;
    }
    const edge = cell as X6Edge;
    if (patch.from != null || patch.to != null || patch.fromPort != null || patch.toPort != null) {
      const sourceId = patch.from ?? edge.getSourceCellId();
      const targetId = patch.to ?? edge.getTargetCellId();
      if (!sourceId || !targetId) {
        return;
      }
      const source = this.graph.getCellById(sourceId);
      const target = this.graph.getCellById(targetId);
      if (!source?.isNode() || !target?.isNode()) {
        return;
      }
      const src = source as X6Node;
      const dst = target as X6Node;
      const ports = pickFlowPorts(
        { x: src.position().x, y: src.position().y },
        { x: dst.position().x, y: dst.position().y },
        patch.fromPort ?? (edge.getSource() as { port?: string }).port,
        patch.toPort ?? (edge.getTarget() as { port?: string }).port,
        {
          fromType: (src.getData() as { flowType?: string } | undefined)?.flowType,
          toType: (dst.getData() as { flowType?: string } | undefined)?.flowType,
          diamondTypes: this.diamondTypes,
          fromSize: src.size(),
          toSize: dst.size(),
        },
      );
      if (!isDagTerminalAllowed(ports.fromPort, ports.toPort)) {
        return;
      }
      edge.setSource({ cell: src, port: ports.fromPort });
      edge.setTarget({ cell: dst, port: ports.toPort });
    }
    const data = (edge.getData() ?? {}) as {
      flowKind?: FlowEdgeKind;
      flowTransfer?: boolean;
      flowData?: Record<string, unknown>;
    };
    const kind = patch.kind ?? data.flowKind ?? "normal";
    const transfer = patch.transfer ?? data.flowTransfer ?? true;
    // attrs 与 data 必须一次同步改完：虚实语义住在 attrs 里，flowTransfer 住在 data 里，
    // 分开写会出现「线已经是虚的但 data 还记着传递变量」，下次读回来就被覆盖成实线
    edge.setAttrs(flowEdgeAttrs(kind, transfer));
    edge.setLabels(patch.label ? [{ position: 0.5, attrs: { label: { text: patch.label, style: { fontSize: "11px" }, fill: "var(--text-secondary)" }, body: { fill: "var(--bg-container)", stroke: "var(--border-subtle)" } } }] : []);
    edge.setData({
      flowKind: kind,
      flowTransfer: transfer,
      flowData: patch.data ?? data.flowData ?? {},
    });
  }

  /**
   * 标记「当前推进」的边：给连线容器加/去动画类，让上一个节点到当前节点之间的线变成流动虚线。
   *
   * <p>只动容器类，不改 flowKind / flowTransfer，避免把「不传递变量」的语义虚线改成实线。</p>
   *
   * <p>同时在这条线上挂一只叼着数据包的小鸟（见 {@link syncEdgeBird}）：
   * 流动虚线只说明「这条线是活的」，小鸟才说明「数据此刻正从 A 搬到 B」。</p>
   *
   * @param id 连线 id
   * @param active true=加高亮动画，false=清除
   */
  setEdgeActive(id: string | null, active = false): void {
    if (!id) {
      return;
    }
    const cell = this.graph.getCellById(id);
    if (!cell?.isEdge()) {
      return;
    }
    const container = this.edgeViewContainer(id);
    if (!container) {
      return;
    }
    container.classList.toggle("flow-edge-active", active);
    // 可视路径在 X6 默认 markup 里没有 class（markup 只在声明了 className 时才加），
    // 这里补打一个标记，供 CSS 与小鸟定位使用（判定依据见 linePathOf）。
    this.linePathOf(container)?.classList.add("flow-edge-line");
    this.syncEdgeBird(container, id, active && !this.squirrelAnimation);
    this.syncEdgeSquirrel(container, id, active && this.squirrelAnimation);
  }

  setSquirrelAnimation(enabled: boolean): void {
    if (this.squirrelAnimation === enabled) return;
    this.squirrelAnimation = enabled;
    this.graph.getEdges().forEach((edge) => {
      const container = this.edgeViewContainer(edge.id);
      if (!container) return;
      this.linePathOf(container)?.classList.add("flow-edge-line");
      const active = container.classList.contains("flow-edge-active");
      this.syncEdgeBird(container, edge.id, active && !enabled);
      this.syncEdgeSquirrel(container, edge.id, active && enabled);
    });
  }

  private syncEdgeSquirrel(container: SVGGElement, id: string, active: boolean): void {
    const current = this.edgeSquirrels.get(id);
    if (!active || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      current?.remove();
      this.edgeSquirrels.delete(id);
      return;
    }
    for (const [key, element] of this.edgeSquirrels) {
      if (!element.isConnected || !this.graph.getCellById(key)?.isEdge()) {
        element.remove();
        this.edgeSquirrels.delete(key);
      }
    }
    if (current?.isConnected) return;
    const track = this.linePathOf(container);
    if (!track) return;
    // SVG fragment ids are document-global; allocate a unique one per mounted graph.
    track.id = createCourierTrackId();
    const squirrel = createSquirrelCourier(track.id, id);
    squirrel.dataset.edge = id;
    (this.fxLayer() ?? container).appendChild(squirrel);
    this.edgeSquirrels.set(id, squirrel);
    this.courierVisibility?.apply();
  }

  /** 连线 view 的容器（`<g class="x6-edge">`）；边不存在或还没渲染出 view 时返回 null */
  private edgeViewContainer(id: string): SVGGElement | null {
    const cell = this.graph.getCellById(id);
    if (!cell?.isEdge()) {
      return null;
    }
    const view = this.graph.findViewByCell(cell);
    return (view?.container as SVGGElement | undefined) ?? null;
  }

  /**
   * 找连线容器里的「可视路径」。
   *
   * 判定依据：命中区 wrap 带 cursor:pointer 且半透明，可视线 line 带
   * pointer-events:none；退化时取最后一个（X6 默认 markup 里 line 在 wrap 之后）。
   */
  private linePathOf(container: SVGGElement): SVGPathElement | null {
    const paths = Array.from(container.querySelectorAll("path"));
    return (
      paths.find((p) => p.getAttribute("pointer-events") === "none") ??
      (paths.length > 1 ? paths[paths.length - 1] : paths[0]) ??
      null
    );
  }

  /**
   * 开/关「链路追踪」高亮。
   *
   * 打开时立即按当前选中重算一次；关闭时摘掉全部高亮。
   */
  setTraceEnabled(on: boolean): void {
    this.traceOn = on;
    if (!on) {
      this.clearTrace();
      return;
    }
    this.applyTrace(this.graph.getSelectedCells());
  }

  /**
   * 按当前选区应用链路追踪高亮。
   *
   * 只在「单选一个节点或一条连线」时生效：多选时链路会糊成一片，直接整体恢复。
   * 上游染主蓝（flow-edge-trace-up）、下游染青（flow-edge-trace-down），
   * 其余连线由画布级 flow-tracing 类统一压暗——用 :not() 选择器，避免逐边记 class。
   */
  private applyTrace(selected: Cell[]): void {
    this.clearTrace();
    if (!this.traceOn || selected.length !== 1) {
      return;
    }
    const focus = selected[0];
    const trace = collectTraceEdgeIds(this.getData().edges, focus.id, focus.isEdge());
    if (!trace.up.length && !trace.down.length) {
      return;
    }
    this.traced = trace;
    const mark = (ids: string[], cls: string) => {
      ids.forEach((id) => {
        const container = this.edgeViewContainer(id);
        if (!container) {
          return;
        }
        container.classList.add(cls);
        this.linePathOf(container)?.classList.add("flow-edge-line");
      });
    };
    mark(trace.up, "flow-edge-trace-up");
    mark(trace.down, "flow-edge-trace-down");
    this.graph.container?.classList.add("flow-tracing");
  }

  /** 摘掉全部链路追踪高亮 */
  private clearTrace(): void {
    [...this.traced.up, ...this.traced.down].forEach((id) => {
      this.edgeViewContainer(id)?.classList.remove("flow-edge-trace-up", "flow-edge-trace-down");
    });
    this.traced = { up: [], down: [] };
    this.graph.container?.classList.remove("flow-tracing");
  }

  /**
   * 画布顶层的特效层（小鸟、落地涟漪都挂这里）。
   *
   * <p>为什么不挂在连线视图容器里：那条连线的 {@code zIndex} 是 0，节点是 1，
   * 鸟飞到两端时正好被节点卡片盖住 —— 而「叼取」和「放入」恰好发生在两端，
   * 等于最该看见的两个瞬间都看不见。挂到 viewport 末尾就永远压在所有 cell 之上。</p>
   *
   * <p>层里是 graph 坐标系，和连线共用同一套 transform，所以 {@code mpath} 引用
   * 连线自身 path 依然对齐。</p>
   *
   * @returns 特效层；画布还没渲染好时返回 null
   */
  private fxLayer(): SVGGElement | null {
    const viewport = this.graph.container?.querySelector(".x6-graph-svg-viewport") as SVGGElement | null;
    if (!viewport) {
      return null;
    }
    let layer = viewport.querySelector("g.flow-edge-fx") as SVGGElement | null;
    if (!layer) {
      layer = document.createElementNS(SVG_NS, "g");
      layer.setAttribute("class", "flow-edge-fx");
      layer.setAttribute("aria-hidden", "true");
      // 新建说明画布被整体重绘过，旧元素全部失效
      this.edgeBirds.clear();
      this.edgeSquirrels.clear();
    }
    // 每次调用都移到末尾：X6 新建 cell 时会追加到后面，不重新置顶就会被盖住
    viewport.appendChild(layer);
    return layer;
  }

  /**
   * 在连线容器上挂/摘「叼取 → 运送 → 放入」的小鸟。
   *
   * <p>用 SMIL {@code animateMotion} + {@code mpath} 让小鸟沿连线本身的 path 飞，
   * 而不是把 path 的 {@code d} 抄一份：X6 在节点拖动、连线重算时会改写 {@code d}，
   * 抄的那份会立刻脱轨；{@code mpath} 引用的是同一个元素，路径一改小鸟自动跟上。</p>
   *
   * <p>系统开了「减少动态效果」时直接不挂：装饰动画不该和用户的无障碍偏好对着干。</p>
   *
   * @param container 连线视图容器（{@code <g class="x6-edge">}），只用来定位可视路径
   * @param id        连线 id，用于生成稳定的 track 元素 id 与相位
   * @param active    true=挂上，false=摘掉
   */
  private syncEdgeBird(container: SVGGElement, id: string, active: boolean): void {
    if (!active) {
      this.edgeBirds.get(id)?.remove();
      this.edgeBirds.delete(id);
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      this.edgeBirds.get(id)?.remove();
      this.edgeBirds.delete(id);
      return;
    }
    // 顺带清理已被删除的连线留下的孤儿
    for (const [key, el] of this.edgeBirds) {
      if (!el.isConnected || !this.graph.getCellById(key)?.isEdge()) {
        el.remove();
        this.edgeBirds.delete(key);
      }
    }
    const alive = this.edgeBirds.get(id);
    if (alive?.isConnected) {
      return;
    }
    // 必须沿「可视路径」飞：命中区 wrap 的 stroke-width 是 10，沿它飞会明显偏离线，
    // 而且 wrap 在部分主题里压根不可见（stroke: transparent）。
    const paths = Array.from(container.querySelectorAll("path"));
    const track =
      (container.querySelector("path.flow-edge-line") as SVGPathElement | null) ??
      (paths.find((p) => p.getAttribute("pointer-events") === "none") as SVGPathElement | undefined) ??
      (paths.length > 1 ? paths[paths.length - 1] : paths[0]);
    if (!track) {
      return;
    }
    if (!track.id) {
      track.id = createCourierTrackId();
    }
    const bird = buildEdgeBird(track.id, id, pointsLeftward(track));
    bird.dataset.edge = id;
    const layer = this.fxLayer();
    (layer ?? container).appendChild(bird);
    this.edgeBirds.set(id, bird);
  }

  /**
   * 删除一组节点，连带其出入边；调色板里标了 `fixed` 的类型（如开始节点）受保护。
   *
   * @param ids 待删节点 id 列表
   * @returns 实际从画布上消失的节点数（受保护或本来就不存在的 id 不计入）
   */
  removeNodes(ids: string[]): number {
    const cells: Cell[] = [];
    ids.forEach((id) => {
      const cell = this.graph.getCellById(id);
      if (!cell?.isNode()) {
        return;
      }
      const node = cell as X6Node;
      const type = (node.getData() as { flowType?: string })?.flowType;
      if (resolveFlowType(this.types, type).fixed) {
        return;
      }
      cells.push(node, ...this.graph.getConnectedEdges(node));
    });
    if (!cells.length) {
      return 0;
    }
    this.graph.removeCells(cells);
    return ids.filter((id) => !this.graph.getCellById(id)).length;
  }

  /**
   * 删除一组连线。
   *
   * @param ids 待删连线 id 列表
   * @returns 实际从画布上消失的连线数
   */
  removeEdges(ids: string[]): number {
    ids.forEach((id) => this.graph.removeCell(id));
    return ids.filter((id) => !this.graph.getCellById(id)).length;
  }

  /**
   * 删除当前选中的节点与连线。
   *
   * @returns 实际删除的节点数 + 连线数
   */
  removeSelected(): number {
    const selected = this.graph.getSelectedCells();
    const nodeIds = selected.filter((c) => c.isNode()).map((c) => c.id);
    const edgeIds = selected.filter((c) => c.isEdge()).map((c) => c.id);
    return this.removeNodes(nodeIds) + this.removeEdges(edgeIds);
  }

  /**
   * 复制（或剪切）选中项，节点连同其出入边一起带走。
   *
   * 只带节点不带边的话，粘出来的流程会丢连接关系，属性面板里看到的连线也就对不上。
   *
   * @param cut true 剪切（从画布移除），false 复制
   */
  copySelected(cut: boolean) {
    const cells = this.graph.getSelectedCells();
    if (!cells.length) {
      return;
    }
    const all: Cell[] = [];
    cells.forEach((cell) => {
      all.push(cell);
      if (cell.isNode()) {
        all.push(...this.graph.getConnectedEdges(cell));
      }
    });
    if (cut) {
      this.graph.cut(all);
    } else {
      this.graph.copy(all);
    }
  }

  /** 把剪贴板内容粘到画布上并选中；剪贴板为空时什么都不做 */
  paste() {
    if (this.graph.isClipboardEmpty()) {
      return;
    }
    const cells = this.graph.paste({ offset: 24 });
    this.graph.cleanSelection();
    this.graph.select(cells);
  }

  /**
   * 多选对齐 / 等距分布。
   *
   * 选中节点少于 2 个时什么都不做（对齐至少要两个对象）。
   * 坐标按各自包围盒计算：节点尺寸不一致时，对齐的是「缘」与「中线」，
   * 而不是左上角 —— 与常见设计工具的语义一致。
   *
   * 整次操作包在同一个 batch 里，撤销一次即可回到对齐前。
   *
   * @param mode 对齐基准；`distribute-*` 表示在选中节点的当前跨度内等距分布
   *             （首尾保持原位，只匀中间），节点已等距时视觉无变化
   */
  alignSelected(mode: FlowAlignMode): void {
    const nodes = this.graph.getSelectedCells().filter((c): c is X6Node => c.isNode());
    if (nodes.length < 2 || this.opts.readonly) {
      return;
    }
    const boxes = nodes.map((n) => ({ node: n, bbox: n.getBBox() }));
    const xs = boxes.map((b) => b.bbox.x);
    const rights = boxes.map((b) => b.bbox.x + b.bbox.width);
    const ys = boxes.map((b) => b.bbox.y);
    const bottoms = boxes.map((b) => b.bbox.y + b.bbox.height);
    const minX = Math.min(...xs);
    const maxX = Math.max(...rights);
    const minY = Math.min(...ys);
    const maxY = Math.max(...bottoms);
    /** 按给定的目标坐标函数批量挪节点；batch 保证一次撤销整体回滚 */
    const moveAll = (placements: Array<{ node: X6Node; x: number; y: number }>) => {
      this.graph.startBatch("flow-align");
      placements.forEach((p) => p.node.setPosition(Math.round(p.x), Math.round(p.y)));
      this.graph.stopBatch("flow-align");
    };
    switch (mode) {
      case "left":
        moveAll(boxes.map((b) => ({ node: b.node, x: minX, y: b.bbox.y })));
        break;
      case "right":
        moveAll(boxes.map((b) => ({ node: b.node, x: maxX - b.bbox.width, y: b.bbox.y })));
        break;
      case "center-x":
        moveAll(boxes.map((b) => ({ node: b.node, x: (minX + maxX) / 2 - b.bbox.width / 2, y: b.bbox.y })));
        break;
      case "top":
        moveAll(boxes.map((b) => ({ node: b.node, x: b.bbox.x, y: minY })));
        break;
      case "bottom":
        moveAll(boxes.map((b) => ({ node: b.node, x: b.bbox.x, y: maxY - b.bbox.height })));
        break;
      case "center-y":
        moveAll(boxes.map((b) => ({ node: b.node, x: b.bbox.x, y: (minY + maxY) / 2 - b.bbox.height / 2 })));
        break;
      case "distribute-x": {
        const sorted = [...boxes].sort((a, b) => a.bbox.x - b.bbox.x);
        const first = sorted[0].bbox.x;
        const last = sorted[sorted.length - 1].bbox.x;
        const gap = sorted.length > 1 ? (last - first) / (sorted.length - 1) : 0;
        moveAll(sorted.map((b, i) => ({ node: b.node, x: first + i * gap, y: b.bbox.y })));
        break;
      }
      case "distribute-y": {
        const sorted = [...boxes].sort((a, b) => a.bbox.y - b.bbox.y);
        const first = sorted[0].bbox.y;
        const last = sorted[sorted.length - 1].bbox.y;
        const gap = sorted.length > 1 ? (last - first) / (sorted.length - 1) : 0;
        moveAll(sorted.map((b, i) => ({ node: b.node, x: b.bbox.x, y: first + i * gap })));
        break;
      }
    }
  }

  // ------------------------------------------------------------
  // 选中 / 定位
  // ------------------------------------------------------------

  /**
   * 独占选中一个节点。
   *
   * @param id 节点 id；查不到时静默返回
   */
  selectNode(id: string) {
    const cell = this.graph.getCellById(id);
    if (!cell) {
      return;
    }
    this.graph.cleanSelection();
    this.graph.select(cell);
  }

  /**
   * 当前选中的节点 id 列表（框选多选后供外壳判断「是否显示对齐工具条」）。
   *
   * @returns 选中节点 id；顺序为 X6 选区内部顺序
   */
  getSelectedNodeIds(): string[] {
    return this.graph
      .getSelectedCells()
      .filter((c) => c.isNode())
      .map((c) => c.id);
  }

  /** 清空选区（对齐工具条的「退出多选」按钮走这里） */
  clearSelection(): void {
    this.graph.cleanSelection();
  }

  /**
   * 把画布平移到某个节点居中，并顺带选中它。
   *
   * @param id 节点 id；查不到时静默返回
   */
  focusNode(id: string) {
    const cell = this.graph.getCellById(id);
    if (!cell) {
      return;
    }
    this.graph.centerCell(cell);
    this.selectNode(id);
  }

  /**
   * 取节点在屏幕上的矩形，供页面里的就地改名浮层定位。
   *
   * @param id 节点 id
   * @returns 屏幕坐标矩形；不是节点或查不到时返回 null
   */
  nodeClientRect(id: string): { left: number; top: number; width: number; height: number } | null {
    const cell = this.graph.getCellById(id);
    if (!cell?.isNode()) {
      return null;
    }
    const rect = this.graph.coord.localToClientRect((cell as X6Node).getBBox());
    return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
  }

  /**
   * 给一条连线挂上顶点与两端箭头工具（拖端点改走向、双击加折点）。
   *
   * @param id 连线 id；只读模式或不是连线时不挂
   */
  showEdgeTools(id: string) {
    this.clearEdgeTools();
    const cell = this.graph.getCellById(id);
    if (!cell?.isEdge() || this.opts.readonly) {
      return;
    }
    cell.addTools([
      { name: "vertices" },
      { name: "source-arrowhead", args: { attrs: { fill: "#4f7cff", stroke: "#ffffff", strokeWidth: 1.5 } } },
      { name: "target-arrowhead", args: { attrs: { fill: "#4f7cff", stroke: "#ffffff", strokeWidth: 1.5 } } },
    ]);
  }

  /** 清掉所有连线上的工具（任何新的选中都会先调它，保证同一时刻只有一条线带工具） */
  clearEdgeTools() {
    this.graph.getEdges().forEach((edge) => edge.removeTools());
  }

  // ------------------------------------------------------------
  // 视图
  // ------------------------------------------------------------

  /**
   * 按比例缩放画布。
   *
   * 注意走的是 `graph.zoom()`，**不受 `mousewheel.minScale/maxScale` 约束** ——
   * 那两个只管滚轮。工具栏按钮要限幅得自己夹。
   *
   * @param delta 缩放增量，正数放大、负数缩小
   */
  zoomBy(delta: number) {
    this.graph.zoom(delta);
  }

  /** 缩放回 1:1 */
  resetZoom() {
    this.graph.zoomTo(1);
  }

  /**
   * 当前缩放比。
   *
   * @returns 画布缩放倍数，1 表示 100%
   */
  getScale(): number {
    return this.graph.transform.getZoom();
  }

  /** 缩放到刚好装下全部内容（留 48px 边距，最大放大到 1.2 倍） */
  fit() {
    this.graph.zoomToFit({ padding: 48, maxScale: 1.2 });
  }

  /** 装下全部内容并居中；空图时不动，避免整张画布被拉到最大倍率 */
  fitCenter() {
    if (!this.graph.getCells().length) {
      return;
    }
    this.fit();
    this.graph.centerContent();
  }

  /**
   * 按拓扑分层重排节点（"整理布局"）。
   *
   * <p><b>为什么需要</b>：节点坐标来自 DSL 或 AI 生成，落库时未必考虑可读性——
   * 见过 x 步进只有 210（卡片宽 180，净间距 30）、y 恒定的一字长蛇形队列，
   * 末尾节点直接溢出画布右边界。「适应画布」只能缩放看全，不能让布局变整齐，
   * 所以这里补一次真正的重排。</p>
   *
   * <p><b>算法</b>：拓扑排序按最长路径分层，汇合节点排在所有前驱之后；
   * 同层节点以原有 x 为初序，经交替重心排序减少交叉，并围绕首层居中、
   * 跨层留 {@link TIDY_GAP_X} / {@link TIDY_GAP_Y} 的净间距。有环时兜底把
   * 没能分层的节点顺次追加到最后一层，不会漏排。</p>
   *
   * <p>移动节点同样进 undo 栈，用户可撤销。</p>
   */
  tidy(): number {
    const nodes = this.graph.getNodes();
    if (nodes.length < 2) {
      return 0;
    }

    const layers = flowLayers(
      nodes.map(node => ({ id: node.id, x: node.position().x })),
      this.getData().edges,
    );
    const cellOf = new Map(nodes.map((node) => [node.id, node]));

    const stepX = NODE_WIDTH + TIDY_GAP_X;
    const stepY = Math.max(...nodes.map(node => node.getSize().height)) + TIDY_GAP_Y;
    // 原点锚在第 0 层**现有**坐标的左上角，而不是硬写 (0, 0)。
    //
    // <p>起因：起点节点被宿主用「载入时坐标」钉住（FlowDesigner.lockStartPosition），
    // 一旦被移动就当场弹回。若这里按 (0,0) 排布，起点会被弹回旧位置，
    // 结果整张图歪成「起点缩在中间、其余节点另起一列」，比整理前更难看。
    // 锚定现有坐标既尊重钉住规则，也让重复点击 tidy 幂等（第二次锚点还是同一个）。</p>
    const anchorCenterX = Math.min(...layers[0].map(id => {
      const node = cellOf.get(id);
      return node ? node.position().x + node.getSize().width / 2 : 0;
    }));
    const anchorY = Math.min(...layers[0].map((id) => cellOf.get(id)?.position().y ?? 0));
    // 位置重排与端口重选必须合成一条撤销历史。
    //
    // <p>History 插件按 model 的 batch:start/stop 合并改动：每个
    // {@code node.position()} 各记一条，6 个节点 + 5 条边端口就是 11 条，
    // 用户点一次「整理布局」再点「撤销」得按 11 次才能退回原图（实测）。
    // 包进 {@code batchUpdate} 后整批只入栈一次，撤销一步回退整张布局。
    // 缩放 / 居中是视图变换，不进历史，放在批外。</p>
    this.graph.batchUpdate("tidy", () => {
      layers.forEach((layer, row) => {
        const y = anchorY + row * stepY;
        layer.forEach((id, col) => {
          const node = cellOf.get(id);
          if (!node) return;
          node.position(anchorCenterX + (col - (layer.length - 1) / 2) * stepX - node.getSize().width / 2, y, { skipHistory: false });
        });
      });

      // 重排改了相对位置，边端口必须跟着重选：端口是建边那一刻按当时坐标定下的
      //（setData 里 pickFlowPorts），一字横排的图重排成竖向分层后还钉在右→左，
      // 线就会横穿整张卡片。与上面的移动同批，算一次操作。
      this.repickEdgePorts();
    });

    // 自己按刚落好的坐标算缩放，而不是调 fit()：
    // fit()/zoomToFit 依赖 X6 已提交的 bbox，重排当帧量到的还是旧范围（一字长条），
    // 会算出一个按旧宽度缩小的倍率，竖向新图反而装不满。这里用确定的步长直接算。
    const totalW = (Math.max(...layers.map((l) => l.length)) - 1) * stepX + NODE_WIDTH;
    const totalH = (layers.length - 1) * stepY + Math.max(...layers[layers.length - 1].map(id => cellOf.get(id)?.getSize().height ?? NODE_HEIGHT));
    // getGraphArea() 返回的是**图形坐标**下的可视范围（内部做过 graphToLocal，即 px/缩放），
    // 而 totalW / totalH 是纯图形尺寸。要拿像素视口去比，得把面积乘回当前缩放，
    // 否则第二次整理量到的视口会随上一次倍率一起放大，倍率越点越高。
    const area = this.graph.getGraphArea();
    const scale = this.graph.transform.getZoom() || 1;
    const viewW = area.width * scale;
    const viewH = area.height * scale;
    const pad = 48;
    const fitScale = Math.min(
      1.2,
      Math.max(0.2, Math.min((viewW - pad * 2) / totalW, (viewH - pad * 2) / totalH)),
    );
    this.graph.zoomTo(fitScale);
    this.graph.centerContent();
    return nodes.length;
  }

  /**
   * 按当前节点坐标重选每条边的出入端口。
   *
   * <p>{@link setData} 建边时调一次 {@link pickFlowPorts}，节点一旦被拖动或重排，
   * 端口就与实际走向脱节。这里复用同一套选向规则重算，改端口不单独记一步撤销——
   * 与 {@link tidy} 的移动合起来算一次操作。</p>
   */
  private repickEdgePorts(): void {
    const specOf = new Map<string, { x: number; y: number; type: string; width: number; height: number }>();
    this.graph.getNodes().forEach((node) => {
      // 节点类型存在 flowType（与 focusNode / removeNodes 里的取法一致）
      const type = (node.getData() as { flowType?: string } | undefined)?.flowType ?? "";
      const spec = this.shapeSpec(type);
      specOf.set(node.id, {
        x: node.position().x,
        y: node.position().y,
        type,
        width: spec.width,
        height: spec.height,
      });
    });
    this.graph.getEdges().forEach((edge) => {
      // X6 的 getSource() 返回 { cell, port }；cell 缺失说明这条边已经脱钩，跳过
      const source = edge.getSource() as { cell?: string; port?: string } | undefined;
      const target = edge.getTarget() as { cell?: string } | undefined;
      if (!source?.cell || !target?.cell) return;
      const from = String(source.cell);
      const to = String(target.cell);
      const src = specOf.get(from);
      const dst = specOf.get(to);
      if (!src || !dst) return;
      const ports = pickFlowPorts(
        { x: src.x, y: src.y },
        { x: dst.x, y: dst.y },
        isDiamondType(src.type, this.diamondTypes) ? source.port : undefined,
        undefined,
        {
          fromType: src.type,
          toType: dst.type,
          diamondTypes: this.diamondTypes,
          fromSize: { width: src.width, height: src.height },
          toSize: { width: dst.width, height: dst.height },
        },
      );
      // 必须传**对象**而不是节点 id 字符串：X6 的 setTerminal 只认 Cell / 点 / 对象，
      // 传字符串会走 cloneDeep 分支把 source 整个存成裸字符串，边随即与两端节点脱钩
      //（表现为连线消失、getData() 的 from/to 变空）。
      edge.setSource({ cell: from, port: ports.fromPort });
      edge.setTarget({ cell: to, port: ports.toPort });
    });
  }

  /** 撤销一步；栈空时静默返回 */
  undo() {
    if (this.graph.canUndo()) {
      this.graph.undo();
    }
  }

  /** 重做一步；栈空时静默返回 */
  redo() {
    if (this.graph.canRedo()) {
      this.graph.redo();
    }
  }

  /**
   * 撤销栈是否可用。
   *
   * @returns 可撤销时为 true
   */
  canUndo(): boolean {
    return this.graph.canUndo();
  }

  /**
   * 重做栈是否可用。
   *
   * @returns 可重做时为 true
   */
  canRedo(): boolean {
    return this.graph.canRedo();
  }

  /**
   * 导出 X6 原生 JSON。
   *
   * 含图形名与 attrs，**不是跨版本稳定的持久化格式**（节点 shape 名会随重构变化，
   * 例如 `flow-node` 改成 `flow-card`）。业务持久化请用 {@link getData}。
   *
   * @returns X6 `graph.toJSON()` 的结果
   */
  toJSON(): Record<string, unknown> {
    return this.graph.toJSON() as Record<string, unknown>;
  }

  /**
   * 用 X6 原生 JSON 覆盖画布并清空撤销栈。
   *
   * 与 {@link setData} 一样会回抛一次 `change`，同样受 `loading` 抑制，
   * 页面层用内容签名区分「程序灌图」与「用户编辑」。
   *
   * @param json 之前 {@link toJSON} 产出的对象
   */
  fromJSON(json: unknown) {
    this.loading = true;
    this.graph.fromJSON(json as Parameters<Graph["fromJSON"]>[0]);
    this.graph.cleanHistory();
    this.loading = false;
    this.opts.handlers?.onChange?.(this.getData());
  }

  /**
   * 导出 PNG 并触发下载。
   *
   * 节点体在 `<foreignObject>` 里（`x6-vue-shape`），能否光栅化取决于浏览器 ——
   * 本项目验证的 Chromium 能正常画出节点卡片，但历史版本的 Firefox 在把 SVG 当图片
   * 加载时不渲染 `foreignObject`，那种环境下导出的 PNG 会有连线而无节点体。
   *
   * @param filename 下载文件名，默认 `flow.png`
   */
  exportPNG(filename = "flow.png") {
    this.graph.toPNG(
      (uri) => {
        const a = document.createElement("a");
        a.href = uri;
        a.download = filename;
        a.click();
      },
      { backgroundColor: "#ffffff", padding: 24 },
    );
  }

  // ------------------------------------------------------------
  // 结构自检（前端预检，后端仍是最终裁判）
  // ------------------------------------------------------------

  /**
   * 结构自检：唯一开始、末端必须结束、无自环、无悬空/孤立节点。
   *
   * 只给提示、不阻断编辑；**保存与执行前必须以后端 `CollectGraph` 的校验结果为准**。
   *
   * @param startType 开始节点的 type，默认 `start`
   * @param endType 结束节点的 type，默认 `end`
   * @returns 问题列表；空数组表示前端口径上通过
   */
  checkStructure(startType = "start", endType = "end"): FlowStructureIssue[] {
    const issues: FlowStructureIssue[] = [];
    const { nodes, edges } = this.getData();
    if (!nodes.length) {
      issues.push({ level: "error", code: "NO_START", message: "流程为空，请至少添加开始与结束节点" });
      return issues;
    }
    const starts = nodes.filter((n) => n.type === startType);
    const ends = nodes.filter((n) => n.type === endType);
    if (starts.length === 0) {
      issues.push({ level: "error", code: "NO_START", message: "缺少开始节点" });
    }
    if (starts.length > 1) {
      issues.push({ level: "error", code: "MULTI_START", message: `只能有一个开始节点，当前 ${starts.length} 个`, cellId: starts[1].id });
    }
    if (ends.length === 0) {
      issues.push({ level: "error", code: "NO_END", message: "缺少结束节点，流程必须结束在「结束」节点" });
    }
    if (ends.length > 1) {
      issues.push({ level: "warning", code: "MULTI_END", message: `存在 ${ends.length} 个结束节点` });
    }

    const outgoing = new Map<string, number>();
    const incoming = new Map<string, number>();
    edges.forEach((e) => {
      outgoing.set(e.from, (outgoing.get(e.from) ?? 0) + 1);
      incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
      if (e.from === e.to) {
        issues.push({ level: "error", code: "SELF_LOOP", message: `节点「${e.from}」存在自环连线`, cellId: e.from });
      }
    });
    // 跨节点环（A→B→A）：拓扑上永远跑不完，是保存前必须拦的致命错误。
    // 自环已由 SELF_LOOP 报过，findFlowCycle 内部会跳过，不会重复计。
    // cellId 指到环上第一个节点，问题条点击能直接定位过去。
    const cycle = findFlowCycle(nodes, edges);
    if (cycle.nodeIds.length) {
      issues.push({
        level: "error",
        code: "CYCLE",
        message: `流程存在环形依赖：${cycle.nodeIds.join(" → ")}，请调整连线方向`,
        cellId: cycle.nodeIds[0],
      });
    }
    nodes.forEach((n) => {
      if (!outgoing.get(n.id) && n.type !== endType) {
        issues.push({ level: "error", code: "DANGLING", message: `「${n.label}」没有出边，每条分支都必须收到「结束」节点`, cellId: n.id });
      }
      if (!incoming.get(n.id) && n.type !== startType && starts.length > 0) {
        issues.push({ level: "error", code: "ISOLATED", message: `「${n.label}」没有入边，永远不会被执行`, cellId: n.id });
      }
    });
    return issues;
  }

  /** 卸载画布：解绑快捷键并释放 X6 全部内部资源 */
  dispose() {
    this.courierVisibility?.disconnect();
    this.edgeBirds.forEach((element) => element.remove());
    this.edgeBirds.clear();
    this.edgeSquirrels.forEach((element) => element.remove());
    this.edgeSquirrels.clear();
    this.graph.clearKeys?.();
    this.graph.dispose();
  }
}
