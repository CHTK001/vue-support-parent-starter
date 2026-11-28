<template>
  <ReSegmented :model-value="modelValue" :options="options" block direction="horizontal" :aria-label="t('themeConfig.interface.tabsStyle.label')" class="tabs-style-picker" @update:model-value="(v: string | number | boolean) => $emit('update:modelValue', String(v))">
    <template #default="{ item }">
      <el-tooltip :content="item.label" :show-after="200">
        <span class="tabs-style-picker__option" :aria-label="item.label"><ReIcon :name="item.icon" size="18" /></span>
      </el-tooltip>
    </template>
  </ReSegmented>
</template>
<script setup lang="ts">
import ReSegmented from "@repo/ui/re-segmented";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
defineProps<{ modelValue: string }>();
defineEmits<{ (e: "update:modelValue", value: string): void }>();
const { t } = useI18n();
const options = computed(() => [
  { value: "card", label: t("themeConfig.interface.tabsStyle.card"), icon: "ri:rectangle-line" },
  { value: "google", label: t("themeConfig.interface.tabsStyle.google"), icon: "ri:chrome-line" },
  { value: "plain", label: t("themeConfig.interface.tabsStyle.plain"), icon: "ri:subtract-line" },
  { value: "editor", label: t("themeConfig.interface.tabsStyle.editor"), icon: "ri:code-box-line" },
]);
</script>
<style scoped>
.tabs-style-picker { width: 100%; }
.tabs-style-picker__option { display: flex; align-items: center; justify-content: center; padding: 4px 2px; }
</style>
