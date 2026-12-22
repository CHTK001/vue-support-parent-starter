<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Folder, Plus, Refresh } from '@element-plus/icons-vue'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReForm from '@repo/ui/re-form'
import type { ReFormField } from '@repo/ui/re-form'
import ReSelect from '@repo/ui/re-select'
import ReDatePicker from '@repo/ui/components/ReDatePicker/ReDatePicker.vue'
import { ReRadio, ReRadioGroup } from '@repo/ui/re-kit'
import type { ReTableLoader } from '@repo/ui/components/ReTable/types'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import ReDialog from '@repo/ui/components/ReDialog/ReDialog.vue'
import KoiDialog from '@repo/ui/components/ReDialog/theme/koi/ReDialog.vue'
import KoiDrawer from '@repo/ui/components/ReDrawer/theme/koi/ReDrawer.vue'
import DefaultDrawer from '@repo/ui/components/ReDrawer/theme/default/ReDrawer.vue'
import KoiLoading from '@repo/ui/components/ReLoading/theme/koi/ReLoading.vue'

// 展示数据仅用于模板项目，不请求或修改业务数据。
const keyword = ref('')
const startDate = ref('')
const dateRange = ref<string[] | null>(null)
const sizes = ['small', 'default', 'large'] as const
const paginationMode = ref<'pager' | 'scroll'>('pager')
const pageSource = ref<'local' | 'loader'>('local')
const pagingRows = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, name: `模板条目 ${String(i + 1).padStart(2, '0')}`, members: 45 - i, status: i % 2 ? '进行中' : '已就绪' }))
const loaderCalls = ref(0)
// 仅演示 loader 分页契约；项目对接时在此函数调用真实后端 API。
const demoLoader: ReTableLoader = ({ page, pageSize }) => {
  loaderCalls.value++
  return { records: pagingRows.slice((page - 1) * pageSize, page * pageSize), total: pagingRows.length }
}
const workspace = ref('团队工作区')
// 单选演示：选中时圆点回弹、按下回缩（见 @repo/ui 的 shared/re-radio.css）。
const radioPick = ref('daily')
const environment = ref<string | number | (string | number)[] | null>('production')
// 展示数据仅用于模板项目：modern 布局通过 description（副标题）+ meta（行内右列）示例 #429 增强。
const options = [
  { label: '生产环境', value: 'production', description: '线上主站', meta: '正式' },
  { label: '测试环境', value: 'test', description: '联调与回归', meta: 'UAT' },
  { label: '开发环境', value: 'dev', description: '本地开发', meta: 'LOCAL' },
]
// 校验反馈演示：schema 字段 + 失焦校验，展示提示 / 错误 / 通过三态状态行。
const demoForm = ref<Record<string, unknown>>({ workspaceName: '', contactEmail: '' })
const demoFormRef = ref<InstanceType<typeof ReForm> | null>(null)
const demoResult = ref('')
const demoFields: ReFormField[] = [
  {
    prop: 'workspaceName',
    label: '工作区名称',
    component: 'input',
    span: 12,
    placeholder: '2~12 个字符',
    help: '用于侧栏与成员邀请，失焦时校验',
    successText: '名称可用',
    rules: [
      { required: true, message: '请输入工作区名称', trigger: 'blur' },
      { min: 2, max: 12, message: '名称长度需在 2 到 12 个字符之间', trigger: 'blur' },
    ],
  },
  {
    prop: 'contactEmail',
    label: '联系邮箱',
    component: 'input',
    span: 12,
    placeholder: 'name@company.com',
    help: '接收发布与告警通知',
    successText: '邮箱格式正确',
    rules: [{ type: 'email', message: '请输入正确的邮箱地址', trigger: 'blur' }],
  },
]
async function validateDemo() {
  const ok = await demoFormRef.value?.validate()
  demoResult.value = ok ? '校验通过' : '请先修正标红字段'
}
function resetDemo() {
  demoFormRef.value?.resetFields()
  demoForm.value = { workspaceName: '', contactEmail: '' }
  demoResult.value = ''
}
const dialog = ref(false)
const koiDialog = ref(false)
const drawer = ref(false)
const defaultDrawer = ref(false)
const dialogLayout = ref<'el' | 'modern'>('modern')
const saving = ref(false)
const loading = ref(false)
const fullLoading = ref(false)
const dark = ref(document.documentElement.classList.contains('dark'))
const timers = new Set<ReturnType<typeof setTimeout>>()
function later(callback: () => void) {
  const timer = setTimeout(() => { timers.delete(timer); callback() }, 1800)
  timers.add(timer)
}
onBeforeUnmount(() => timers.forEach(clearTimeout))
function save() {
  if (saving.value) return
  saving.value = true
  later(() => { saving.value = false; dialog.value = false; koiDialog.value = false; drawer.value = false; defaultDrawer.value = false })
}
function refresh() { loading.value = true; later(() => { loading.value = false }) }
function showLoading() { fullLoading.value = true; later(() => { fullLoading.value = false }) }
function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
  document.documentElement.setAttribute('data-vxe-ui-theme', dark.value ? 'dark' : 'light')
}
const rows = [
  { id: 1, name: '产品设计', detail: '设计与资料整理', status: '已就绪', members: 8, date: '2026-11-26' },
  { id: 2, name: '研发协作', detail: '接口对接与版本协作', status: '进行中', members: 16, date: '2026-11-26' },
  { id: 3, name: '发布准备', detail: '验证清单与发布记录', status: '待启动', members: 5, date: '2026-11-25' },
]
const columns = [
  { prop: 'name', label: '工作区', width: 200, fixed: 'left' as const, slot: 'name' },
  { prop: 'status', label: '状态', width: 140 },
  { prop: 'members', label: '成员', width: 120, sortable: true },
  { prop: 'date', label: '最近更新', minWidth: 200 },
  { prop: 'actions', label: '操作', width: 88, fixed: 'right' as const, slot: 'actions' },
]
</script>

