<script lang="ts">
/** 中间件控制台右键项定义；菜单渲染与定位统一交给 @repo/ui。 */
export interface DsmMenuItem {
  key: string;
  label: string;
  icon: string;
  danger?: boolean;
  warning?: boolean;
  divided?: boolean;
  disabled?: boolean;
}
</script>

<script setup lang="ts">
import { computed } from "vue";
import ReContextMenu from "@repo/ui/re-context-menu";
import type { ReContextMenuItem } from "@repo/ui/re-context-menu";

const props = withDefaults(
  defineProps<{
    visible: boolean;
    x: number;
    y: number;
    items?: DsmMenuItem[];
  }>(),
  { visible: false, x: 0, y: 0, items: () => [] },
);

const emit = defineEmits<{
  (e: "select", key: string): void;
  (e: "update:visible", value: boolean): void;
}>();

const menuItems = computed<ReContextMenuItem[]>(() => {
  const result: ReContextMenuItem[] = [];
  props.items.forEach((item, index) => {
    if (item.divided && index > 0) result.push({ separator: true });
    result.push({
      label: item.label,
      icon: item.icon,
      command: item.key,
      danger: item.danger,
      warning: item.warning,
      disabled: item.disabled,
    });
  });
  return result;
});
</script>

<template>
  <ReContextMenu
    :visible="visible"
    :x="x"
    :y="y"
    :items="menuItems"
    @select="emit('select', $event)"
    @update:visible="emit('update:visible', $event)"
  />
</template>
