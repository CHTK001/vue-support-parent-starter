<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Search, Plus, Refresh, Download, Setting, Moon, Sunny, ArrowRight, Grid, Check, Close, Folder, Bell } from '@element-plus/icons-vue'
import { directions, type Direction } from './directions'
import ComponentSamples from './Samples.vue'

const initial = new URLSearchParams(location.search)
const direction = ref<Direction>(directions.find(d => d.id === initial.get('style'))?.id ?? 'open')
const dark = ref(initial.get('theme') === 'dark')
const active = computed(() => directions.find(d => d.id === direction.value)!)
const filter = ref('')
const category = ref('全部组件')
const groups = ['全部组件', '基础与表单', '数据展示', '导航与布局', '图表与可视化', '反馈与浮层']
watch([direction, dark], () => {
  document.documentElement.classList.toggle('dark', dark.value)
  document.documentElement.setAttribute('data-vxe-ui-theme', dark.value ? 'dark' : 'light')
  document.documentElement.setAttribute('data-re-exploration', direction.value)
  const url = new URL(location.href)
  url.searchParams.set('style', direction.value)
  url.searchParams.set('theme', dark.value ? 'dark' : 'light')
  history.replaceState(null, '', url)
}, { immediate: true })
const icons = { Search, Plus, Refresh, Download, Setting, Moon, Sunny, ArrowRight, Grid, Check, Close, Folder, Bell }
onBeforeUnmount(() => document.documentElement.removeAttribute('data-re-exploration'))
</script>

<template>
  <div class="exploration" :data-direction="direction">
    <header class="explore-bar">
      <a class="explore-brand" href="#top"><span class="brand-symbol">Re<span>·</span></span><strong>组件设计对比</strong></a>
      <nav class="direction-tabs" aria-label="设计方向">
        <button v-for="d in directions" :key="d.id" type="button" :aria-pressed="direction === d.id" :class="{ 'is-current': direction === d.id }" @click="direction = d.id">{{ d.name }}</button>
      </nav>
      <button class="theme-toggle" type="button" :aria-label="dark ? '切换浅色' : '切换暗色'" @click="dark = !dark"><component :is="dark ? Sunny : Moon" /></button>
    </header>

    <div class="explore-layout" id="top">
      <aside class="library-nav" aria-label="组件分类">
        <div class="library-title"><span>RE COMPONENTS</span><small>设计预览</small></div>
        <div class="nav-search"><Search /><input v-model="filter" aria-label="搜索预览组件" placeholder="搜索组件" /><kbd>/</kbd></div>
        <nav class="category-nav" aria-label="预览分类">
          <button v-for="(g, i) in groups" :key="g" type="button" :class="{ 'is-active': category === g }" @click="category = g"><span class="nav-dot" /><span>{{ g }}</span><ArrowRight v-if="category === g" /></button>
        </nav>
        <div class="nav-foot"><span class="status-dot" /><span>使用现有 Re 组件</span></div>
      </aside>

      <main class="library-main">
        <div class="page-heading">
          <div class="page-heading__text"><p class="eyebrow">KOI / COMPONENT LIBRARY</p><h1>{{ active.name }}<span>{{ active.subtitle }}</span></h1><p class="page-description">{{ active.description }}</p></div>
          <div class="heading-note"><Check /><span>同一套组件<br /><strong>五种组织方式</strong></span></div>
        </div>

        <div class="design-caption"><span class="caption-label">设计重点</span><p>{{ active.signature }}</p><span class="preview-label">交互预览 · 示例数据</span></div>

        <ComponentSamples :direction="direction" :dark="dark" :filter="filter" :category="category" :icons="icons" />

        <footer class="design-details">
          <div><h2>视觉选择</h2><p>{{ active.choices }}</p></div><div><h2>改动范围</h2><p>{{ active.change }}</p></div>
          <p class="design-scope">本页保留五种布局对比。弹窗、抽屉、表格与输入选择的统一样式已落入共享组件，可在「组件统一样式」页查看默认效果；组件示例均维护在 vue-support-template-starter。</p>
        </footer>
      </main>
    </div>
  </div>
</template>

<style src="./exploration.css"></style>
