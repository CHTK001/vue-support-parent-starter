import { ref, watch, computed, onScopeDispose, type Ref } from "vue";

/** 最底一条距视口下沿 */
export const KOI_MINIMIZED_DOCK_EDGE = 16;
/** 相邻两条浮标之间的竖向间隔（px） */
export const KOI_MINIMIZED_DOCK_GAP = 8;
/** 与最小化浮标 min-height 保持一致，用于计算堆叠步进 */
export const KOI_MINIMIZED_DOCK_ROW = 32;
/** 自下而上每条 bottom 的增量 = 行高 + 间隔 */
export const KOI_MINIMIZED_DOCK_STEP = KOI_MINIMIZED_DOCK_ROW + KOI_MINIMIZED_DOCK_GAP;

/** 置顶层级下限：高于 Element Plus 常规弹层起点（2000） */
export const KOI_WINDOW_Z_FLOOR = 2000;

/** 置顶计数器（模块级）：热更新后仍延续，避免与在场窗口撞层 */
let koiWindowZSeq = KOI_WINDOW_Z_FLOOR;

/**
 * 抬到最前：返回一个比「当前页面所有浮层」都大的层级。
 *
 * <p>扫描 DOM 上所有浮层的实测层级取最大值再 +1，而不是只靠自维护的递增计数器：
 * Element Plus 的 PopupManager 按自己的计数器分配层级，只看自己的计数器会与它分叉，
 * 之后新打开的浮层可能落在本窗口之下。计数器仍要参与取大——连续 raise 时新层级
 * 下一帧才写进 DOM，只扫 DOM 会返回同一个值，多实例互相置顶失效。</p>
 */
export function koiWindowRaiseZ(): number {
  let top = koiWindowZSeq;
  if (typeof document !== "undefined") {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".el-overlay, .rfw"))) {
      const raw = el.style.zIndex || getComputedStyle(el).zIndex;
      const value = Number.parseInt(raw, 10);
      if (Number.isFinite(value) && value > top) top = value;
    }
  }
  const next = Math.max(top, KOI_WINDOW_Z_FLOOR) + 1;
  koiWindowZSeq = next;
  return next;
}

/**
 * 多实例置顶：每个窗口一份。
 *
 * <p>打开与点击窗口时调 {@code raise()}，把返回的层级交给浮层；未开启置顶的窗口
 * 不调用，层级仍由 Element Plus 自动分配（与开启前行为一致）。</p>
 */
export function createKoiWindowFront() {
  const z = ref<number | null>(null);
  function raise(): void {
    z.value = koiWindowRaiseZ();
  }
  return { z, raise };
}

/**
 * 弹窗与抽屉共用的浮标栈（进程内单例）。
 *
 * <p>两类浮层各建一条栈时，两条栈的 bottom 都从 16px 起算，同时最小化会完全重叠：
 * 一个浮标被另一个压住，被压的那个窗口无法从浮标恢复。因此这里给两者同一条栈，
 * 浮标按收起顺序自下而上排列（16 / 56 / 96 …）。</p>
 */
let sharedStack: ReturnType<typeof createKoiWindowShellStack> | null = null;

export function sharedKoiWindowShellStack() {
  return (sharedStack ??= createKoiWindowShellStack());
}

/**
 * 创建一套独立的「最小化浮标」堆叠栈。
 *
 * <p>需要与其它浮层共用一条竖排时用 {@link sharedKoiWindowShellStack}；
 * 这个工厂只用于需要完全隔离排列的场景（如独立演示页）。</p>
 */
export function createKoiWindowShellStack() {
  let dockSeq = 0;
  const dockOrder = ref<number[]>([]);

  function pushDock(id: number) {
    if (!dockOrder.value.includes(id)) {
      dockOrder.value = [...dockOrder.value, id];
    }
  }

  function removeDock(id: number) {
    dockOrder.value = dockOrder.value.filter((x) => x !== id);
  }

  /**
   * 弹窗 / 抽屉：收起至左下角浮标、最大化、全屏切换；多实例收起时在左侧自下而上排列。
   *
   * <p>注意 {@code minimize()} 会同时把 {@code visible} 置假 —— 收起走的是与
   * 「关闭」同一条 v-model 链路，父组件会看到弹窗关闭；浮标由 {@code minimized}
   * 状态单独维持。要「不惊动父级 v-model」的窗口语义请用 ReFloatWindow。</p>
   *
   * <p>{@code maximized} 与 {@code fullscreen} 互斥：两者都让窗口铺满视口，同时生效时
   * 只有全屏可见，切换一个就把另一个关掉。</p>
   */
  return function useKoiWindowShell(
    visible: Ref<boolean>,
    getInitialFullscreen?: () => boolean,
    getInitialMaximize?: () => boolean,
  ) {
    const minimized = ref(false);
    const fullscreen = ref(getInitialFullscreen?.() ?? false);
    const maximized = ref(getInitialMaximize?.() ?? false);
    const dockId = ++dockSeq;

    watch(
      minimized,
      (v) => {
        if (v) pushDock(dockId);
        else removeDock(dockId);
      },
      { immediate: true },
    );

    onScopeDispose(() => removeDock(dockId));

    const dockStackIndex = computed(() => dockOrder.value.indexOf(dockId));

    watch(visible, (v) => {
      if (v) {
        minimized.value = false;
        if (getInitialFullscreen) fullscreen.value = getInitialFullscreen();
        if (getInitialMaximize) maximized.value = getInitialMaximize();
      }
    });

    function minimize() {
      minimized.value = true;
      visible.value = false;
    }

    function restoreFromDock() {
      // 未最小化时点击浮标：弹窗壳已经是打开态，不重复驱动 open 过渡（避免闪动两次）
      if (!minimized.value) return;
      minimized.value = false;
      visible.value = true;
    }

    function toggleFullscreen() {
      fullscreen.value = !fullscreen.value;
      // 全屏与最大化互斥：切一个就把另一个关掉
      if (fullscreen.value) maximized.value = false;
      queueMicrotask(() => {
        window.dispatchEvent(new Event("resize"));
      });
    }

    function toggleMaximize() {
      maximized.value = !maximized.value;
      if (maximized.value) fullscreen.value = false;
    }

    function clearMinimized() {
      minimized.value = false;
    }

    function clearMaximized() {
      maximized.value = false;
    }

    return {
      minimized,
      fullscreen,
      maximized,
      minimize,
      restoreFromDock,
      toggleFullscreen,
      toggleMaximize,
      clearMinimized,
      clearMaximized,
      dockStackIndex,
    };
  };
}