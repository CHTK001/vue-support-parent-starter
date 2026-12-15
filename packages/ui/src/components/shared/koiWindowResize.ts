import { onBeforeUnmount, onScopeDispose, ref, type Ref } from "vue";

export type KoiResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const KOI_RESIZE_DIRS: KoiResizeDir[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

export const KOI_RESIZE_CURSOR: Record<KoiResizeDir, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
};

export const KOI_RESIZE_FLOOR = { width: 320, height: 200 } as const;

export interface KoiResizeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface KoiResizeBounds {
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
}

export interface KoiWindowResizeOptions {
  /** 是否允许开始拖拽（弹窗看 resizable 与最大化态，抽屉看 resizable 与最大化态） */
  canResize: () => boolean;
  /** 热区所属窗口根元素；关闭态或未挂载时返回 null */
  getElement: () => HTMLElement | null;
  /** 进入自由定位前归零宿主内部位移（el-dialog 的 resetPosition） */
  beforeResize?: () => void;
  /** 当前自由矩形（弹窗 freeRect；抽屉为 null 表示走 EP size） */
  rect: Ref<KoiResizeRect | null>;
  /** 允许拖拽的方向（抽屉按 direction 只开放内侧边） */
  getAllowedDirs: () => readonly KoiResizeDir[];
  /** 业务最小/最大尺寸；未传按视口 */
  getMinWidth?: () => number | undefined;
  getMinHeight?: () => number | undefined;
  getMaxWidth?: () => number | undefined;
  getMaxHeight?: () => number | undefined;
  /** 拖拽中回调（弹窗 emit resize；抽屉更新临时尺寸） */
  onMove?: (rect: KoiResizeRect, dir: KoiResizeDir) => void;
  /** 松手回调（弹窗落盘并 emit resize-end；抽屉落盘记忆宽度） */
  onEnd?: (rect: KoiResizeRect, dir: KoiResizeDir) => void;
}

export function clampKoiResizeValue(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function koiViewportSize(): { width: number; height: number } {
  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  };
}

export function koiResizeBounds(options: {
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  floor?: { width: number; height: number };
}): KoiResizeBounds {
  const vp = koiViewportSize();
  const floor = options.floor ?? KOI_RESIZE_FLOOR;
  const maxW = Math.min(options.maxWidth || vp.width, vp.width);
  const maxH = Math.min(options.maxHeight || vp.height, vp.height);
  return {
    minW: Math.min(Math.max(floor.width, options.minWidth || 0), maxW),
    minH: Math.min(Math.max(floor.height, options.minHeight || 0), maxH),
    maxW,
    maxH,
  };
}

/**
 * 按拖拽方向计算新矩形：对边固定、被拖边跟手，并按视口与业务上下限钳制。
 *
 * <p>与弹窗既有算法同口径：先把对边收进视口（此前被拖出视口时也能拉回），
 * 再按位移反推尺寸与左上坐标。抽屉只调用内侧边方向，贴边一条边自然固定。</p>
 */
export function calcKoiResizeRect(
  start: KoiResizeRect,
  dir: KoiResizeDir,
  dx: number,
  dy: number,
  bounds: KoiResizeBounds,
): KoiResizeRect {
  const vp = koiViewportSize();
  const { minW, minH, maxW, maxH } = bounds;
  const right = Math.min(start.left + start.width, vp.width);
  const bottom = Math.min(start.top + start.height, vp.height);

  let { left, top, width, height } = start;

  if (dir.includes("e")) {
    width = clampKoiResizeValue(start.width + dx, minW, Math.min(maxW, vp.width - left));
  }
  if (dir.includes("s")) {
    height = clampKoiResizeValue(start.height + dy, minH, Math.min(maxH, vp.height - top));
  }
  if (dir.includes("w")) {
    width = clampKoiResizeValue(start.width - dx, minW, Math.min(maxW, right));
    left = right - width;
  }
  if (dir.includes("n")) {
    height = clampKoiResizeValue(start.height - dy, minH, Math.min(maxH, bottom));
    top = bottom - height;
  }

  return { left, top, width, height };
}

/**
 * 窗口壳缩放拖拽（弹窗八向 / 抽屉内侧边）。
 *
 * <p>只负责 pointer 生命周期与矩形计算；自由定位样式、持久化与事件发射仍由
 * ReDialog / ReDrawer 各自持有，避免把 EP 定位差异塞进共享层。</p>
 */
