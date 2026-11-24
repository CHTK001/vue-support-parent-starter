<!--
  BlockIframe —— 内嵌页面区块：以 iframe 内嵌任意 URL。

  URL 取 source.url（与数据区块的「来源」同字段，便于后续切换后端代理）。
  跨域页面的加载失败无法在 iframe 内探测，保持浏览器原生行为。
-->
<script setup lang="ts">
import { computed } from "vue";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();

const url = computed(() => (props.block.source?.url ?? "").trim());
</script>

<template>
  <div class="bs-iframe">
    <iframe
      v-if="url"
      :src="url"
      class="bs-iframe__frame"
      referrerpolicy="no-referrer"
      loading="lazy"
    ></iframe>
    <span v-else class="bs-status__hint">未配置内嵌页面地址</span>
  </div>
</template>

<style scoped>
.bs-iframe {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.bs-iframe__frame {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  background: transparent;
}
</style>
