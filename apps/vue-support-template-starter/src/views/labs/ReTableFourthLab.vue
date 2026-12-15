<script setup lang="ts">
/** 临时验收台：过滤候选行数/空态清过滤/恢复默认/同 id 告警。验完即删。 */
import { ref, computed } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import ReSearch from '@repo/ui/components/ReSearch/theme/koi/ReSearch.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const tableRef = ref<InstanceType<typeof ReTable>>()
function setTableRef(inst: unknown) { if (inst) tableRef.value = inst as InstanceType<typeof ReTable> }
const log = ref<string[]>([])
const sameA = ref<Record<string, unknown>>({})
const sameB = ref<Record<string, unknown>>({})
const filters = [{ key: 'kw', label: '关键字', type: 'input' as const }]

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
    // 数据里不存在的值：选中后 0 行 → 空态，用于验「清除筛选」同时清列过滤
    { label: '已归档', value: '已归档' },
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
  <main class="fourth-lab">
    <header><h1>ReTable/ReSearch 第四批验收（临时台）</h1></header>
    <section data-zone="same-id">
      <h2>同 id 告警（两个 id=same 的搜索区）</h2>
      <div style="display:flex;gap:16px">
        <ReSearch id="same" :filters="filters" v-model="sameA" show-title title="A" />
        <ReSearch id="same" :filters="filters" v-model="sameB" show-title title="B" />
      </div>
    </section>
    <div class="fourth-controls">
      <button data-act="reset" @click="act(() => { const a = tableApi(); (a?.resetTableState as (() => void))?.(); return true }, 'resetTableState')">恢复默认</button>
    </div>
    <p class="fourth-log" data-timings>{{ log.join(' | ') || '（无操作记录）' }}</p>
    <div style="height: calc(100vh - 320px); display: flex; flex-direction: column;" data-zone="box">
      <ReTable
        :ref="setTableRef"
        :data="rows"
        :columns="columns"
        :layout-table="layoutTable"
        :page-size="10"
        :show-summary="true"
        table-id="fourth-lab"
        :settings="{ stripe: true }"
      />
    </div>
  </main>
</template>

<style scoped>
.fourth-lab { padding: 16px 20px; color: var(--text-primary); }
.fourth-lab header, .fourth-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; }
.fourth-lab h1 { font-size: 18px; margin: 0; }
.fourth-lab h2 { font-size: 14px; margin: 8px 0 6px; }
.fourth-lab button { color: var(--text-primary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 6px 10px; cursor: pointer; }
.fourth-log { font-size: 12px; color: var(--text-secondary); }
</style>
