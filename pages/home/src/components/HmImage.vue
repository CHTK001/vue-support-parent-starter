<script setup lang="ts">
/**
 * 带鉴权的图片展示（@pages/home 内部组件）。
 *
 * <p>内联媒体地址走 blob 加载器取字节（<img> 带不了请求头）；供应商真实
 * 地址直接渲染。加载中显示占位，失败显示可辨识的失败态，避免一张裂图
 * 破坏整条画廊的观感。</p>
 */
import { onBeforeUnmount, ref, watch } from "vue";
import { loadAuthImage } from "../utils/authImage";

const props = defineProps<{
  /** 媒体地址（内联路径或供应商真实地址） */
  src?: string | null;
  /** 无障碍描述 */
  alt?: string;
  /** true 用 contain（完整显示），默认 cover（铺满裁切） */
  contain?: boolean;
}>();

const resolved = ref("");
const failed = ref(false);
const loading = ref(false);
/** 竞态序号：src 快速切换时只采纳最后一次加载的结果 */
let seq = 0;

async function load(src?: string | null) {
  seq += 1;
  const my = seq;
  resolved.value = "";
  failed.value = false;
  if (!src) {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const url = await loadAuthImage(src);
    if (my !== seq) {
      return;
    }
    resolved.value = url;
  } catch {
    if (my !== seq) {
      return;
    }
    failed.value = true;
  } finally {
    if (my === seq) {
      loading.value = false;
    }
  }
}

watch(
  () => props.src,
  (value) => void load(value),
  { immediate: true },
);

onBeforeUnmount(() => {
  // 失效在途加载结果，避免卸载后回写
  seq += 1;
});
</script>

<template>
  <div class="hm-img" :class="{ 'is-contain': contain, 'is-error': failed }">
    <img v-if="resolved" :src="resolved" :alt="alt ?? ''" loading="lazy" />
    <span v-else-if="failed" class="hm-img__fallback">图片加载失败</span>
    <span v-else class="hm-img__loading" aria-label="图片加载中" />
  </div>
</template>
