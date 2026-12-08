<script setup lang="ts">
/** 图表和主题骨架屏的集中示例，仅在模板应用使用本地展示数据。 */
import { ref, watch } from 'vue'
import ReChart, { ReRouterTopology, ContextModeIcon, type ReChartProps, type ReChartContextData, type ReChartTopologyData, type ReChartMultiplesData, type ReChartIntegrationsData, type ViewPane } from '@repo/ui/re-chart'
import RouteSkeletonCritter from '../../../../packages/theme/src/themes/koi/layouts/components/Main/components/RouteSkeletonCritter.vue'

const dark = ref(document.documentElement.classList.contains('dark'))
watch(dark, value => {
  document.documentElement.classList.toggle('dark', value)
  document.documentElement.setAttribute('data-vxe-ui-theme', value ? 'dark' : 'light')
})
const context: ReChartContextData = {
  used: 94900, total: 128000, source: { name: '示例会话', group: '研发工作区', status: '示例' },
  slices: [
    { key: 'prompt', label: '系统提示词', tokens: 3600, kind: 'prompt' },
    { key: 'tools', label: '工具', tokens: 7900, kind: 'tool' },
    { key: 'skills', label: '技能', tokens: 3900, kind: 'skill' },
    { key: 'memory', label: '记忆', tokens: 43500, kind: 'memory' },
    { key: 'files', label: '文件', tokens: 20600, kind: 'file' },
    { key: 'results', label: '工具结果', tokens: 422, kind: 'result' },
    { key: 'history', label: '会话内容', tokens: 14978, kind: 'history' },
  ],
}
const topology: ReChartTopologyData = {
  nodes: [
    { id: 'client', label: 'Codex', detail: '示例入口 A', kind: 'client', status: 'active', color: 'var(--chart-context-tool)' },
    { id: 'opencode', label: 'OpenCode', detail: '示例入口 B', kind: 'client', status: 'active', color: 'var(--chart-context-memory)' },
    { id: 'router', label: '模型路由', detail: '示例策略', kind: 'router', status: 'active' },
    { id: 'provider', label: '提供商 A', kind: 'provider', status: 'active', collapsed: false, children: [
      { id: 'model-a', label: '模型 A', detail: '使用中', status: 'active' },
      { id: 'model-b', label: '模型 B', detail: '待命', status: 'idle' },
      { id: 'model-c', label: '模型 C', detail: '长文本模型名称与参数显示', status: 'limited', statusText: '受限' },
      { id: 'model-d', label: '模型 D', detail: '待命', status: 'idle' },
    ] },
    { id: 'backup', label: '提供商 B', kind: 'provider', status: 'idle', collapsed: true, children: [
      { id: 'backup-a', label: '备用 A', status: 'idle' },
      { id: 'backup-b', label: '备用 B', status: 'offline', statusText: '离线' },
    ] },
  ],
  edges: [{ from: 'client', to: 'router', active: true }, { from: 'opencode', to: 'router', active: true }, ...['model-a', 'model-b', 'model-c', 'model-d', 'backup-a', 'backup-b'].map(id => ({ from: 'router', to: id, active: id === 'model-a' }))],
}
const topologyCollapsed = ref(['backup'])
const collapseMessage = ref('')
const barOption: ReChartProps['option'] = { xAxis: { type: 'category', data: ['周一', '周二', '周三'] }, yAxis: { type: 'value' }, series: [{ name: '调用量', type: 'bar', data: [120, 200, 150] }] }
const heatOption: ReChartProps['option'] = {
  tooltip: {}, grid: { left: 60, right: 20, top: 20, bottom: 55 },
  xAxis: { type: 'category', data: ['周一', '周二', '周三', '周四', '周五'] },
  yAxis: { type: 'category', data: ['早间', '午间', '晚间'] },
  visualMap: { min: 0, max: 8, orient: 'horizontal', left: 'center', bottom: 0 },
  series: [{ type: 'heatmap', label: { show: true }, data: Array.from({ length: 15 }, (_, i) => [i % 5, Math.floor(i / 5), (i * 3) % 9]) }],
}
const atlas = { nodes: [{ id: 'core', label: '管理核心', kind: 'core', weight: 91, state: 'active' as const }, { id: 'content', label: '内容管理', kind: 'biz', weight: 42 }, { id: 'audit', label: '审计查看', kind: 'biz', weight: 26 }], groups: [{ key: 'core', label: '核心' }, { key: 'biz', label: '业务' }], edges: [{ from: 'core', to: 'content', label: '派生' }, { from: 'core', to: 'audit', dashed: true }] }
const orbit = { center: { label: '内容管理员', detail: '覆盖率' }, rings: [{ key: 'menu', label: '菜单', percent: 46, value: '42 / 91' }, { key: 'data', label: '数据范围', percent: 75, value: '75%' }] }
/** 集成环示例：中心枢纽 + 内圈 4 / 外圈 6，条目文案为本地演示数据 */
const integrations: ReChartIntegrationsData = {
  center: { label: '一键连接 40+ 工具', detail: '统一入口', caption: '已接入 12 个' },
  rings: [
    { key: 'core', items: [
      { id: 'chat', label: '会话', icon: 'carbon:chat', caption: '实时对话' },
      { id: 'knowledge', label: '知识库', icon: 'carbon:book', caption: '检索召回' },
      { id: 'workflow', label: '工作流', icon: 'carbon:flow', caption: '编排调度' },
      { id: 'monitor', label: '监控', icon: 'carbon:chart-line', caption: '指标告警' },
    ] },
    { key: 'outer', items: [
      { id: 'mail', label: '邮件', icon: 'carbon:email', caption: '通知推送' },
      { id: 'storage', label: '存储', icon: 'carbon:data-base', caption: '文件归档' },
      { id: 'identity', label: '身份', icon: 'carbon:user-multiple', caption: '单点登录' },
      { id: 'billing', label: '计费', icon: 'carbon:receipt', caption: '用量结算' },
      { id: 'device', label: '设备', icon: 'carbon:chip', caption: '接入管理' },
      { id: 'report', label: '报表', icon: 'carbon:report', caption: '导出分发' },
    ] },
  ],
  note: '内圈为常用集成，外圈为扩展集成；悬停或点击节点可暂停旋转。',
}
const matrix = { rows: [{ key: 'admin', label: '管理' }, { key: 'editor', label: '编辑' }, { key: 'reader', label: '查看' }], columns: [{ key: 'content', label: '内容' }, { key: 'monitor', label: '监控' }, { key: 'audit', label: '审计' }], values: [[4, 4, 3], [4, 2, 0], [1, 1, null]], levels: 4 }
const race = { items: [{ id: 'a', label: '模型 A' }, { id: 'b', label: '模型 B' }, { id: 'c', label: '模型 C' }], frames: [{ label: '第一期', values: { a: 120, b: 80, c: 60 } }, { label: '第二期', values: { a: 130, b: 180, c: 90 } }], title: '调用量', unit: ' 次' }
/** 模板页本地示例：小型多指标（对比期与事件标都用固定数据，不请求接口） */
const wave = (base: number, amp: number, trend: number, extra: (i: number) => number = () => 0) => Array.from({ length: 30 }, (_, i) => Math.round(base + trend * i + Math.sin(i / 2.2) * amp + extra(i)))
const multiples: ReChartMultiplesData = {
  title: '最近 30 天',
  subtitle: '演示数据 · 悬停查看同一时刻读数',
  labels: Array.from({ length: 30 }, (_, i) => `${i + 1}日`),
  series: [
    { key: 'visitors', label: '访问量', values: wave(2100, 380, 18, i => (i >= 21 && i <= 25 ? 900 : 0)), previous: wave(1850, 300, 10), kind: 'area', format: 'integer' },
    { key: 'conversion', label: '转化率', values: wave(2.6, 0.5, 0, i => (i >= 21 && i <= 25 ? 0.7 : 0)).map(v => v / 100), previous: wave(2.4, 0.4, 0).map(v => v / 100), format: 'percent', precision: 1 },
    { key: 'stay', label: '平均停留', values: wave(160, 26, 0.6), previous: wave(150, 24, 0.2), kind: 'bar', format: 'duration' },
    { key: 'response', label: '响应时间', values: wave(210, 38, 0, i => (i === 9 ? 230 : i === 10 ? 110 : 0)), previous: wave(240, 36, 0), format: 'ms', goodWhen: 'down', zeroBased: true },
  ],
  events: [{ index: 9, label: '发布' }, { index: 21, label: '活动' }],
  compare: true,
}
const sankey = { nodes: [{ name: '入口' }, { name: '主通道' }, { name: '备用通道' }], links: [{ source: '入口', target: '主通道', value: 12 }, { source: '入口', target: '备用通道', value: 5 }] }
const flow = { id: 'root', name: '预算中心', label: '100000', currency: '元', rate: 0.7, children: [{ id: 'a', name: '研发', label: '60000', rate: 0.6 }, { id: 'b', name: '运营', label: '40000', rate: 0.4 }] }
const views: ViewPane[] = [{ key: 'bars', type: 'bar', label: '柱状', options: { option: barOption } }, { key: 'matrix', type: 'matrix', label: '矩阵', data: matrix }]
const lastClick = ref('')
const courierMotion = ref(true)
</script>

