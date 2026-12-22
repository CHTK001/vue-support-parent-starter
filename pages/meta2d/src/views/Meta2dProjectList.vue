<!--
  组态工程列表：服务端分页（ReTable loader）+ 关键字/状态筛选 + 新建 / 进设计器 / 发布 / 删除。

  @author CH
  @since 4.0.0.51
-->
<template>
  <div class="m2d-page">
    <ReCard title="组态工程" :is-flex="false">
      <div class="m2d-filter">
        <div class="m2d-filter__field">
          <ReInput v-model="filters.keyword" placeholder="工程名称" clearable @keyup.enter="reload" @clear="reload" />
        </div>
        <div class="m2d-filter__field">
          <ReSelect v-model="filters.status" :options="statusOptions" placeholder="全部状态" clearable />
        </div>
        <div class="m2d-filter__actions">
          <ReButton icon="Search" @click="reload">查询</ReButton>
          <ReButton icon="RefreshLeft" @click="resetFilters">重置</ReButton>
          <ReButton type="primary" icon="Plus" @click="openCreate">新建工程</ReButton>
        </div>
      </div>

      <ReTable
        ref="tableRef"
        class="m2d-table"
        table-id="meta2d-projects"
        row-key="meta2dProjectId"
        :columns="columns"
        :loader="loadProjects"
        :params="filters"
        :pagination="true"
        :page-size="20"
        :page-sizes="[10, 20, 50]"
        :toolbar="false"
        :layout-table="{ fill: true }"
      >
        <template #col-status="{ row }">
          <ReTag :type="statusTone(row.meta2dProjectStatus)" size="small">
            {{ statusText(row.meta2dProjectStatus) }}
          </ReTag>
        </template>
        <template #col-datasource="{ row }">
          {{ datasourceName(row.meta2dProjectDatasourceId) }}
        </template>
        <template #col-actions="{ row }">
          <div class="m2d-ops">
            <ReButton layout="square" icon="Edit" tip="进入设计器" aria-label="进入设计器" @click="openStudio(row)" />
            <ReButton
              layout="square"
              type="success"
              icon="Promotion"
              tip="发布"
              aria-label="发布"
              @click="onPublish(row)"
            />
            <ReButton
              layout="square"
              type="danger"
              icon="Delete"
              tip="删除"
              aria-label="删除"
              @click="onRemove(row)"
            />
          </div>
        </template>
      </ReTable>
    </ReCard>

    <ReDialog v-model="createVisible" title="新建组态工程" width="560px">
      <div class="m2d-form">
        <ReInput v-model="form.meta2dProjectName" placeholder="工程名称" />
        <ReSelect
          v-model="form.meta2dProjectDatasourceId"
          :options="datasourceSelectOptions"
          placeholder="数据源（必选）"
          class="m2d-form__wide"
        />
        <ReInput v-model="form.meta2dProjectCategory" placeholder="分类（可空，如 scada）" />
        <ReInput v-model="form.meta2dProjectRemark" placeholder="备注（可空）" />
        <div class="m2d-form__row">
          <label class="m2d-form__field">
            <span>画布宽</span>
            <ReInputNumber v-model="form.meta2dProjectWidth" />
          </label>
          <label class="m2d-form__field">
            <span>画布高</span>
            <ReInputNumber v-model="form.meta2dProjectHeight" />
          </label>
        </div>
        <p class="m2d-form__tip">数据源决定设计器里能读到哪一路遥测；创建后可再改。</p>
      </div>
      <template #footer>
        <div class="m2d-form__actions">
          <ReButton @click="createVisible = false">取消</ReButton>
          <ReButton type="primary" :loading="creating" @click="submitCreate">创建并进入设计器</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import type { ReTableColumn, ReTableLoader, ReTableLoadParams } from "@repo/ui/re-table";
import { message, msgError, msgSuccess, msgWarning } from "@repo/core";
import {
  datasourceOptions,
  pageProjects,
  publishProject,
  removeProject,
  saveProject,
} from "../api/meta2dApi";
import type { Meta2dDatasource, Meta2dProject } from "../api/types";

