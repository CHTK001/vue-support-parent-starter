<!--
  BlockVideo —— 视频区块：原生 <video> 播放（mp4 / webm 等浏览器原生可播格式）。

  URL 取 source.url；muted / autoplay / loop 取 options。
  浏览器原生不支持的流（如部分 HLS / FLV）会触发 error 事件，显示错误态；
  协议级扩展播放留待后续按需引入播放器库。
-->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();

const failed = ref(false);
const videoUrl = computed(() => (props.block.source?.url ?? "").trim());

watch(videoUrl, () => {
  failed.value = false;
});
</script>

<template>
  <div class="bs-video">
    <video
      v-if="videoUrl && !failed"
      :src="videoUrl"
      class="bs-video__player"
      :muted="block.options?.muted ?? true"
      :autoplay="block.options?.autoplay ?? false"
      :loop="block.options?.loop ?? false"
      controls
      playsinline
      @error="failed = true"
    ></video>
    <span v-else-if="failed" class="bs-status__error">视频加载失败或格式不受支持</span>
    <span v-else class="bs-status__hint">未配置视频地址</span>
  </div>
</template>

<style scoped>
.bs-video {
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(4, 10, 24, 0.6);
}

.bs-video__player {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
