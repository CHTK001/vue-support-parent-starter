<script setup lang="ts">
/**
 * 当前主机的详情页：只保留 Argus 性能页（ProfilePerformance）。
 *
 * <p>旧版「主机巡检」（连接 / 进程 / 系统服务 / 网络入口）与「资产档案」已移除。</p>
 */
import type { Host } from '../views/AssetsView.vue';
import ProfilePerformance from './profile/ProfilePerformance.vue';

defineProps<{
  host: Host;
}>();
</script>

<template>
  <div class="asset-overview">
    <ProfilePerformance
      class="asset-perf"
      :host-id="host.id"
      :host-name="host.serverHostName"
    />
  </div>
</template>

<style scoped>
.asset-overview {
  width: 100%;
  min-height: 100%;
  box-sizing: border-box;
  padding: 0;
  color: var(--text-primary);
  background: transparent;
}
.asset-overview .asset-perf { width: 100%; }
</style>
