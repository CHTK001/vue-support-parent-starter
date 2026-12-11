<script setup lang="ts">
/**
 * ReSettingsDialog — 设置弹窗（兼容入口）
 *
 * <p>实际内容在 {@link ../ReDialog/settings/SettingsPanel.vue}，新代码请直接使用
 * `ReDialog layout="settings"`；本组件仅保留旧 API 供文档与存量调用过渡。</p>
 */
import ReDialog from "../ReDialog";
import SettingsPanel from "../ReDialog/settings/SettingsPanel.vue";
import type { ReSettingsSection } from "../ReDialog/settings/types";

defineOptions({ name: "ReSettingsDialog", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    modelValue?: boolean;
    title?: string;
    sections?: ReSettingsSection[];
    active?: string;
    width?: number | string;
    bodyHeight?: number;
    searchable?: boolean;
    searchPlaceholder?: string;
    emptyText?: string;
  }>(),
  {
    modelValue: false,
    title: "设置",
    sections: () => [],
    active: "",
    width: 880,
    bodyHeight: 520,
    searchable: true,
    searchPlaceholder: "搜索设置",
    emptyText: "没有匹配的设置项",
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "update:active", value: string): void;
  (e: "update:row", payload: { sectionId: string; rowId: string; value: boolean | string | number }): void;
  (e: "reset-row", payload: { sectionId: string; rowId: string }): void;
}>();
</script>

<template>
  <ReDialog
    :model-value="props.modelValue"
    v-bind="$attrs"
    class="re-settings-dialog"
    :title="props.title"
    :width="props.width"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <template v-if="$slots.footer" #footer="scope">
      <slot name="footer" v-bind="scope" />
    </template>
    <SettingsPanel
      :title="props.title"
      :sections="props.sections"
      :active="props.active"
      :body-height="props.bodyHeight"
      :searchable="props.searchable"
      :search-placeholder="props.searchPlaceholder"
      :empty-text="props.emptyText"
      @update:active="(value) => emit('update:active', value)"
      @update:row="(payload) => emit('update:row', payload)"
      @reset-row="(payload) => emit('reset-row', payload)"
    >
      <template v-if="$slots.row" #row="slotProps">
        <slot name="row" v-bind="slotProps" />
      </template>
      <template v-if="$slots['nav-extra']" #nav-extra>
        <slot name="nav-extra" />
      </template>
    </SettingsPanel>
  </ReDialog>
</template>
