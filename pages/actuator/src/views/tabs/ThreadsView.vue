<!--
  线程快照（`/actuator/threaddump`）

  不铺整份 stackTrace：几十个线程 × 几十帧会把页面变成不可读的日志墙。
  这里只留「谁在阻塞、阻塞了几次、多久、栈顶在哪」；完整栈放在行点击抽屉里，
  数据就是本次快照自带的 stackTrace，不再回接口取。

  表格走 2A 底盘：线程名钉在左边，行高跟全页密度档走，分页贴底。
-->
<template>
  <TabShell
    v-model="keyword"
    placeholder="过滤线程 / 状态 / 栈顶…"
    :count-text="`共 ${rows.length} 项`"
    :loading="loading"
    :error="error"
    :error-kind="errorKind"
    density
    auto-refresh
    :updated-at="updatedAt"
    @refresh="reload"
  >
    <template #tools>
      <div class="act-chips" role="group" aria-label="按线程状态筛选">
        <button type="button" class="act-chip" :class="{ 'is-active': stateFilter === '' }" @click="setStateFilter('')">
          全部<span class="act-chip__count">{{ rowsAll.length }}</span>
        </button>
        <button
          v-for="opt in stateOptions"
          :key="opt.state"
          type="button"
          class="act-chip"
          :class="{ 'is-active': stateFilter === opt.state }"
          @click="setStateFilter(opt.state)"
        >
          {{ opt.state }}<span class="act-chip__count">{{ opt.count }}</span>
        </button>
      </div>
      <ElButton size="small" @click="exportCsv">导出 CSV</ElButton>
    </template>
    <div v-if="threadDiff" class="act-thread-diff">
      <span class="act-thread-diff__title">与上次快照对比</span>
      <span class="act-diff-chip is-added">新增 {{ threadDiff.added.length }}</span>
      <span class="act-diff-chip is-removed">消失 {{ threadDiff.removedCount }}</span>
      <span class="act-diff-chip is-flipped">状态翻转 {{ threadDiff.flipped.length }}</span>
      <span class="act-diff-chip" :class="{ 'is-blocked': threadDiff.stillBlocked.length }">
        持续 BLOCKED {{ threadDiff.stillBlocked.length }}
      </span>
    </div>
    <div class="act-table-wrap">
      <ReTable
        :data="tableRows"
        :columns="columns"
        :virtual-scroll="true"
        :size="actuatorTableSize"
        :pagination="false"
        :toolbar="false"
        :settings="{ border: false }"
        :layout-table="{ fill: true }"
        class="act-table"
        @row-click="openStack"
      >
        <template #col-name="{ row }">
          <span class="act-thread__name">{{ row.name }}</span>
          <span v-if="rowDiffTag(String(row.name))" class="act-diff-tag" :class="`is-${rowDiffTag(String(row.name))}`">
            {{ rowDiffTagText(String(row.name)) }}
          </span>
        </template>
        <template #col-state="{ row }">
          <ReTag :type="threadStateTypeOfRow(row)" effect="light" round>{{ row.state }}</ReTag>
        </template>
        <template #col-daemon="{ row }">{{ row.daemon ? "是" : "否" }}</template>
        <template #col-blockedCount="{ row }">{{ blockedText(row) }}</template>
        <template #col-waitedCount="{ row }">{{ waitedText(row) }}</template>
      </ReTable>
      <ActTablePager v-model:page="page" v-model:page-size="pageSize" :total="total" />
    </div>

    <ElDrawer v-model="stackVisible" :title="stackRow ? `线程栈 · ${stackRow.name}` : '线程栈'" size="560px" class="act-stack-drawer">
      <div v-if="stackRow" class="act-stack">
        <div class="act-stack__meta">
          <ReTag :type="threadStateType(stackRow.state)" effect="light" round>{{ stackRow.state }}</ReTag>
          <span>守护：{{ stackRow.daemon ? "是" : "否" }}</span>
          <span>阻塞：{{ blockedText(stackRow) }}</span>
          <span>等待：{{ waitedText(stackRow) }}</span>
        </div>
        <div class="act-stack__ops">
          <ElButton size="small" :disabled="!stackRow.stack.length" @click="copyStack">复制全部栈帧</ElButton>
        </div>
        <ol v-if="stackRow.stack.length" class="act-stack__frames">
          <li v-for="(frame, index) in stackRow.stack" :key="index" class="act-stack__frame">
            <span class="act-stack__idx">{{ index + 1 }}</span>
            <span class="act-stack__cls">{{ frame }}</span>
          </li>
        </ol>
        <div v-else class="act-stack__empty">该线程没有 Java 栈帧（可能是外部原生线程）。</div>
      </div>
    </ElDrawer>
  </TabShell>
</template>

<script setup lang="ts" name="ActuatorThreadsView">
/**
 * 线程快照页签。
 *
 * <p>ReTable 的插槽 row 是宽类型 {@code Record<string, unknown>}，所以「状态取配色」
 * 「次数拼文案」都在 script 里收窄，不在模板里堆 {@code as any}。</p>
 */
