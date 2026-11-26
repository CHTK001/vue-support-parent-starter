<template><nav :class="legacy ? 'flex flex-items-center pos-absolute top-8px right-8px z-10 h-40px gap-2px p-y-2px p-x-12px bg-#F4F4F5 dark:bg-#141414 border-1px border-solid border-#E4E7ED dark:border-#4C4D4F rounded-20px shadow-[0_4px_12px_rgb(0_0_0_/_15%)] dark:shadow-[0_4px_12px_rgba(255,255,255,0.1)] transition-all transition-300ms transition-ease login-toolbar-legacy' : 'login-toolbar'" aria-label="登录页外观设置"><ReThemeColor /><KoiLanguage /><KoiDark /><ReLoginStylePicker /></nav></template>
<script setup lang="ts">
defineProps<{ legacy?: boolean }>();
import KoiDark from "@repo/theme/koi/layouts/components/Header/components/ReDark.vue";
import KoiLanguage from "@repo/theme/koi/layouts/components/Header/components/ReLanguage.vue";
import ReThemeColor from "./ReThemeColor.vue";
import ReLoginStylePicker from "./ReLoginStylePicker.vue";
</script>
<style scoped>
.login-toolbar { position: absolute; top: 16px; right: 16px; z-index: 10; display: flex; align-items: center; gap: 2px; height: 40px; padding-inline: 6px; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-lg); background: var(--el-bg-color-overlay); box-shadow: var(--shadow-sm); }
@media (max-width: 600px) { .login-toolbar { top: 12px; right: 12px; } }
</style>
