/**
 * ReFlowGraph 图形注册
 *
 * 节点按 X6 官方 DAG 示例（https://x6.antv.antgroup.com/examples/showcase/practices/#dag ，
 * 源码 site/examples/showcase/practices/demo/dag.tsx）的做法，**节点体交给框架组件渲染**：
 * 官方用 `@antv/x6-react-shape` 的 `register()`，本组件用 Vue 侧对应物
 * `@antv/x6-vue-shape` 的 `register()`，注册一个支持摘要的横向卡片节点。
 *
 * 连线仍是自绘 SVG 图形：连线的语义色、虚实、箭头都由 attrs 决定，与节点体无关，
 * 交给框架组件反而要额外维护一份 diff 逻辑，收益为负。
 *
 * 业务差异全部落在 data（flowType / flowLabel / flowColor / flowIcon / flowData）上，
 * **新增节点类型无需注册新图形**。
 */
import { Graph, Registry } from "@antv/x6";
import type { EdgeView } from "@antv/x6";
import { register } from "@antv/x6-vue-shape";
import type { Component } from "vue";
import { resolveFlowIcon } from "./icons";
import FlowNodeCard from "./FlowNodeCard.vue";
import {
  CARD_PORTS,
  DEFAULT_DIAMOND_TYPES,
  DIAMOND_PORTS,
  NODE_HEIGHT,
  NODE_WIDTH,
  TIDY_GAP_X,
  TIDY_GAP_Y,
  isDiamondType,
  pickFlowPorts,
} from "./ports";
import type { FlowEdgeKind, FlowNodeTypeDef } from "./types";

export {
  CARD_PORTS,
  DEFAULT_DIAMOND_TYPES,
  DIAMOND_PORTS,
  NODE_HEIGHT,
  NODE_WIDTH,
  TIDY_GAP_X,
  TIDY_GAP_Y,
  isDiamondType,
  pickFlowPorts,
} from "./ports";
export type { FlowPortPickOptions } from "./ports";

/** 卡片节点图形名（vue-shape 注册出来的 shape） */
export const FLOW_NODE_SHAPE = "flow-card";

/** 连线图形名 */
export const FLOW_EDGE_SHAPE = "flow-edge";

/** 缺省主色，节点类型未给 color 时兜底 */
export const DEFAULT_NODE_COLOR = "var(--brand-500)";

/** 连线语义色 */
export const FLOW_EDGE_COLORS: Record<FlowEdgeKind, string> = {
  normal: "var(--status-success)",
  exception: "var(--status-error)",
  condition: "var(--brand-500)",
  else: "var(--text-tertiary)",
};

/**
 * 四向磁吸锚点。
 *
 * 官方 DAG 只注册了 top / bottom 两个组，本组件保留四向：持久化数据里
 * `FlowEdge.fromPort` / `toPort` 可能是 left / right（见 types.ts），砍掉这两个组会让
 * 已存流程的连线端点落空。四向与「自上而下」的主流程不冲突 —— dagRules 只禁止
 * `top` 作源、`bottom` 作目标，left / right 仍然放行。
 */
export function flowPortGroups() {
  const circle = {
    r: 4.5,
    magnet: true,
    stroke: "var(--brand-500)",
    strokeWidth: 1.6,
    fill: "var(--bg-container)",
  };
  return {
    top: { position: "top", attrs: { circle } },
    right: { position: "right", attrs: { circle } },
    bottom: { position: "bottom", attrs: { circle } },
    left: { position: "left", attrs: { circle } },
  } as const;
}

/**
 * 四个端口实例。
 *
 * @returns 与 {@link flowPortGroups} 一一对应的端口项，id 与组名同名，
 *          这样 `data-cell-id` 上的 `port-group` 才能被 dagRules 直接读成方向名
 */
export function flowPortItems() {
  return (["top", "right", "bottom", "left"] as const).map((g) => ({ group: g, id: g }));
}