<template>
  <main class="chart-showcase">
    <header class="chart-showcase__header"><div><h1>图表与骨架屏</h1><p>所有图表使用同一个 ReChart 组件；本页是本地数据示例，无业务接口请求。</p></div><button type="button" @click="dark = !dark">{{ dark ? '切换浅色' : '切换暗色' }}</button></header>
    <div class="chart-showcase__grid">
      <section id="heatmap"><h2>Heatmap 默认分类色</h2><ReChart type="heatmap" :context-window="context" height="330px" /></section>
      <section id="context"><h2>上下文窗口 · 面积 / 点阵 / 水位</h2><ReChart type="context" :context-window="context" height="330px" /></section>
      <section id="topology" class="chart-showcase__wide"><h2>通用分组拓扑 · 多入口与纵向独立节点</h2><ReRouterTopology v-model:collapsed-ids="topologyCollapsed" :data="topology" :layout="{ columns: [{ key: 'client', label: '入口' }, { key: 'router', label: '分发' }, { key: 'provider', label: '服务分组' }] }" :motion="{ enabled: courierMotion, duration: 7 }" height="620px" @collapse-change="collapseMessage = `${$event.node.label} 已${$event.collapsed ? '收起' : '展开'}`">
        <template #header="{ expandAll, collapseAll }"><div class="chart-showcase__tools"><button type="button" @click="expandAll">全部展开</button><button type="button" @click="collapseAll">全部收起</button><button type="button" @click="courierMotion = !courierMotion">{{ courierMotion ? '暂停搬运' : '开始搬运' }}</button><output aria-live="polite">{{ collapseMessage }}</output></div></template>
        <template #footer><p>节点纵向独立排列，连线从侧边接入；折叠时汇入分组标题，展开后恢复对应节点。松鼠保持来源色去程、目标色返回。</p></template>
      </ReRouterTopology></section>
      <section v-for="animal in ['bird', 'panda'] as const" :id="animal" :key="animal"><h2>{{ animal === 'bird' ? '小鸟' : '熊猫' }}骨架屏</h2>
        <div class="skeleton-host"><div class="route-skeleton"><RouteSkeletonCritter :animal="animal" />
          <div class="rs-card"><span class="rs-bone rs-line" /><span class="rs-bone rs-line is-short" /></div>
          <div class="rs-card rs-table"><span class="rs-bone rs-row is-head" /><span v-for="n in 4" :key="n" class="rs-bone rs-row" /><div class="rs-footer"><span class="rs-bone rs-pager" /></div></div>
        </div></div>
      </section>
      <section id="numeric"><h2>数值热力图</h2><ReChart type="heatmap" :option="heatOption" :theme="dark ? 'dark' : 'light'" height="280px" not-merge @click="lastClick = $event.name" /><output aria-live="polite">{{ lastClick }}</output></section>
      <section id="basic"><h2>ECharts 柱状图</h2><ReChart type="bar" :option="barOption" :theme="dark ? 'dark' : 'light'" height="280px" /></section>
      <section id="atlas"><h2>关系星图</h2><ReChart type="atlas" :atlas="atlas" zoomable height="340px" /></section>
      <section id="orbit"><h2>覆盖率轨道</h2><ReChart type="orbit" :orbit="orbit" height="340px" /></section>
      <section id="integrations"><h2>集成环 · 双向旋转 / 节点高亮</h2><ReChart type="integrations" :integrations="integrations" height="340px" @select="lastClick = `集成：${$event.id}`" /><output aria-live="polite">{{ lastClick }}</output></section>
      <section id="matrix"><h2>强度矩阵</h2><ReChart type="matrix" :matrix="matrix" height="280px" /></section>
      <section id="race"><h2>动态竞速</h2><ReChart type="race" :race="race" :race-autoplay="false" :theme="dark ? 'dark' : 'light'" height="300px" /></section>
      <section id="multiples" class="chart-showcase__wide"><h2>小型多指标 · 共享十字准线 / 对比期 / 事件标</h2><ReChart type="multiples" :multiples="multiples" height="420px" /></section>
      <section id="d3"><h2>D3 桑基图</h2><ReChart type="sankey" engine="d3" :sankey="sankey" height="280px" /></section>
      <section id="flow"><h2>G6 树形流线</h2><ReChart type="flow" :data="flow" height="360px" /></section>
      <section id="icons"><h2>上下文模式图标</h2><ContextModeIcon v-for="mode in ['area', 'dots', 'gauge'] as const" :key="mode" :mode="mode" :size="36" /></section>
      <section id="views"><h2>多视图</h2><ReChart :views="views" :theme="dark ? 'dark' : 'light'" height="280px" /></section>
    </div>
  </main>
