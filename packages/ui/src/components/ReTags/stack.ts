import type { ReTagsExpandDirection } from "./types";

export type StackDirection = Exclude<ReTagsExpandDirection, "auto">;

interface Bounds { left: number; top: number; right: number; bottom: number }

/** 优先向右；不够时选择完整容纳展开内容的方向，否则取溢出量最小的方向。 */
export function resolveStackDirection(anchor: Bounds, boundary: Bounds, extent: number, size: number): StackDirection {
  const candidates: Array<{ direction: StackDirection; bounds: Bounds }> = [
    { direction: "right", bounds: { left: anchor.left, right: anchor.left + extent, top: anchor.top, bottom: anchor.top + size } },
    { direction: "left", bounds: { left: anchor.right - extent, right: anchor.right, top: anchor.top, bottom: anchor.top + size } },
    { direction: "down", bounds: { left: anchor.left, right: anchor.left + size, top: anchor.top, bottom: anchor.top + extent } },
    { direction: "up", bounds: { left: anchor.left, right: anchor.left + size, top: anchor.bottom - extent, bottom: anchor.bottom } },
  ];
  let best: StackDirection = "right";
  let minimum = Infinity;
  for (const { direction, bounds } of candidates) {
    const overflow = Math.max(0, boundary.left - bounds.left) + Math.max(0, bounds.right - boundary.right)
      + Math.max(0, boundary.top - bounds.top) + Math.max(0, bounds.bottom - boundary.bottom);
    if (overflow < minimum) {
      best = direction;
      minimum = overflow;
    }
    if (overflow === 0) break;
  }
  return best;
}
