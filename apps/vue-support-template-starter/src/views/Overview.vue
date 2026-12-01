<script setup lang="ts">
/**
 * Overview —— 组件总览首页。
 *
 * <p>展示全量组件统计、分组入口卡片与专项展厅入口；组件分组数据来自 demos.ts，
 * 展厅清单来自 router（与路由表同源），不维护第二份页面清单。</p>
 */
import { computed } from "vue";
import { demoGroups, demoItemCount } from "../demos";
import { showcaseLinks } from "../router";

const groupSummaries = computed(() =>
  demoGroups.map((group) => ({
    key: group.key,
    title: group.title,
    description: group.description,
    count: group.items.length,
    names: group.items.map((item) => item.name),
  })),
);

/** 总览页不重复列「组件总览」这一项，它已经是当前页。 */
const showcases = computed(() => showcaseLinks.filter((link) => link.path !== "/overview"));
</script>

<template>
  <div class="tpl-page">
    <header class="tpl-page-head">
      <h2>UI 组件总览</h2>
      <p>
        全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，作为组件总览与新建应用的参考模板。
        下方分组进入真实组件示例，专项展厅展示大屏、设计对比与图表等完整页面。
      </p>
      <span class="tpl-page-count">{{ demoGroups.length }} 个分组 · {{ demoItemCount }} 个示例 · {{ showcases.length }} 个展厅</span>
    </header>

    <h3 class="tpl-section-title">专项展厅</h3>
    <div class="tpl-overview-grid">
      <RouterLink v-for="link in showcases" :key="link.path" class="tpl-overview-card" :to="link.path">
        <div class="tpl-overview-title"><span>{{ link.label }}</span></div>
        <p class="tpl-overview-desc">{{ link.description }}</p>
        <p class="tpl-overview-names">{{ link.path }}</p>
      </RouterLink>
    </div>

    <h3 class="tpl-section-title">组件分组</h3>
    <div class="tpl-overview-grid">
      <RouterLink
        v-for="group in groupSummaries"
        :key="group.key"
        class="tpl-overview-card"
        :to="`/gallery/${group.key}`"
      >
        <div class="tpl-overview-title">
          <span>{{ group.title }}</span>
          <em>{{ group.count }}</em>
        </div>
        <p class="tpl-overview-desc">{{ group.description }}</p>
        <p class="tpl-overview-names">{{ group.names.join(" / ") }}</p>
      </RouterLink>
    </div>
  </div>
</template>
