/**
 * ReChartFlowBuilder —— 基于 @antv/g6 复刻官方「资金流向图」(fund-flow) 示例。
 *
 * 参考：https://g6.antv.antgroup.com/zh/examples/scene-case/default/fund-flow/
 * 版本对齐：@antv/g6@5.1.1（与官方示例 version 一致）。
 *
 * 本文件把官方示例的自定义节点（tree-node）提取成可复用注册函数，
 * 供 ReChartFlow 组件按需调用；注册幂等，规避热更新重复注册告警。
 *
 * 视觉口径（koi）：
 *   卡片 = 表面色 + 1px 中性细环 + 12px 圆角；
 *   左侧 26×26 状态磁贴（浅底 + 状态色圆点），标题/金额两行左对齐；
 *   右下角状态胶囊（▲/▼ + 百分比）、底部 3px 圆角进度条、右缘圆形展开钮。
 *
 * 颜色一律**现读 CSS 变量**再交给 canvas：G6 走 Canvas2D 渲染，
 * 不认 `var(--x)` 与 `color-mix()`，所以令牌必须在绘制时解析成具体色值，
 * 并配合 ReChartFlow 的主题监听重绘。
 *
 * 节点的沾边字段用「宽松 any」访问 G6 运行时提供的实例 API
 * （context.model / shapeMap / upsert / getSize 等），避免与 G6 内部类型强耦合，
 * 保证组件库升级 G6 大版本时不因 TS 类型崩掉。
 */
import { Circle as GCircle, Rect as GRect, Text as GText } from "@antv/g";
import {
  Badge,
  CommonEvent,
  ExtensionCategory,
  Rect,
  register,
} from "@antv/g6";

export { GRect, GText, GCircle };

/** 官方调色板（状态 → 涨跌色）——仅作 CSS 变量缺失时的兜底 */
export const FLOW_STATUS_COLORS: Record<string, string> = {
  B: "#1783FF",
  R: "#F46649",
  Y: "#DB9D0D",
  G: "#60C42D",
  DI: "#A7A7A7",
};
export const FLOW_GREY = "#CED4D9";

/**
 * 状态键 → koi 语义令牌。
 *
 * <p>画布不认 `var()`，这里只做「键 → 令牌名」的映射，取色统一走
 * {@link flowCssVar}；令牌缺失时才回落到官方调色板。</p>
 */
const STATUS_TOKENS: Record<string, string> = {
  B: "--proto-ssh",
  R: "--status-error",
  Y: "--status-warning",
  G: "--status-success",
  DI: "--text-tertiary",
};

/**
 * 画时点读取主题中性色。
 *
 * G6 canvas 不认 `var(--x)`，节点子形（边线 / 底色 / 文字）都在 draw 钩子里
 * 现读现用，配合 ReChartFlow 的主题变化重绘，整张流线图跟随主题。
 */
function flowCssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** 节点中性灰（边线 / 进度条底 / 展开钮），跟随主题边框色 */
export function flowNeutral(): string {
  return flowCssVar("--border-default", FLOW_GREY);
}

/** 卡片细环：比 {@link flowNeutral} 更轻，避免一排卡片描边过重 */
export function flowCardStroke(): string {
  return flowCssVar("--border-subtle", FLOW_GREY);
}

/** 节点文字色 */
export function flowTextColor(): string {
  return flowCssVar("--text-primary", "#000");
}

/** 弱化文字色（副标题 / 单位 / 涨跌说明） */
export function flowMutedColor(): string {
  return flowCssVar("--text-tertiary", "#6b7280");
}

/** 节点底色 */
export function flowSurfaceColor(): string {
  return flowCssVar("--bg-container", "#fff");
}

/** 节点上的浅色块（状态磁贴 / 进度条底 / 胶囊底） */
export function flowSoftFill(): string {
  return flowCssVar("--bg-fill", "#f5f7fa");
}

