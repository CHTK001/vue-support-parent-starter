<script setup lang="ts">
import { computed } from "vue";
import { ElIcon, ElTooltip } from "element-plus";
import { QuestionFilled } from "@element-plus/icons-vue";
import ReSegmented from "@repo/ui/re-segmented";
import { useI18n } from "vue-i18n";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue: boolean; title?: string; sub?: string; tip?: string; description?: string; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: boolean]; change: [value: boolean] }>();
const { t } = useI18n();
const options = computed(() => [
  { label: t("themeConfig.interface.switchOn"), value: true },
  { label: t("themeConfig.interface.switchOff"), value: false },
]);
function update(value: string | number | boolean) {
  if (typeof value !== "boolean" || value === props.modelValue) return;
  emit("update:modelValue", value);
  emit("change", value);
}
</script>

<template>
  <div class="setting-toggle">
    <div class="setting-toggle__label">
      <span>{{ title }}</span>
      <ElTooltip v-if="tip || description || sub" :content="tip || description || sub" placement="top">
        <button type="button" class="setting-toggle__help" :aria-label="tip || description || sub">
          <ElIcon :size="13" aria-hidden="true"><QuestionFilled /></ElIcon>
        </button>
      </ElTooltip>
    </div>
    <ReSegmented :model-value="modelValue" :options="options" :disabled="disabled" :aria-label="title" size="small" @update:model-value="update" />
    <p v-if="description || sub" class="setting-toggle__description">{{ description || sub }}</p>
  </div>
</template>

<style scoped>
.setting-toggle { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; padding-block: 10px; }
.setting-toggle__label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--el-text-color-primary); }
.setting-toggle__help { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; padding: 0; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--el-text-color-secondary); cursor: help; }
.setting-toggle__help:hover { color: var(--el-color-primary); }
.setting-toggle__help:focus-visible { outline: 2px solid var(--el-color-primary); }
.setting-toggle__description { grid-column: 1 / -1; margin: 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.5; }
</style>
