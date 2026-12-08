<!--
  采集结果全文检索：keyword 走后端内嵌 Lucene 索引，匹配业务主键、抓取地址与 payload
  的全部单元格文本；索引未启用或损坏时后端自动降级为数据库 LIKE 模糊查询，本页无感知。
  检索可跨流程命中，没有稳定 schema，固定列展示，字段值在「详情」里看。
  查询条件走 ReTable 内置搜索区（ReSearch）：输入框里的值是草稿，只有点「查询」才取数。
-->
<script setup lang="ts">
import { computed, onActivated, ref } from "vue";
import { useRoute } from "vue-router";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import { deleteRecord, listFlows, rebuildSearchIndex, searchRecords } from "../api/collectApi";
import { COLLECT_ACTIONS } from "../constants/actionColumns";
import { confirmAction, errText, useCollectView } from "../composables/useCollectView";
import { TASK_NO_PLACEHOLDER, ensureTaskNos, taskNoOf } from "../utils/taskLabel";
import type { RePageResult, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from "@repo/ui/re-table";
import type { CollectFlow, CollectRecord } from "../types/collect";

defineOptions({ name: "CollectRecordSearch" });

const flows = ref<CollectFlow[]>([]);
/** 最近一次检索的命中总数与关键词（搜索框里的草稿值不算数） */
const total = ref(0);
const lastKeyword = ref("");
const submittedScope = ref<{ flowId?: unknown; taskId?: unknown }>({});
/** 空表时的解释文案（loadResults 每次取数后刷新） */
const emptyHint = ref("输入关键词后检索采集结果");

const detailVisible = ref(false);
const detail = ref<CollectRecord | null>(null);
const rebuilding = ref(false);
const tableRef = ref<{ reload: () => void; goto: (page?: number) => void } | null>(null);

const query = ref<{ page: number; pageSize: number }>({ page: 1, pageSize: 20 });
const route = useRoute();
/** 内置搜索区的草稿值，点「查询」时由 ReTable 合并进 loader 的 params */
const searchModel = ref<Record<string, unknown>>({
  keyword: "",
  collectRecordFlowId: typeof route.query.flowId === "string" ? route.query.flowId : "",
  collectRecordTaskId: typeof route.query.taskId === "string" ? route.query.taskId : "",
});

const { reload: reloadFlows } = useCollectView(async () => {
  flows.value = (await listFlows()) ?? [];
});

/** keep-alive 命中后挂载只跑一次，重进页面靠激活钩子刷新流程下拉与结果 */
let firstActivation = true;
onActivated(() => {
  if (firstActivation) {
    firstActivation = false;
    return;
  }
  void reloadFlows();
  tableRef.value?.reload();
});

const flowOptions = computed(() =>
  flows.value.map(item => ({
    label: String(item.collectFlowName ?? item.collectFlowId),
    value: String(item.collectFlowId),
  })),
);

/** 流程名：取不到时明确占位，不把流程 ID 当名称显示 */
function flowNameOf(flowId: unknown): string {
  const id = String(flowId ?? "");
  if (!id) {
    return "—";
  }
  return flows.value.find(item => String(item.collectFlowId) === id)?.collectFlowName || "流程信息不可用";
}

/** 运行编号映射：检索结果同样只下发 taskId，按页补成业务编号 */
const taskNos = ref<Record<string, string>>({});

async function refreshTaskNos(rows: unknown[]): Promise<void> {
  const ids = [...new Set(rows
    .map(row => Number((row as CollectRecord | null)?.collectRecordTaskId))
    .filter(id => Number.isFinite(id) && id > 0))];
  const missing = ids.filter(id => !taskNos.value[String(id)]);
  if (!missing.length) {
    return;
  }
  await ensureTaskNos(missing).catch(() => undefined);
  const next = { ...taskNos.value };
  for (const id of missing) {
    const no = taskNoOf(id);
    if (no) {
      next[String(id)] = no;
    }
  }
  taskNos.value = next;
}

/** 运行编号：没映射到就显示占位文案 */
function taskNoLabel(taskId: unknown): string {
  return taskNos.value[String(taskId ?? "")] || TASK_NO_PLACEHOLDER;
}

/** 内置搜索区：必须是 computed，流程下拉的选项要跟着流程列表刷新 */
const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "全文检索采集结果",
  filters: [
    {
      key: "keyword",
      label: "关键词",
      type: "input",
      placeholder: "业务主键 / 来源地址 / 任意字段内容，空格分隔多词",
    },
    {
      key: "collectRecordFlowId",
      label: "流程",
      type: "select",
      placeholder: "全部流程",
      options: flowOptions.value,
      attrs: { filterable: true },
    },
    { key: "collectRecordTaskId", label: "运行ID", type: "input", placeholder: "按运行ID（任务ID）过滤" },
  ],
}));

