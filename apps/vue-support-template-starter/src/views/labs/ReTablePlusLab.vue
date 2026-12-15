<script setup lang="ts">
/** 临时验收台：日期格式化 / element 滚动触底 / 分组小计。验完即删。 */
import { ref, computed } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const engine = ref<'vxe' | 'element'>('vxe')
const mode = ref<'group' | 'scroll'>('group')

const columns: ReTableColumn[] = [
  { prop: 'id', label: '编号', width: 80 },
  { prop: 'name', label: '名称', width: 180 },
  { prop: 'status', label: '状态', width: 120 },
  { prop: 'amount', label: '金额', width: 160, format: { thousand: true, decimals: 0 } },
  { prop: 'created', label: '创建日期', width: 150, format: { date: 'YYYY-MM-DD' } },
  { prop: 'createdAt', label: '创建时刻', width: 170, format: { date: 'YYYY-MM-DD HH:mm:ss' } },
]

const baseRows = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: `工作区 ${String(i + 1).padStart(3, '0')}`,
  status: i % 3 === 0 ? '异常' : i % 3 === 1 ? '待审' : '正常',
  amount: 1000 * (i + 1),
  created: new Date(2026, 0, (i % 28) + 1),
  createdAt: new Date(2026, 11, 15, 9, 30, i % 60).getTime(),
  extra: `备注 ${i + 1}`,
}))

const tableCols = computed<ReTableColumn[]>(() => [
  ...columns,
  { prop: 'extra', label: '扩展备注列', width: 220 },
])

const layoutTable = computed(() => ({ fill: true as const }))
</script>

<template>
  <main class="plus-lab">
    <header>
      <h1>ReTable 继续增强验收（临时台）</h1>
      <label>引擎
        <select v-model="engine" aria-label="继续增强引擎">
          <option value="vxe">vxe</option>
          <option value="element">element</option>
        </select>
      </label>
      <label>场景
        <select v-model="mode" aria-label="继续增强场景">
          <option value="group">分组小计（本地）</option>
          <option value="scroll">滚动追加</option>
        </select>
      </label>
    </header>
    <div style="height: calc(100vh - 170px); display: flex; flex-direction: column;" data-zone="plus-box">
      <ReTable
        :key="`${engine}-${mode}`"
        :data="baseRows"
        :columns="tableCols"
        :engine="engine"
        :layout-table="layoutTable"
        :page-size="20"
        :show-summary="mode === 'group'"
        :group-by="mode === 'group' ? 'status' : undefined"
        table-id="plus-lab"
        :config="{ pagination: { mode: mode === 'scroll' ? 'scroll' : 'pager' } }"
      />
    </div>
  </main>
</template>

<style scoped>
.plus-lab { padding: 16px 20px; color: var(--text-primary); }
.plus-lab header { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 10px; }
.plus-lab h1 { font-size: 18px; margin: 0; }
.plus-lab select { color: var(--text-primary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 6px 10px; cursor: pointer; }
</style>
