/**
 * ReFlowGraph 端口选择纯逻辑。
 *
 * 与具体渲染内核无关：X6、2.5D、BaklavaJS 与 SVG.js 共用同一套四向端口口径，
 * 避免新引擎接进来后各自复制一份「横向右→左、纵向下→上」规则。
 */

/** 卡片宽度，为图标、名称、配置摘要和循环标记预留空间。 */
export const NODE_WIDTH = 216;

/** 名称与配置摘要两行的卡片高度；执行状态由引擎另加一行。 */
export const NODE_HEIGHT = 64;

/** 「整理布局」重排时相邻节点之间的净间距（不含卡片自身尺寸）。 */
export const TIDY_GAP_X = 60;
export const TIDY_GAP_Y = 70;

/** 默认走菱形的节点类型。 */
export const DEFAULT_DIAMOND_TYPES: readonly string[] = ["condition", "branch", "judge", "decision"];

/** 菱形实际提供的端口：入 = top，出 = right（真）/ bottom（假）。刻意不给 left。 */
export const DIAMOND_PORTS: readonly string[] = ["top", "right", "bottom"];

/** 卡片实际提供的端口：四向。 */
export const CARD_PORTS: readonly string[] = ["top", "right", "bottom", "left"];

/** 判断某类型是否该走菱形。 */
export function isDiamondType(type: string | undefined, diamondTypes: readonly string[] = DEFAULT_DIAMOND_TYPES): boolean {
  return !!type && diamondTypes.includes(type);
}

/** {@link pickFlowPorts} 的可选参数：两端是什么类型、多大，决定端口可用性与几何比较。 */
export interface FlowPortPickOptions {
  fromType?: string;
  toType?: string;
  /** 覆盖菱形类型名单，缺省用 {@link DEFAULT_DIAMOND_TYPES} */
  diamondTypes?: readonly string[];
  /** 源节点尺寸，缺省按卡片 216×64 */
  fromSize?: { width: number; height: number };
  /** 目标节点尺寸，缺省按卡片 216×64 */
  toSize?: { width: number; height: number };
}

/**
 * 按两节点相对位置自动选向。
 *
 * <p>端口默认写死「下→上」是给自上而下的流程图用的。但持久化数据里存在横向一排的布局，
 * 横向布局配下→上端口时，连线会从左边卡片「底部」出发、贴着右边卡片的下沿走一段、
 * 再拐进它的「顶部」，看着像装饰线而不是连接。因此横向为主走右→左，纵向为主走下→上。</p>
 *
 * <p>数据里显式写了端口的仍以数据为准；显式端口在该端不存在时夹取到可用方向。</p>
 */
export function pickFlowPorts(
  from: { x: number; y: number },
  to: { x: number; y: number },
  fromPort?: string | null,
  toPort?: string | null,
  options?: FlowPortPickOptions,
): { fromPort: string; toPort: string } {
  const diamondTypes = options?.diamondTypes ?? DEFAULT_DIAMOND_TYPES;
  const fromPorts = isDiamondType(options?.fromType, diamondTypes) ? DIAMOND_PORTS : CARD_PORTS;
  const toPorts = isDiamondType(options?.toType, diamondTypes) ? DIAMOND_PORTS : CARD_PORTS;
  const fw = options?.fromSize?.width ?? NODE_WIDTH;
  const fh = options?.fromSize?.height ?? NODE_HEIGHT;
  const tw = options?.toSize?.width ?? NODE_WIDTH;
  const th = options?.toSize?.height ?? NODE_HEIGHT;
  // 用节点中心而不是左上角比较：左上角在纵向布局里会把同列的节点算成「横向」。
  const dx = to.x + tw / 2 - (from.x + fw / 2);
  const dy = to.y + th / 2 - (from.y + fh / 2);
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const pick = (explicit: string | null | undefined, preferred: string, available: readonly string[]) => {
    if (explicit && available.includes(explicit)) return explicit;
    return available.includes(preferred) ? preferred : available[0];
  };
  return {
    fromPort: pick(fromPort, horizontal ? "right" : "bottom", fromPorts),
    toPort: pick(toPort, horizontal ? "left" : "top", toPorts),
  };
}