export function useKoiWindowResize(options: KoiWindowResizeOptions) {
  const isResizing = ref(false);
  let resizeDir: KoiResizeDir = "e";
  let resizeStart = { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0 };
  let attached = false;

  function onResizeMove(e: PointerEvent | MouseEvent): void {
    if (!isResizing.value) return;
    const dx = e.clientX - resizeStart.x;
    const dy = e.clientY - resizeStart.y;
    const bounds = koiResizeBounds({
      minWidth: options.getMinWidth?.(),
      minHeight: options.getMinHeight?.(),
      maxWidth: options.getMaxWidth?.(),
      maxHeight: options.getMaxHeight?.(),
    });
    const startRect: KoiResizeRect = {
      left: resizeStart.left,
      top: resizeStart.top,
      width: resizeStart.width,
      height: resizeStart.height,
    };
    const next = calcKoiResizeRect(startRect, resizeDir, dx, dy, bounds);
    options.rect.value = next;
    options.onMove?.(next, resizeDir);
  }

  function detach(): void {
    if (!attached) return;
    attached = false;
    document.removeEventListener("pointermove", onResizeMove);
    document.removeEventListener("pointerup", onResizeEnd);
    document.removeEventListener("pointercancel", onResizeEnd);
    document.removeEventListener("mousemove", onResizeMove);
    document.removeEventListener("mouseup", onResizeEnd);
  }

  function onResizeEnd(): void {
    if (!isResizing.value) return;
    isResizing.value = false;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    detach();
    const rect = options.rect.value;
    if (rect) options.onEnd?.(rect, resizeDir);
  }

  function onResizeStart(e: PointerEvent, dir: KoiResizeDir): void {
    // Obscura 等无头浏览器只发 mouse 事件、不发 pointermove/up：pointerdown 能进、
    // 后续拖拽却收不到。拖拽中同时监听 mouse 兜底（真实浏览器两者同发、按位移幂等计算，无副作用）
    const isPrimary = (e as PointerEvent).isPrimary !== false;
    if (!options.canResize() || e.button !== 0 || !isPrimary) return;
    if (!options.getAllowedDirs().includes(dir)) return;
    const el = options.getElement();
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();

    options.beforeResize?.();
    const rect = el.getBoundingClientRect();
    options.rect.value = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    resizeDir = dir;
    resizeStart = { x: e.clientX, y: e.clientY, ...options.rect.value };
    isResizing.value = true;
    document.body.style.userSelect = "none";
    document.body.style.cursor = KOI_RESIZE_CURSOR[dir];
    document.addEventListener("pointermove", onResizeMove);
    document.addEventListener("pointerup", onResizeEnd);
    document.addEventListener("pointercancel", onResizeEnd);
    document.addEventListener("mousemove", onResizeMove);
    document.addEventListener("mouseup", onResizeEnd);
    attached = true;
  }

  function resizeByKeyboard(dir: KoiResizeDir, key: string, shiftKey: boolean): boolean {
    if (!options.canResize()) return false;
    if (!options.getAllowedDirs().includes(dir)) return false;
    const el = options.getElement();
    if (!el) return false;
    const step = shiftKey ? 1 : 10;
    const startRect: KoiResizeRect = options.rect.value ?? (() => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    })();
    const bounds = koiResizeBounds({
      minWidth: options.getMinWidth?.(),
      minHeight: options.getMinHeight?.(),
      maxWidth: options.getMaxWidth?.(),
      maxHeight: options.getMaxHeight?.(),
    });
    let dx = 0;
    let dy = 0;
    switch (key) {
      case "ArrowLeft": dx = -step; break;
      case "ArrowRight": dx = step; break;
      case "ArrowUp": dy = -step; break;
      case "ArrowDown": dy = step; break;
      default: return false;
    }
    // 方向映射到被拖边）：e/w 吃 dx、n/s 吃 dy；角区按两轴合成
    const next = calcKoiResizeRect(startRect, dir, dx, dy, bounds);
    options.rect.value = next;
    options.onMove?.(next, dir);
    options.onEnd?.(next, dir);
    return true;
  }

  function onResizeKeydown(e: KeyboardEvent, dir: KoiResizeDir): void {
    if (resizeByKeyboard(dir, e.key, e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function cancelResize(): void {
    if (!isResizing.value) return;
    isResizing.value = false;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    detach();
  }

  // 组件卸载时摘监听并还原 body 样式，避免窗口关闭后拖拽状态残留
  onBeforeUnmount(cancelResize);
  onScopeDispose(cancelResize);

  return { isResizing, onResizeStart, onResizeMove, onResizeEnd, cancelResize, onResizeKeydown, resizeByKeyboard };
}