/** 固定列：检索可跨流程命中，没有稳定 schema，动态字段进详情看 */
const columns = computed<ReTableColumn[]>(() => [
  { prop: "collectRecordId", label: "记录 ID", width: 90 },
  { prop: "collectRecordFlowId", label: "流程", width: 140, slot: "flow" },
  { prop: "collectRecordTaskId", label: "运行", width: 190, slot: "task" },
  { prop: "collectRecordNodeId", label: "节点", width: 90, showOverflowTooltip: true },
  { prop: "collectRecordKey", label: "业务主键", width: 150, showOverflowTooltip: true },
  { prop: "collectRecordUrl", label: "来源地址", minWidth: 200, showOverflowTooltip: true },
  { prop: "createTime", label: "采集时间", width: 176 },
  { prop: "action", label: "操作", width: 110, slot: "action", fixed: "right" },
]);

let searchRequest = 0;
async function loadResults({ page, pageSize, params }: ReTableLoadParams): Promise<RePageResult> {
  const request = ++searchRequest;
  submittedScope.value = { flowId: params.collectRecordFlowId, taskId: params.collectRecordTaskId };
  const keyword = String(params.keyword ?? "").trim();
  if (!keyword) {
    total.value = 0;
    lastKeyword.value = "";
    emptyHint.value = "输入关键词后检索采集结果";
    return { total: 0, data: [] };
  }
  const result = await searchRecords(keyword, {
    page,
    pageSize,
    collectRecordFlowId: params.collectRecordFlowId as string | undefined,
    collectRecordTaskId: params.collectRecordTaskId as string | undefined,
  });
  if (request === searchRequest) {
    total.value = result.total;
    lastKeyword.value = keyword;
    emptyHint.value = "没有命中的采集结果";
  }
  const rows = (result.rows ?? []) as unknown as Record<string, unknown>[];
  await refreshTaskNos(rows).catch(() => undefined);
  return { total: result.total, data: rows };
}

/** 点「查询」：ReTable 自己会带新条件重载，本页只负责不在第一页时跳回去 */
function backToFirstPage(): void {
  if (query.value.page !== 1) {
    void tableRef.value?.goto(1);
  }
}

/** 点「重置」：内置搜索区只清值不取数，必须回到第一页重查一次 */
function reloadFromFirstPage(): void {
  void tableRef.value?.goto(1);
}

function showDetail(input: Record<string, unknown>): void {
  detail.value = input as unknown as CollectRecord;
  detailVisible.value = true;
}

async function removeOne(input: Record<string, unknown>): Promise<void> {
  const record = input as unknown as CollectRecord;
  if (!(await confirmAction(`确认删除结果 ${record.collectRecordId}？`, "删除结果"))) {
    return;
  }
  try {
    await deleteRecord(record.collectRecordId);
    msgSuccess("结果已删除");
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  }
}

/** 全量重建索引：存量数据补索引，或索引目录损坏后修复 */
async function rebuild(): Promise<void> {
  if (rebuilding.value) {
    return;
  }
  if (!(await confirmAction("确认全量重建结果全文索引？将扫描整张采集结果表。", "重建索引"))) {
    return;
  }
  rebuilding.value = true;
  try {
    const count = await rebuildSearchIndex();
    msgSuccess(`已重建索引 ${count} 条`);
    tableRef.value?.reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    rebuilding.value = false;
  }
}
</script>

