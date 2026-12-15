<script setup lang="ts">
/** 临时验收台：过滤全选反选 / 汇总跳日期 / xlsx 导出。验完即删。 */
import { ref, computed } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const tableRef = ref<InstanceType<typeof ReTable>>()
function setTableRef(inst: unknown) { if (inst) tableRef.value = inst as InstanceType<typeof ReTable> }
const log = ref<string[]>([])

const allRows = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: `工作区 ${String(i + 1).padStart(3, '0')}`,
  status: i % 3 === 0 ? '异常' : i % 3 === 1 ? '待审' : '正常',
  amount: 1000 * (i + 1),
  created: new Date(2026, 0, (i % 28) + 1),
}))

const columns: ReTableColumn[] = [
  { prop: 'id', label: '编号', width: 80 },
  { prop: 'name', label: '名称', width: 200 },
  { prop: 'status', label: '状态', width: 140, filterable: true, filterOptions: [
    { label: '正常', value: '正常' }, { label: '待审', value: '待审' }, { label: '异常', value: '异常' },
  ] },
  { prop: 'amount', label: '金额', width: 140, format: { thousand: true, decimals: 0 } },
  { prop: 'created', label: '创建日期', width: 140, format: { date: 'YYYY-MM-DD' } },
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
  <main class="next-lab">
    <header><h1>ReTable 下一批增强验收（临时台）</h1></header>
    <div class="next-controls">
      <button data-act="xlsx" @click="act(() => { const a = tableApi(); return a ? Boolean((a.exportExcel as (o?: unknown) => boolean)({ scope: 'page' })) : false }, 'exportExcel(page)')">导出Excel</button>
    </div>
    <p class="next-log" data-timings>{{ log.join(' | ') || '（无操作记录）' }}</p>
    <div style="height: calc(100vh - 190px); display: flex; flex-direction: column;" data-zone="next-box">
      <ReTable
        :ref="setTableRef"
        :data="allRows"
        :columns="columns"
        :layout-table="layoutTable"
        :page-size="20"
        :show-summary="true"
        table-id="next-lab"
      />
    </div>
  </main>
</template>

<style scoped>
.next-lab { padding: 16px 20px; color: var(--text-primary); }
.next-lab header, .next-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; }
.next-lab h1 { font-size: 18px; margin: 0; }
.next-lab button { color: var(--text-primary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 6px 10px; cursor: pointer; }
.next-log { font-size: 12px; color: var(--text-secondary); margin: 4px 0 10px; min-height: 16px; }
</style>
