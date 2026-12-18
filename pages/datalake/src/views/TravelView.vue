<script setup lang="ts">
/**
 * 时间回溯查看页（`/datalake/travel`）。
 *
 * 数据来自 `spring-support-travel-starter` 的 `/v2/travel/**`：原始行记录（数据库变更、
 * 数据湖事件）、逐列差异、行版本链、回滚预览（只读）、分片盘点与清理入口。
 */
import { computed, onMounted, ref } from "vue";
import { ElAlert, ElDatePicker, ElDrawer, ElEmpty, ElMessageBox, ElTag } from "element-plus";
import { msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { travelApi } from "../api/travelApi";
import type {
  TravelCapture,
  TravelCleanPlan,
  TravelOverview,
  TravelRecord,
  TravelRollbackPlan,
  TravelShardStat,
} from "../api/travelApi";

defineOptions({ name: "DatalakeTravel" });

const overview = ref<TravelOverview | null>(null);
const rows = ref<TravelRecord[]>([]);
const shardStats = ref<TravelShardStat[]>([]);
const loading = ref(false);
const exporting = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);

const kind = ref("");
const database = ref("");
const table = ref("");
const op = ref("");
const keyword = ref("");
const ingestFrom = ref("");
const ingestTo = ref("");

const pageNum = ref(1);
const pageSize = ref(20);
const total = ref(0);
const totalPages = ref(0);

const detailRow = ref<TravelRecord | null>(null);
const detailOpen = computed({
  get: () => detailRow.value !== null,
  set: (open: boolean) => {
    if (!open) detailRow.value = null;
  },
});
const versions = ref<TravelRecord[]>([]);
const versionsOpen = ref(false);
const versionsLoading = ref(false);
const rollbackPlan = ref<TravelRollbackPlan | null>(null);
const rollbackOpen = ref(false);
const rollbackLoading = ref(false);
const shardsOpen = ref(false);
const cleanOpen = ref(false);
const cleanPlans = ref<TravelCleanPlan[]>([]);
const cleaning = ref(false);
const capturesOpen = ref(false);
const captures = ref<TravelCapture[]>([]);
const capturesLoading = ref(false);

const KIND_OPTIONS = [
  { label: "全部", value: "" },
  { label: "数据库变更", value: "db-change" },
  { label: "数据湖事件", value: "datalake-event" },
];
const OP_OPTIONS = [
  { label: "全部", value: "" },
  { label: "新增", value: "INSERT" },
  { label: "修改", value: "UPDATE" },
  { label: "删除", value: "DELETE" },
];

const columns: ReTableColumn[] = [
  { prop: "seq", label: "位点", width: 100, align: "right" },
  { prop: "kind", label: "类型", width: 130 },
  { prop: "database", label: "库", minWidth: 110, showOverflowTooltip: true },
  { prop: "table", label: "表", minWidth: 130, showOverflowTooltip: true },
  { prop: "op", label: "操作", width: 90, slot: "op" },
  { prop: "pkHash", label: "主键指纹", width: 120, slot: "pk" },
  { prop: "changed", label: "变更列", minWidth: 200, slot: "changed" },
  { prop: "eventTime", label: "源端时间", width: 165, slot: "eventTime" },
  { prop: "ingestTime", label: "落库时间", width: 165, slot: "ingestTime" },
  { prop: "action", label: "操作", width: 130, slot: "action", fixed: "right" },
];

const shardLabel = computed(() => overview.value?.shardKey ?? "—");

/**
 * 毫秒时间格式化。
 *
 * @param ms 毫秒（0/空显示占位）
 */