/** 状态色：B/R/Y/G/DI → koi 语义色 */
export function flowStatusColor(status?: string): string {
  const key = status && STATUS_TOKENS[status] ? status : "DI";
  return flowCssVar(STATUS_TOKENS[key], FLOW_STATUS_COLORS[key] ?? FLOW_STATUS_COLORS.DI);
}

/** 流线节点业务字段（对应官方决策树 JSON 字段） */
export interface FlowNodeDatum {
  id?: string;
  name?: string;
  label?: string;
  currency?: string;
  variableValue?: number;
  variableUp?: boolean;
  variableName?: string;
  status?: string;
  rate?: number;
}

let registered = false;

/** G6 节点构造 options 类型（宽松） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObj = Record<string, any>;

/**
 * 注册自定义节点 tree-node（幂等）。
 * 需要在 Graph 实例化之前调用；ReChartFlow 会在挂载时调用。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerTreeNode(): void {
  if (registered) return;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  class TreeNode extends (Rect as any) {
    constructor(options: AnyObj) {
      super(options);
    }

    get nodeDatum(): AnyObj {
      const ctx = (this as AnyObj).context;
      return ctx?.model?.getNodeLikeDatum?.((this as AnyObj).id) ?? (this as AnyObj).data ?? {};
    }

    get childData(): AnyObj[] {
      const ctx = (this as AnyObj).context;
      return ctx?.model?.getChildrenData?.((this as AnyObj).id) ?? (this as AnyObj).childrenData ?? [];
    }

    getSizeOf(attributes: AnyObj): [number, number] {
      const s = Array.isArray(attributes?.size) ? attributes.size : [202, 60];
      return [s[0] ?? 202, s[1] ?? 60];
    }

    shapeX(name: string, which: "max" | "min"): number {
      const b = (this as AnyObj).shapeMap?.[name]?.getLocalBounds?.();
      if (!b) return 0;
      return which === "max" ? b.max?.[0] ?? 0 : b.min?.[0] ?? 0;
    }

    /** 状态磁贴：浅底圆角方块，里面一枚状态色圆点（图标位） */
    getTileStyle(attributes: AnyObj) {
      const [, height] = this.getSizeOf(attributes);
      const status = flowStatusColor(this.nodeDatum.status);
      return {
        x: -this.getSizeOf(attributes)[0] / 2 + 10,
        y: -height / 2 + 12,
        width: 26,
        height: 26,
        radius: 8,
        fill: flowSoftFill(),
        stroke: status,
        lineWidth: 1,
        opacity: 0.95,
      };
    }
    drawTile(attributes: AnyObj, container: AnyObj) {
      (this as AnyObj).upsert?.("tile", GRect, this.getTileStyle(attributes), container);
    }

    /** 磁贴里的状态圆点：状态色实心，比整块染色克制 */
    getTileDotStyle(attributes: AnyObj) {
      const [width, height] = this.getSizeOf(attributes);
      return {
        cx: -width / 2 + 23,
        cy: -height / 2 + 25,
        r: 4.5,
        fill: flowStatusColor(this.nodeDatum.status),
      };
    }
    drawTileDot(attributes: AnyObj, container: AnyObj) {
      (this as AnyObj).upsert?.("tile-dot", GCircle, this.getTileDotStyle(attributes), container);
    }

    getLabelStyle(attributes: AnyObj) {
      const [width, height] = this.getSizeOf(attributes);
      return {
        x: -width / 2 + 44,
        y: -height / 2 + 21,
        text: this.nodeDatum.name ?? this.nodeDatum.id ?? "",
        fontSize: 12,
        fontWeight: "600",
        wordWrap: true,
        wordWrapWidth: Math.max(60, width - 96),
        textOverflow: "ellipsis",
        maxLines: 1,
        fill: flowTextColor(),
        cursor: "pointer",
      };
    }

    getPriceStyle(attributes: AnyObj) {
      const [width, height] = this.getSizeOf(attributes);
      return {
        x: -width / 2 + 44,
        y: height / 2 - 9,
        text: this.nodeDatum.label ?? "",
        fontSize: 17,
        fontWeight: "700",
        fill: flowTextColor(),
      };
    }
    drawPrice(attributes: AnyObj, container: AnyObj) {
      (this as AnyObj).upsert?.("price", GText, this.getPriceStyle(attributes), container);
    }

    getCurrencyStyle(attributes: AnyObj) {
      const [, height] = this.getSizeOf(attributes);
      return {
        x: this.shapeX("price", "max") + 3,
        y: height / 2 - 9,
        text: this.nodeDatum.currency ?? "",
        fontSize: 10.5,
        fill: flowMutedColor(),
      };
    }
    drawCurrency(attributes: AnyObj, container: AnyObj) {
      (this as AnyObj).upsert?.("currency", GText, this.getCurrencyStyle(attributes), container);
    }

    /** 涨跌胶囊底：右下角浅底圆角块，颜色跟着状态走 */
    getPercentPillStyle(attributes: AnyObj) {
      if (!Number.isFinite(Number(this.nodeDatum.variableValue))) return false;
      const [width, height] = this.getSizeOf(attributes);
      return {
        x: width / 2 - 68,
        y: height / 2 - 26,
        width: 54,
        height: 18,
        radius: 9,
        fill: flowSoftFill(),
        stroke: flowStatusColor(this.nodeDatum.status),
        lineWidth: 1,
        opacity: 0.95,
      };
    }
    drawPercentPill(attributes: AnyObj, container: AnyObj) {
      const style = this.getPercentPillStyle(attributes);
      if (style === false) return;
      (this as AnyObj).upsert?.("percent-pill", GRect, style, container);
    }

    getPercentStyle(attributes: AnyObj) {
      const d = this.nodeDatum;
      /*
       * variableValue 缺失 → 不画百分比文本。
       *
       * 这个节点是资金流示例的节点（价格/涨跌/完成率），链路追踪这类"没有金额概念"的数据
       * 传进来的 datum 只有 id/name/status/label。原先一律渲染 `${Number(undefined) || 0}%`，
       * 于是每个节点右上角都顶着「0.00%」——数字是编的，比不显示更误导。
       */
      if (!Number.isFinite(Number(d.variableValue))) return false;
      const [width, height] = this.getSizeOf(attributes);
      return {
        x: width / 2 - 17,
        y: height / 2 - 17,
        text: `${d.variableUp ? "▲" : "▼"} ${(Number(d.variableValue) * 100).toFixed(2)}%`,
        fontSize: 10.5,
        fontWeight: "600",
        textAlign: "right" as const,
        textBaseline: "middle" as const,
        fill: flowStatusColor(d.status),
      };
    }
    drawPercent(attributes: AnyObj, container: AnyObj) {
      const style = this.getPercentStyle(attributes);
      if (style === false) return;
      (this as AnyObj).upsert?.("percent", GText, style, container);
    }

    getVariableStyle(attributes: AnyObj) {
      const [, height] = this.getSizeOf(attributes);
      return {
        fill: flowMutedColor(),
        fontSize: 10,
        text: this.nodeDatum.variableName ?? "",
        textAlign: "right" as const,
        textBaseline: "middle" as const,
        x: this.getSizeOf(attributes)[0] / 2 - 74,
        y: height / 2 - 17,
      };
    }
    drawVariable(attributes: AnyObj, container: AnyObj) {
      (this as AnyObj).upsert?.("variable", GText, this.getVariableStyle(attributes), container);
    }

    getCollapseStyle(attributes: AnyObj) {
      if ((this.childData ?? []).length === 0) return false;
      const { collapsed } = attributes;
      const [width] = this.getSizeOf(attributes);
      return {
        backgroundFill: flowSurfaceColor(),
        backgroundHeight: 18,
        backgroundLineWidth: 1,
        backgroundRadius: 9,
        backgroundStroke: flowCardStroke(),
        backgroundWidth: 18,
        cursor: "pointer",
        fill: flowMutedColor(),
        fontSize: 13,
        text: collapsed ? "+" : "−",
        textAlign: "center" as const,
        textBaseline: "middle" as const,
        x: width / 2,
        y: 0,
      };
    }
    drawCollapse(attributes: AnyObj, container: AnyObj) {
      const style = this.getCollapseStyle(attributes);
      if (style === false) return;
      const btn = (this as AnyObj).upsert?.("collapse", Badge, style, container);
      if (btn && !(btn as AnyObj).__bound__) {
        (btn as AnyObj).__bound__ = true;
        btn.addEventListener?.(CommonEvent.CLICK, () => {
          const { collapsed } = (this as AnyObj).attributes;
          const graph = (this as AnyObj).context?.graph;
          if (collapsed) graph?.expandElement?.((this as AnyObj).id);
          else graph?.collapseElement?.((this as AnyObj).id);
        });
      }
    }

    getProcessBarStyle(attributes: AnyObj) {
      const d = this.nodeDatum;
      /*
       * rate 缺失 → 不画底部进度条。
       *
       * 这里原来无条件拼 `Number(d.rate) * 100`：datum 里没有 rate 时得到
       * `linear-gradient(to right, X NaN%, #CED4D9 NaN%)` —— 非法 CSS，
       * G6 画不出这个子形，实测**整张链路追踪图因此一片空白**
       * （浏览器只丢一句 `Error: NaN%, #CED4D9 NaN%): Missing )`，界面上没有任何提示）。
       * 链路节点天然没有"完成率"这种概念，所以按"没有进度"处理，与 drawCollapse 的
       * `style === false` 惯例保持一致。
       */
      if (!Number.isFinite(Number(d.rate))) return false;
      const color = flowStatusColor(d.status);
      const percent = `${Number(d.rate) * 100}%`;
      const [width, height] = this.getSizeOf(attributes);
      return {
        x: -width / 2 + 10,
        y: height / 2 - 5,
        width: width - 20,
        height: 3,
        radius: 1.5,
        // 单形完成「底槽 + 已用段」：比叠两个矩形少一层 draw，圆角也不会互盖
        fill: `linear-gradient(to right, ${color} ${percent}, ${flowSoftFill()} ${percent})`,
      };
    }
    drawProcessBar(attributes: AnyObj, container: AnyObj) {
      const style = this.getProcessBarStyle(attributes);
      if (style === false) return;
      (this as AnyObj).upsert?.("process-bar", GRect, style, container);
    }

    // 覆写主矩形底色：表面色 + 1px 细环，圆角由 attributes.radius 决定（默认 12）
    getKeyStyle(attributes: AnyObj) {
      const base = (Rect.prototype as AnyObj).getKeyStyle?.call(this, attributes) ?? {};
      return {
        ...base,
        fill: flowSurfaceColor(),
        lineWidth: 1,
        stroke: flowCardStroke(),
        radius: attributes?.radius ?? 12,
      };
    }

    // 覆盖基类渲染入口：G6 的 Rect 会回调多个 draw hooks，
    // 官方示例通过覆写 getKeyStyle / render 追加多个子形。
    render(attributes: AnyObj = (this as AnyObj).parsedAttributes, container: AnyObj) {
      if (typeof (Rect.prototype as AnyObj).render === "function") {
        (Rect.prototype as AnyObj).render.call(this, attributes, container);
      }
      this.drawTile(attributes, container);
      this.drawTileDot(attributes, container);
      this.drawPercentPill(attributes, container);
      this.drawPrice(attributes, container);
      this.drawCurrency(attributes, container);
      this.drawPercent(attributes, container);
      this.drawVariable(attributes, container);
      this.drawProcessBar(attributes, container);
      this.drawCollapse(attributes, container);
    }
  }

  // TreeNode 是按官方示例从 Rect(any) 扩展的自定义节点，类型检查器无法静态证明
  // 它满足 @antv/g6 register 的 Node 构造签名（Rect 已被 `as any` 包裹），
  // 这里沿用项目自身的 AnyObj/any 风格显式断言，不改变运行语义。
  register(ExtensionCategory.NODE, "tree-node", TreeNode as unknown as new (...args: any[]) => any);
  registered = true;
}
