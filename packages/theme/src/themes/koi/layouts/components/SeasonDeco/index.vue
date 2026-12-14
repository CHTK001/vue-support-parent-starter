<template>
  <!-- 春节皮肤装饰层：仅 themeSkin === "spring-festival" 时挂载（默认皮肤零 DOM）。
       全部装饰 pointer-events: none、aria-hidden，不拦截点击、不参与布局；
       颜色只引用 --season-* 令牌（tokens.css），本组件不写字面色值（SVG 描边除外，
       且描边色取令牌变量）。视觉定义见通用框架层 src/styles/skins/spring-festival.scss。 -->
  <div v-if="isSpringFestival" class="season-deco" aria-hidden="true">
    <div class="season-deco__snow" />
    <div class="season-deco__cut" />
    <svg class="season-deco__lantern season-deco__lantern--left" viewBox="0 0 36 64" aria-hidden="true">
      <line x1="18" y1="0" x2="18" y2="9" stroke="var(--season-gold)" stroke-width="1.6" />
      <rect x="12" y="9" width="12" height="4" rx="1.5" fill="var(--season-gold)" />
      <ellipse cx="18" cy="26" rx="14" ry="12" fill="var(--season-accent)" />
      <ellipse cx="18" cy="26" rx="7.5" ry="12" fill="none" stroke="var(--season-gold)" stroke-width="1.2" />
      <text x="18" y="30.5" text-anchor="middle" font-size="11" font-weight="700" fill="var(--season-accent-soft)">福</text>
      <rect x="12" y="38" width="12" height="4" rx="1.5" fill="var(--season-gold)" />
      <line x1="18" y1="42" x2="18" y2="52" stroke="var(--season-gold)" stroke-width="1.6" />
      <circle cx="18" cy="56" r="3.2" fill="var(--season-gold)" />
    </svg>
    <svg class="season-deco__lantern season-deco__lantern--right" viewBox="0 0 36 64" aria-hidden="true">
      <line x1="18" y1="0" x2="18" y2="9" stroke="var(--season-gold)" stroke-width="1.6" />
      <rect x="12" y="9" width="12" height="4" rx="1.5" fill="var(--season-gold)" />
      <ellipse cx="18" cy="26" rx="14" ry="12" fill="var(--season-accent)" />
      <ellipse cx="18" cy="26" rx="7.5" ry="12" fill="none" stroke="var(--season-gold)" stroke-width="1.2" />
      <text x="18" y="30.5" text-anchor="middle" font-size="11" font-weight="700" fill="var(--season-accent-soft)">春</text>
      <rect x="12" y="38" width="12" height="4" rx="1.5" fill="var(--season-gold)" />
      <line x1="18" y1="42" x2="18" y2="52" stroke="var(--season-gold)" stroke-width="1.6" />
      <circle cx="18" cy="56" r="3.2" fill="var(--season-gold)" />
    </svg>
    <svg class="season-deco__blossom" viewBox="0 0 120 64" aria-hidden="true">
      <path d="M4 58 C34 46 62 30 92 8" stroke="var(--season-accent-strong)" stroke-width="3" fill="none" stroke-linecap="round" />
      <path d="M52 34 C60 26 68 20 76 16" stroke="var(--season-accent-strong)" stroke-width="1.8" fill="none" stroke-linecap="round" />
      <circle cx="96" cy="12" r="6.5" fill="var(--season-blossom)" />
      <circle cx="107" cy="23" r="5" fill="var(--season-blossom)" opacity="0.85" />
      <circle cx="80" cy="22" r="4.4" fill="var(--season-blossom)" />
      <circle cx="60" cy="33" r="3.8" fill="var(--season-blossom)" opacity="0.8" />
      <circle cx="38" cy="45" r="3.2" fill="var(--season-blossom)" opacity="0.7" />
    </svg>
    <div class="season-deco__fu">福</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import useGlobalStore from "@repo/pinia/modules/global";

/**
 * 春节皮肤装饰层入口。
 * 仅当全局 themeSkin === "spring-festival" 时渲染；默认皮肤（default）零 DOM、零开销。
 * 装饰本体（剪纸条 / 灯笼摇摆 / 梅枝 / 福字水印 / 金屑飘落）样式见通用框架层
 * src/styles/skins/spring-festival.scss，颜色全部经 --season-* 令牌。
 */
const globalStore = useGlobalStore();
const isSpringFestival = computed(() => globalStore.themeSkin === "spring-festival");
</script>
