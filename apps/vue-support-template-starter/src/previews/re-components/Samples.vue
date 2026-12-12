<script setup lang="ts">
import { computed, onBeforeUnmount, ref, type Component } from 'vue'
import type { Direction } from './directions'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReInputNumber from '@repo/ui/re-input-number'
import ReSelect from '@repo/ui/re-select'
import ReDatePicker from '@repo/ui/re-date-picker'
import ReSwitch from '@repo/ui/re-switch'
import ReTag from '@repo/ui/re-tag'
import ReBadge from '@repo/ui/re-badge'
import ReCard from '@repo/ui/re-card'
import ReStatCard from '@repo/ui/re-stat-card'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import ReTab from '@repo/ui/re-tab'
import ReTree from '@repo/ui/re-tree'
import ReTimeline from '@repo/ui/re-timeline'
import RePagination from '@repo/ui/re-pagination'
import ReCharts from '@repo/ui/re-charts'
import ReProgress from '@repo/ui/re-progress'
import ReSkeleton from '@repo/ui/re-skeleton'
import ReErrorState from '@repo/ui/re-error-state'
import ReDialog from '@repo/ui/components/ReDialog/ReDialog.vue'
import KoiDialog from '@repo/ui/components/ReDialog/theme/koi/ReDialog.vue'
import ReDrawer from '@repo/ui/components/ReDrawer/theme/koi/ReDrawer.vue'
import ReForm from '@repo/ui/re-form'
import ReText from '@repo/ui/re-text'
import ReBreadcrumb from '@repo/ui/re-breadcrumb'

const props = defineProps<{ direction: Direction; dark: boolean; filter: string; category: string; icons: Record<string, Component> }>()
const icons = computed(() => props.icons)
const components = ['ReButton', 'ReInput', 'ReInputNumber', 'ReSelect', 'ReDatePicker', 'ReSwitch', 'ReTag', 'ReBadge', 'ReCard', 'ReStatCard', 'ReTable', 'ReTab', 'ReTree', 'ReTimeline', 'RePagination', 'ReCharts', 'ReProgress', 'ReSkeleton', 'ReErrorState', 'ReDialog', 'ReDrawer', 'ReForm', 'ReText', 'ReBreadcrumb']
defineExpose({ components })
const common = { buttons: 'ReButton ReTag ReBadge ReText', form: 'ReInput ReInputNumber ReSelect ReDatePicker ReSwitch ReForm', data: 'ReTable RePagination', nav: 'ReTab ReTree ReBreadcrumb', visual: 'ReCharts ReProgress ReStatCard', feedback: 'ReCard ReSkeleton ReErrorState(空态) ReTimeline', overlays: 'ReDialog ReDrawer' }
const categories = { buttons: '基础与表单', form: '基础与表单', data: '数据展示', nav: '导航与布局', visual: '图表与可视化', feedback: '反馈与浮层', overlays: '反馈与浮层' }
function visible(key: keyof typeof common) {
  return (props.category === '全部组件' || props.category === categories[key]) && (!props.filter || common[key].toLowerCase().includes(props.filter.toLowerCase()))
}
const name = ref('工作区同步')
const project = ref<string | number | (string | number)[] | null>('production')
const amount = ref<number | null>(3)
const enabled = ref<boolean | string | number>(true)
const date = ref<string | number | Date | (string | number | Date)[] | null>('2026-11-26')
const tab = ref('overview')
const page = ref(1)
const dialog = ref(false)
const drawer = ref(false)
const koiDialog = ref(false)
const dialogLayout = ref<'el' | 'modern'>('modern')
const saving = ref(false)
const tableLoading = ref(false)
const workspace = ref('设计预览')
const selectedCount = ref(0)
let saveTimer: ReturnType<typeof setTimeout> | undefined
let reloadTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => { clearTimeout(saveTimer); clearTimeout(reloadTimer) })
function saveSettings() {
  saving.value = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { saving.value = false; dialog.value = false; koiDialog.value = false; drawer.value = false; notify('设置已在预览中确认') }, 1000)
}
function reloadPreview() {
  tableLoading.value = true
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => { tableLoading.value = false; notify('示例工作区已刷新') }, 1100)
}
const confirmText = ref('')
const notice = ref('')
function notify(text: string) { notice.value = text }
const rows = ref([
  { id: 1, name: '主工作区', detail: 'production', status: '运行中', updated: '2 分钟前', members: 12 },
  { id: 2, name: '设计预览', detail: 'design-preview', status: '已就绪', updated: '12 分钟前', members: 5 },
  { id: 3, name: '研发测试', detail: 'development', status: '待启动', updated: '35 分钟前', members: 8 },
])
const columns = [{ prop: 'name', label: '工作区', width: 200, fixed: 'left' as const, slot: 'name' }, { prop: 'status', label: '状态', width: 130, slot: 'status' }, { prop: 'members', label: '成员', width: 100, sortable: true }, { prop: 'updated', label: '最近更新', minWidth: 160 }, { prop: 'actions', label: '操作', width: 70, fixed: 'right' as const, slot: 'actions' }]
const tree = [{ id: 'workspace', label: '团队工作区', children: [{ id: 'design', label: '产品设计' }, { id: 'dev', label: '开发协作' }] }, { id: 'personal', label: '个人空间' }]
const timeline = [{ id: 'done', title: '配置已更新', description: '新的配置已在工作区生效', time: '10:32' }, { id: 'created', title: '工作区已创建', description: '开始整理团队的项目与资料', time: '09:15' }]
const model = ref<Record<string, unknown>>({})
const context = { used: 7200, total: 12000, slices: [{ key: 'prompt', label: '提示词', tokens: 1600, kind: 'prompt' as const }, { key: 'file', label: '文件', tokens: 3600, kind: 'file' as const }, { key: 'tool', label: '工具', tokens: 2000, kind: 'tool' as const }] }
const noResults = computed(() => !Object.keys(common).some(k => visible(k as keyof typeof common)))
</script>

