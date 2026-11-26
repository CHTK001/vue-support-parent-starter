<script setup lang="ts">
import { reactive, ref } from 'vue'
import { poses } from '../../../../packages/ui/src/components/ReChart/topology/squirrel/artwork'
import ReRouterTopology from '../../../../packages/ui/src/components/ReChart/topology'
import type { ReChartTopologyData } from '@repo/ui/re-chart'
const sprites = import.meta.glob('../../../../packages/ui/src/components/ReChart/topology/squirrel/svg/*.svg', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const asset = (name: string) => Object.entries(sprites).find(([key]) => key.endsWith(`/${name}.svg`))?.[1]
const dark = ref(document.documentElement.classList.contains('dark'))
function toggleTheme() { dark.value = !dark.value; document.documentElement.classList.toggle('dark', dark.value); document.documentElement.setAttribute('data-vxe-ui-theme', dark.value ? 'dark' : 'light') }
const motion = ref(true)
const motionDefaults = { duration: 7, courierScale: 1, packetScale: 1.8, runDuration: 0.6 }
const motionOptions = reactive({ ...motionDefaults })
const data: ReChartTopologyData = {
  nodes: [{ id: 'web', label: 'Web 入口', kind: 'client', status: 'active' }, { id: 'app', label: 'App 入口', kind: 'client', status: 'active' }, { id: 'router', label: 'Router 分组', kind: 'router', status: 'active' }, { id: 'provider', label: '模型提供商', kind: 'provider', status: 'active' }],
  edges: [{ from: 'web', to: 'router', active: true }, { from: 'app', to: 'router', active: true }, { from: 'router', to: 'provider', active: true }],
}
</script>

<template>
  <main class="squirrel-page">
    <header><div><span class="squirrel-eyebrow">SVG 动作源稿</span><h1>棕松鼠 · 奔跑与搬运</h1><p>参考图重绘 · 透明背景 · 8 帧奔跑 + 4 个停靠姿态</p></div><button @click="toggleTheme">{{ dark ? '切换亮色' : '切换暗色' }}</button></header>
    <section class="squirrel-hero"><div><h2>八帧循环动画</h2><p>落地、承重、蹬伸、腾空、前伸、落爪、收腿、回摆。</p><a :href="asset('run-animated')" download="squirrel-run.svg">下载动画 SVG ↗</a></div><img :src="asset('run-animated')" alt="棕松鼠八帧奔跑动画" width="520" height="384" /></section>
    <section class="squirrel-topology">
      <div class="squirrel-section-heading"><h2>在 Router 拓扑中查看</h2><button @click="motion = !motion">{{ motion ? '暂停搬运' : '开始搬运' }}</button></div>
      <div class="squirrel-options">
        <label>叼取物大小 <output>{{ motionOptions.packetScale.toFixed(1) }} 倍</output><input v-model.number="motionOptions.packetScale" aria-label="叼取物大小" type="range" min="0.5" max="3" step="0.1" /></label>
        <label>松鼠大小 <output>{{ motionOptions.courierScale.toFixed(1) }} 倍</output><input v-model.number="motionOptions.courierScale" aria-label="松鼠大小" type="range" min="0.5" max="2" step="0.1" /></label>
        <label>往返周期 <output>{{ motionOptions.duration }} 秒</output><input v-model.number="motionOptions.duration" aria-label="往返周期" type="range" min="4" max="30" step="1" /></label>
        <label>奔跑循环 <output>{{ motionOptions.runDuration.toFixed(1) }} 秒</output><input v-model.number="motionOptions.runDuration" aria-label="奔跑循环" type="range" min="0.3" max="2" step="0.1" /></label>
        <button type="button" @click="Object.assign(motionOptions, motionDefaults)">恢复默认</button>
      </div>
      <ReRouterTopology :data="data" :motion="{ enabled: motion, ...motionOptions }" height="380px" />
      <p>叼取物默认放大至原来的 1.8 倍，缩放以嘴部为锚点。去程叼来源色，停靠吐出并换取目标色，转身返回。奔跑循环只调整四肢动作频率。</p>
    </section>
    <section><h2>逐帧动作 SVG</h2><div class="squirrel-poses"><a v-for="pose in poses" :key="pose.name" :href="asset(pose.name)" :download="`squirrel-${pose.name}.svg`"><img :src="asset(pose.name)" :alt="pose.label" width="260" height="192" loading="lazy" /><span>{{ pose.label }}<code>{{ pose.name }}.svg</code></span></a></div></section>
  </main>
</template>

<style scoped>
.squirrel-page { max-width:1280px; margin:auto; padding:24px; color:var(--text-primary); }.squirrel-page header,.squirrel-section-heading { display:flex; justify-content:space-between; align-items:center; gap:16px; }.squirrel-eyebrow { color:var(--brand-500); font-size:12px; }.squirrel-page h1 { font-size:28px; margin:8px 0; }.squirrel-page h2 { font-size:17px; margin:0 0 16px; }.squirrel-page p { font-size:13px; line-height:1.8; color:var(--text-secondary); }.squirrel-page button { background:var(--bg-fill); color:var(--text-primary); border:0; border-radius:var(--radius-md); padding:10px 14px; cursor:pointer; }.squirrel-page a { color:var(--brand-500); text-decoration:none; font-size:13px; }.squirrel-hero { display:grid; grid-template-columns:1fr 1.5fr; align-items:center; gap:40px; margin:28px 0; background:var(--bg-container); border-radius:var(--radius-lg); }.squirrel-hero img { display:block; width:100%; height:auto; }.squirrel-hero>div { padding-left:28px; }.squirrel-topology { margin:36px 0; }.squirrel-poses { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:24px; }.squirrel-poses a { display:block; background:var(--bg-container); border-radius:var(--radius-lg); overflow:hidden; }.squirrel-poses img { width:100%; height:auto; display:block; }.squirrel-poses span { display:flex; justify-content:space-between; gap:12px; padding:14px; color:var(--text-primary); }.squirrel-poses code { font-size:11px; color:var(--text-tertiary); }.squirrel-page :is(a,button):focus-visible { outline:2px solid var(--brand-500); outline-offset:3px; }
.squirrel-options { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto; gap: 20px; align-items: center; margin-bottom: 16px; }
.squirrel-options label { display: grid; grid-template-columns: 1fr auto; gap: 8px; color: var(--text-secondary); font-size: 12px; }
.squirrel-options output { color: var(--text-primary); font-variant-numeric: tabular-nums; }
.squirrel-options input { grid-column: 1 / -1; width: 100%; margin: 0; accent-color: var(--brand-500); }
.squirrel-options input:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 3px; border-radius: var(--radius-sm); }
@media(max-width:800px) { .squirrel-options { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }.squirrel-options > button { justify-self: start; }.squirrel-poses { grid-template-columns:repeat(2,minmax(0,1fr)); }.squirrel-hero { grid-template-columns:1fr; gap:0; }.squirrel-hero>div { padding:20px 20px 0; } }@media(max-width:480px) { .squirrel-page { padding:16px; }.squirrel-page h1 { font-size:23px; }.squirrel-poses span { flex-direction:column; gap:6px; }.squirrel-page header { align-items:flex-start; } }
</style>