<template>
  <div class="collect-page search-page">
    <!--
      页面只有一张表：没有页头，也没有统计卡。
      表格是 ref 受控的 ReTable（v-model:search-model / loader），筛选走内置 ReSearch，
      重建索引放在表格工具栏，空态由 #empty 插槽接 ReEmpty。
    -->
    <ReTable
      ref="tableRef"
      class="collect-card"
      table-id="collect-record-search"
      :layout-table="{ fill: true }"
      :loader="loadResults"
      :params="query"
      :columns="columns"
      row-key="collectRecordId"
      v-model:page="query.page"
      v-model:page-size="query.pageSize"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :page-sizes="[10, 20, 50, 100]"
      :empty-text="emptyHint"
      stripe
      @search="backToFirstPage"
      @search-reset="reloadFromFirstPage"
    >
      <template #toolbar>
        <span class="collect-hint search-toolbar-hint">
          <template v-if="lastKeyword">
            共 {{ total }} 条命中 · 关键词「{{ lastKeyword }}」
          </template>
          <template v-else>输入关键词后检索（匹配业务主键、来源地址与字段内容全文）</template>
        </span>
        <ReButton
          icon="RefreshRight"
          layout="square"
          size="small"
          :loading="rebuilding"
          tip="全量重建结果全文索引（存量数据补索引）"
          @click="rebuild"/>
      </template>

      <template #flow="{ row }">
        <span class="collect-cell-text" :title="flowNameOf((row as unknown as CollectRecord).collectRecordFlowId)">
          {{ flowNameOf((row as unknown as CollectRecord).collectRecordFlowId) }}
        </span>
      </template>
      <template #task="{ row }">
        <span
          class="collect-cell-mono"
          :class="{ 'is-unavailable': !taskNos[String((row as unknown as CollectRecord).collectRecordTaskId ?? '')] }"
          :title="taskNoLabel((row as unknown as CollectRecord).collectRecordTaskId)"
        >{{ taskNoLabel((row as unknown as CollectRecord).collectRecordTaskId) }}</span>
      </template>

      <template #action="{ row }">
        <ReButton v-bind="COLLECT_ACTIONS.viewResult" layout="square" size="small" @click="showDetail(row)"/>
        <ReButton v-bind="COLLECT_ACTIONS.deleteRecord" layout="square" size="small" @click="removeOne(row)"/>
      </template>

      <!-- 空态：接管 ReTable 的 #empty（未提供时组件回落 el-empty） -->
      <template #empty="{ description }">
        <ReEmpty class="search-empty" :description="description" :image-size="72" />
      </template>
    </ReTable>

    <ReDialog class="collect-result-shell" v-model="detailVisible" title="采集结果详情" width="720px" top="8vh" footer-hidden>
      <dl v-if="detail" class="collect-kv">
        <dt>记录 ID</dt>
        <dd>{{ detail.collectRecordId }}</dd>
        <dt>流程</dt>
        <dd>{{ flowNameOf(detail.collectRecordFlowId) }}</dd>
        <dt>运行</dt>
        <dd><span class="collect-cell-mono">{{ taskNoLabel(detail.collectRecordTaskId) }}</span></dd>
        <dt>节点</dt>
        <dd>{{ detail.collectRecordNodeId || "—" }}</dd>
        <dt>业务主键</dt>
        <dd>{{ detail.collectRecordKey || "—" }}</dd>
        <dt>来源地址</dt>
        <dd>{{ detail.collectRecordUrl || "—" }}</dd>
        <dt>采集时间</dt>
        <dd>{{ detail.createTime || "—" }}</dd>
      </dl>
      <ReTable
        v-if="detail"
        class="collect-detail"
        :data="(detail.cells ?? []) as unknown as Record<string, unknown>[]"
        :columns="[{ prop: 'name', label: '字段', width: 180 }, { prop: 'value', label: '值', showOverflowTooltip: true }]"
        :pagination="false"
        :toolbar="false"
        :layout-table="{ fill: true }"
        empty-text="该结果没有字段"
      />
    </ReDialog>
  </div>
</template>

<style scoped>
/*
 * 外壳只保留一张表 + 一个详情弹窗；公共类（collect-page / collect-card /
 * collect-hint / collect-kv）在 styles/collect.css，颜色圆角用 koi 令牌。
 */
.search-page {
  gap: var(--gap-md, 12px);
}

/* ===== 工具条提示 ===== */
.search-toolbar-hint {
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

/* ===== 空态：ReEmpty 自带大留白，这里收一点，别把表格撑太高 ===== */
.search-empty {
  padding: 8px 0;
}

/* ===== 详情弹窗里的字段表 ===== */
.collect-detail {
  margin-top: 10px;
  padding: 0;
  border: none;
  box-shadow: none;
  border-radius: var(--radius-md);
}

.collect-detail :deep(.re-table__toolbar-row) {
  display: none;
}
</style>
