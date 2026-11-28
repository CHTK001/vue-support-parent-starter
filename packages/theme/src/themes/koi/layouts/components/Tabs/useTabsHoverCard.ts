import { onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from "vue";

/** 四种页签样式共用一个浮层，避免为每个页签创建弹层实例。 */
export function useTabsHoverCard(root: Ref<HTMLElement | null>, enabled: Ref<boolean>) {
  const visible = ref(false);
  const path = ref("");
  const reference = shallowRef<HTMLElement>();
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let interacting = false;

  function keepOpen(): void {
    clearTimeout(hideTimer);
    hideTimer = undefined;
  }

  function hide(): void {
    clearTimeout(showTimer);
    showTimer = undefined;
    keepOpen();
    visible.value = false;
  }

  function scheduleHide(): void {
    clearTimeout(showTimer);
    showTimer = undefined;
    keepOpen();
    // 鼠标可以跨过页签与浮层之间的空隙，进入卡片后继续阅读。
    hideTimer = setTimeout(hide, 150);
  }

  function showFromEvent(event: MouseEvent | FocusEvent): void {
    if (!enabled.value || interacting || !(event.target instanceof Element)) return;
    const tab = event.target.closest<HTMLElement>("[data-tab-path], .re-tabs__tab[data-tab-name]");
    if (!tab || !root.value?.contains(tab) || event.target.closest(".re-tabs__close, .re-tabs__popout")) {
      scheduleHide();
      return;
    }
    const nextPath = tab.dataset.tabPath ?? tab.dataset.tabName;
    if (!nextPath) return;
    keepOpen();
    if (reference.value === tab && (visible.value || showTimer !== undefined)) return;
    hide();
    reference.value = tab;
    path.value = nextPath;
    showTimer = setTimeout(() => {
      showTimer = undefined;
      if (enabled.value && tab.isConnected && root.value?.contains(tab)) visible.value = true;
    }, event.type === "focusin" ? 0 : 350);
  }

  function startInteraction(): void {
    interacting = true;
    hide();
  }

  function endInteraction(): void {
    interacting = false;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") hide();
  }

  function onBlur(): void {
    endInteraction();
    hide();
  }

  watch(enabled, hide);
  onMounted(() => {
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("pointerup", endInteraction, true);
    window.addEventListener("pointercancel", endInteraction, true);
    window.addEventListener("dragend", endInteraction, true);
    window.addEventListener("keydown", onKeydown);
    window.addEventListener("blur", onBlur);
  });
  onBeforeUnmount(() => {
    hide();
    window.removeEventListener("resize", hide);
    window.removeEventListener("scroll", hide, true);
    window.removeEventListener("pointerup", endInteraction, true);
    window.removeEventListener("pointercancel", endInteraction, true);
    window.removeEventListener("dragend", endInteraction, true);
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("blur", onBlur);
  });

  return { visible, path, reference, showFromEvent, scheduleHide, keepOpen, hide, startInteraction };
}
