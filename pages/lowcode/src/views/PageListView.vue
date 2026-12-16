<script setup lang="ts">
/**
 * 低代码页面列表。
 *
 * 管理页面的创建、进入设计器、发布/下线、预览与删除；过滤条件与分页走服务端，
 * 避免前端自行截断导致「共 N 个 / 只显示前 M 个」的错位。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import RePagination from "@repo/ui/re-pagination";
import ReDialog from "@repo/ui/re-dialog";
import ReErrorState from "@repo/ui/re-error-state";
import ReSkeleton from "@repo/ui/re-skeleton";
import { Delete, EditPen, Plus, Promotion, Refresh, View } from "@element-plus/icons-vue";
import {
  createPage,
  deletePage,
  listPages,
  LowcodeError,
  publishPage,
  unpublishPage,
} from "../api/lowcodeApi";
import type { LowcodePage, LowcodePageStatus, LowcodePageType } from "../types";

defineOptions({ name: "LowcodePageList" });

const router = useRouter();

const rows = ref<LowcodePage[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);
const keyword = ref("");
const typeFilter = ref<LowcodePageType | "">("");
const statusFilter = ref<LowcodePageStatus | "">("");
const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const busyId = ref("");

const createOpen = ref(false);
const creating = ref(false);
const createForm = ref<{ code: string; name: string; type: LowcodePageType }>({
  code: "",
  name: "",
  type: "PAGE",
});

const typeOptions = [
  { label: "全部类型", value: "" },
  { label: "页面", value: "PAGE" },
  { label: "表单", value: "FORM" },
];

const statusOptions = [
  { label: "全部状态", value: "" },
  { label: "草稿", value: "DRAFT" },
  { label: "已发布", value: "PUBLISHED" },
];

const columns: ReTableColumn[] = [
  { prop: "name", label: "页面名称", minWidth: 180, showOverflowTooltip: true },
  { prop: "code", label: "页面编码", minWidth: 180, showOverflowTooltip: true },
  { prop: "type", label: "类型", width: 100, align: "center", slot: "type" },
  { prop: "status", label: "状态", width: 110, align: "center", slot: "status" },
  { prop: "version", label: "修订", width: 80, align: "center", slot: "version" },
  { prop: "gmtModified", label: "更新时间", width: 180, align: "center", slot: "gmtModified" },
  { prop: "action", label: "操作", width: 260, slot: "action", fixed: "right" },
];

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fmtTime(ts: number): string {
  if (!ts) return "-";
  const d = new Date(ts);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function typeLabel(type: LowcodePageType): string {
  return type === "FORM" ? "表单" : "页面";
}

function statusLabel(status: LowcodePageStatus): string {
  return status === "PUBLISHED" ? "已发布" : "草稿";
}

async function load(targetPage = page.value): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const result = await listPages({
      keyword: keyword.value,
      type: typeFilter.value,
      status: statusFilter.value,
      page: targetPage,
      pageSize: pageSize.value,
    });
    rows.value = result.data ?? [];
    total.value = result.total ?? 0;
    page.value = result.page ?? targetPage;
    notEnabled.value = false;
  } catch (error) {
    if (error instanceof LowcodeError && error.status === 404) {
      notEnabled.value = true;
    } else {
      loadError.value = errorText(error);
    }
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function applyFilters(): void {
  void load(1);
}

function resetFilters(): void {
  keyword.value = "";
  typeFilter.value = "";
  statusFilter.value = "";
  void load(1);
}

function openDesigner(row: LowcodePage): void {
  void router.push(`/lowcode/designer/${row.id}`);
}

function openPreview(row: LowcodePage): void {
  if (!row.publishedVersion) {
    msgError("页面尚未发布，暂无预览");
    return;
  }
  void router.push(`/lowcode/preview/${row.code}`);
}

async function publish(row: LowcodePage): Promise<void> {
  try {
    await message.confirm(`发布「${row.name || row.code}」后立即使用当前草稿对外提供渲染，继续？`, "发布页面", "发布");
  } catch {
    return;
  }
  busyId.value = row.id;
  try {
    await publishPage(row.id);
    msgSuccess("已发布");
    await load();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    busyId.value = "";
  }
}

async function unpublish(row: LowcodePage): Promise<void> {
  try {
    await message.confirm(`下线「${row.name || row.code}」后渲染入口不可用，草稿内容保留。继续？`, "下线页面", "下线");
  } catch {
    return;
  }
  busyId.value = row.id;
  try {
    await unpublishPage(row.id);
    msgSuccess("已下线");
    await load();
  } catch (error) {
    msgError(errorText(error));
  } finally {
    busyId.value = "";
  }
}

async function remove(row: LowcodePage): Promise<void> {
  try {
    await message.confirm(`删除「${row.name || row.code}」？删除后不可恢复。`, "删除页面", "删除");
  } catch {
    return;
  }
  busyId.value = row.id;
  try {
    await deletePage(row.id);
    msgSuccess("已删除");
    const nextPage = rows.value.length === 1 && page.value > 1 ? page.value - 1 : page.value;
    await load(nextPage);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    busyId.value = "";
  }
}

async function submitCreate(): Promise<void> {
  const code = createForm.value.code.trim();
  const name = createForm.value.name.trim();
  if (!code) {
    msgError("请填写页面编码");
    return;
  }
  if (!/^[A-Za-z][A-Za-z0-9_-]{1,127}$/.test(code)) {
    msgError("编码需以字母开头，只允许字母、数字、下划线、短横线（2~128 位）");
    return;
  }
  if (!name) {
    msgError("请填写页面名称");
    return;
  }
  creating.value = true;
  try {
    const created = await createPage({
      code,
      name,
      type: createForm.value.type,
      schema: JSON.stringify({ type: "page", items: [] }),
    });
    msgSuccess("已创建，进入设计器");
    createOpen.value = false;
    createForm.value = { code: "", name: "", type: "PAGE" };
    await load(1);
    openDesigner(created);
  } catch (error) {
    msgError(errorText(error));
  } finally {
    creating.value = false;
  }
}

onMounted(() => {
  void load(1);
});
</script>

<template>
  <div class="lc-page">
    <div class="lc-page__header">
      <div>
        <h2 class="lc-page__title">页面搭建</h2>
        <p class="lc-page__subtitle">可视化编排页面与表单，草稿与发布版本分离；渲染只读取已发布快照</p>
      </div>
      <div class="lc-page__actions">
        <ReButton layout="square" icon="Refresh" tip="刷新" aria-label="刷新" :loading="loading" @click="load(page)"/>
        <ReButton layout="modern" type="primary" :icon="Plus" @click="createOpen = true">新建页面</ReButton>
      </div>
    </div>

    <div class="lc-page__filters">
      <ReInput v-model="keyword" placeholder="搜索名称或编码" aria-label="搜索页面" class="lc-page__keyword"/>
      <ReSelect v-model="typeFilter" :options="typeOptions" aria-label="页面类型" class="lc-page__filter"/>
      <ReSelect v-model="statusFilter" :options="statusOptions" aria-label="页面状态" class="lc-page__filter"/>
      <div class="lc-page__filter-actions">
        <ReButton layout="modern" type="primary" @click="applyFilters">查询</ReButton>
        <ReButton layout="modern" @click="resetFilters">重置</ReButton>
      </div>
    </div>

    <div class="lc-page__meta">
      共 {{ total }} 个页面<span v-if="loading"> · 加载中…</span>
    </div>

    <div class="lc-page__body">
      <ReErrorState
        v-if="notEnabled"
        type="empty"
        title="低代码模块未启用"
        description="后端未装配 spring-support-lowcode-starter，/v2/lowcode/** 返回 404"
      />
      <ReErrorState
        v-else-if="loadError"
        title="列表加载失败"
        :description="loadError"
        retry-text="重试"
        @retry="load(page)"
      />
      <ReSkeleton v-else-if="!bootstrapped" :rows="6" loading animated/>
      <ReTable
        v-else
        table-id="lowcode-pages"
        :columns="columns"
        :data="rows"
        row-key="id"
        v-loading="loading"
        :config="{ pagination: { enable: false } }"
      >
        <template #type="{ row }">
          <ReTag :type="row.type === 'FORM' ? 'warning' : 'primary'" effect="plain">{{ typeLabel(row.type) }}</ReTag>
        </template>
        <template #status="{ row }">
          <ReTag :type="row.status === 'PUBLISHED' ? 'success' : 'info'" effect="plain">{{ statusLabel(row.status) }}</ReTag>
        </template>
        <template #version="{ row }">
          v{{ row.version }}<em v-if="row.publishedVersion" class="lc-page__published-ver">/ 发布 v{{ row.publishedVersion }}</em>
        </template>
        <template #gmtModified="{ row }">
          {{ fmtTime(row.gmtModified) }}
        </template>
        <template #action="{ row }">
          <span class="lc-page__row-actions">
            <ReButton layout="square" type="primary" :icon="EditPen" tip="设计" aria-label="设计" @click="openDesigner(row)"/>
            <ReButton
              layout="square"
              type="success"
              :icon="Promotion"
              tip="发布"
              aria-label="发布"
              :loading="busyId === row.id"
              @click="publish(row)"
            />
            <ReButton
              v-if="row.publishedVersion"
              layout="square"
              :icon="View"
              tip="预览"
              aria-label="预览"
              @click="openPreview(row)"
            />
            <ReButton
              v-if="row.publishedVersion"
              layout="square"
              type="warning"
              icon="Download"
              tip="下线"
              aria-label="下线"
              :loading="busyId === row.id"
              @click="unpublish(row)"
            />
            <ReButton
              layout="square"
              type="danger"
              :icon="Delete"
              tip="删除"
              aria-label="删除"
              :loading="busyId === row.id"
              @click="remove(row)"
            />
          </span>
        </template>
        <template #empty>
          <ReErrorState type="empty" title="还没有页面" description="创建第一个页面，或用表单类型开始收集数据"/>
        </template>
      </ReTable>
    </div>

    <RePagination
      v-if="total > pageSize"
      v-model:current-page="page"
      :page-size="pageSize"
      :total="total"
      layout="prev, pager, next"
      @current-change="(value: number) => load(value)"
    />

    <ReDialog v-model="createOpen" title="新建页面" width="520" layout="modern">
      <div class="lc-create">
        <label class="lc-create__field">
          <span>页面编码</span>
          <ReInput v-model="createForm.code" placeholder="如 landing-2026，创建后不可修改" aria-label="页面编码"/>
        </label>
        <label class="lc-create__field">
          <span>页面名称</span>
          <ReInput v-model="createForm.name" placeholder="如 新品发布页" aria-label="页面名称"/>
        </label>
        <label class="lc-create__field">
          <span>页面类型</span>
          <ReSegmented
            v-model="createForm.type"
            :options="[{ label: '页面', value: 'PAGE' }, { label: '表单', value: 'FORM' }]"
            aria-label="页面类型"
          />
        </label>
      </div>
      <template #footer>
        <div class="lc-create__footer">
          <ReButton layout="modern" @click="createOpen = false">取消</ReButton>
          <ReButton layout="modern" type="primary" :loading="creating" @click="submitCreate">创建并设计</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
.lc-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  padding: 0;
}
.lc-page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.lc-page__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 600;
}
.lc-page__subtitle {
  margin: 4px 0 0;
  color: var(--text-tertiary);
  font-size: 13px;
}
.lc-page__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.lc-page__filters {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
}
.lc-page__keyword {
  flex: 1 1 220px;
  min-width: 160px;
}
.lc-page__filter {
  flex: 0 0 140px;
}
.lc-page__filter-actions {
  display: flex;
  flex: 0 0 auto;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
}
.lc-page__meta {
  color: var(--text-tertiary);
  font-size: 12px;
}
.lc-page__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}
.lc-page__row-actions {
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
}
.lc-page__published-ver {
  color: var(--text-tertiary);
  font-size: 12px;
  font-style: normal;
}
.lc-create {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.lc-create__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
}
.lc-create__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
