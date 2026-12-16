<script setup lang="ts">
/** 临时验收台：ReTable 布局切换动画（table/view/card FLIP）。验完即删。 */
import { ref, computed } from 'vue'
import ReTable from '@repo/ui/components/ReTable/ReTable.vue'
import type { ReTableColumn } from '@repo/ui/re-table'

const tableId = ref(`anim-${Date.now()}`)
const rowsData = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  name: `工作区 ${String(i + 1).padStart(3, '0')}`,
  status: i % 2 ? '正常' : '异常',
  amount: 1000 * (i + 1),
}))

const columns: ReTableColumn[] = [
  { prop: 'id', label: '编号', width: 80 },
  { prop: 'name', label: '名称', width: 200 },
  { prop: 'status', label: '状态', width: 120 },
  { prop: 'amount', label: '金额', width: 140, format: { thousand: true, decimals: 0 } },
]

const layoutTable = computed(() => ({ fill: true as const }))
</script>

<template>
  <main class="anim-lab">
    <h1>ReTable 布局切换动画验收（临时台）</h1>
    <p class="anim-hint">右上角布局切换器：表格 / 视图 / 卡片（切换时应见单元从旧位置飞向新位置）</p>
    <div style="height: calc(100vh - 150px); display: flex; flex-direction: column;" data-zone="box">
      <ReTable
        :data="rowsData"
        :columns="columns"
        :layout-table="layoutTable"
        :page-size="20"
        :layout-switch="true"
        :table-id="tableId"
      />
    </div>
  </main>
</template>

<style scoped>
.anim-lab { padding: 16px 20px; color: var(--text-primary); }
.anim-lab h1 { font-size: 18px; margin: 0 0 6px; }
.anim-hint { font-size: 12px; color: var(--text-secondary); margin: 0 0 10px; }
</style>
