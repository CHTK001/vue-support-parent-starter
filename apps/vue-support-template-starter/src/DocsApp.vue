<script setup lang="ts">
/**
 * 文档站根组件。
 *
 * <p>只做两件事：给 Element Plus 提供中文 locale，并在展厅路由
 * （组件总览、分组示例、可视化大屏、设计对比等）顶部挂一条返回文档的导航。
 * 组件文档自身不显示该导航，保持原有版式。</p>
 */
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ShowcaseNav from './ShowcaseNav.vue'

const route = useRoute()
const showcase = computed(() => route.meta.showcase === true)
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <ShowcaseNav v-if="showcase" />
    <RouterView />
  </ElConfigProvider>
</template>
