<template>
  <section class="home-welcome">
    <div class="home-welcome__avatar-box" :style="{ padding: frameSpill(56) + 'px' }">
      <img class="home-welcome__avatar" :src="authStore.loginUser?.avatar || defaultAvatarUrl" alt="用户头像" />
      <div v-if="frameVisible" class="home-welcome__frame-layer" :style="frameLayer(56)"></div>
      <span v-else class="koi-avatar-default-frame" :style="defaultFrame(56)"></span>
      <OrnamentBadge :size="16" />
    </div>
    <div class="home-welcome__content">
      <h1 class="home-welcome__greeting">{{ greetingText }}</h1>
      <p class="home-welcome__subtitle">一款有「鲤」的后台框架——简约优雅，欢迎回来 <span class="home-welcome__name">{{ authStore.loginUser?.loginName || "管理员" }}</span></p>
    </div>
    <div class="home-welcome__actions"><slot /></div>
  </section>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { getDayText } from "@repo/utils";
import { defaultAvatarUrl } from "@repo/assets";
import useAuthStore from "@repo/pinia/modules/auth";
import { useWornAvatarFrame } from "../../components/useWornAvatarFrame";
import OrnamentBadge from "../../components/ornaments/OrnamentBadge.vue";
const authStore = useAuthStore();
const { visible: frameVisible, layerStyle: frameLayer, spillPx: frameSpill, defaultStyle: defaultFrame } = useWornAvatarFrame();
const greetingText = computed(() => getDayText() || "您好，愿您天天开心，事事如意！");
</script>
<style scoped>
.home-welcome { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; width: 100%; min-width: 0; box-sizing: border-box; padding: 20px; background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-lg); }
.home-welcome__avatar-box { position: relative; display: grid; place-items: center; flex: none; }
.home-welcome__avatar { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; }
.home-welcome__frame-layer { position: absolute; top: 50%; left: 50%; background: center / 100% 100% no-repeat; pointer-events: none; transform: translate(-50%, -50%); }
.home-welcome__content { flex: 1; min-width: 180px; }
.home-welcome__greeting { margin: 0; font-size: 20px; line-height: 1.4; font-weight: 650; color: var(--el-text-color-primary); }
.home-welcome__subtitle { margin: 8px 0 0; font-size: 13px; line-height: 1.6; color: var(--el-text-color-secondary); }
.home-welcome__name { color: var(--el-color-primary); font-weight: 600; }
.home-welcome__actions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 600px) { .home-welcome { padding: 16px; gap: 12px; } .home-welcome__greeting { font-size: 17px; } .home-welcome__actions { width: 100%; justify-content: flex-end; } }
</style>
