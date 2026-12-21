/**
 * Re* 组件「外观/布局切换」动画（2026-12-16）
 *
 * <p>布局切换（el/modern/card、capsule/underline、stack/idea…）在 Vue 里是同一处 `v-if`
 * 换分支，DOM 直接被替换，观感是硬切。这里给组件根元素补一段轻量过渡：<b>淡入 + 轻微上移 +
 * 极小幅缩放</b>，让「换了套外观」这件事看得见，同时不改任何布局尺寸（只动 transform/opacity）。</p>
 *
 * <p><b>为什么不用 FLIP</b>：ReTable 的表格行 / 视图项 / 卡片是同一批数据的不同投影，能按行序
 * 一一对应，所以那边做真正的 FLIP；其余组件的两套外观之间没有稳定的一一对应单元，只能整体过渡。</p>
 *
 * <p><b>启停</b>：① 全局开关 `koi:ui:switch-animation`（默认开），用
 * {@link setSwitchAnimationEnabled} 改，跨实例经事件即时生效；② 组件级 `switch-animation` prop
 * 覆盖全局（`undefined` = 跟随全局）；③ 关闭时不仅不再起新动画，还会取消所有在跑动画
 * {@link cancelAllSwitchAnimations}。`prefers-reduced-motion: reduce` 与无 `Element.animate`
 * 环境一律直接切、零动画。</p>
 *
 * <p><b>动画对象</b>：{@link animateSwitch} 返回标准 {@link Animation}，可自行 pause/cancel/finish；
 * 内部登记在集合里，全局关闭时可统一取消。</p>
 */
import type { App } from "vue";
import { nextTick } from "vue";
import { userLocalStorage } from "./userScopedStorage";

/** 全局开关的 localStorage 键（值为 "1" 开 / "0" 关） */
export const SWITCH_ANIMATION_STORAGE_KEY = "koi:ui:switch-animation";

/** 全局开关变化事件名（同页多实例即时同步） */
export const SWITCH_ANIMATION_EVENT = "koi:ui:switch-animation-change";

/** 正在运行的切换动画（全局关闭时统一取消） */
const runningAnimations = new Set<Animation>();

/** 是否支持动画（环境能力 + 用户偏好） */
export function canAnimateSwitch(): boolean {
  if (typeof window === "undefined" || typeof Element === "undefined") return false;
  if (typeof Element.prototype.animate !== "function") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

/** 全局开关当前是否启用（默认启用） */
export function isSwitchAnimationEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const value = userLocalStorage.getItem(SWITCH_ANIMATION_STORAGE_KEY);
    if (value === null) return true;
    return value === "1";
  } catch {
    // 隐私模式 / 存储被禁用：按默认（开）处理，不影响功能
    return true;
  }
}

/** 最终是否动画：组件级 prop 优先，未传则跟随全局 */
export function resolveSwitchAnimationEnabled(override?: boolean): boolean {
  const on = override === undefined ? isSwitchAnimationEnabled() : override && isSwitchAnimationEnabled();
  return on && canAnimateSwitch();
}

/** 设置全局开关（关掉时立刻取消在跑动画），并广播给同页所有实例 */
export function setSwitchAnimationEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    userLocalStorage.setItem(SWITCH_ANIMATION_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // 写不进去就只在本次广播生效
  }
  if (!enabled) cancelAllSwitchAnimations();
  window.dispatchEvent(new CustomEvent(SWITCH_ANIMATION_EVENT, { detail: { enabled } }));
}

/**
 * 监听全局开关变化（本页事件 + 其它标签页的 storage 事件）。
 *
 * @returns 取消监听函数
 */
export function watchSwitchAnimation(listener: (enabled: boolean) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ enabled?: boolean }>).detail;
    listener(detail?.enabled ?? isSwitchAnimationEnabled());
  };
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== SWITCH_ANIMATION_STORAGE_KEY) return;
    listener(isSwitchAnimationEnabled());
  };
  window.addEventListener(SWITCH_ANIMATION_EVENT, onEvent);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SWITCH_ANIMATION_EVENT, onEvent);
    window.removeEventListener("storage", onStorage);
  };
}

/** 取消所有在跑的切换动画（「停止」语义，不动最终态） */
export function cancelAllSwitchAnimations(): void {
  for (const animation of runningAnimations) {
    try {
      animation.cancel();
    } catch {
      // 已结束的动画 cancel 会抛，忽略
    }
  }
  runningAnimations.clear();
}

/** 动画参数 */
export interface SwitchAnimationOptions {
  /** 动画目标（一般为组件根元素） */
  target: Element | null | undefined;
  /** 组件级开关；undefined 跟随全局 */
  enabled?: boolean;
  /** 时长（ms），默认 260 */
  duration?: number;
  /** 起始纵向偏移（px），负数向上；默认 6 */
  distance?: number;
  /** 起始缩放（1 = 不缩放），默认 0.995 */
  scale?: number;
  /** 起始透明度，默认 0.55 */
  fromOpacity?: number;
}

/**
 * 登记一个外部创建的切换动画（如 ReTable 的 FLIP）：
 * 打上 `__koiSwitch` 标记并纳入「全局关闭时统一取消」的集合。
 */
