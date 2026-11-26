<template>
  <section class="login-brand-panel">
    <div class="login-brand-panel__content">
      <LoginIdentity />
      <div v-if="image" class="login-brand-panel__visual"><img :src="image" :alt="config.brandName" /><span class="login-brand-panel__corner" aria-hidden="true"></span></div>
      <h2>{{ welcome }}</h2>
      <div class="login-brand-panel__features"><span v-for="tag in features" :key="tag.text"><el-icon :size="14"><component :is="featureIcons[tag.icon] || DataAnalysis" /></el-icon>{{ tag.text }}</span></div>
    </div>
    <footer>© {{ new Date().getFullYear() }} {{ title }}</footer>
  </section>
</template>
<script setup lang="ts">
import type { Component } from "vue";
import { DataAnalysis, Brush, Lock } from "@element-plus/icons-vue";
import { useLoginBrand } from "../useLoginBrand";
import LoginIdentity from "./LoginIdentity.vue";
const { config, title, welcome, image, features } = useLoginBrand();
const featureIcons: Record<string, Component> = { DataAnalysis, Brush, Lock };
</script>
<style scoped>
.login-brand-panel { position: relative; display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 100%; padding: 48px; box-sizing: border-box; overflow: hidden; background: var(--el-color-primary-light-9); color: var(--el-text-color-primary); }
.login-brand-panel__content { position: relative; display: flex; flex-direction: column; align-items: flex-start; width: 100%; }
.login-brand-panel__visual { position: relative; align-self: center; display: grid; place-items: center; margin-block: 44px 32px; width: min(100%, 280px); height: 230px; }
.login-brand-panel__visual > img { position: relative; z-index: 1; display: block; width: 100%; height: 100%; min-height: 0; min-width: 0; object-fit: contain; }
.login-brand-panel__corner { position: absolute; inset: 12px; border: 1px solid var(--el-color-primary-light-7); border-radius: var(--radius-xl); background: var(--el-bg-color); transform: rotate(-6deg); }
.login-brand-panel h2 { margin: 0; font-size: 32px; font-weight: 600; letter-spacing: -1px; line-height: 1.3; }
.login-brand-panel__features { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 22px; }
.login-brand-panel__features > span { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--el-text-color-secondary); }
.login-brand-panel__features .el-icon { color: var(--el-color-primary); }
.login-brand-panel footer { margin-top: 44px; font-size: 11px; color: var(--el-text-color-secondary); }
@media (max-width: 1100px) { .login-brand-panel { padding: 32px; } .login-brand-panel h2 { font-size: 28px; } .login-brand-panel__visual { height: 200px; } }
</style>
