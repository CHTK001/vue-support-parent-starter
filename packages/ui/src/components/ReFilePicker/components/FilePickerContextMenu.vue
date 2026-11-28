<script setup lang="ts">
/** ReFilePicker 的菜单项适配器；浮层外观与交互统一由 ReContextMenu 提供。 */
import { computed, type Component } from "vue";
import ReContextMenu from "../../ReContextMenu/ReContextMenu.vue";
import type { ReContextMenuItem } from "../../ReContextMenu/types";
import type { FilePickerContextMenuAction, FilePickerContextMenuItem } from "../types";

const props = withDefaults(
  defineProps<{
    visible?: boolean;
    items?: FilePickerContextMenuItem[];
    x?: number;
    y?: number;
  }>(),
  { visible: false, items: () => [], x: 0, y: 0 },
);

const emit = defineEmits<{
  (e: "update:visible", value: boolean): void;
  (e: "select", key: FilePickerContextMenuAction): void;
}>();

const menuItems = computed<ReContextMenuItem[]>(() => {
  const result: ReContextMenuItem[] = [];
  props.items.forEach((item, index) => {
    if (item.divided && index > 0) result.push({ separator: true });
    result.push({
      label: item.label,
      icon: item.icon as Component | undefined,
      command: item.key,
      disabled: item.disabled,
    });
  });
  return result;
});

function onSelect(command: string): void {
  emit("select", command as FilePickerContextMenuAction);
}
</script>

<template>
  <ReContextMenu
    :visible="visible"
    :x="x"
    :y="y"
    :items="menuItems"
    @select="onSelect"
    @update:visible="emit('update:visible', $event)"
  />
</template>
