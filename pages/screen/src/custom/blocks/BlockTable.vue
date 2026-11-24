<!--
  BlockTable —— 表格区块：SQL / 接口结果数据表。

  列头取 options.columns（字段名 → 中文列头）映射；未配置时直接用记录字段名。
  limit 控制最多展示行数。
-->
<script setup lang="ts">
import { computed, toRef } from "vue";
import { useBlockData } from "../useBlockData";
import type { BlockRecord } from "../blockData";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, error, loading } = useBlockData(() => props.block);

/** 展示列：优先按 columns 映射顺序；无映射时取首行字段 */
const columns = computed<{ field: string; label: string }[]>(() => {
  const mapping = props.block.options?.columns;
  if (mapping && Object.keys(mapping).length) {
    return Object.entries(mapping).map(([field, label]) => ({ field, label: label || field }));
  }
  const first = records.value[0] ?? {};
  return Object.keys(first)
    .filter((key) => !key.startsWith("__"))
    .map((field) => ({ field, label: field }));
});

const rows = computed<BlockRecord[]>(() => {
  const limit = props.block.options?.limit ?? 0;
  return limit > 0 ? records.value.slice(0, limit) : records.value;
});

function cellText(record: BlockRecord, field: string): string {
  const value = record[field];
  if (value === null || value === undefined) {
    return "-";
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}
</script>

<template>
  <div class="bs-table">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <span v-else-if="loading" class="bs-status__hint">加载中…</span>
    <div v-else-if="rows.length" class="bs-table__scroll">
      <table class="bs-table__grid">
        <thead>
          <tr>
            <th v-for="column in columns" :key="column.field">{{ column.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="index">
            <td v-for="column in columns" :key="column.field">{{ cellText(row, column.field) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <span v-else class="bs-status__hint">暂无数据</span>
  </div>
</template>

<style scoped>
.bs-table {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.bs-table__scroll {
  width: 100%;
  height: 100%;
  overflow: auto;
}

.bs-table__grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.bs-table__grid th,
.bs-table__grid td {
  padding: 6px 10px;
  text-align: left;
  border-bottom: 1px solid rgba(147, 180, 216, 0.14);
  white-space: nowrap;
}

.bs-table__grid th {
  position: sticky;
  top: 0;
  color: #7dd3fc;
  background: rgba(13, 25, 48, 0.92);
  font-weight: 500;
  letter-spacing: 0.04em;
}

.bs-table__grid td {
  color: #cfe3ff;
  font-variant-numeric: tabular-nums;
}

.bs-table__grid tbody tr:hover td {
  background: rgba(56, 189, 248, 0.08);
}
</style>
