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
/** 置顶层级上限：超过后计数器回落到下限重新分配（与 ReFloatWindow 的 Z_MAX 同口径） */
export const KOI_WINDOW_Z_CEILING = 3900;

/** 置顶计数器（模块级）：热更新后仍延续，避免与在场窗口撞层 */
let koiWindowZSeq = KOI_WINDOW_Z_FLOOR;

/** 最近一次 DOM 扫描得到的峰值，缓存下来避免每次点击都全量遍历 */
let koiWindowZPeak = KOI_WINDOW_Z_FLOOR;

/** 一次激活内的 DOM 扫描结果缓存（key = 扫描时刻的计数器值） */
let koiWindowScanCache: { seq: number; result: number; algo: () => number } | null = null;

/**
 * 峰值记账：DOM 扫描的增量 delta（外部到底抬了多少）只跨窗口累计一次——
 * 连续点击同一窗口时 delta 被缓存命中直接复用，不重扫 DOM。
 */
function koiWindowScan(): { domPeak: number; algo: () => number } {
  if (koiWindowScanCache && koiWindowScanCache.seq === koiWindowZSeq) {
    return { domPeak: koiWindowScanCache.result, algo: koiWindowScanCache.algo };
  }
  let domPeak = KOI_WINDOW_Z_FLOOR;
  if (typeof document !== "undefined") {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".el-overlay, .rfw"))) {
      const value = Number.parseInt(el.style.zIndex || getComputedStyle(el).zIndex, 10);
      if (Number.isFinite(value) && value > domPeak) domPeak = value;
    }
  }
  const algo = () => Math.max(koiWindowZSeq, koiWindowZPeak, domPeak);
  koiWindowScanCache = { seq: koiWindowZSeq, result: domPeak, algo };
  return { domPeak, algo };
}

/**
 * 抬到最前：返回一个比「当前页面所有浮层」都大的层级。
 *
 * <p>扫描 DOM 上所有浮层的实测层级取最大值再 +1，而不是只靠自维护的递增计数器：
 * Element Plus 的 PopupManager 按自己的计数器分配层级，只看自己的计数器会与它分叉，
 * 之后新打开的浮层可能落在本窗口之下。计数器仍要参与取大——连续 raise 时新层级
 * 下一帧才写进 DOM，只扫 DOM 会返回同一个值，多实例互相置顶失效。</p>
 *
 * <p>超过 {@link KOI_WINDOW_Z_CEILING} 时回落到下限重新分配：回落后再扫 DOM，
 * 峰值会被在场浮层的层级重新抬过它们，因此不会切到别人下面。</p>
 */
