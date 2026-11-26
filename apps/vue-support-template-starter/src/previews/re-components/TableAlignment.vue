<script setup lang="ts">
/** 隔离设计验收夹具：真实 ReTable / vxe 渲染器，本地样本仅用于测量布局。 */
import { computed, onBeforeUnmount, ref } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const size = ref<'default' | 'small' | 'mini'>('default')
const virtual = ref(false)
const multiline = ref(true)
const fixed = ref(true)
const empty = ref(false)
const dark = ref(false)
const loading = ref(false)
const selected = ref(0)
const revision = ref(0)
const paginated = ref(false)
const page = ref(1)
const overflow = ref(false)
const expanded = ref(false)
const summary = ref(false)
const wide = ref(false)
const engine = ref<'vxe' | 'element'>('vxe')
const editing = ref(false)
const table = ref<InstanceType<typeof ReTable>>()
let loadingTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(loadingTimer))
const rows = computed(() => empty.value ? [] : Array.from({ length: virtual.value ? 500 : 18 }, (_, i) => ({
  id: i + 1, name: `工作区 ${String(i + 1).padStart(3, '0')}`, members: (i * 13) % 29,
  description: multiline.value && i % 3 === 0 ? `第 ${i + 1} 条内容\n同步状态与关联项目\n补充说明 ${revision.value}` : `常规内容 ${revision.value}`,
  environment: i % 2 ? '测试环境' : '生产环境', updated: '2026-11-26 10:32', owner: '项目负责人',
})))
const columns = computed<ReTableColumn[]>(() => ([
  { prop: 'name', label: '工作区', width: 190, fixed: fixed.value ? 'left' : false, sortable: true },
  { prop: 'description', label: '说明', width: 260, slot: 'description', headerSlot: 'descriptionHeader' },
  { prop: 'members', label: '成员', width: 120, sortable: true, editable: true, editType: 'number' },
  { prop: 'environment', label: '环境', width: 170 },
  { prop: 'updated', label: '更新时间', width: 210 },
  { prop: 'owner', label: '负责人', width: 180 },
  ...(wide.value ? Array.from({ length: 16 }, (_, i) => ({ prop: `extra${i}`, label: `扩展 ${i + 1}`, width: 130, formatter: (row: Record<string, unknown>) => `${row.id} / ${i + 1}` })) : []),
  { prop: 'actions', label: '操作', width: 150, fixed: fixed.value ? 'right' : false, slot: 'actions' },
] satisfies ReTableColumn[]).map(column => ({ ...column, showOverflowTooltip: overflow.value })))
function refresh() {
  loading.value = true
  clearTimeout(loadingTimer)
  loadingTimer = setTimeout(() => { revision.value++; loading.value = false }, 900)
}
function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
  document.documentElement.setAttribute('data-vxe-ui-theme', dark.value ? 'dark' : 'light')
}
</script>

<template>
  <main class="alignment-lab">
    <header><h1>ReTable 固定列对齐验收</h1><p>真实组件 · 左右固定列 · 多行文本 · 不等高操作 · 原生行内编辑</p></header>
    <div class="alignment-controls">
      <label>尺寸 <select v-model="size" aria-label="表格尺寸"><option value="default">默认</option><option value="small">紧凑</option><option value="mini">mini</option></select></label>
      <label><input v-model="virtual" type="checkbox" />虚拟滚动 500 行</label>
      <label><input v-model="multiline" type="checkbox" />多行内容</label>
      <label><input v-model="fixed" type="checkbox" />左右固定</label>
      <label><input v-model="empty" type="checkbox" />空数据</label>
      <label><input v-model="paginated" type="checkbox" />分页</label>
      <label><input v-model="overflow" type="checkbox" />省略提示</label>
      <label><input v-model="expanded" type="checkbox" />展开行</label>
      <label><input v-model="summary" type="checkbox" />合计行</label>
      <label><input v-model="wide" type="checkbox" />横向虚拟滚动</label>
      <label><input v-model="editing" type="checkbox" />编辑</label>
      <label>引擎 <select v-model="engine" aria-label="表格引擎"><option value="vxe">vxe</option><option value="element">element</option></select></label>
      <button @click="toggleTheme">{{ dark ? '切换浅色' : '切换暗色' }}</button>
      <button @click="refresh">刷新与加载</button>
      <button @click="table?.setColumnWidth('description', 180)">收窄说明列</button>
      <button @click="table?.setColumnWidth('description', 360)">加宽说明列</button>
    </div>
    <p aria-live="polite">已选 {{ selected }} 条 · 数据版本 {{ revision }} · {{ loading ? '加载中' : '已就绪' }}</p>
    <ReTable ref="table" :key="`${size}-${virtual}-${fixed}-${engine}-${wide}-${paginated}-${expanded}-${overflow}`" :data="rows" :columns="columns" :engine="engine"
      :size="size" :virtual-scroll="virtual" :virtual-scroll-x="wide" :pagination="paginated" v-model:page="page" :page-size="10"
      :toolbar="paginated" :loading="loading" :expandable="expanded" :show-summary="summary" :column-draggable="true" :editable="editing"
      :config="{ selection: { enable: true, dragSelect: engine === 'vxe' } }" :layout-table="{ fill: false, height: 470, minHeight: 0 }"
      @selection-change="(value: unknown[]) => selected = value.length">
      <template #descriptionHeader><span v-if="multiline">说明<br />项目关联与同步状态</span><span v-else>说明</span></template>
      <template #description="{ row }"><div class="alignment-description">{{ row.description }}</div></template>
      <template #actions="{ row }"><div class="alignment-actions"><button @click="revision++">查看 {{ row.id }}</button><small v-if="multiline && row.id % 4 === 0">附加操作说明<br />需要确认</small></div></template>
      <template #expand="{ row }"><p>工作区 {{ row.id }} 的展开内容<br />用于验证展开行与固定列同步</p></template>
    </ReTable>
  </main>
</template>

<style scoped>
.alignment-lab { max-width: 1140px; margin: 28px auto; padding: 0 20px; color: var(--text-primary); }
.alignment-lab h1 { font-size: 22px; }
.alignment-lab p { font-size: 13px; color: var(--text-secondary); }
.alignment-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
.alignment-controls label { display: flex; align-items: center; gap: 5px; font-size: 13px; }
.alignment-lab button, .alignment-lab select { color: var(--text-primary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 7px 10px; cursor: pointer; }
.alignment-description { white-space: pre-line; }
.alignment-actions { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.alignment-actions small { color: var(--text-secondary); }
</style>