/**
 * 判断节点（分支）图形名：一入两出的真菱形，不用卡片矩形冒充。
 *
 * 刻意标注成 {@link string} 而不是保留字面量类型：X6 的 `registerNode` 有一个
 * `<K extends string>(name: K, entity: never[K])` 重载，名字是字面量时 TS 会优先撞上它
 * 并报「参数类型不兼容 never」。
 */
export const FLOW_DIAMOND_SHAPE: string = "flow-diamond";

/** 菱形边长。方形才放得下两行字（节点名 + 类型小字），也符合流程图里判断框的惯例 */
export const DIAMOND_SIZE = 96;

/**
 * 某类型节点该用的图形与尺寸。
 *
 * <p>引擎每个建节点入口都要过这里，避免「载入存量节点」和「新建节点」两处各写一份
 * 判断而漂移 —— 之前单一 `this.nodeShape` 就是这么漂移出问题的。</p>
 *
 * @param type 节点类型标识
 * @param cardShape 卡片图形名（宿主自定义组件形状或内置卡片）
 * @param diamondTypes 覆盖名单，缺省用 {@link DEFAULT_DIAMOND_TYPES}
 * @returns 图形名、宽高，以及是否菱形（决定要不要走 label 型 attrs）
 */
export function flowNodeShapeSpec(
  type: string | undefined,
  cardShape: string,
  diamondTypes: readonly string[] = DEFAULT_DIAMOND_TYPES,
): { shape: string; width: number; height: number; diamond: boolean } {
  if (isDiamondType(type, diamondTypes)) {
    return { shape: FLOW_DIAMOND_SHAPE, width: DIAMOND_SIZE, height: DIAMOND_SIZE, diamond: true };
  }
  return { shape: cardShape, width: NODE_WIDTH, height: NODE_HEIGHT, diamond: false };
}

/**
 * 菱形的外框路径。
 *
 * <p>内缩 1px：路径正好压在节点盒边界上时，描边有一半会被视口裁掉。</p>
 *
 * @param size 边长
 * @returns SVG path 的 d 属性
 */
function diamondPath(size: number): string {
  const half = size / 2;
  return `M ${half} 1 L ${size - 1} ${half} L ${half} ${size - 1} L 1 ${half} Z`;
}

/** 菱形的端口组：只有 top / right / bottom 三个锚点 */
function flowDiamondPortGroups() {
  const circle = {
    r: 4.5,
    magnet: true,
    stroke: "var(--brand-500)",
    strokeWidth: 1.6,
    fill: "var(--bg-container)",
  };
  return {
    top: { position: "top", attrs: { circle } },
    right: { position: "right", attrs: { circle } },
    bottom: { position: "bottom", attrs: { circle } },
  } as const;
}

/** 菱形的端口实例，id 与组名同名（dagRules 靠这个读方向名） */
function flowDiamondPortItems() {
  return DIAMOND_PORTS.map((g) => ({ group: g, id: g }));
}

/**
 * 菱形的文字 attrs。
 *
 * <p>菱形不走 vue-shape 的 foreignObject：卡片那套「图标磁贴 + 单行标签 + 状态环」
 * 塞进菱形必然溢出（上下两角是空的、左右两角是尖的）。改成 SVG text 两行居中，
 * 字色字号沿用卡片同一套令牌（--text-primary / --text-tertiary），两类节点看上去是一套东西。</p>
 *
 * @param label 节点名
 * @param typeLabel 类型中文名，可为空
 * @param color 节点主色，用作描边
 * @returns 可直接喂给 `graph.addNode` 的 attrs
 */
export function flowDiamondAttrs(label: string, typeLabel: string, color: string) {
  const half = DIAMOND_SIZE / 2;
  // 类型名为空、或与节点名重复时只画一行，避免出现「判断  判断」这种噪声
  const twoLines = !!typeLabel && typeLabel !== label;
  return {
    body: {
      d: diamondPath(DIAMOND_SIZE),
      fill: "var(--bg-container)",
      stroke: color || DEFAULT_NODE_COLOR,
      strokeWidth: 1.6,
      strokeLinejoin: "round",
    },
    label: {
      x: half,
      y: twoLines ? half - 8 : half,
      text: label,
      textAnchor: "middle",
      textVerticalAnchor: "middle",
      fontSize: 12.5,
      fontWeight: "600",
      // UnoCSS attributify 会把 SVG font-size="13" 匹配为 3.25rem，内联样式明确隔离。
      style: { fontSize: "12.5px", fontWeight: "600" },
      fill: "var(--text-primary)",
    },
    typeLabel: {
      x: half,
      y: half + 10,
      text: twoLines ? typeLabel : "",
      textAnchor: "middle",
      textVerticalAnchor: "middle",
      fontSize: 10.5,
      style: { fontSize: "10.5px" },
      fill: "var(--text-tertiary)",
    },
  };
}

