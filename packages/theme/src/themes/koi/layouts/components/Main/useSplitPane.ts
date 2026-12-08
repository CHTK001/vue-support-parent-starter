import { computed, inject, provide, ref, type ComputedRef, type Ref } from "vue";

export interface SplitState { primary: string; secondary: string }

export interface SplitPaneApi {
  splitActive: ComputedRef<boolean>;
  ratio: Ref<number>;
  split: Ref<SplitState | null>;
  selectedPaths: Ref<string[]>;
  canSplit: ComputedRef<boolean>;
  setRatio: (value: number) => void;
  persistRatio: () => void;
  exitSplit: () => void;
  toggleSelection: (path: string) => void;
  isSelected: (path: string) => boolean;
  clearSelection: () => void;
  enterSplitFromSelection: () => void;
}

const KEY = Symbol("splitPane");

function createApi(): SplitPaneApi {
  const selectedPaths = ref<string[]>([]);
  const split = ref<SplitState | null>(null);
  const ratio = ref(50);
  const splitActive = computed(() => !!split.value);
  const canSplit = computed(() => true);
  const setRatio = (value: number) => { ratio.value = Math.min(80, Math.max(20, value)); };
  const persistRatio = () => {
    try { localStorage.setItem("koi:main-split-ratio", String(ratio.value)); } catch { /* ignore */ }
  };
  try {
    const stored = Number(localStorage.getItem("koi:main-split-ratio"));
    if (Number.isFinite(stored) && stored >= 20 && stored <= 80) ratio.value = stored;
  } catch { /* ignore */ }
  const exitSplit = () => { split.value = null; selectedPaths.value = []; };
  const toggleSelection = (path: string) => {
    const list = selectedPaths.value;
    if (list.includes(path)) {
      selectedPaths.value = list.filter((item) => item !== path);
    } else if (list.length >= 2) {
      selectedPaths.value = [list[1], path];
    } else {
      selectedPaths.value = [...list, path];
    }
    const next = selectedPaths.value;
    split.value = next.length === 2 ? { primary: next[0], secondary: next[1] } : null;
  };
  const isSelected = (path: string) => selectedPaths.value.includes(path);
  const clearSelection = () => { selectedPaths.value = []; split.value = null; };
  const enterSplitFromSelection = () => {
    const next = selectedPaths.value;
    if (next.length >= 2) split.value = { primary: next[0], secondary: next[1] };
  };
  return { splitActive, ratio, split, selectedPaths, canSplit, setRatio, persistRatio, exitSplit, toggleSelection, isSelected, clearSelection, enterSplitFromSelection };
}

export function provideSplitPane(): SplitPaneApi {
  const api = createApi();
  provide(KEY, api);
  return api;
}

export function useSplitPane(): SplitPaneApi {
  return inject<SplitPaneApi>(KEY, createApi());
}