export function koiWindowRaiseZ(): number {
  // 计数器与缓存峰值都算进来：连续 raise 时 DOM 里还来不及出现新层级时靠它们兜底单调性
  const { domPeak, algo } = koiWindowScan();
  let top = algo();
  if (top >= KOI_WINDOW_Z_CEILING) {
    // 本组层级已到顶：回落到下限，下一帧扫描会把峰值重新抬过在场浮层。
    // 但如果 DOM 峰值本身就已经 >= 上限（外部浮层把层级抬到了顶），
    // 回落后下一层必须仍然超过它，不能直接返回下限+1——那会切到别人下面。
    if (domPeak >= KOI_WINDOW_Z_CEILING) {
      const next = domPeak + 1;
      koiWindowZSeq = next;
      koiWindowZPeak = next;
      koiWindowScanCache = null;
      return next;
    }
    koiWindowZSeq = KOI_WINDOW_Z_FLOOR;
    koiWindowZPeak = KOI_WINDOW_Z_FLOOR;
    koiWindowScanCache = null;
    top = KOI_WINDOW_Z_FLOOR;
  }
  const next = Math.max(top, KOI_WINDOW_Z_FLOOR) + 1;
  koiWindowZSeq = next;
  koiWindowZPeak = next;
  koiWindowScanCache = null;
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
  // 每条浮标的恢复回调（按实例 ID）：「全部恢复」需要逐个触发各实例自己的 restoreFromDock，
  // 因为它同时清 minimized 与驱动各自的 visible（弹窗/抽屉链路不同）
  const restorers = new Map<number, () => void>();
  const dockCount = computed(() => dockOrder.value.length);

  function pushDock(id: number) {
    if (!dockOrder.value.includes(id)) {
      dockOrder.value = [...dockOrder.value, id];
    }
  }

  function removeDock(id: number) {
    dockOrder.value = dockOrder.value.filter((x) => x !== id);
    restorers.delete(id);
  }

  /** 恢复栈内全部最小化的窗口（逐个走各自的 restoreFromDock） */
  function restoreAllDocks() {
    for (const fn of restorers.values()) fn();
  }

  /**
   * 弹窗 / 抽屉：收起至左下角浮标、最大化切换；多实例收起时在左侧自下而上排列。
   *
   * <p>注意 {@code minimize()} 会同时把 {@code visible} 置假 —— 收起走的是与
   * 「关闭」同一条 v-model 链路，父组件会看到弹窗关闭；浮标由 {@code minimized}
   * 状态单独维持。要「不惊动父级 v-model」的窗口语义请用 ReFloatWindow。</p>
   *
   * <p>koi 窗口壳只有一种「铺满」：最大化（内缩 16px、保留窗口外观）。
   * 全屏已下线（与最大化仅差 16px，两个入口只会互相混淆）；toggleFullscreen 保留为
   * 兼容别名，内部即切换最大化，签名对旧调用方不变。</p>
   */
  return function useKoiWindowShell(
    visible: Ref<boolean>,
    getInitialFullscreen?: () => boolean,
    getInitialMaximize?: () => boolean,
    /**
     * 宿主侧「关窗形态记忆」读取器（可选）：返回 true 表示上次关窗时处于最大化，
     * 打开时重现；返回 null 表示无记忆、按 prop 初值。由抽屉/弹窗在注册点传入，
     * 避免共享钩子同步复位（按 prop 初值）把宿主稍后写入的记忆值冲掉，
     * 也避免靠 watcher 注册序/微任务时序猜测（曾踩坑：旧全屏别名下过期 false 被误判为宿主已表态）。
     */
    getStoredMaximized?: () => boolean | null,
  ) {
    const minimized = ref(false);
    // 初始最大化 = maximize 或旧 fullscreen（兼容别名）：两个 prop 都有默认值 false，
    // 用 ?? 会被默认 false 短路，所以必须用 || 合并
    const maximized = ref(getInitialMaximize?.() === true || getInitialFullscreen?.() === true);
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

    restorers.set(dockId, restoreFromDock);

    const dockStackIndex = computed(() => dockOrder.value.indexOf(dockId));

    watch(visible, (v) => {
      if (v) {
        minimized.value = false;
        // 初始形态：宿主记忆（上次关窗最大化）优先，否则 maximize/旧 fullscreen 任一为真即最大化（下线兼容）。
        // 同步落位：记忆读取器在打开瞬间现读 localStorage，不依赖 watcher 注册序；
        // 无记忆（null）才回落 prop 初值，与「没记忆时按 prop 初值」旧口径一致。
        const propInitial = getInitialMaximize?.() === true || getInitialFullscreen?.() === true;
        maximized.value = getStoredMaximized?.() ?? propInitial;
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

    function toggleMaximize() {
      maximized.value = !maximized.value;
      queueMicrotask(() => {
        window.dispatchEvent(new Event("resize"));
      });
    }

    /** @deprecated 全屏已下线合并到最大化；保留同名别名转发到 toggleMaximize，避免旧调用方编译断裂。 */
    function toggleFullscreen() {
      toggleMaximize();
    }

    function clearMinimized() {
      minimized.value = false;
    }

    function clearMaximized() {
      maximized.value = false;
    }

    return {
      minimized,
      maximized,
      /** @deprecated 全屏已合并到 maximized；保留同名只读别名（值与 maximized 同步）。 */
      get fullscreen() {
        return maximized;
      },
      minimize,
      restoreFromDock,
      toggleFullscreen,
      toggleMaximize,
      clearMinimized,
      clearMaximized,
      dockStackIndex,
      dockCount,
      restoreAllDocks,
    };
  };
}