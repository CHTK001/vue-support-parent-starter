<script setup lang="ts">
/**
 * ReTable 多表键盘归属独占 验收台（临时验收载体，验收后删除）
 *
 * 覆盖：
 *  - 两张表同页：焦点在 A、hover 在 B 时，按键只作用于 A（焦点优先，不双响）；
 *  - 焦点离开后归属释放，hover 表兜底（只作用于 B）；
 *  - 无归属（都不在）时不响应。
 * 每张表的页码与选中数经 v-model/@selection-change 回显到页内 JSON 供断言。
 */
import { ref } from "vue";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

defineOptions({ name: "ReTableKeysOwnerLab" });

function makeRows(n: number): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < n; i += 1) {
    rows.push({ id: i + 1, name: `验收行-${i + 1}`, status: (i + 1) % 2 ? "启用" : "停用", memo: "多表归属验收数据" });
  }
  return rows;
}

const rowsA = makeRows(60);
const rowsB = makeRows(60);

const columns: ReTableColumn[] = [
  { prop: "id", label: "ID", width: 90 },
  { prop: "name", label: "名称", width: 180 },
  { prop: "status", label: "状态", width: 120 },
  { prop: "memo", label: "说明", minWidth: 260 },
];

const pageA = ref(1);
const pageB = ref(1);
const selA = ref(0);
const selB = ref(0);
</script>

<template>
  <div class="minlab">
    <h1>ReTable 多表键盘归属独占 验收台</h1>

    <section data-zone="table-a">
      <h2>table-a（左表）</h2>
      <ReTable
        :data="rowsA"
        :columns="columns"
        row-key="id"
        :show-selection="true"
        :layout-table="{ fill: false, height: 280 }"
        v-model:page="pageA"
        :config="{ selection: { enable: true }, pagination: { enable: true, pageSize: 10, pageSizes: [10, 20, 50] } }"
        @selection-change="(rows) => { selA = rows.length; }"
      />
    </section>

    <section data-zone="table-b">
      <h2>table-b（右表）</h2>
      <ReTable
        :data="rowsB"
        :columns="columns"
        row-key="id"
        :show-selection="true"
        :layout-table="{ fill: false, height: 280 }"
        v-model:page="pageB"
        :config="{ selection: { enable: true }, pagination: { enable: true, pageSize: 10, pageSizes: [10, 20, 50] } }"
        @selection-change="(rows) => { selB = rows.length; }"
      />
    </section>

    <pre data-timings>{{ JSON.stringify({ pageA, pageB, selA, selB }, null, 2) }}</pre>
  </div>
</template>

<style scoped>
.minlab { display: grid; gap: 24px; padding: 16px; grid-template-columns: 1fr 1fr; }
.minlab h1 { margin: 0; font-size: 20px; grid-column: 1 / -1; }
.minlab h2 { margin: 0 0 8px; font-size: 15px; }
[data-timings] { margin: 0; padding: 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; overflow: auto; font-size: 12px; grid-column: 1 / -1; }
</style>
