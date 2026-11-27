import { computed } from "vue";
import { useGlobalStore } from "@repo/pinia";

/** 搜索入口外观沿用全局布局 store 的用户级持久化。 */
export function useSearchMode() {
  const store = useGlobalStore();
  return computed({
    get: () => store.searchMode,
    set: (mode: "icon" | "input") => store.setGlobalState("searchMode", mode),
  });
}
