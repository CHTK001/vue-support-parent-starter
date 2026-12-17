<template>
  <!-- 春节皮肤装饰层：仅 themeSkin === "spring-festival" 时挂载（默认皮肤零 DOM）。
       全部装饰 pointer-events: none、aria-hidden，不拦截点击、不参与布局；
       美术资源来自皮肤自己的资源目录 src/styles/skins/spring-festival/assets/（?raw 内联，
       因此 SVG 里的 var(--season-*) 能继承当前主题令牌）；视觉规则见同目录 index.scss。 -->
  <div v-if="isSpringFestival" class="season-deco" :class="{ 'is-deco-paused': paused }" aria-hidden="true">
    <div class="season-deco__snow" />
    <div class="season-deco__cut" />
    <span class="season-deco__lantern season-deco__lantern--left" v-html="lanternFu" />
    <span class="season-deco__lantern season-deco__lantern--right" v-html="lanternChun" />
    <span class="season-deco__blossom" v-html="blossom" />
    <div class="season-deco__fu">福</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import useGlobalStore from "@repo/pinia/modules/global";
// 皮肤资源目录内的美术文件，内联注入以继承 --season-* 令牌（外链 img 拿不到宿主变量）
import lanternFu from "../../../../../styles/skins/spring-festival/assets/lantern-fu.svg?raw";
import lanternChun from "../../../../../styles/skins/spring-festival/assets/lantern-chun.svg?raw";
import blossom from "../../../../../styles/skins/spring-festival/assets/blossom.svg?raw";

/**
 * 春节皮肤装饰层入口。
 * 仅当全局 themeSkin === "spring-festival" 时渲染；默认皮肤（default）零 DOM、零开销。
 * 样式（剪纸条 / 灯笼摇摆 / 梅枝 / 福字水印 / 金屑飘落）见
 * src/styles/skins/spring-festival/index.scss，颜色全部经 --season-* 令牌。
 */
const globalStore = useGlobalStore();
const isSpringFestival = computed(() => globalStore.themeSkin === "spring-festival");

/**
 * 页面不可见时暂停装饰动画（切后台/切标签页）。
 * 只切换类名，由 CSS 改 animation-play-state —— 不逐帧跑 JS、不触发重排，
 * 让浏览器在后台直接停掉合成器动画，省 GPU/CPU。
 */
const paused = ref(false);
const syncPaused = () => {
  paused.value = typeof document !== "undefined" && document.hidden;
};
onMounted(() => {
  syncPaused();
  document.addEventListener("visibilitychange", syncPaused);
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", syncPaused);
});
</script>

<style scoped>
/* 内联进来的 svg 没有 scoped 属性，用父节点限定：撑满装饰盒、不产生行内基线间隙 */
.season-deco__lantern > :deep(svg),
.season-deco__blossom > :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
}
</style>
