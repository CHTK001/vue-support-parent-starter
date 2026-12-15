<script setup lang="ts">
/** 临时验收台：列过滤持久化/清空、导出文件名范围、ReSearch 记忆非空。验完即删。 */
import { ref, computed } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import ReSearch from '@repo/ui/components/ReSearch/theme/koi/ReSearch.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const tableRef = ref<InstanceType<typeof ReTable>>()
function setTableRef(inst: unknown) { if (inst) tableRef.value = inst as InstanceType<typeof ReTable> }
const log = ref<string[]>([])
const model = ref<Record<string, unknown>>({})
const seq = ref(0)
const filters = [
  { key: 'kw', label: '关键字', type: 'input' as const },
  { key: 'city', label: '城市', type: 'select' as const, options: [{ label: '北京', value: 'bj' }, { label: '上海', value: 'sh' }] },
]

const rows = computed(() => Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: `工作区 ${String(i + 1).padStart(3, '0')}`,
  status: i % 3 === 0 ? '异常' : i % 3 === 1 ? '待审' : '正常',
  amount: 1000 * (i + 1),
})))

const columns: ReTableColumn[] = [
  { prop: 'id', label: '编号', width: 80 },
  { prop: 'name', label: '名称', width: 180 },
  { prop: 'status', label: '状态', width: 130, filterable: true, filterOptions: [
    { label: '正常', value: '正常' }, { label: '待审', value: '待审' }, { label: '异常', value: '异常' },
  ] },
  { prop: 'amount', label: '金额', width: 130, format: { thousand: true, decimals: 0 } },
]

function tableApi() {
  if (tableRef.value) return tableRef.value as unknown as Record<string, unknown>
  const el = document.querySelector('.re-table')
  return ((el as unknown as { __vueParentComponent?: { exposed?: Record<string, unknown> } })?.__vueParentComponent?.exposed) ?? null
}
async function act(fn: () => Promise<boolean> | boolean, label: string) {
  try { log.value.unshift(`${label} -> ${await fn()}`) } catch (e) { log.value.unshift(`${label} 抛错: ${String(e).slice(0, 80)}`) }
}
const layoutTable = computed(() => ({ fill: true as const }))
</script>

<template>
  <main class="third-lab">
    <header><h1>ReTable/ReSearch 第三批增强验收（临时台）</h1></header>
    <section data-zone="search">
      <ReSearch id="third-search" :filters="filters" v-model="model" show-title title="记忆区" />
    </section>
    <p class="third-state" data-state>model={{ JSON.stringify(model) }}</p>
    <div class="third-controls">
      <button data-act="csv-page" @click="act(() => { const a = tableApi(); return a ? Boolean((a.exportCsv as (o?: unknown) => boolean)({ scope: 'page' })) : false }, 'csv(page)')">导出当前页</button>
      <button data-reload @click="seq++">重挂表格</button>
    </div>
    <p class="third-log" data-timings>{{ log.join(' | ') || '（无操作记录）' }}</p>
    <div style="height: calc(100vh - 300px); display: flex; flex-direction: column;" data-zone="box">
      <ReTable
        :ref="setTableRef"
        :key="seq"
        :data="rows"
        :columns="columns"
        :layout-table="layoutTable"
        :page-size="10"
        :show-summary="true"
        table-id="third-lab"
      />
    </div>
  </main>
</template>

<style scoped>
.third-lab { padding: 16px 20px; color: var(--text-primary); }
.third-lab header, .third-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; }
.third-lab h1 { font-size: 18px; margin: 0; }
.third-lab button { color: var(--text-primary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 6px 10px; cursor: pointer; }
.third-log, .third-state { font-size: 12px; color: var(--text-secondary); margin: 4px 0; }
</style>