export function trackSwitchAnimation<T extends Animation>(animation: T): T {
  (animation as T & { __koiSwitch?: boolean }).__koiSwitch = true;
  runningAnimations.add(animation);
  const release = (): void => {
    runningAnimations.delete(animation);
  };
  animation.addEventListener("finish", release);
  animation.addEventListener("cancel", release);
  return animation;
}

/**
 * 对目标元素起一段切换过渡。
 *
 * @returns 动画对象；未启用 / 目标非元素 / 环境不支持时返回 null
 */
export function animateSwitch(options: SwitchAnimationOptions): Animation | null {
  const { target, enabled, duration = 260, distance = 6, scale = 0.995, fromOpacity = 0.55 } = options;
  if (!target || target.nodeType !== 1) return null;
  if (!resolveSwitchAnimationEnabled(enabled)) return null;
  const el = target as HTMLElement;
  // 同一元素可能被外壳与内层组件各触发一次（主题化包装组件 + 真实组件同根）：
  // 先取消该元素上已有的切换过渡，避免两段动画叠在一起抖动。
  for (const running of el.getAnimations()) {
    if ((running as Animation & { __koiSwitch?: boolean }).__koiSwitch) running.cancel();
  }
  return trackSwitchAnimation(
    el.animate(
      [
        { opacity: fromOpacity, transform: `translateY(${distance}px) scale(${scale})` },
        { opacity: 1, transform: "none" },
      ],
      { duration, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" },
    ),
  );
}

/** 组件内标记「自己接管了切换动画」，全局 mixin 便不再对它的根另起动画 */
export function markSwitchAnimationHandled(instance: unknown): void {
  const target = instance as { proxy?: object; __reSwitchHandled?: boolean } | null | undefined;
  const holder = (target && "proxy" in target ? target.proxy : target) as { __reSwitchHandled?: boolean } | null | undefined;
  if (holder) holder.__reSwitchHandled = true;
}

/**
 * 读组件「显式传入」的 `switch-animation` 值。
 *
 * <p>类型化 props 里的 `switchAnimation?: boolean` 在未传时会被 Vue 的 Boolean casting
 * 归一成 `false`，与「显式传 false」不可区分；这里改读 vnode 上真实传入的原始值，
 * 只有宿主真写了才返回布尔，未写返回 `undefined`（= 跟随全局）。</p>
 */
export function readExplicitSwitchFlag(vm: object): boolean | undefined {
  const instance = vm as {
    $?: { vnode?: { props?: Record<string, unknown> | null } | null } | null;
  };
  const raw = instance.$?.vnode?.props;
  if (!raw) return undefined;
  const value = raw.switchAnimation ?? raw["switch-animation"];
  if (value === undefined || value === null) return undefined;
  return !(value === false || value === "false");
}

/**
 * 组件根元素（单根时才是元素）。
 *
 * <p>多根（fragment）组件的 `$el` 是一个锚点注释/文本节点，此时沿 `nextSibling` 取第一个
 * 同父元素——Vue 会把 fragment 的子节点连续插在同一父节点下，紧跟锚点的元素就是组件首个子元素。
 * 只走两步，且要求父节点一致，避免误伤到组件之外的兄弟节点。</p>
 */
/** 从 vnode 树里找第一个元素节点（组件 vnode 递归进 subTree，Fragment 递归 children） */
function elementFromVNode(vnode: unknown, depth = 0): HTMLElement | null {
  if (!vnode || typeof vnode !== "object" || depth > 10) return null;
  const node = vnode as {
    el?: Node | null;
    component?: { subTree?: unknown } | null;
    children?: unknown;
  };
  if (node.el && node.el.nodeType === 1) return node.el as HTMLElement;
  if (node.component) {
    const inner = elementFromVNode(node.component.subTree, depth + 1);
    if (inner) return inner;
  }
  const kids = node.children;
  if (Array.isArray(kids)) {
    for (const kid of kids) {
      const found = elementFromVNode(kid, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/** 该元素是否属于给定组件实例（开发态有 `__vueParentComponent` 链；没有时视为未知、按候选接受） */
function elementBelongsTo(el: HTMLElement, instance: unknown): boolean {
  const owner = (el as HTMLElement & { __vueParentComponent?: { parent?: unknown } | null }).__vueParentComponent;
  if (!owner) return true;
  let cursor: { parent?: unknown } | null | undefined = owner;
  for (let i = 0; i < 12 && cursor; i += 1) {
    if (cursor === instance) return true;
    cursor = cursor.parent as { parent?: unknown } | null | undefined;
  }
  return false;
}

/** 沿锚点某一方向找第一个同父、且属于本组件的元素（最多 60 个节点） */
function siblingElement(anchor: Node, direction: "next" | "prev", instance: unknown): HTMLElement | null {
  let cursor: Node | null = anchor;
  for (let step = 0; step < 60; step += 1) {
    cursor = direction === "next" ? cursor?.nextSibling ?? null : cursor?.previousSibling ?? null;
    if (!cursor) return null;
    if (cursor.nodeType !== 1 || cursor.parentNode !== anchor.parentNode) continue;
    if (elementBelongsTo(cursor as HTMLElement, instance)) return cursor as HTMLElement;
  }
  return null;
}

/**
 * 组件根元素。
 *
 * <p>优先 `$el`（单根时就是元素）；fragment 的 `$el` 是锚点注释，两种情况都要看：
 * 换分支后新元素可能插在锚点<b>之后</b>，也可能被插到锚点<b>之前</b>（Vue 复用插入位点），
 * 所以先向后找、再向前找；都拿不到时递归组件子树 vnode。</p>
 */
function rootElementOf(vm: { $el?: unknown; $?: { subTree?: unknown } }): HTMLElement | null {
  const el = vm.$el as Node | null | undefined;
  if (el && el.nodeType === 1) return el as HTMLElement;
  if (el) {
    const next = siblingElement(el, "next", vm.$);
    if (next) return next;
    const prev = siblingElement(el, "prev", vm.$);
    if (prev) return prev;
  }
  return elementFromVNode(vm.$?.subTree);
}

/**
 * 安装全局混入：凡声明了 `layout` prop 的 Re* 组件，`layout` 变化后自动对根元素起切换过渡。
 *
 * <p>不侵入各组件模板：单根组件天然拿到元素；多根 / Teleport 组件拿不到根元素时自动跳过，
 * 需要动画的这类组件可在自身模板根上显式绑定 ref 并调 {@link animateSwitch}
 * （同时调 {@link markSwitchAnimationHandled} 避免重复）。</p>
 */
export function installSwitchAnimationMixin(app: App): void {
  app.mixin({
    created(this: {
      $props?: Record<string, unknown>;
      $attrs?: Record<string, unknown>;
      $options?: { name?: string };
      $?: { type?: { name?: string; __name?: string; __file?: string }; subTree?: unknown };
      __reSwitchHandled?: boolean;
      __reSwitchStop?: () => void;
      $watch: (getter: () => unknown, cb: () => void, options: { flush: "post" }) => () => void;
    }) {
      if (this.__reSwitchHandled) return;
      const props = this.$props;
      // 主题化包装组件（defineThemeComponent 的异步外壳）不声明 layout，layout 会落在 $attrs；
      // 真正绘制的是其子组件，所以外壳与子组件都可能命中，两边都要看。
      const hasLayout = !!props && ("layout" in props);
      const hasAttrLayout = !!(this.$attrs && "layout" in this.$attrs);
      if (!hasLayout && !hasAttrLayout) return;
      // 组件名：$options.name 只覆盖 defineOptions 的那批；<script setup> 的名字在组件类型上
      // （`type.__name` 由 SFC 编译按文件名注入），漏读它会把 ReSelect/ReSwitch 这类挡在门外。
      const type = this.$?.type;
      const name = String(this.$options?.name ?? type?.name ?? type?.__name ?? "");
      // 只处理 Re 组件（Element Plus 内部组件也有 layout 之类同名字段）。
      // 文件名是 index.vue 的组件（如 ReImageGroup）推断名不带 Re 前缀，开发态用 __file 兜底。
      const file = String(type?.__file ?? "");
      if (!/^Re[A-Z]/.test(name) && !/\/components\/Re[A-Z][^/]*\//.test(file)) return;
      this.__reSwitchStop = this.$watch(
        () => this.$props?.layout ?? this.$attrs?.layout,
        () => {
          // 切换可能换掉子组件（ReSwitch 的 component :is、ReSelect 的分支组件），根元素甚至会
          // 连换两次；因此等到「同一元素连续两帧都还在且已连接」再下动画，避免动画落在
          // 马上被替换掉的节点上（那种情况下 `getAnimations()` 里立刻消失，看起来像没动画）。
          const run = (attempt: number, prev: HTMLElement | null): void => {
            const el = rootElementOf(this);
            // 布局分支可能是异步组件（首次切换要先拉 chunk），最多等 ~1s（60 帧）
            const max = 60;
            if (!el || !el.isConnected) {
              if (attempt < max) requestAnimationFrame(() => run(attempt + 1, null));
              return;
            }
            if (el !== prev) {
              if (attempt < max) requestAnimationFrame(() => run(attempt + 1, el));
              return;
            }
            const anim = animateSwitch({ target: el, enabled: readExplicitSwitchFlag(this) });
            if (!anim) return;
            // 少数组件（异步布局 chunk、v-if 换分支）会在动画开始后一两帧再换掉根元素，
            // 那样动画随旧节点一起消失；这里补一次「换根就改挂到新根」，用户才会真的看到过渡。
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const next = rootElementOf(this);
                if (next && next !== el && next.isConnected) {
                  anim.cancel();
                  animateSwitch({ target: next, enabled: readExplicitSwitchFlag(this) });
                }
              }),
            );
          };
          nextTick(() => requestAnimationFrame(() => run(0, null)));
        },
        { flush: "post" },
      );
    },
    unmounted(this: { __reSwitchStop?: () => void }) {
      this.__reSwitchStop?.();
      this.__reSwitchStop = undefined;
    },
  });
}