</template>

<style scoped>
.chart-showcase { max-width: 1360px; margin: auto; padding: 24px; color: var(--text-primary); }
.chart-showcase__header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 28px; }
.chart-showcase h1 { font-size: 24px; margin: 0 0 8px; }
.chart-showcase h2 { font-size: 15px; margin: 0 0 16px; }
.chart-showcase p { color: var(--text-secondary); font-size: 13px; margin: 0; }
.chart-showcase button { background: var(--bg-fill); color: var(--text-primary); border: 0; border-radius: var(--radius-md); padding: 10px 14px; cursor: pointer; }
.chart-showcase button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.chart-showcase__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px; }
.chart-showcase__grid > section { min-width: 0; }
.chart-showcase__wide { grid-column: 1 / -1; }
.chart-showcase__tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.chart-showcase__tools output { color: var(--text-secondary); font-size: 12px; }
.skeleton-host { position: relative; height: 380px; }
.route-skeleton { position: absolute; inset: 0; overflow: clip; contain: layout; display: flex; flex-direction: column; gap: 12px; background: var(--bg-page); pointer-events: none; }
.rs-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; background: var(--bg-container); border-radius: var(--radius-lg); }
.rs-table { flex: 1; min-height: 0; }
.rs-bone { display: block; flex-shrink: 0; border-radius: var(--radius-sm); background: var(--bg-fill); animation: tpl-bone-pulse 1.4s ease-in-out infinite; }
.rs-line { height: 14px; }.rs-line.is-short { width: 46%; }
.rs-row { height: 34px; }.rs-row.is-head { height: 26px; }
.rs-footer { display: flex; justify-content: flex-end; margin-top: auto; padding-top: 10px; }
.rs-pager { width: 180px; height: 30px; }
@keyframes tpl-bone-pulse { 50% { opacity: .45; } }
@media (max-width: 700px) { .chart-showcase { padding: 16px; }.chart-showcase__grid { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .rs-bone { animation: none; } }
</style>