<template>
  <main class="component-style">
    <header class="component-style__head">
      <div><p class="component-style__eyebrow">RE COMPONENTS</p><h1>轻盈的界面，清晰的操作</h1><p>统一的圆角、安静的层次与明确的进行中反馈。</p></div>
      <ReButton layout="modern" @click="toggleTheme">{{ dark ? '切换浅色' : '切换暗色' }}</ReButton>
    </header>
    <section aria-labelledby="style-inputs">
      <header class="component-style__section"><h2 id="style-inputs">输入与选择</h2><p>保持尺寸档位与校验反馈，使用相同的圆角语言。</p></header>
      <div class="component-style__fields">
        <label>输入框<ReInput v-model="workspace" aria-label="默认输入框" clearable /></label>
        <label>选择器<ReSelect v-model="environment" :options="options" aria-label="默认选择器" clearable filterable /></label>
        <label>Modern 输入<ReInput v-model="workspace" layout="modern" aria-label="Modern 输入框" /></label>
        <label>Modern 选择<ReSelect v-model="environment" layout="modern" filterable :options="options" aria-label="Modern 选择器" /></label>
        <label>开始日期<ReDatePicker v-model="startDate" placeholder="选择开始日期" aria-label="开始日期" value-format="YYYY-MM-DD" clearable /></label>
        <label>单选
          <ReRadioGroup v-model="radioPick" layout="el">
            <ReRadio value="daily">每日</ReRadio>
            <ReRadio value="weekly">每周</ReRadio>
            <ReRadio value="monthly">每月</ReRadio>
          </ReRadioGroup>
        </label>
      </div>
      <div v-for="size in sizes" :key="size" class="component-style__size-row" :data-control-size="size">
        <span>{{ size }} · {{ size === 'small' ? 28 : size === 'large' ? 44 : 36 }}px</span>
        <ReInput v-model="workspace" :size="size" :aria-label="`${size} 输入框`" />
        <ReSelect v-model="environment" :size="size" :options="options" :aria-label="`${size} 选择器`" />
        <ReDatePicker v-model="startDate" :size="size" placeholder="选择日期" :aria-label="`${size} 日期`" value-format="YYYY-MM-DD" clearable />
        <ReDatePicker v-model="dateRange" :size="size" type="daterange" start-placeholder="开始日期" end-placeholder="结束日期" :aria-label="`${size} 日期范围`" value-format="YYYY-MM-DD" clearable />
      </div>
    </section>
    <section aria-labelledby="style-validation">
      <header class="component-style__section"><h2 id="style-validation">校验反馈</h2><p>聚焦时品牌光环；失焦校验失败转红色双圈并抖动，通过时绿色双圈短闪一次。提示、错误与通过文案共用控件下方同一行交叉切换，不推动其它字段。</p></header>
      <ReForm
        ref="demoFormRef"
        v-model="demoForm"
        :fields="demoFields"
        label-position="top"
        class="component-style__validation"
      />
      <div class="component-style__actions">
        <ReButton layout="modern" type="primary" @click="validateDemo">立即校验</ReButton>
        <ReButton layout="modern" @click="resetDemo">重置</ReButton>
        <output class="component-style__note" aria-live="polite">{{ demoResult }}</output>
      </div>
    </section>
    <section id="pagination-demo" aria-labelledby="style-pagination">
      <header class="component-style__section"><h2 id="style-pagination">分页与滚动追加</h2><p>本地数组直接分页；loader 接收 page、pageSize 并返回 records、total。以下 loader 仅使用模板本地数据演示契约。</p></header>
      <div class="component-style__actions">
        <ReButton layout="modern" :type="pageSource === 'local' ? 'primary' : 'default'" @click="pageSource = 'local'">本地数组</ReButton>
        <ReButton layout="modern" :type="pageSource === 'loader' ? 'primary' : 'default'" @click="pageSource = 'loader'">Loader 契约演示</ReButton>
        <ReButton layout="modern" :type="paginationMode === 'pager' ? 'primary' : 'default'" @click="paginationMode = 'pager'">页码分页</ReButton>
        <ReButton layout="modern" :type="paginationMode === 'scroll' ? 'primary' : 'default'" @click="paginationMode = 'scroll'">滚动分页</ReButton>
        <output aria-live="polite" class="component-style__note">Loader 调用 {{ loaderCalls }} 次</output>
      </div>
      <ReTable :key="`${pageSource}-${paginationMode}`" :data="pageSource === 'local' ? pagingRows : undefined" :loader="pageSource === 'loader' ? demoLoader : undefined" :columns="columns.slice(0, 3)" row-key="id" :toolbar="false" :layout-table="{ fill: false, height: 320, minHeight: 0 }" :config="{ selection: { enable: false }, pagination: { enable: true, pageSize: 10, pageSizes: [10, 20, 50], mode: paginationMode, modePersist: false, remember: false } }" />
    </section>
    <section aria-labelledby="style-windows">
      <header class="component-style__section"><h2 id="style-windows">弹窗与抽屉</h2><p>标题、内容和操作区自然分开，保留拖动、全屏与最小化。</p></header>
      <div class="component-style__actions">
        <ReButton layout="modern" type="primary" @click="dialogLayout = 'modern'; dialog = true">打开 Modern 弹窗</ReButton>
        <ReButton layout="modern" @click="dialogLayout = 'el'; dialog = true">打开标准弹窗</ReButton>
        <ReButton layout="modern" @click="koiDialog = true">打开 Koi 弹窗</ReButton>
        <ReButton layout="modern" @click="drawer = true">打开 Koi 抽屉</ReButton>
        <ReButton layout="modern" @click="defaultDrawer = true">打开标准抽屉</ReButton>
        <ReButton layout="modern" @click="showLoading">查看加载动画</ReButton>
      </div>
    </section>
    <section aria-labelledby="style-table">
      <header class="component-style__section"><h2 id="style-table">数据与操作</h2><p>减少外层边框和重复留白，固定列与主表使用同一套原生布局。</p></header>
      <ReTable :data="rows.filter(row => row.name.includes(keyword))" :columns="columns" row-key="id" :loading="loading" :pagination="false" :toolbar="false" :settings="{ border: false }" :layout-table="{ fill: false, minHeight: 0 }" :config="{ selection: { enable: false } }">
        <template #toolbar><ReButton layout="modern" type="primary" :icon="Plus" @click="drawer = true">新建工作区</ReButton><ReInput v-model="keyword" placeholder="搜索工作区" aria-label="搜索工作区" clearable style="max-width: 220px" /></template>
        <template #name="{ row }"><div class="component-style__name"><strong>{{ row.name }}</strong><small>{{ row.detail }}</small></div></template>
        <template #actions><ReButton layout="modern" text @click="drawer = true">查看</ReButton></template>
      </ReTable>
      <div class="component-style__actions"><ReButton layout="modern" :icon="Refresh" :loading="loading" @click="refresh">刷新数据</ReButton><span class="component-style__note">模板示例 · 仅本地交互</span></div>
    </section>
    <ReDialog v-model="dialog" :layout="dialogLayout" title="工作区设置" width="540px" show-footer ok-text="保存设置" :confirm-loading="saving" @ok="save">
      <p class="component-style__intro">为团队设置一个容易识别的名称与运行环境。</p>
      <div class="component-style__form"><label>工作区名称<ReInput v-model="workspace" aria-label="弹窗工作区名称" clearable /></label><label>运行环境<ReSelect v-model="environment" :options="options" aria-label="弹窗运行环境" /></label></div>
    </ReDialog>
    <KoiDialog v-model="koiDialog" title="工作区设置" subtitle="团队协作与运行环境" :icon="Folder" :width="540" :footer-hidden="false" :loading="saving" confirm-text="保存设置" :resizable="true" :show-minimize="true" @confirm="save">
      <div class="component-style__form"><label>工作区名称<ReInput v-model="workspace" aria-label="Koi 工作区名称" /></label><label>运行环境<ReSelect v-model="environment" :options="options" /></label></div>
    </KoiDialog>
    <KoiDrawer v-model="drawer" title="工作区详情" :icon="Folder" size="500px" :show-minimize="true" :show-fullscreen="true" :loading="saving" confirm-text="保存设置" @confirm="save">
      <p class="component-style__intro">查看与调整当前工作区，底部操作始终保持可见。</p><div class="component-style__form"><label>工作区名称<ReInput v-model="workspace" aria-label="抽屉工作区名称" /></label><label>运行环境<ReSelect v-model="environment" :options="options" /></label></div>
    </KoiDrawer>
    <DefaultDrawer v-model="defaultDrawer" title="工作区详情" size="500px" show-footer :confirm-loading="saving" confirm-text="保存设置" @confirm="save"><div class="component-style__form"><label>工作区名称<ReInput v-model="workspace" aria-label="标准抽屉工作区名称" /></label></div></DefaultDrawer>
    <KoiLoading :loading="fullLoading" text="正在准备工作区" />
  </main>