let registered = false;

/** 自定义节点体形状名的前缀，后面跟序号 */
export const FLOW_CUSTOM_NODE_SHAPE = "flow-card-custom";

/**
 * 组件 → 已注册的形状名。
 *
 * 用 WeakMap 而不是模块级变量存「当前的自定义组件」：选形是**每个引擎实例**的事
 * （同一页面可以开两个画布，一个用内置卡片、一个用自定义组件），
 * 而 X6 的 `Graph.registerNode` 是全局的、同一 shape 名会被后注册的组件顶掉。
 * 所以每个组件拿到自己的形状名，谁也不会覆盖谁。
 *
 * WeakMap 而非 Map：组件被 GC 后条目自动消失，不用手工清。
 */
const customShapes = new WeakMap<Component, string>();

/** 形状名序号 */
let customSeq = 0;

/**
 * 拿到（必要时注册）某组件对应的节点形状名。
 *
 * 注册走 `x6-vue-shape` 的 `register`：它内部 `Graph.registerNode(shape, { inherit: 'vue-shape' })`
 * 并把 component 记进 `shapeMaps`，节点体挂进 `<foreignObject>`。
 * 同一组件重复调用只注册一次（WeakMap 命中即返回），换组件才新增一个形状。
 *
 * @param component 自定义节点体组件
 * @returns 该组件独占的形状名
 */
export function ensureCustomShape(component: Component): string {
  const hit = customShapes.get(component);
  if (hit) {
    return hit;
  }
  customSeq += 1;
  const shape = `${FLOW_CUSTOM_NODE_SHAPE}-${customSeq}`;
  customShapes.set(component, shape);
  register({
    shape,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    component,
    ports: {
      groups: flowPortGroups(),
      items: flowPortItems(),
    },
  });
  return shape;
}

// ------------------------------------------------------------
// 自适应正交路由
// ------------------------------------------------------------

/**
 * 自定义路由器名。
 *
 * <p>默认的 {@code manhattan} 用固定 {@code padding}，间隙很小时两端的 rect 点会落进
 * 对方膨胀后的障碍盒，manhattan 无路可走而回退 orth 绕行，末段从侧面横切进端口，
 * 箭头朝向看着反了。这里换成自适应的路由器：间隙足够时仍走 manhattan 绕障，
 * 间隙很小（含贴边/重叠）时直接算一条以端口法向收口的正交路由。</p>
 */
export const FLOW_ROUTER = "flow-adaptive-router";

/** 端口名 → 出线方向的单位向量 */
const PORT_VECTORS: Record<"top" | "right" | "bottom" | "left", { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** 端口法向外伸段长度（近距离路由与绕行时使用） */
const ROUTE_STUB = 12;

/** 两盒贴边/重叠时，绕行走廊离节点盒的距离 */
const ROUTE_DETOUR = 16;

/** 小于该间隙时放弃 manhattan，直接走自算的近距离路由 */
export const FLOW_ROUTER_MIN_GAP = 44;

/** 连线路由点（与 X6 的 Point.PointLike 结构兼容） */
type RoutePoint = { x: number; y: number };

/** 读连线某一端的端口名与出线方向；端点落在节点本体时返回 null */
function edgePortDir(
  edgeView: EdgeView,
  end: "source" | "target",
): { port: keyof typeof PORT_VECTORS; x: number; y: number } | null {
  const cell = edgeView.cell;
  const terminal = end === "source" ? cell.getSource() : cell.getTarget();
  const port = (terminal as { port?: unknown } | null | undefined)?.port;
  if (typeof port !== "string") {
    return null;
  }
  const vector = PORT_VECTORS[port as keyof typeof PORT_VECTORS];
  return vector ? { port: port as keyof typeof PORT_VECTORS, x: vector.x, y: vector.y } : null;
}

/** 两个盒子在某一轴上的净间隙（负值表示重叠） */
function boxGap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  axis: "x" | "y",
): number {
  if (axis === "x") {
    return Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  }
  return Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
}

