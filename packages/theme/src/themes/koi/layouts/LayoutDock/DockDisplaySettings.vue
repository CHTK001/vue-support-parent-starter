<template>
  <div class="dock-display-settings">
    <div class="dock-display-row">
      <span>{{ t("themeConfig.interface.dockMode.label") }}</span>
      <ReSegmented
        v-model="mode"
        :aria-label="t('themeConfig.interface.dockMode.label')"
        size="small"
        :options="[
          { label: t('themeConfig.interface.dockMode.existing'), value: 'existing' },
          { label: t('themeConfig.interface.dockMode.minimal'), value: 'minimal' },
          { label: t('themeConfig.interface.dockMode.island'), value: 'island' },
        ]"
      />
    </div>
    <div class="dock-display-row">
      <span>{{ t("themeConfig.interface.dockHeader") }}</span>
      <el-switch v-model="headerShown" :aria-label="t('themeConfig.interface.dockHeader')" />
    </div>
    <div class="dock-display-row">
      <span>{{ t("themeConfig.switchBlocks.tabsShown.title") }}</span>
      <el-switch v-model="tabsShown" :aria-label="t('themeConfig.switchBlocks.tabsShown.title')" />
    </div>
    <button type="button" class="dock-focus-toggle" :aria-pressed="focused" @click="toggleFocus">
      <span>{{ t(focused ? "themeConfig.interface.dockFocusExit" : "themeConfig.interface.dockFocusEnter") }}</span>
      <span class="dock-focus-hint">{{ t("themeConfig.interface.dockFocusHint") }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useDockPreferences } from "./useDockPreferences";

const { t } = useI18n();
const { mode, headerShown, tabsShown, focused, toggleFocus } = useDockPreferences();
</script>

<style scoped>
.dock-display-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dock-display-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.dock-focus-toggle {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--radius-md);
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-primary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.dock-focus-toggle:hover,
.dock-focus-toggle[aria-pressed="true"] {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.dock-focus-toggle:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.dock-focus-hint {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
</style>
