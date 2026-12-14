import { computed, ref, watch } from "vue";

export interface ColumnPreset<T extends string = string> {
  label: string;
  value: T;
  columns: readonly string[];
}

/** 列预设：持久化到 localStorage，preset 可经 v-model 切换，visible(key) 判断列显隐。 */
export function useColumnPreset<T extends string>(
  key: string,
  presets: ReadonlyArray<ColumnPreset<T>>,
  options?: { narrowDefaultValue?: string; narrowMaxWidth?: number },
): { preset: ReturnType<typeof ref<string>>; options: Array<{ label: string; value: T }>; visible: (column: string) => boolean } {
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  const narrowValue = options?.narrowDefaultValue;
  const isNarrow = typeof window !== "undefined" && window.innerWidth <= (options?.narrowMaxWidth ?? 600);
  const initial =
    stored && presets.some((item) => item.value === stored)
      ? (stored as T)
      : isNarrow && narrowValue && presets.some((item) => item.value === narrowValue)
        ? (narrowValue as T)
        : presets[0].value;
  const preset = ref<string>(initial);
  watch(preset, (value) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  });

  const options = presets.map((item) => ({ label: item.label, value: item.value }));
  const columns = computed(() => presets.find((item) => item.value === preset.value)?.columns ?? presets[0].columns);
  const visible = (column: string) => columns.value.includes(column);
  return { preset, options, visible };
}