/** 坐标取一位小数，避免浮点噪声产生肉眼可见的斜线 */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 自算一条以端口法向收口的正交路由。
 *
 * <p>规则只有两条，都是为了「末段一定沿目标端口法向的反方向切进端口」：</p>
 * <ul>
 *   <li>能直着走（目标端口在出口方向上）就直走或走 Z 形，末段沿出口轴；</li>
 *   <li>走不过去（贴边、重叠、背向）就绕过两盒并集，从目标端口外侧折回来再切入。</li>
 * </ul>
 */
function buildFlowManualRoute(edgeView: EdgeView): RoutePoint[] {
  const sBox = edgeView.sourceBBox;
  const tBox = edgeView.targetBBox;
  const s = { x: edgeView.sourceAnchor.x, y: edgeView.sourceAnchor.y };
  const t = { x: edgeView.targetAnchor.x, y: edgeView.targetAnchor.y };
  const source = edgePortDir(edgeView, "source");
  const target = edgePortDir(edgeView, "target");

  const route: RoutePoint[] = [];
  const add = (point: RoutePoint) => {
    const rounded = { x: round1(point.x), y: round1(point.y) };
    const last = route[route.length - 1];
    if (!last || last.x !== rounded.x || last.y !== rounded.y) {
      route.push(rounded);
    }
  };

  if (!source || !target) {
    // 端点落在节点本体：一次拐弯，避免斜线
    if (Math.abs(t.x - s.x) > 0.5 && Math.abs(t.y - s.y) > 0.5) {
      add({ x: t.x, y: s.y });
    }
    return route;
  }

  const horizontalSource = source.y === 0;
  const horizontalTarget = target.y === 0;

  if (horizontalSource && horizontalTarget) {
    // 沿 x 轴的净间隙（只在两盒确实左右排布时有意义）
    const ahead = source.x > 0 ? t.x >= s.x : t.x <= s.x;
    const xGap = source.x > 0 ? tBox.x - (sBox.x + sBox.width) : sBox.x - (tBox.x + tBox.width);
    if (ahead && xGap > 1) {
      if (Math.abs(s.y - t.y) <= 0.5) {
        // 同一行、目标在前：直接一条直线
        return route;
      }
      const midX = (s.x + t.x) / 2;
      add({ x: midX, y: s.y });
      add({ x: midX, y: t.y });
      return route;
    }
    // 贴边/重叠/背向：绕两盒并集上方或下方，再从目标端口外侧水平切入
    const top = Math.min(sBox.y, tBox.y);
    const bottom = Math.max(sBox.y + sBox.height, tBox.y + tBox.height);
    const detourY = s.y <= (top + bottom) / 2 ? top - ROUTE_DETOUR : bottom + ROUTE_DETOUR;
    const stub = ROUTE_STUB;
    add({ x: s.x, y: detourY });
    add({ x: t.x + target.x * stub, y: detourY });
    add({ x: t.x + target.x * stub, y: t.y });
    return route;
  }

  if (!horizontalSource && !horizontalTarget) {
    const ahead = source.y > 0 ? t.y >= s.y : t.y <= s.y;
    const yGap = source.y > 0 ? tBox.y - (sBox.y + sBox.height) : sBox.y - (tBox.y + tBox.height);
    if (ahead && yGap > 1) {
      if (Math.abs(s.x - t.x) <= 0.5) {
        return route;
      }
      const midY = (s.y + t.y) / 2;
      add({ x: s.x, y: midY });
      add({ x: t.x, y: midY });
      return route;
    }
    const left = Math.min(sBox.x, tBox.x);
    const right = Math.max(sBox.x + sBox.width, tBox.x + tBox.width);
    const detourX = s.x <= (left + right) / 2 ? left - ROUTE_DETOUR : right + ROUTE_DETOUR;
    const stub = ROUTE_STUB;
    add({ x: detourX, y: s.y });
    add({ x: detourX, y: t.y + target.y * stub });
    add({ x: t.x, y: t.y + target.y * stub });
    return route;
  }

  if (horizontalSource) {
    // 源横向、目标纵向：先沿出口方向离开源，再走到目标端口的法向支点，最后竖直切入
    const a = { x: s.x + source.x * ROUTE_STUB, y: s.y };
    const c = { x: t.x, y: t.y + target.y * ROUTE_STUB };
    add(a);
    if (Math.abs(a.y - c.y) > 0.5) {
      add({ x: a.x, y: c.y });
    }
    if (Math.abs(a.x - c.x) > 0.5) {
      add(c);
    }
    return route;
  }

  // 源纵向、目标横向：先沿出口方向离开源，再走到目标端口的法向支点，最后水平切入
  const a = { x: s.x, y: s.y + source.y * ROUTE_STUB };
  const c = { x: t.x + target.x * ROUTE_STUB, y: t.y };
  add(a);
  if (Math.abs(a.x - c.x) > 0.5) {
    add({ x: c.x, y: a.y });
  }
  if (Math.abs(a.y - c.y) > 0.5) {
    add(c);
  }
  return route;
}