<template>
  <div class="sample-grid" :class="`sample-grid--${direction}`">
    <section v-if="visible('buttons')" class="sample sample--buttons" id="buttons">
      <header class="sample-head"><div><span class="sample-kicker">ACTION</span><h2>操作与状态</h2><p>主要操作突出，其他操作保持安静。</p></div><code>ReButton · ReTag · ReBadge</code></header>
      <div class="sample-body">
        <div class="control-row"><ReButton layout="modern" type="primary" :icon="icons.Plus" @click="notify('已添加一条示例任务')">新建任务</ReButton><ReButton layout="modern" @click="reloadPreview" :loading="tableLoading" :icon="icons.Refresh">刷新</ReButton><ReButton layout="modern" text @click="notify('已准备示例导出文件')" :icon="icons.Download">导出</ReButton><ReButton layout="modern" loading aria-label="正在同步">正在同步</ReButton><ReButton layout="modern" disabled>暂不可用</ReButton><ReButton layout="square" :icon="icons.Setting" tip="打开设置" aria-label="打开设置" @click="dialog = true" /></div>
        <div class="control-row state-row"><ReTag type="success" dot>运行中</ReTag><ReTag type="info">待启动</ReTag><ReTag type="warning" dot>需要确认</ReTag><ReBadge :value="3" type="primary"><ReButton layout="square" :icon="icons.Bell" tip="通知" aria-label="通知" @click="notify('你有 3 条示例通知')" /></ReBadge><ReText type="primary">查看详情</ReText></div>
        <p class="interaction-notice" aria-live="polite">{{ notice || '点击按钮可查看反馈，操作仅使用本地示例数据。' }}</p>
      </div>
    </section>

    <section v-if="visible('form')" class="sample sample--form" id="form">
      <header class="sample-head"><div><span class="sample-kicker">INPUT</span><h2>清晰的输入体验</h2><p>标签、帮助与状态保持在同一条阅读路径。</p></div><code>ReForm · ReInput · ReSelect</code></header>
      <div class="sample-body">
        <ReForm v-model="model" label-position="top" class="preview-form">
          <div class="field-grid"><div class="field field--wide"><label for="task-name">任务名称<span>必填</span></label><ReInput id="task-name" layout="modern" v-model="name" placeholder="输入任务名称" clearable /><small>一个简短、容易识别的名称。</small></div>
          <div class="field"><label>所属环境</label><ReSelect v-model="project" layout="default" :options="[{ label: '生产环境', value: 'production' }, { label: '测试环境', value: 'test' }, { label: '开发环境', value: 'dev' }]" aria-label="所属环境" /></div>
          <div class="field"><label>并发数量</label><ReInputNumber v-model="amount" :min="1" :max="10" aria-label="并发数量" /></div>
          <div class="field field--wide"><label>开始日期</label><ReDatePicker v-model="date" value-format="YYYY-MM-DD" placeholder="选择开始日期" aria-label="开始日期" /></div></div>
          <div class="setting-row"><div><strong>自动同步</strong><span>更新后自动同步到关联项目</span></div><ReSwitch v-model="enabled" aria-label="自动同步" /></div>
          <div class="form-actions"><span class="save-hint">{{ confirmText || '更改只在当前预览中生效' }}</span><ReButton layout="modern" @click="name = '工作区同步'; amount = 3; confirmText = '已恢复示例配置'">重置</ReButton><ReButton layout="modern" type="primary" @click="confirmText = '配置已保存到本地预览'">保存配置</ReButton></div>
        </ReForm>
      </div>
    </section>

    <section v-if="visible('data')" class="sample sample--data" id="data">
      <header class="sample-head"><div><span class="sample-kicker">DATA</span><h2>数据一目了然</h2><p>保留原生行高与固定列，边界只用来辅助阅读。</p></div><ReButton layout="modern" text :icon="icons.Refresh" :loading="tableLoading" @click="reloadPreview">刷新数据</ReButton></header>
      <div class="sample-body"><ReTable :data="rows" :columns="columns" row-key="id" engine="vxe" :loading="tableLoading" :settings="{ border: false }" :pagination="false" :toolbar="false" :config="{ selection: { enable: true, dragSelect: true } }" :layout-table="{ fill: false, minHeight: 0 }" @selection-change="(value: unknown[]) => selectedCount = value.length">
        <template #name="{ row }"><div class="workspace-cell"><span class="workspace-icon"><component :is="icons.Folder" /></span><div><strong>{{ row.name }}</strong><small>{{ row.detail }}</small></div></div></template>
        <template #status="{ row }"><span class="table-state" :class="{ 'is-running': row.status === '运行中' }"><i />{{ row.status }}</span></template>
        <template #actions="{ row }"><ReButton layout="square" :icon="icons.Setting" :tip="`查看${row.name}`" :aria-label="`查看${row.name}`" @click="workspace = row.name; drawer = true" /></template>
      </ReTable><div class="table-footer"><small>{{ selectedCount ? `已选 ${selectedCount} 个工作区` : '共 3 个工作区' }}</small><RePagination layout="modern" :total="30" :page-size="10" v-model:current-page="page" /></div></div>
    </section>

    <section v-if="visible('nav')" class="sample sample--nav" id="navigation">
      <header class="sample-head"><div><span class="sample-kicker">NAVIGATION</span><h2>自然的层级关系</h2><p>选中态和内容位置清楚对应。</p></div><code>ReTab · ReTree</code></header>
      <div class="sample-body"><ReBreadcrumb :items="[{ label: '工作区' }, { label: '项目设置' }]" /><ReTab v-model="tab" :tabs="[{ name: 'overview', label: '概览' }, { name: 'members', label: '成员', badge: 12 }, { name: 'activity', label: '动态' }]" :layout="direction === 'rows' || direction === 'compact' ? 'underline' : 'capsule'">
        <template #overview><ReTree :data="tree" node-key="id" default-expand-all :highlight-current="true" current-node-key="design" :editable="false" :show-toolbar="false" /></template>
        <template #members><div class="tab-copy"><strong>12 位成员</strong><p>团队成员可以协作管理项目与共享资料。</p></div></template>
        <template #activity><div class="tab-copy"><strong>最近活动</strong><p>今天有 3 条更新，工作区运行正常。</p></div></template>
      </ReTab></div>
    </section>

    <section v-if="visible('visual')" class="sample sample--visual" id="visual">
      <header class="sample-head"><div><span class="sample-kicker">INSIGHT</span><h2>信息优先的可视化</h2><p>数值是主角，图形辅助阅读。</p></div><code>ReStatCard · ReCharts</code></header>
      <div class="sample-body"><div class="metric-row"><ReStatCard title="上下文已用" value="7.2K" desc="总窗口 12K" size="compact" /><ReStatCard title="剩余空间" value="40%" desc="可以继续添加内容" size="compact" /></div><ReProgress :progress="0.6" stripe show-text /><ReCharts type="context" :context-window="context" context-mode="area" :context-chrome="false" :context-click-to-expand="false" height="148px" :theme="dark ? 'dark' : 'light'" /></div>
    </section>

    <section v-if="visible('feedback')" class="sample sample--feedback" id="feedback">
      <header class="sample-head"><div><span class="sample-kicker">FEEDBACK</span><h2>安静而明确的反馈</h2><p>空态、加载与完成各有清楚的表达。</p></div><ReButton layout="modern" @click="dialog = true">预览弹窗</ReButton></header>
      <div class="sample-body feedback-grid"><ReCard header="最近动态" :is-flex="false" :body-style="{ padding: '0' }"><ReTimeline :items="timeline" :active-index="0" /></ReCard><div class="feedback-states"><ReErrorState type="empty" title="还没有收藏" description="收藏常用内容，下次更快找到。" size="compact"><template #icon><component :is="icons.Folder" /></template><ReButton layout="modern" text type="primary" @click="notify('已打开本地示例内容')">浏览内容<component :is="icons.ArrowRight" /></ReButton></ReErrorState><div class="loading-example"><span>正在加载，内容即将就绪</span><ReSkeleton :rows="2" animated loading /></div></div></div>
    </section>
    <section v-if="visible('overlays')" class="sample sample--overlays" id="overlays">
      <header class="sample-head"><div><span class="sample-kicker">OVERLAY</span><h2>让注意力停留在内容上</h2><p>清楚的标题、宽敞的内容区，操作始终在固定位置。</p></div><code>ReDialog · ReDrawer</code></header>
      <div class="overlay-launchers"><button class="overlay-launcher" @click="dialogLayout = 'modern'; dialog = true"><span class="window-sketch"><i /><i /><i /></span><strong>居中弹窗</strong><span>编辑一项设置，专注完成当前操作</span><b>打开 Modern 弹窗 <component :is="icons.ArrowRight" /></b></button><button class="overlay-launcher" @click="drawer = true"><span class="window-sketch window-sketch--drawer"><i /><i /><i /></span><strong>侧边抽屉</strong><span>保留页面上下文，查看与编辑详情</span><b>打开详情抽屉 <component :is="icons.ArrowRight" /></b></button></div>
      <div class="overlay-options"><span>同样适配现有主题布局</span><div class="control-row"><ReButton layout="modern" text @click="dialogLayout = 'el'; dialog = true">打开标准弹窗</ReButton><ReButton layout="modern" text @click="koiDialog = true">打开 Koi 弹窗</ReButton></div></div>
    </section>
    <ReErrorState v-if="noResults" class="sample-no-results" type="empty" title="没有匹配的预览组件" description="试试搜索 ReInput、ReTable 或切换分类。" />
  </div>

  <ReDialog v-model="dialog" :layout="dialogLayout" title="工作区设置" width="520px" :show-footer="true" class="explore-dialog" ok-text="保存设置" :confirm-loading="saving" @ok="saveSettings">
    <div class="overlay-intro"><span class="overlay-context">项目 / 通用设置</span><h3>整理好每一次协作</h3><p>更新工作区名称与同步偏好，让团队更容易找到共同的内容。</p></div><div class="overlay-fields"><div class="field"><label for="dialog-workspace">工作区名称</label><ReInput id="dialog-workspace" layout="modern" v-model="workspace" clearable /><small>显示在项目列表和团队导航中</small></div><div class="setting-row"><div><strong>自动同步</strong><span>与关联项目保持一致</span></div><ReSwitch v-model="enabled" aria-label="弹窗自动同步" /></div></div>
  </ReDialog>
  <KoiDialog v-model="koiDialog" title="工作区设置" subtitle="通用设置与协作偏好" width="520px" :loading="saving" :show-minimize="true" :show-fullscreen="true">
    <div class="overlay-intro"><span class="overlay-context">项目 / 通用设置</span><h3>整理好每一次协作</h3><p>更新工作区名称与同步偏好，让团队更容易找到共同的内容。</p></div><div class="overlay-fields"><div class="field"><label for="koi-workspace">工作区名称</label><ReInput id="koi-workspace" layout="modern" v-model="workspace" clearable /><small>显示在项目列表和团队导航中</small></div><div class="setting-row"><div><strong>自动同步</strong><span>与关联项目保持一致</span></div><ReSwitch v-model="enabled" aria-label="Koi弹窗自动同步" /></div></div>
    <template #footer="{ cancel }"><ReButton layout="modern" @click="cancel">取消</ReButton><ReButton layout="modern" type="primary" :loading="saving" @click="saveSettings">保存设置</ReButton></template>
  </KoiDialog>
  <ReDrawer v-model="drawer" title="工作区详情" size="500px" drawer-class="explore-drawer" :icon="icons.Folder" :show-minimize="true" :show-fullscreen="true">
    <div class="overlay-intro"><span class="overlay-context">WORKSPACE</span><h3>{{ workspace }}</h3><p>查看工作区概况，集中管理同步与协作设置。</p></div>
    <div class="drawer-summary"><div><span class="table-state is-running"><i />运行中</span><span>当前状态</span></div><div><strong>12</strong><span>团队成员</span></div><div><strong>2 分钟前</strong><span>最近更新</span></div></div>
    <div class="overlay-fields"><h4>基本信息</h4><div class="field"><label for="drawer-workspace">工作区名称</label><ReInput id="drawer-workspace" layout="modern" v-model="workspace" clearable /></div><div class="field"><label>所属环境</label><ReSelect v-model="project" layout="default" :options="[{ label: '生产环境', value: 'production' }, { label: '测试环境', value: 'test' }, { label: '开发环境', value: 'dev' }]" aria-label="抽屉所属环境" /></div><div class="setting-row"><div><strong>自动同步</strong><span>更改后更新关联项目</span></div><ReSwitch v-model="enabled" aria-label="抽屉自动同步" /></div></div>
    <div class="drawer-activity"><h4>最近动态</h4><ReTimeline :items="timeline" :active-index="0" /></div>
    <template #footer="{ cancel }"><ReButton layout="modern" @click="cancel">取消</ReButton><ReButton layout="modern" type="primary" :loading="saving" @click="saveSettings">保存设置</ReButton></template>
  </ReDrawer>
</template>