import { computed, ref, watch } from "vue";
import { ElButton, ElDrawer, ElMessage } from "element-plus";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import TabShell from "../TabShell.vue";
import ActTablePager from "../ActTablePager.vue";
import { csvStamp, exportRowsToCsv } from "../csvExport";
import { useActuatorPanel } from "../useActuatorPanel";
import { actuatorTableSize, useActuatorPager } from "../useActuatorTable";
import {
  blockedText,
  diffSetsOf,
  diffThreadSnapshots,
  mapThreadRows,
  rowDiffTagOf,
  rowDiffTagTextOf,
  threadStateType,
  threadStateTypeOfRow,
  waitedText,
  type RawThread,
  type ThreadDiff,
  type ThreadRow,
} from "./threadSnapshot";

const { data, loading, error, errorKind, keyword, updatedAt, reload, hit } = useActuatorPanel("threaddump");

/** 全量行（只做映射，不过滤）：状态 chips 的计数也来自这里 */
const rowsAll = computed<ThreadRow[]>(() => mapThreadRows(data.value?.threads as RawThread[] | undefined));

/* ---------- 快照对比：连续两次成功快照的差异（新增 / 消失 / 状态翻转 / 持续阻塞） ---------- */

const threadDiff = ref<ThreadDiff | null>(null);

/** 上一次成功快照（对比基线；首帧只入基线不出差异） */
const prevThreads = ref<ThreadRow[]>([]);

watch(rowsAll, (list) => {
  if (!data.value) return; // 失败清场后的空数据不参与对比
  threadDiff.value = diffThreadSnapshots(prevThreads.value, list);
  prevThreads.value = list;
});

/** 差异集合（行内标签查表用） */
const diffSets = computed(() => diffSetsOf(threadDiff.value));

/** 行内差异标签类型（空串 = 无） */
function rowDiffTag(name: string): string {
  return rowDiffTagOf(name, diffSets.value);
}

/** 行内差异标签文案 */
function rowDiffTagText(name: string): string {
  return rowDiffTagTextOf(name, diffSets.value);
}

/* ---------- 快捷状态筛选：查死锁时点 BLOCKED 直达，不用输关键字 ---------- */

/** 选中的状态（空串 = 全部；再点一次取消） */
const stateFilter = ref("");

/** 按数量倒序的状态选项（快照里没出现的状态不摆出来） */
const stateOptions = computed<{ state: string; count: number }[]>(() => {
  const counts = new Map<string, number>();
  rowsAll.value.forEach((row) => counts.set(row.state, (counts.get(row.state) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([state, count]) => ({ state, count }));
});

const rows = computed<ThreadRow[]>(() =>
  rowsAll.value
    .filter((row) => !stateFilter.value || row.state === stateFilter.value)
    .filter((row) => hit(row.name, row.state, row.top)),
);

/** 点已选中的 chip = 取消筛选（回到全部） */
function setStateFilter(state: string): void {
  stateFilter.value = stateFilter.value === state ? "" : state;
}

/** 导出当前过滤结果（全量，非当前页） */
function exportCsv(): void {
  exportRowsToCsv(
    `actuator-threads-${csvStamp()}.csv`,
    ["线程", "状态", "守护", "阻塞", "等待", "栈顶"],
    rows.value.map((row) => [row.name, row.state, row.daemon ? "是" : "否", blockedText(row), waitedText(row), row.top]),
  );
  ElMessage.success(`已导出 ${rows.value.length} 行`);
}

const { page, pageSize, total, pagedRows, resetPage } = useActuatorPager(rows);
watch(keyword, resetPage);
watch(stateFilter, resetPage);

/** ReTable 的行类型是宽类型；一次性转换，避免模板里到处 as any */
const tableRows = computed(() => pagedRows.value as unknown as Record<string, unknown>[]);

const columns: ReTableColumn[] = [
  { prop: "name", label: "线程", minWidth: 240, fixed: "left", showOverflowTooltip: true, slot: "name" },
  { prop: "state", label: "状态", width: 120, align: "center", slot: "state" },
  { prop: "daemon", label: "守护", width: 70, align: "center", slot: "daemon" },
  { prop: "blockedCount", label: "阻塞", width: 120, align: "center", slot: "blockedCount" },
  { prop: "waitedCount", label: "等待", width: 120, align: "center", slot: "waitedCount" },
  { prop: "top", label: "栈顶", minWidth: 320, showOverflowTooltip: true },
];

/* ---------- 完整栈抽屉 ---------- */

const stackVisible = ref(false);
const stackRow = ref<ThreadRow | null>(null);

/** 行点击：展示该线程的完整调用栈（数据来自本次快照，不再发请求） */
function openStack(row: Record<string, unknown>): void {
  stackRow.value = row as unknown as ThreadRow;
  stackVisible.value = true;
}

/** 复制完整栈：优先 Clipboard API，非安全上下文回落到隐藏 textarea */
async function copyStack(): Promise<void> {
  const row = stackRow.value;
  if (!row) return;
  const text = `${row.name} [${row.state}]\n` + row.stack.map((frame, index) => `${index + 1}. ${frame}`).join("\n");
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    ElMessage.success("已复制完整栈");
  } catch {
    ElMessage.error("复制失败，请手动选择栈帧复制");
  }
}
</script>