/** manhattan 的兜底路由：保证末段沿端口法向切入，箭头不反向 */
const flowManualRoute: Registry.Router.CommonDefinition = (_vertices, _options, edgeView) =>
  buildFlowManualRoute(edgeView);

/**
 * 自适应正交路由。
 *
 * <p>间隙足够时沿用 manhattan 绕障，但把 {@code padding} 收敛到真实间隙的一半以内，
 * 并把起/终方向锁到两端实际端口（如 right→left 的末段必然是从左向右进入目标），
 * 从根上保证末段垂直于目标端口；间隙不足或 manhattan 无路可走时，回落到
 * {@link buildFlowManualRoute} 的近距离路由。</p>
 */
const flowRouter: Registry.Router.CommonDefinition = (vertices, options, edgeView) => {
  const step = Number(options?.step) > 0 ? Number(options.step) : 10;
  const source = edgePortDir(edgeView, "source");
  const target = edgePortDir(edgeView, "target");
  if (source && target) {
    const sBox = edgeView.sourceBBox;
    const tBox = edgeView.targetBBox;
    const gap = Math.max(boxGap(sBox, tBox, "x"), boxGap(sBox, tBox, "y"));
    // 目标是否落在源端口的出口方向上。背向（用户显式把 right 接到左侧的 left）时
    // manhattan 必然无路可走并打警告，直接走手绘兜底即可，省掉这段无效寻路。
    const facing =
      source.y === 0
        ? source.x > 0
          ? edgeView.targetAnchor.x >= edgeView.sourceAnchor.x
          : edgeView.targetAnchor.x <= edgeView.sourceAnchor.x
        : source.y > 0
          ? edgeView.targetAnchor.y >= edgeView.sourceAnchor.y
          : edgeView.targetAnchor.y <= edgeView.sourceAnchor.y;
    // 用户手工加了折点时不能走自算路由（会把折点丢掉），一律交给 manhattan；
    // 它走不通时由 fallbackRouter 兜底成近距离路由，同样保证末段不反向。
    if (vertices.length > 0 || (facing && gap >= FLOW_ROUTER_MIN_GAP)) {
      const pad = Math.min(12, Math.max(0, gap / 2 - 1));
      const padding = { top: pad, right: pad, bottom: pad, left: pad };
      const route = Registry.Router.presets.manhattan.call(
        edgeView,
        vertices,
        {
          step,
          padding,
          startDirections: [source.port],
          endDirections: [target.port],
          fallbackRouter: flowManualRoute,
        },
        edgeView,
      );
      if (route) {
        return route;
      }
    }
  }
  return buildFlowManualRoute(edgeView);
};

