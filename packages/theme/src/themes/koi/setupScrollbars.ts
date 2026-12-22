/**
 * 全局「自动隐藏滚动条」交互（2026-12-22 用户定版）。
 *
 * 行为：默认隐藏滚动条滑块；鼠标经过某可滚动元素且正在移动 / 滚轮 / 触摸 / 滚动时显示该元素的
 * 滑块；鼠标静止约 1.2s 后自动隐藏（即便仍悬停）。
 *
 * 实现：给 <html> 加 `ui-scroll-enhance` 启用本特性，活跃时再加 `ui-scroll-active`；
 * 真正的显隐样式在 @repo/theme 的 styles/tokens.css（门控在 ui-scroll-enhance 之下，
 * 只改滑块颜色不改宽度，组件里 scrollbar-width:none / ::-webkit-scrollbar{width:0} 的彻底隐藏不受影响）。
 *
 * 仅由 koi installKoi 调用一次。非 koi 宿主不会加 ui-scroll-enhance → 维持原生常显滚动条，无副作用。
 */

let installed = false;

/** 鼠标静止多久后隐藏滚动条（毫秒） */
const IDLE_MS = 1200;

export function setupAutoHideScrollbars(): void {
  if (installed || typeof document === "undefined" || typeof window === "undefined") return;
  installed = true;

  const html = document.documentElement;
  html.classList.add("ui-scroll-enhance");

  let timer = 0;
  const activate = (): void => {
    if (!html.classList.contains("ui-scroll-active")) {
      html.classList.add("ui-scroll-active");
    }
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      html.classList.remove("ui-scroll-active");
    }, IDLE_MS);
  };

  // 指针移动 / 滚轮 / 触摸 / 任意容器滚动（capture 抓嵌套滚动）都视为「活跃」。
  window.addEventListener("mousemove", activate, { passive: true });
  window.addEventListener("wheel", activate, { passive: true });
  window.addEventListener("touchstart", activate, { passive: true });
  window.addEventListener("scroll", activate, { passive: true, capture: true });
}

export default setupAutoHideScrollbars;