function formatTs(ms?: number): string {
  if (!ms || ms <= 0) {
    return "—";
  }
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * 日期选择值（本地 YYYY-MM-DDTHH:mm:ss）转毫秒。
 *
 * @param value 文本
 */
function toMillis(value: string): number | undefined {
  const text = value.trim();
  if (!text) {
    return undefined;
  }
  const parsed = new Date(text).getTime();
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 变更列摘要（列名列表）。
 *
 * @param row 记录
 */
function changedText(row: TravelRecord): string {
  const columnsChanged = Object.keys(row.changed ?? {});
  if (columnsChanged.length === 0) {
    return row.kind === "datalake-event" ? "载荷" : "—";
  }
  return `${columnsChanged.length} 列：${columnsChanged.join("、")}`;
}

/**
 * 操作标签类型（成功/警告/危险）。
 *
 * @param value 操作
 */
function opTagType(value?: string): "success" | "warning" | "danger" | "info" {
  if (value === "INSERT") return "success";
  if (value === "UPDATE") return "warning";
  if (value === "DELETE") return "danger";
  return "info";
}

/**
 * 错误文案。
 *
 * @param error 异常
 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 加载总览与分片。
 */
async function loadOverview(): Promise<void> {
  try {
    overview.value = await travelApi.overview();
    notEnabled.value = false;
    shardStats.value = await travelApi.shards().catch(() => []);
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404) {
      notEnabled.value = true;
      overview.value = null;
    } else {
      loadError.value = errorText(error);
    }
  }
}

/**
 * 查询当前页。
 *
 * @param resetPage 是否回到第 1 页
 */
async function query(resetPage: boolean | MouseEvent = true): Promise<void> {
  if (loading.value) {
    return;
  }
  loading.value = true;
  loadError.value = "";
  if (resetPage !== false) {
    pageNum.value = 1;
  }
  try {
    const page = await travelApi.changes({
      kind: kind.value || undefined,
      database: database.value.trim() || undefined,
      table: table.value.trim() || undefined,
      op: op.value || undefined,
      keyword: keyword.value.trim() || undefined,
      ingestFrom: toMillis(ingestFrom.value),
      ingestTo: toMillis(ingestTo.value),
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    });
    rows.value = page.rows;
    total.value = page.total;
    totalPages.value = page.totalPages;
    pageNum.value = page.pageNum;
    pageSize.value = page.pageSize;
    if (page.total > 0 && page.pageNum > page.totalPages) {
      pageNum.value = page.totalPages;
      await query(false);
      return;
    }
    notEnabled.value = false;
    await loadOverview();
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

/**
 * 重置筛选并查询。
 */
function reset(): void {
  kind.value = "";
  database.value = "";
  table.value = "";
  op.value = "";
  keyword.value = "";
  ingestFrom.value = "";
  ingestTo.value = "";
  void query(true);
}

/**
 * 翻页。
 *
 * @param next 目标页
 */
function onPageChange(next: number): void {
  pageNum.value = next;
  void query(false);
}

/**
 * 切换每页条数。
 *
 * @param next 条数
 */
function onPageSizeChange(next: number): void {
  pageSize.value = next;
  pageNum.value = 1;
  void query(false);
}

/**
 * 打开行版本链。
 *
 * @param row 记录
 */
async function openVersions(row: TravelRecord): Promise<void> {
  if (!row.database || !row.table || !row.pkHash) {
    msgError("该记录缺少库/表/主键指纹，无法查看版本链");
    return;
  }
  versionsOpen.value = true;
  versionsLoading.value = true;
  try {
    versions.value = await travelApi.rowVersions(row.database, row.table, row.pkHash);
  } catch (error) {
    msgError(errorText(error));
    versions.value = [];
  } finally {
    versionsLoading.value = false;
  }
}

/**
 * 打开回滚预览（只读，不执行）。
 *
 * @param row 记录
 */
async function openRollback(row: TravelRecord): Promise<void> {
  if (!row.database || !row.table || !row.pkHash) {
    msgError("该记录缺少库/表/主键指纹，无法生成回滚计划");
    return;
  }
  rollbackOpen.value = true;
  rollbackLoading.value = true;
  rollbackPlan.value = null;
  try {
    rollbackPlan.value = await travelApi.rollback(row.database, row.table, row.pkHash);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    rollbackLoading.value = false;
  }
}

/**
 * 打开清理预览。
 */
async function openClean(): Promise<void> {
  cleanOpen.value = true;
  try {
    cleanPlans.value = await travelApi.plan();
  } catch (error) {
    msgError(errorText(error));
    cleanPlans.value = [];
  }
}

/**
 * 执行清理（二次确认）。
 */
async function runClean(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      "将按清理策略删除超出保留窗口的数据，操作不可撤销。确认继续？",
      "执行清理",
      { type: "warning", confirmButtonText: "执行清理", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  cleaning.value = true;
  try {
    await travelApi.clean();
    msgSuccess("清理已执行");
    cleanOpen.value = false;
    await query(false);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    cleaning.value = false;
  }
}

/**
 * 打开捕获状态。
 */
async function openCaptures(): Promise<void> {
  capturesOpen.value = true;
  capturesLoading.value = true;
  try {
    const available = await travelApi.captures();
    const status = await travelApi.captureStatus().catch(() => []);
    const running = new Map(status.map((item) => [item.name, item]));
    captures.value = available.map((item) => ({ ...item, ...(running.get(item.name) ?? {}) }));
  } catch (error) {
    msgError(errorText(error));
    captures.value = [];
  } finally {
    capturesLoading.value = false;
  }
}

/**
 * JSON 美化（空值占位）。
 *
 * @param value 任意值
 */
function pretty(value: unknown): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

/**
 * 导出当前页为 CSV（前端导出，不依赖后端导出端点）。
 */
function exportCsv(): void {
  if (rows.value.length === 0) {
    msgError("当前没有可导出的记录");
    return;
  }
  exporting.value = true;
  try {
    const header = "seq,kind,database,table,op,pkHash,changed,eventTime,ingestTime,traceId\n";
    const body = rows.value
      .map((row) =>
        [
          row.seq,
          row.kind,
          row.database ?? "",
          row.table ?? "",
          row.op ?? "",
          row.pkHash ?? "",
          changedText(row),
          formatTs(row.eventTime),
          formatTs(row.ingestTime),
          row.traceId ?? "",
        ]
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\n");
    const blob = new Blob([`\uFEFF${header}${body}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "travel-history.csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    msgSuccess("当前页已导出");
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  void (async () => {
    await loadOverview();
    loading.value = true;
    try {
      await query(true);
    } finally {
      loading.value = false;
      bootstrapped.value = true;
    }
  })();
});
</script>

<template>
  <div class="dl-tv data-workspace data-console" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">时间回溯<small>原始行记录与数据变更历史；回滚只做预览</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新" show-text :loading="loading" @click="query">刷新</ReButton>
        <ReButton size="small" icon="Files" tip="查看物理分片" show-text @click="shardsOpen = true">分片</ReButton>
        <ReButton size="small" icon="Bell" tip="查看变更捕获状态" show-text @click="openCaptures">捕获</ReButton>
        <ReButton size="small" icon="Delete" tip="清理预览与执行" show-text @click="openClean">清理</ReButton>
        <ReButton size="small" icon="Download" tip="导出当前页" show-text :loading="exporting" @click="exportCsv">导出</ReButton>
      </div>
    </div>

    <div class="dl-tv-body">
      <div class="dl-tv-card">
        <ElAlert
          v-if="notEnabled"
          type="info"
          :closable="false"
          show-icon
          title="时间回溯未启用"
          description="宿主需装配 spring-support-travel-starter（并配置存储/数据源）；启用后本页自动加载真实记录。"
        />
        <template>
          <div class="dl-tv-overview">
            <div class="dl-tv-stat">
              <span class="dl-tv-stat__label">引擎</span>
              <span class="dl-tv-stat__value">{{ overview?.engine ?? "—" }}</span>
            </div>
            <div class="dl-tv-stat">
              <span class="dl-tv-stat__label">最大位点</span>
              <span class="dl-tv-stat__value">{{ overview?.maxSeq ?? "—" }}</span>
            </div>
            <div class="dl-tv-stat">
              <span class="dl-tv-stat__label">记录总数</span>
              <span class="dl-tv-stat__value">{{ overview?.total ?? "—" }}</span>
            </div>
            <div class="dl-tv-stat">
              <span class="dl-tv-stat__label">分片粒度</span>
              <span class="dl-tv-stat__value">{{ shardLabel }}</span>
            </div>
            <div class="dl-tv-shards">
              <span class="dl-tv-stat__label">分片</span>
              <span class="dl-tv-tags">
                <ElTag v-for="shard in overview?.shardTables ?? []" :key="shard" size="small">{{ shard }}</ElTag>
                <span v-if="!(overview?.shardTables ?? []).length" class="dl-tv-muted">暂无（写入后自动创建）</span>
              </span>
            </div>
          </div>

          <div class="dl-tv-filters">
            <label class="dl-tv-field">类型
              <select v-model="kind" class="dl-tv-select" aria-label="记录类型">
                <option v-for="item in KIND_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
            </label>
            <label class="dl-tv-field">库
              <input v-model="database" class="dl-tv-input" placeholder="全部" aria-label="库名" />
            </label>
            <label class="dl-tv-field">表
              <input v-model="table" class="dl-tv-input" placeholder="全部" aria-label="表名" />
            </label>
            <label class="dl-tv-field">操作
              <select v-model="op" class="dl-tv-select" aria-label="操作类型">
                <option v-for="item in OP_OPTIONS" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
            </label>
            <label class="dl-tv-field">关键字
              <input v-model="keyword" class="dl-tv-input" placeholder="载荷/行像" aria-label="关键字" />
            </label>
            <label class="dl-tv-field">落库从
              <ElDatePicker v-model="ingestFrom" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限" class="dl-tv-date" />
            </label>
            <label class="dl-tv-field">落库到
              <ElDatePicker v-model="ingestTo" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" format="YYYY-MM-DD HH:mm:ss" placeholder="不限" class="dl-tv-date" />
            </label>
            <span class="dl-tv-filter-actions">
              <ReButton size="small" type="primary" icon="Search" tip="查询" show-text :loading="loading" @click="query">查询</ReButton>
              <ReButton size="small" icon="RefreshLeft" tip="重置筛选" show-text @click="reset">重置</ReButton>
            </span>
          </div>

          <div v-if="notEnabled" class="dl-tv-failed">
            <ElEmpty description="尚未接入时间回溯后端" :image-size="80">
              <p class="dl-tv-failed-reason">部署 spring-support-travel-starter 后刷新即可查看变更历史</p>
            </ElEmpty>
          </div>
          <div v-else-if="bootstrapped && loadError" class="dl-tv-failed">
            <ElEmpty description="时间回溯暂时不可用" :image-size="80">
              <p class="dl-tv-failed-reason">{{ loadError }}</p>
              <ReButton size="small" icon="Refresh" tip="重试" show-text @click="query">重试</ReButton>
            </ElEmpty>
          </div>
          <div v-else-if="!bootstrapped" class="dl-tv-skeleton" role="status" aria-busy="true" aria-label="加载中">
            <div class="dl-tv-skel-row"></div><div class="dl-tv-skel-row"></div><div class="dl-tv-skel-row"></div>
          </div>
          <ReTable
            v-else
            class="dl-tv-table"
            table-id="datalake-travel"
            :loading="loading"
            :layout-table="{ fill: true }"
            :data="rows"
            :columns="columns"
            :pagination="false"
          >
            <template #toolbar>
              <span class="dl-tv-hint">命中 {{ total }} 条 · 第 {{ pageNum }} / {{ totalPages || 1 }} 页</span>
              <span class="dl-tv-pager">
                <ReButton size="small" icon="ArrowLeft" tip="上一页" aria-label="上一页" :disabled="loading || pageNum <= 1" @click="onPageChange(pageNum - 1)" />
                <ReButton size="small" icon="ArrowRight" tip="下一页" aria-label="下一页" :disabled="loading || !totalPages || pageNum >= totalPages" @click="onPageChange(pageNum + 1)" />
                <label class="dl-tv-page-size">每页
                  <select :value="pageSize" class="dl-tv-page-select" aria-label="每页条数" @change="onPageSizeChange(Number(($event.target as HTMLSelectElement).value))">
                    <option :value="10">10</option>
                    <option :value="20">20</option>
                    <option :value="50">50</option>
                  </select>
                </label>
              </span>
            </template>
            <template #op="{ row }">
              <ElTag size="small" :type="opTagType(row.op)">{{ row.op || "—" }}</ElTag>
            </template>
            <template #pk="{ row }">
              <span class="dl-tv-mono">{{ (row.pkHash || "—").slice(0, 10) }}</span>
            </template>
            <template #changed="{ row }">
              <span>{{ changedText(row as TravelRecord) }}</span>
            </template>
            <template #eventTime="{ row }">
              <span class="dl-tv-mono">{{ formatTs(row.eventTime) }}</span>
            </template>
            <template #ingestTime="{ row }">
              <span class="dl-tv-mono">{{ formatTs(row.ingestTime) }}</span>
            </template>
            <template #action="{ row }">
              <span class="dl-tv-actions">
                <ReButton size="small" icon="View" tip="查看详情" aria-label="查看详情" @click="detailRow = row as TravelRecord" />
                <ReButton size="small" icon="Tickets" tip="行版本链" aria-label="行版本链" @click="openVersions(row as TravelRecord)" />
                <ReButton size="small" icon="RefreshLeft" tip="回滚预览" aria-label="回滚预览" @click="openRollback(row as TravelRecord)" />
              </span>
            </template>
            <template #empty>
              <ReEmpty layout="modern" description="当前条件下没有变更记录" />
            </template>
          </ReTable>
        </template>
      </div>
    </div>

    <ElDrawer v-model="detailOpen" title="记录详情" size="560px">
      <template v-if="detailRow">
        <dl class="dl-tv-detail">
          <div><dt>位点</dt><dd>{{ detailRow.seq }}</dd></div>
          <div><dt>类型</dt><dd>{{ detailRow.kind }}</dd></div>
          <div><dt>库.表</dt><dd>{{ detailRow.database || "—" }}.{{ detailRow.table || "—" }}</dd></div>
          <div><dt>操作</dt><dd>{{ detailRow.op || "—" }}</dd></div>
          <div><dt>主键指纹</dt><dd class="dl-tv-mono">{{ detailRow.pkHash || "—" }}</dd></div>
          <div><dt>追踪</dt><dd>{{ detailRow.traceId || "—" }}</dd></div>
          <div><dt>源端时间</dt><dd>{{ formatTs(detailRow.eventTime) }}</dd></div>
          <div><dt>落库时间</dt><dd>{{ formatTs(detailRow.ingestTime) }}</dd></div>
        </dl>
        <h4>变更前</h4>
        <pre class="dl-tv-json">{{ pretty(detailRow.before) }}</pre>
        <h4>变更后</h4>
        <pre class="dl-tv-json">{{ pretty(detailRow.after) }}</pre>
        <h4>逐列差异</h4>
        <pre class="dl-tv-json">{{ pretty(detailRow.changed) }}</pre>
        <h4>载荷</h4>
        <pre class="dl-tv-json">{{ pretty(detailRow.payload) }}</pre>
        <div class="dl-tv-detail-actions">
          <ReButton size="small" icon="Tickets" tip="行版本链" show-text @click="openVersions(detailRow)">行版本链</ReButton>
          <ReButton size="small" icon="RefreshLeft" tip="回滚预览" show-text @click="openRollback(detailRow)">回滚预览</ReButton>
        </div>
      </template>
    </ElDrawer>

    <ElDrawer v-model="versionsOpen" title="行版本链" size="620px">
      <p v-if="versionsLoading" class="dl-tv-note">加载中…</p>
      <div>
        <ReTable
          table-id="travel-versions"
          :data="versions"
          :pagination="false"
          :columns="[
            { prop: 'seq', label: '位点', width: 90, align: 'right' },
            { prop: 'op', label: '操作', width: 90 },
            { prop: 'ingestTime', label: '落库时间', width: 165 },
            { prop: 'action', label: '操作', width: 90, slot: 'action' },
          ]"
        >
          <template #action="{ row }">
            <ReButton size="small" icon="View" tip="查看该版本" aria-label="查看该版本" @click="detailRow = row as TravelRecord" />
          </template>
        </ReTable>
      </div>
    </ElDrawer>

    <ElDrawer v-model="rollbackOpen" title="回滚预览（只读）" size="720px">
      <p v-if="rollbackLoading" class="dl-tv-note">正在生成回滚计划…</p>
      <div>
        <ElEmpty v-if="!rollbackLoading && !rollbackPlan" description="未生成回滚计划" :image-size="80" />
        <template v-else-if="rollbackPlan">
          <p class="dl-tv-note">
            共 {{ rollbackPlan.versions }} 个版本，生成 {{ rollbackPlan.operations.length }} 条反做操作；
            SQL 仅预览，参数以 <code>?</code> 绑定，执行需在业务侧确认。
          </p>
          <div v-for="item in rollbackPlan.operations" :key="`${item.seq}-${item.op}`" class="dl-tv-op">
            <div class="dl-tv-op-head">
              <ElTag size="small" :type="opTagType(item.op)">{{ item.op }}</ElTag>
              <span class="dl-tv-mono">位点 {{ item.seq }}</span>
              <span class="dl-tv-muted">{{ item.database || "—" }}.{{ item.table || "—" }}</span>
            </div>
            <pre v-if="item.sql" class="dl-tv-json">{{ item.sql }}</pre>
            <pre v-else class="dl-tv-json dl-tv-json--warn">该操作无法生成 SQL（表/列为空或标识符非法）</pre>
            <pre v-if="item.params?.length" class="dl-tv-json">参数：{{ pretty(item.params) }}</pre>
          </div>
        </template>
      </div>
    </ElDrawer>

    <ElDrawer v-model="shardsOpen" title="物理分片" size="560px">
      <ReTable
        table-id="travel-shards"
        :data="shardStats"
        :pagination="false"
        :columns="[
          { prop: 'shard', label: '分片', minWidth: 220 },
          { prop: 'count', label: '行数', width: 100, align: 'right' },
          { prop: 'earliest', label: '最早落库', width: 165, slot: 'earliest' },
          { prop: 'latest', label: '最晚落库', width: 165, slot: 'latest' },
        ]"
      >
        <template #earliest="{ row }">{{ formatTs(row.earliest) }}</template>
        <template #latest="{ row }">{{ formatTs(row.latest) }}</template>
        <template #empty><ReEmpty layout="modern" description="还没有分片" /></template>
      </ReTable>
    </ElDrawer>

    <ElDrawer v-model="cleanOpen" title="清理预览与执行" size="560px">
      <p class="dl-tv-note">
        清理策略与备份保留一致（保留天数 / 最大条数），由后端
        <code>plugin.travel.clean.*</code> 配置；预览只读，执行不可撤销。
      </p>
      <ReTable
        table-id="travel-clean-plan"
        :data="cleanPlans"
        :pagination="false"
        :columns="[
          { prop: 'provider', label: '提供方', minWidth: 160 },
          { prop: 'cleanable', label: '可清理', width: 120, align: 'right' },
        ]"
      >
        <template #empty><ReEmpty layout="modern" description="当前策略下没有可清理数据" /></template>
      </ReTable>
      <div class="dl-tv-detail-actions">
        <ReButton size="small" type="danger" icon="Delete" tip="执行清理" show-text :loading="cleaning" @click="runClean">执行清理</ReButton>
      </div>
    </ElDrawer>

    <ElDrawer v-model="capturesOpen" title="变更捕获" size="560px">
      <p v-if="capturesLoading" class="dl-tv-note">加载中…</p>
      <div>
        <ReTable
          table-id="travel-captures"
          :data="captures"
          :pagination="false"
          :columns="[
            { prop: 'name', label: '实现', minWidth: 140 },
            { prop: 'running', label: '状态', width: 110, slot: 'running' },
            { prop: 'position', label: '位点', minWidth: 220, showOverflowTooltip: true },
          ]"
        >
          <template #running="{ row }">
            <ElTag size="small" :type="row.running ? 'success' : 'info'">{{ row.running ? "运行中" : "未运行" }}</ElTag>
          </template>
          <template #empty><ReEmpty layout="modern" description="宿主未装配捕获实现" /></template>
        </ReTable>
        <p class="dl-tv-note">启停与配置在 `/v2/travel/captures/{name}/start|stop`，写操作受令牌/回环闸门保护。</p>
      </div>
    </ElDrawer>
  </div>
</template>

<style scoped src="../styles/travel.css"></style>