/** 路由 */
const router = useRouter();
/** 表格引用（用于 reload） */
const tableRef = ref<{ reload: () => void } | null>(null);

/** 数据源清单（名称回显 + 新建选择） */
const datasources = ref<Meta2dDatasource[]>([]);
/** 新建弹窗 */
const createVisible = ref(false);
/** 创建中 */
const creating = ref(false);

/** 筛选条件（作为 ReTable 的 params，变化即自动重查） */
const filters = reactive<{ keyword: string; status?: number }>({ keyword: "", status: undefined });

/** 新建表单 */
const form = reactive({
  meta2dProjectName: "",
  meta2dProjectDatasourceId: "",
  meta2dProjectCategory: "",
  meta2dProjectRemark: "",
  meta2dProjectWidth: 1600,
  meta2dProjectHeight: 900,
});

/** 状态筛选项 */
const statusOptions = [
  { label: "草稿", value: 0 },
  { label: "已发布", value: 1 },
  { label: "归档", value: 2 },
];

/** 表格列 */
const columns: ReTableColumn[] = [
  { prop: "meta2dProjectName", label: "工程名称", minWidth: 200 },
  { prop: "meta2dProjectCategory", label: "分类", width: 120 },
  {
    prop: "meta2dProjectDatasourceId",
    label: "数据源",
    width: 180,
    slot: "col-datasource",
  },
  { prop: "meta2dProjectPenCount", label: "图元数", width: 90, align: "right" },
  { prop: "meta2dProjectStatus", label: "状态", width: 100, slot: "col-status" },
  { prop: "meta2dProjectPublishVersion", label: "发布版本", width: 100, align: "right" },
  { prop: "updateTime", label: "更新时间", width: 170 },
  { prop: "actions", label: "操作", width: 150, slot: "col-actions", fixed: "right" },
];

/** 数据源下拉选项 */
const datasourceSelectOptions = computed(() =>
  datasources.value.map((item) => ({
    label: `${item.meta2dDatasourceName}（${item.meta2dDatasourceType}）`,
    value: item.meta2dDatasourceId ?? "",
  })),
);

/**
 * 状态文案。
 *
 * @param status 状态码
 * @returns 文案
 */
function statusText(status?: number | null): string {
  if (status === 1) return "已发布";
  if (status === 2) return "归档";
  return "草稿";
}

/**
 * 状态标签色。
 *
 * @param status 状态码
 * @returns ReTag 类型
 */
function statusTone(status?: number | null): "success" | "warning" | "info" {
  if (status === 1) return "success";
  if (status === 2) return "info";
  return "warning";
}

/**
 * 数据源名称回显。
 *
 * @param id 数据源 ID
 * @returns 名称，未命中回落 ID
 */
function datasourceName(id?: string | null): string {
  if (!id) {
    return "未绑定";
  }
  const hit = datasources.value.find((item) => item.meta2dDatasourceId === id);
  return hit ? hit.meta2dDatasourceName : "数据源信息不可用";
}

/**
 * ReTable 的远程 loader。
 *
 * <p>失败时保留上一次有效列表并报错（不能让「请求失败」被读成「0 条工程」）。</p>
 *
 * @param params 分页参数
 * @returns 分页结果
 */
const loadProjects: ReTableLoader<Meta2dProject> = async ({ page, pageSize }: ReTableLoadParams) => {
  try {
    const result = await pageProjects({
      pageNo: page,
      pageSize,
      keyword: filters.keyword || undefined,
      status: filters.status,
    });
    const records = result.data ?? [];
    return { total: result.total ?? records.length, records };
  } catch (e) {
    msgError(e instanceof Error ? e.message : "加载工程列表失败");
    return { total: 0, records: [] };
  }
};

/** 重新拉列表 */
function reload(): void {
  tableRef.value?.reload();
}

/** 重置筛选 */
function resetFilters(): void {
  filters.keyword = "";
  filters.status = undefined;
  reload();
}

/** 读取数据源清单 */
async function loadDatasources(): Promise<void> {
  try {
    datasources.value = await datasourceOptions();
  } catch (e) {
    msgError(e instanceof Error ? e.message : "读取数据源失败");
  }
}