</template>

<style scoped>
.component-style { max-width: 1200px; margin: 0 auto; padding: 36px 28px; display: grid; gap: 36px; }
.component-style__head { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
.component-style__eyebrow { font-size: 11px; font-weight: 600; color: var(--brand-500); }
.component-style h1 { margin: 8px 0 12px; font-size: 28px; font-weight: 600; text-wrap: balance; }
.component-style__head p:not(.component-style__eyebrow), .component-style__section p, .component-style__note { font-size: 13px; color: var(--text-secondary); }
.component-style section { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
.component-style__section { display: grid; gap: 6px; }
.component-style__section h2 { margin: 0; font-size: 16px; font-weight: 600; }
.component-style__section p { margin: 0; }
.component-style__fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 28px; }
.component-style label, .component-style__form label { display: flex; flex-direction: column; gap: 10px; color: var(--text-secondary); font-size: 13px; min-width: 0; }
.component-style__form { display: grid; gap: 20px; }
.component-style__size-row { display: grid; grid-template-columns: 96px repeat(3, minmax(0, 1fr)) minmax(240px, 1.5fr); gap: 12px; align-items: center; }
.component-style__size-row > span { font-size: 12px; color: var(--text-secondary); }
.component-style__size-row .re-date-picker { width: 100%; min-width: 0; }
@media (max-width: 950px) { .component-style__size-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }.component-style__size-row > span { grid-column: 1 / -1; } }
.component-style__intro { margin: 0 0 24px; color: var(--text-secondary); font-size: 13px; line-height: 1.7; }
.component-style__validation { padding: 20px 24px 4px; border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); background: var(--bg-container); }
.component-style__actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.component-style__name { display: grid; gap: 2px; }
.component-style__name strong { font-weight: 500; }
.component-style__name small { color: var(--text-tertiary); font-size: 11px; }
@media (max-width: 600px) {
  .component-style { padding: 24px 16px; gap: 28px; }
  .component-style__head { flex-wrap: wrap; gap: 12px; }
  .component-style h1 { font-size: 24px; }
  .component-style__fields { grid-template-columns: minmax(0, 1fr); }
}
</style>
