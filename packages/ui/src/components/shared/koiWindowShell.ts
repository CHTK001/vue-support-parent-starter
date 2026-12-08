import { ref, type Ref } from "vue";

/**
 * koi 窗口壳共享栈占位实现（原文件在共享工作区清理中丢失）。
 * 保留 ReDialog / ReDrawer 所需的最小状态与置顶契约，不影响普通弹窗行为。
 */
export function createKoiWindowFront() {
  const z = ref<number | undefined>(undefined);
  let seed = 3000;
  const raise = () => { seed += 1; z.value = seed; };
  return { z, raise };
}

export function createKoiWindowShellStack() {
  return (
    _visible: Ref<boolean>,
    _fullscreen?: () => boolean,
    _maximize?: () => boolean,
  ) => {
    const minimized = ref(false);
    const fullscreen = ref(false);
    const maximized = ref(false);
    const minimize = () => { minimized.value = true; };
    const restoreFromDock = () => { minimized.value = false; };
    const toggleFullscreen = () => { fullscreen.value = !fullscreen.value; };
    const toggleMaximize = () => { maximized.value = !maximized.value; };
    const clearMinimized = () => { minimized.value = false; };
    const clearMaximized = () => { maximized.value = false; };
    const dockStackIndex = ref(0);
    return {
      minimized, fullscreen, maximized, minimize, restoreFromDock,
      toggleFullscreen, toggleMaximize, clearMinimized, clearMaximized, dockStackIndex,
    };
  };
}