/**
 * 注册内置卡片节点与连线图形，幂等。
 *
 * 内置形状只注册一次，且**永不替换** —— 别的引擎实例可能正用着它，
 * 就地改会互相污染（同页两个画布的经典故障）。
 *
 * @param nodeShape 自定义组件对应的形状名；给了则本次建图的节点都用它
 * @returns 节点该用的形状名
 */
export function ensureFlowRegistered(nodeComponent?: Component | null): string {
  const nodeShape = nodeComponent ? ensureCustomShape(nodeComponent) : FLOW_NODE_SHAPE;
  if (registered) {
    return nodeShape;
  }
  registered = true;

  register({
    shape: FLOW_NODE_SHAPE,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    component: FlowNodeCard,
    ports: {
      groups: flowPortGroups(),
      items: flowPortItems(),
    },
  });

  // 判断节点：真菱形，一入两出（入 = top，出 = right 真 / bottom 假）。
  // 用原生节点而不是 vue-shape —— 菱形里塞 foreignObject 必然溢出，见 flowDiamondAttrs 的说明。
  Graph.registerNode(
    FLOW_DIAMOND_SHAPE,
    {
      width: DIAMOND_SIZE,
      height: DIAMOND_SIZE,
      markup: [
        // 字段名是 tagName 不是 tag（X6 的 Markup.JSONMarkup）：写错会被静默忽略、
        // 回退成默认矩形 markup，label / typeLabel 两个 selector 不存在、字也不显示。
        { tagName: "path", selector: "body" },
        { tagName: "text", selector: "label" },
        { tagName: "text", selector: "typeLabel" },
      ],
      ports: {
        groups: flowDiamondPortGroups(),
        items: flowDiamondPortItems(),
      },
    },
    true,
  );

  Graph.registerRouter(FLOW_ROUTER, flowRouter, true);

  Graph.registerEdge(
    FLOW_EDGE_SHAPE,
    {
      inherit: "edge",
      zIndex: 0,
      attrs: {
        line: {
          stroke: FLOW_EDGE_COLORS.normal,
          strokeWidth: 1.6,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          targetMarker: { name: "block", width: 8, height: 6 },
        },
        label: { fontSize: 11, fill: "var(--text-secondary)" },
      },
      // 刻意不跟官方一样用自定义贝塞尔连接器（官方 algo-connector）：本组件是
      // 业务流程编排，正交折线才是这类工具的通行观感（对齐 spider-flow / 宜搭 / 云效），
      // 换成曲线在多分支时会明显更难读。详见 README 的「与官方实践的差异」一节。
      //
      // 路由用自适应正交路由（见上方 flowRouter）：manhattan 的固定 padding 在间隙很小时
      // 会让两端 rect 点落进对方障碍盒，路由退化成 orth 绕行、末段从侧面横切进端口，
      // 箭头朝向看着反了。这里统一走 FLOW_ROUTER，由它按真实间隙决定留白与方向锁定。
      router: { name: FLOW_ROUTER, args: { step: 10 } },
      connector: { name: "rounded", args: { radius: 8 } },
    },
    true,
  );
  return nodeShape;
}

/**
 * 节点 metadata：业务数据挂 data，卡片组件只读 data。
 *
 * 这里**不再**设 attrs —— 节点体是 Vue 组件，颜色/图标/文字都从 data 取，
 * 写了 attrs 也不会被渲染。
 *
 * @param input 节点的业务输入
 * @returns 可直接交给 `graph.addNode` 的节点配置
 */
