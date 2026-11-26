<template>
  <el-segmented :model-value="modelValue" :options="options" block :aria-label="t('themeConfig.interface.tabsStyle.label')" class="tabs-style-picker" @update:model-value="(v: string | number | boolean) => $emit('update:modelValue', String(v))">
    <template #default="{ item }">
      <el-tooltip :content="item.label" :show-after="200">
        <span class="tabs-style-picker__option" :aria-label="item.label"><ReIcon :name="item.icon" size="18" /><span>{{ item.short }}</span></span>
      </el-tooltip>
    </template>
  </el-segmented>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
defineProps<{ modelValue: string }>();
defineEmits<{ (e: "update:modelValue", value: string): void }>();
const { t } = useI18n();
const options = computed(() => [
  { value: "card", label: t("themeConfig.interface.tabsStyle.card"), short: t("themeConfig.interface.tabsStyle.card"), icon: "ri:rectangle-line" },
  { value: "google", label: t("themeConfig.interface.tabsStyle.google"), short: t("themeConfig.interface.tabsStyle.google"), icon: "ri:chrome-line" },
  { value: "plain", label: t("themeConfig.interface.tabsStyle.plain"), short: t("themeConfig.interface.tabsStyle.plain"), icon: "ri:subtract-line" },
  { value: "editor", label: t("themeConfig.interface.tabsStyle.editor"), short: "IDE", icon: "ri:code-box-line" },
]);
</script>
<style scoped>
.tabs-style-picker { width: 100%; }
.tabs-style-picker__option { display: flex; flex-direction: column; align-items: center; gap: 3px; padding-block: 4px; font-size: 11px; line-height: 16px; }
</style>
