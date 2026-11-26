<script setup lang="ts">
/**
 * Overview —— 组件总览首页。
 *
 * <p>展示全量组件统计与分组入口卡片；数据全部来自 demos.ts，
 * 不维护第二份组件清单。</p>
 */
import { computed } from "vue";
import { demoGroups, demoItemCount } from "../demos";
import { componentPreviewRoutes } from "../router/previews";

const groupSummaries = computed(() =>
  demoGroups.map((group) => ({
    key: group.key,
    title: group.title,
    description: group.description,
    count: group.items.length,
    names: group.items.map((item) => item.name),
  })),
);
</script>

<template>
  <div class="tpl-page">
    <header class="tpl-page-head">
      <h2>UI 组件模板</h2>
      <p>
        全量接入 @repo/ui 的 Re* 组件与 koi 主题配置，作为组件总览与新建应用的参考模板。
        侧边栏按分组浏览；每个示例卡片标注组件名与一句话说明。
      </p>
      <span class="tpl-page-count">{{ demoGroups.length }} 个分组 · {{ demoItemCount }} 个示例</span>
    </header>

    <div class="tpl-overview-grid">
      <RouterLink v-for="page in componentPreviewRoutes" :key="page.path" class="tpl-overview-card" :to="page.path">
        <div class="tpl-overview-title"><span>{{ page.meta?.title }}</span></div>
        <p class="tpl-overview-desc">真实组件交互预览，直接在浏览器查看效果。</p>
      </RouterLink>
      <RouterLink
        v-for="group in groupSummaries"
        :key="group.key"
        class="tpl-overview-card"
        :to="`/template/${group.key}`"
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
