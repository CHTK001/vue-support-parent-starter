import { onScopeDispose, watch, type Ref } from "vue";

/**
 * koi 窗口壳焦点归还：打开前记录焦点元素，关闭后还回去；最小化时焦点转到浮标恢复按钮。
 *
 * <p>Element Plus 的 focus-trap 只在 `trapFocus` 开启时生效，且本项目两个宿主
 * （ReDialog/ReDrawer koi）默认都没开启它 —— 窗口关闭后焦点恒落在 body 上，
 * 键盘用户每次都要从页面顶重新 Tab。此助手补齐这条链：</p>
 *
 * <ul>
 *   <li>打开（visible 变真）：先记下当前活动元素（浮标按钮除外——从浮标恢复时
 *       不覆盖上次的打开者），再把焦点落到窗口内第一个可聚焦元素；</li>
 *   <li>关闭（visible 变假且非最小化）：把焦点还给打开者（已不在 DOM 则不动）；</li>
 *   <li>最小化（visible 变假且 minimized）：焦点转到该实例的浮标恢复按钮。</li>
 * </ul>
 *
 * <p>延时重试的原因：EP 的开合动画与 focus-trap 释放都是异步的，同步聚焦会被
 * 其后的释放逻辑冲掉；且宿主根元素在 watch 触发瞬间未必已挂载（destroyOnClose）。
 * 守卫：用户在窗口内/外已主动移动焦点时不硬抢（活动元素既不在容器内也不是
 * body/打开者，就停手）。</p>
 */

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

function isFocusableVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden";
}

/** 窗口内第一个可见可聚焦元素并聚焦；成功且活动元素确在该元素上才算成功 */
export function focusFirstIn(container: HTMLElement | null | undefined): boolean {
  if (!container || !container.isConnected) return false;
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusableVisible,
  );
  const target = candidates[0];
  if (!target) return false;
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}

/**
 * 记录打开前的焦点元素。浮标内元素不算（从浮标恢复时活动元素是浮标按钮，
 * 记下它会在随后关窗时试图还给一个已卸载的按钮）。
 */
export function captureOpenerElement(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  if (!active.isConnected) return null;
  if (active.closest(".koi-shell-minimized-dock")) return null;
  return active;
}

/** 把焦点还给打开者；元素已脱离 DOM 或被禁用则是无操作并返回 false */
export function restoreOpenerFocus(el: HTMLElement | null | undefined): boolean {
  if (!el || !el.isConnected) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

/** 按 dockId 找到该实例浮标的恢复按钮并聚焦（最小化后键盘可直接 Enter 恢复） */
export function focusDockRestoreButton(dockId: number): boolean {
  if (typeof document === "undefined") return false;
  const btn = document.querySelector<HTMLElement>(
    `[data-koi-dock-id="${dockId}"] .koi-shell-minimized-dock__restore`,
  );
  if (!btn) return false;
  btn.focus({ preventScroll: true });
  return document.activeElement === btn;
}

/** 按延时档位重试执行 task（返回 true 即停）；返回取消函数 */
export function scheduleFocusTask(
  task: () => boolean,
  delays: number[] = [40, 150, 350],
): () => void {
  let cancelled = false;
  const timers: number[] = [];
  const run = () => {
    if (cancelled) return;
    if (task()) cancelled = true;
  };
  for (const d of delays) {
    timers.push(driverSetTimeout(run, d));
  }
  return () => {
    cancelled = true;
    for (const t of timers) driverClearTimeout(t);
  };
}

function driverSetTimeout(fn: () => void, ms: number): number {
  return window.setTimeout(fn, ms) as unknown as number;
}
function driverClearTimeout(id: number): void {
  window.clearTimeout(id);
}

export interface KoiWindowFocusOptions {
  /** 窗口显隐（宿主 defineModel 的 ref） */
  visible: Ref<boolean>;
  /** 是否处于最小化停靠态（关闭时区分「最小化转浮标」与「真关闭归还打开者」） */
  minimized: Ref<boolean>;
  /** 窗口根元素（取不到时返回 null，本轮跳过） */
  getContainer: () => HTMLElement | null;
  /** 本实例在共享浮标栈中的 ID（浮标恢复按钮按它定位） */
  dockId: number;
  /** 是否启用（如 embedded 内嵌模式不参与，返回 false 时整段跳过） */
  enabled?: () => boolean;
}

/**
 * 在宿主 setup 内调用一次：接管本窗口的打开聚焦 / 关闭归还 / 最小化转浮标。
 * 只依赖 visible/minimized 与根元素，不侵入窗口内部结构。
 */
export function useKoiWindowFocus(options: KoiWindowFocusOptions): void {
  let opener: HTMLElement | null = null;
  let cancelOpen: (() => void) | null = null;
  let cancelClose: (() => void) | null = null;

  const cancelAll = () => {
    cancelOpen?.();
    cancelClose?.();
    cancelOpen = null;
    cancelClose = null;
  };

  watch(options.visible, (open) => {
    if (typeof document === "undefined") return;
    if (options.enabled && !options.enabled()) return;
    cancelAll();
    if (open) {
      const captured = captureOpenerElement();
      if (captured) opener = captured;
      cancelOpen = scheduleFocusTask(() => {
        const container = options.getContainer();
        if (!container || !container.isConnected) return false;
        const active = document.activeElement;
        // 已在窗口内：EP 或先一档已落位，停手
        if (active instanceof HTMLElement && container.contains(active)) return true;
        // 用户主动把焦点移到了别处（既非 body 也非打开者）：不抢
        if (active instanceof HTMLElement && active !== document.body && active !== opener) return true;
        return focusFirstIn(container);
      });
    } else if (options.minimized.value) {
      cancelClose = scheduleFocusTask(() => focusDockRestoreButton(options.dockId), [30, 120, 300]);
    } else {
      const target = opener;
      opener = null;
      cancelClose = scheduleFocusTask(() => {
        if (!target) return true;
        const active = document.activeElement;
        const container = options.getContainer();
        // 用户已在别处落位（非 body、非打开者、且不在正在关闭的容器内）：尊重用户，不硬拉
        if (
          active instanceof HTMLElement &&
          active !== document.body &&
          active !== target &&
          !(container && container.contains(active))
        ) {
          return true;
        }
        return restoreOpenerFocus(target);
      }, [150, 350, 700]);
    }
  });

  onScopeDispose(cancelAll);
}
