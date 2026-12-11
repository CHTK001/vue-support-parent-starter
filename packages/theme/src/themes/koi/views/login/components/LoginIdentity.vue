<template>
  <div class="login-identity" :class="{ 'login-identity--compact': compact }">
    <LiquidLogo class="login-identity__logo" :src="logo" :alt="config.brandName" />
    <div><strong>{{ title }}</strong><p v-if="!compact && description">{{ description }}</p></div>
  </div>
</template>
<script setup lang="ts">
import { useLoginBrand } from "../useLoginBrand";
import LiquidLogo from "./LiquidLogo.vue";
defineProps<{ compact?: boolean }>();
const { config, logo, title, description } = useLoginBrand();
</script>
<style scoped>
.login-identity { display: flex; align-items: center; gap: 12px; min-width: 0; }
.login-identity__logo { display: block; width: 42px; height: 42px; flex: none; border-radius: var(--radius-lg); }
.login-identity strong { display: block; color: inherit; font-size: 18px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.login-identity p { margin: 5px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
.login-identity--compact { gap: 9px; }
.login-identity--compact .login-identity__logo { width: 24px; height: 24px; border-radius: var(--radius-sm); }
.login-identity--compact strong { font-size: 12px; font-weight: 500; }
</style>
