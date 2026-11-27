<template>
  <div class="menu-effect-picker" role="group" :aria-label="t('themeConfig.menuEffect.label')">
    <button v-for="effect in effects" :key="effect" type="button" class="menu-effect" :class="{ 'is-selected': modelValue === effect }" :aria-pressed="modelValue === effect" @click="$emit('update:modelValue', effect)">
      <span class="menu-effect__sample" :class="`menu-effect__sample--${effect}`" aria-hidden="true"><ReIcon name="ri:dashboard-line" size="16" /><span>{{ t('themeConfig.menuEffect.sample') }}</span></span>
      <span>{{ t(`themeConfig.menuEffect.${effect}`) }}</span>
    </button>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from "vue-i18n";
defineProps<{ modelValue: string }>();
defineEmits<{ (e: "update:modelValue", value: string): void }>();
const { t } = useI18n();
const effects = ["bracket", "soft", "outline", "solid", "rail", "spotlight"];
</script>
<style scoped>
.menu-effect-picker { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.menu-effect { display: flex; flex-direction: column; gap: 8px; padding: 8px; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-lg); background: var(--el-bg-color); color: var(--el-text-color-secondary); font: inherit; font-size: 12px; cursor: pointer; }
.menu-effect.is-selected { border-color: var(--el-color-primary); color: var(--el-color-primary); }
.menu-effect:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.menu-effect__sample { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px; box-sizing: border-box; border-radius: var(--radius-md); color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.menu-effect__sample--bracket::after { content: ''; position: absolute; inset: 0 auto 0 0; width: 10px; border: 1px solid var(--el-color-primary); border-left-width: 3px; border-right: 0; border-radius: var(--radius-sm) 0 0 var(--radius-sm); }
.menu-effect__sample--outline { background: transparent; box-shadow: inset 0 0 0 1px var(--el-color-primary); }
.menu-effect__sample--solid { background: var(--el-color-primary); color: var(--el-color-white); }
.menu-effect__sample--rail { background: var(--el-menu-active-bg-color); box-shadow: inset 3px 0 var(--el-color-primary); }
.menu-effect__sample--spotlight { background: radial-gradient(ellipse at right, var(--el-color-primary-light-7), transparent); box-shadow: inset -3px 0 var(--el-color-primary); }
</style>