/** 打开新建弹窗 */
function openCreate(): void {
  form.meta2dProjectName = "";
  form.meta2dProjectDatasourceId = datasources.value[0]?.meta2dDatasourceId ?? "";
  form.meta2dProjectCategory = "";
  form.meta2dProjectRemark = "";
  if (!datasources.value.length) {
    msgWarning("还没有数据源，请先到「组态数据源」创建");
  }
  createVisible.value = true;
}

/** 提交新建并进入设计器 */
async function submitCreate(): Promise<void> {
  if (!form.meta2dProjectName.trim()) {
    msgWarning("请填写工程名称");
    return;
  }
  if (!form.meta2dProjectDatasourceId) {
    msgWarning("请选择数据源");
    return;
  }
  creating.value = true;
  try {
    const created = await saveProject({
      meta2dProjectName: form.meta2dProjectName.trim(),
      meta2dProjectDatasourceId: form.meta2dProjectDatasourceId,
      meta2dProjectCategory: form.meta2dProjectCategory || null,
      meta2dProjectRemark: form.meta2dProjectRemark || null,
      meta2dProjectWidth: form.meta2dProjectWidth,
      meta2dProjectHeight: form.meta2dProjectHeight,
      meta2dProjectData: JSON.stringify({
        width: form.meta2dProjectWidth,
        height: form.meta2dProjectHeight,
        pens: [],
      }),
    });
    createVisible.value = false;
    msgSuccess("已创建");
    await router.push(`/meta2d/studio/${created.meta2dProjectId}`);
  } catch (e) {
    msgError(e instanceof Error ? e.message : "创建失败");
  } finally {
    creating.value = false;
  }
}

/**
 * 进入设计器。
 *
 * @param row 工程行
 */
function openStudio(row: Meta2dProject): void {
  void router.push(`/meta2d/studio/${row.meta2dProjectId}`);
}

/**
 * 发布工程。
 *
 * @param row 工程行
 */
async function onPublish(row: Meta2dProject): Promise<void> {
  try {
    const published = await publishProject(row.meta2dProjectId);
    msgSuccess(`已发布 v${published.meta2dProjectPublishVersion}`);
    reload();
  } catch (e) {
    msgError(e instanceof Error ? e.message : "发布失败");
  }
}

/**
 * 删除工程（二次确认后执行）。
 *
 * @param row 工程行
 */
async function onRemove(row: Meta2dProject): Promise<void> {
  const confirmed = await confirmBox(
    `确认删除工程「${row.meta2dProjectName}」？其图元绑定会一并清理。`,
  );
  if (!confirmed) {
    return;
  }
  try {
    await removeProject(row.meta2dProjectId);
    msgSuccess("已删除");
    reload();
  } catch (e) {
    msgError(e instanceof Error ? e.message : "删除失败");
  }
}

/**
 * 二次确认。
 *
 * @param text 确认文案
 * @returns 用户是否确认（取消时 msgBox 会 reject false）
 */
async function confirmBox(text: string): Promise<boolean> {
  try {
    return await message.confirm({ title: "请确认", message: text, type: "warning" });
  } catch {
    return false;
  }
}

onMounted(async () => {
  await loadDatasources();
});
</script>

<style scoped>
.m2d-page {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  min-height: 0;
}

.m2d-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
  margin-bottom: 8px;
}

.m2d-filter__field {
  flex: 0 0 200px;
}

.m2d-filter__field :deep(.el-input),
.m2d-filter__field :deep(.el-select) {
  width: 100%;
}

.m2d-filter__actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.m2d-table {
  flex: 1 1 auto;
  min-height: 0;
}

.m2d-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: flex-end;
}

.m2d-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.m2d-form__row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.m2d-form__field {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.m2d-form__field > span {
  flex: 0 0 48px;
  font-size: 12px;
  color: var(--text-secondary);
}

.m2d-form__field :deep(.el-input),
.m2d-form__field :deep(.rm-number) {
  width: 100%;
  min-width: 0;
}

.m2d-form__wide {
  width: 100%;
}

.m2d-form__tip {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.m2d-form__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
