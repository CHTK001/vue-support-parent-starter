import { computed } from "vue";
import useGlobalStore from "@repo/pinia/modules/global";

/** 悬浮导航的展示偏好，快捷配置与主题抽屉共用，避免影响其他布局。 */
export function useDockPreferences() {
  const store = useGlobalStore();
  const mode = computed({
    get: () => store.dockMode === "minimal" ? "minimal" : "existing",
    set: (value: string | number | boolean) => {
      if (value === "existing" || value === "minimal") store.setGlobalState("dockMode", value);
    },
  });
  const headerShown = computed({
    get: () => store.dockHeaderShown ?? store.isHeaderShown,
    set: (value: boolean) => store.setGlobalState("dockHeaderShown", value),
  });
  const tabsShown = computed({
    get: () => store.dockTabsShown ?? store.isTabsShown,
    set: (value: boolean) => store.setGlobalState("dockTabsShown", value),
  });
  const focused = computed(() => !headerShown.value && !tabsShown.value);
  const toggleFocus = () => {
    const shown = focused.value;
    store.$patch({ dockHeaderShown: shown, dockTabsShown: shown });
  };
  return { mode, headerShown, tabsShown, focused, toggleFocus };
}