export function buildFlowNodeMetadata(input: {
  id: string;
  type: string;
  label: string;
  typeLabel?: string;
  x: number;
  y: number;
  color: string;
  iconPath?: string;
  /** 节点图片 URL；有值时卡片渲染 <img>，优先于 iconPath */
  image?: string;
  /** 图形名，缺省内置卡片；自定义节点体由引擎把自己的形状名传进来 */
  shape?: string;
  /** 节点宽高，缺省 216×64；菱形由引擎按 96×96 传 */
  width?: number;
  height?: number;
  /** 是否菱形：决定要不要给 SVG text 两行标签（卡片走 Vue 组件，不吃 attrs） */
  diamond?: boolean;
  data?: Record<string, unknown>;
}) {
  const label = input.label;
  const typeLabel = input.typeLabel ?? "";
  const color = input.color || DEFAULT_NODE_COLOR;
  return {
    id: input.id,
    shape: input.shape ?? FLOW_NODE_SHAPE,
    x: input.x,
    y: input.y,
    width: input.width ?? NODE_WIDTH,
    height: input.height ?? NODE_HEIGHT,
    // 卡片形状不设 attrs（节点体是 Vue 组件，attrs 不会被渲染）；菱形必须给
    ...(input.diamond ? { attrs: flowDiamondAttrs(label, typeLabel, color) } : {}),
    data: {
      flowType: input.type,
      flowLabel: label,
      flowTypeLabel: typeLabel,
      flowColor: color,
      flowIcon: input.iconPath || resolveFlowIcon(input.type),
      flowImage: input.image || "",
      flowData: input.data ?? {},
    },
  };
}

/**
 * 连线样式：语义色 + 不传递变量走虚线。
 *
 * @param kind 连线语义，决定描边色
 * @param transfer false 表示「不传递变量」，此时走 `6 4` 虚线
 * @returns 可直接喂给 `edge.setAttrs` 的 attrs
 */
export function flowEdgeAttrs(kind: FlowEdgeKind | undefined, transfer: boolean | undefined) {
  const stroke = FLOW_EDGE_COLORS[kind ?? "normal"];
  return {
    line: {
      stroke,
      strokeWidth: 1.6,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      // 必须给空串而不是 undefined：X6 的 setAttrs 是深合并，值为 undefined 的键
      // **不会**把已有值删掉。拖拽连线的预览边带 strokeDasharray:"5 5"，
      // 若这里返回 undefined，edge:connected 处的整体重绘就把预览虚线留下了 ——
      // 每条新连的线都变成虚线，看起来像「没连完的临时线」。
      // 空串会把 SVG 的 stroke-dasharray 属性置空，即实线。
      // 这条不是推断：pw-dag-practice.mjs 的「松手后预览边已消失」断言实测命中。
      strokeDasharray: transfer === false ? "6 4" : "",
      targetMarker: { name: "block", width: 8, height: 6, stroke: "none", fill: stroke },
    },
  };
}

/**
 * 连线 metadata。
 *
 * @param input 连线的业务输入
 * @returns 可直接交给 `graph.addEdge` 的连线配置
 */
export function buildFlowEdgeMetadata(input: {
  id: string;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  kind?: FlowEdgeKind;
  label?: string;
  transfer?: boolean;
  data?: Record<string, unknown>;
}) {
  return {
    id: input.id,
    shape: FLOW_EDGE_SHAPE,
    source: { cell: input.from, port: input.fromPort ?? "bottom" },
    target: { cell: input.to, port: input.toPort ?? "top" },
    attrs: flowEdgeAttrs(input.kind, input.transfer),
    labels: input.label
      ? [{ position: 0.5, attrs: { label: { text: input.label, style: { fontSize: "11px" }, fill: "var(--text-secondary)" }, body: { fill: "var(--bg-container)", stroke: "var(--border-subtle)" } } }]
      : [],
    data: {
      flowKind: input.kind ?? "normal",
      flowTransfer: input.transfer !== false,
      flowData: input.data ?? {},
    },
  };
}

/**
 * 按 type 取节点类型定义，未命中时兜底成一个同名节点。
 *
 * @param types 调色板的全量类型定义
 * @param type 待查的类型标识
 * @returns 命中的定义；未命中时返回 `{ type, label: type }`
 */
export function resolveFlowType(
  types: FlowNodeTypeDef[],
  type?: string,
): FlowNodeTypeDef {
  return types.find((t) => t.type === type) ?? { type: type ?? "default", label: type ?? "节点" };
}
