<!--
  组态数据源台账：本地设备台账 / ThingsBoard 两条链路的连接参数维护。

  令牌列只以掩码回显：页面拿不到原值，提交掩码代表「不修改」。
  @author CH
  @since 4.0.0.51
-->
<template>
  <div class="m2d-page">
    <ReCard title="组态数据源" :is-flex="false">
      <div class="m2d-filter">
        <div class="m2d-filter__field">
          <ReInput v-model="filters.keyword" placeholder="数据源名称" clearable @keyup.enter="reload" @clear="reload" />
        </div>
        <div class="m2d-filter__field">
          <ReSelect v-model="filters.type" :options="typeFilterOptions" placeholder="全部类型" clearable />
        </div>
        <div class="m2d-filter__actions">
          <ReButton icon="Search" @click="reload">查询</ReButton>
          <ReButton icon="RefreshLeft" @click="resetFilters">重置</ReButton>
          <ReButton type="primary" icon="Plus" @click="openCreate">新建数据源</ReButton>
        </div>
      </div>

      <ReTable
        ref="tableRef"
        class="m2d-table"
        table-id="meta2d-datasources"
        row-key="meta2dDatasourceId"
        :columns="columns"
        :loader="loadDatasources"
        :params="filters"
        :pagination="true"
        :page-size="20"
        :page-sizes="[10, 20, 50]"
        :toolbar="false"
        :layout-table="{ fill: true }"
      >
        <template #col-type="{ row }">
          <ReTag :type="row.meta2dDatasourceType === 'thingsboard' ? 'warning' : 'info'" size="small">
            {{ typeText(row.meta2dDatasourceType) }}
          </ReTag>
        </template>
        <template #col-target="{ row }">
          <span class="m2d-target">{{ targetText(row) }}</span>
        </template>
        <template #col-token="{ row }">
          <span :class="row.meta2dDatasourceToken ? 'm2d-ok' : 'm2d-muted'">
            {{ row.meta2dDatasourceToken ? "已配置" : "未配置" }}
          </span>
        </template>
        <template #col-status="{ row }">
          <ReTag :type="row.meta2dDatasourceStatus === 1 ? 'success' : 'info'" size="small">
            {{ row.meta2dDatasourceStatus === 1 ? "启用" : "停用" }}
          </ReTag>
        </template>
        <template #col-actions="{ row }">
          <div class="m2d-ops">
            <ReButton layout="square" icon="Edit" tip="编辑" aria-label="编辑" @click="openEdit(row)" />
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

    <ReDialog v-model="dialogVisible" :title="editing ? '编辑数据源' : '新建数据源'" width="600px">
      <div class="m2d-form">
        <ReInput v-model="form.meta2dDatasourceName" placeholder="数据源名称" />
        <ReSelect v-model="form.meta2dDatasourceType" :options="typeOptions" placeholder="类型（必选）" />
        <template v-if="form.meta2dDatasourceType === 'local'">
          <ReInput
            v-model="form.meta2dDatasourceDeviceId"
            placeholder="设备标识（device_info_id）"
          />
          <p class="m2d-form__tip">本地数据面读设备台账的指标快照；设备标识填设备列表里的设备 ID。</p>
        </template>
        <template v-else>
          <ReInput v-model="form.meta2dDatasourceBaseUrl" placeholder="服务地址，如 http://192.168.1.10:8080" />
          <ReInput v-model="form.meta2dDatasourceDeviceId" placeholder="设备 UUID" />
          <ReInput
            v-model="form.meta2dDatasourceToken"
            type="password"
            show-password
            :placeholder="editing ? '用户 JWT（留空表示不修改）' : '用户 JWT'"
          />
          <p class="m2d-form__tip">
            必须是 ThingsBoard 用户 JWT：设备访问令牌无法读取遥测、也不能下发 RPC。令牌默认约 2.5 小时过期。
          </p>
        </template>
        <ReInput v-model="form.meta2dDatasourceRemark" placeholder="备注（可空）" />
        <div class="m2d-form__row">
          <span class="m2d-form__label">状态</span>
          <ReSegmented v-model="form.meta2dDatasourceStatus" :options="statusFormOptions" />
        </div>
      </div>
      <template #footer>
        <div class="m2d-form__actions">
          <ReButton @click="dialogVisible = false">取消</ReButton>
          <ReButton type="primary" :loading="saving" @click="submit">保存</ReButton>
        </div>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReDialog from "@repo/ui/re-dialog";
import ReInput from "@repo/ui/re-input";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import type { RePageResult, ReTableLoadParams } from "@repo/ui/re-table";
import { message, msgError, msgSuccess, msgWarning } from "@repo/core";
import { datasourceTypes, pageDatasources, removeDatasource, saveDatasource } from "../api/meta2dApi";
import type { Meta2dDatasource, Meta2dDatasourceType } from "../api/types";

/** 表格引用 */
const tableRef = ref<{ reload: () => void } | null>(null);
/** 类型目录（来自后端注册表，前端不硬编码） */
const types = ref<string[]>([]);
/** 弹窗 */
const dialogVisible = ref(false);
/** 当前是否编辑态 */
const editing = ref(false);
/** 保存中 */
const saving = ref(false);

/** 筛选条件 */
const filters = reactive<{ keyword: string; type?: string }>({ keyword: "", type: undefined });

/** 表单 */
const form = reactive<{
  meta2dDatasourceId: string | null;
  meta2dDatasourceName: string;
  meta2dDatasourceType: Meta2dDatasourceType;
  meta2dDatasourceBaseUrl: string;
  meta2dDatasourceDeviceId: string;
  meta2dDatasourceToken: string;
  meta2dDatasourceRemark: string;
  meta2dDatasourceStatus: number;
}>({
  meta2dDatasourceId: null,
  meta2dDatasourceName: "",
  meta2dDatasourceType: "local",
  meta2dDatasourceBaseUrl: "",
  meta2dDatasourceDeviceId: "",
  meta2dDatasourceToken: "",
  meta2dDatasourceRemark: "",
  meta2dDatasourceStatus: 1,
});

/** 类型下拉（后端目录 → 中文标签） */
const typeOptions = computed(() => types.value.map((type) => ({ label: typeText(type), value: type })));

/** 筛选类型下拉 */
const typeFilterOptions = computed(() => typeOptions.value);

/** 表单状态分段 */
const statusFormOptions = [
  { label: "启用", value: 1 },
  { label: "停用", value: 0 },
];

/** 表格列 */
const columns = [
  { field: "meta2dDatasourceName", title: "名称", minWidth: 180 },
  { field: "meta2dDatasourceType", title: "类型", width: 130, slot: "col-type" },
  { field: "meta2dDatasourceDeviceId", title: "目标设备 / 地址", minWidth: 220, slot: "col-target" },
  { field: "meta2dDatasourceToken", title: "令牌", width: 100, slot: "col-token" },
  { field: "meta2dDatasourceStatus", title: "状态", width: 90, slot: "col-status" },
  { field: "updateTime", title: "更新时间", width: 170 },
  { field: "actions", title: "操作", width: 110, slot: "col-actions", fixed: "right" },
];

/**
 * 类型文案。
 *
 * @param type 类型名
 * @returns 中文标签
 */
function typeText(type?: string | null): string {
  if (type === "thingsboard") return "ThingsBoard";
  if (type === "local") return "本地设备台账";
  return type || "—";
}

/**
 * 目标列文案：ThingsBoard 显示地址，本地显示设备 ID。
 *
 * @param row 数据源行
 * @returns 展示文本
 */
function targetText(row: Meta2dDatasource): string {
  if (row.meta2dDatasourceType === "thingsboard") {
    return row.meta2dDatasourceBaseUrl || "未配置地址";
  }
  return row.meta2dDatasourceDeviceId || "未选择设备";
}

/**
 * ReTable 远程 loader。
 *
 * @param params 分页参数
 * @returns 分页结果
 */
async function loadDatasources({ page, pageSize }: ReTableLoadParams): Promise<RePageResult<Meta2dDatasource>> {
  try {
    const result = await pageDatasources({
      pageNo: page,
      pageSize,
      keyword: filters.keyword || undefined,
      type: filters.type,
    });
    const records = (result.data ?? []) as Meta2dDatasource[];
    // RePageResult 的 records 是 Record<string, unknown>[]，此处是同一批行的视图类型。
    return {
      total: result.total ?? records.length,
      records: records as unknown as Array<Record<string, unknown>>,
    };
  } catch (e) {
    msgError(e instanceof Error ? e.message : "加载数据源失败");
    return { total: 0, records: [] };
  }
}

/** 重新拉列表 */
function reload(): void {
  tableRef.value?.reload();
}

/** 重置筛选 */
function resetFilters(): void {
  filters.keyword = "";
  filters.type = undefined;
  reload();
}

/** 读取类型目录 */
async function loadTypes(): Promise<void> {
  try {
    types.value = await datasourceTypes();
  } catch (e) {
    msgError(e instanceof Error ? e.message : "读取数据源类型失败");
  }
}

/** 打开新建 */
function openCreate(): void {
  editing.value = false;
  form.meta2dDatasourceId = null;
  form.meta2dDatasourceName = "";
  form.meta2dDatasourceType = (types.value[0] as Meta2dDatasourceType) ?? "local";
  form.meta2dDatasourceBaseUrl = "";
  form.meta2dDatasourceDeviceId = "";
  form.meta2dDatasourceToken = "";
  form.meta2dDatasourceRemark = "";
  form.meta2dDatasourceStatus = 1;
  dialogVisible.value = true;
}

/**
 * 打开编辑。
 *
 * @param row 数据源行
 */
function openEdit(row: Meta2dDatasource): void {
  editing.value = true;
  form.meta2dDatasourceId = row.meta2dDatasourceId ?? null;
  form.meta2dDatasourceName = row.meta2dDatasourceName;
  form.meta2dDatasourceType = row.meta2dDatasourceType;
  form.meta2dDatasourceBaseUrl = row.meta2dDatasourceBaseUrl ?? "";
  form.meta2dDatasourceDeviceId = row.meta2dDatasourceDeviceId ?? "";
  // 掩码原样回填：保存时后端据此判定「不修改令牌」。
  form.meta2dDatasourceToken = row.meta2dDatasourceToken ?? "";
  form.meta2dDatasourceRemark = row.meta2dDatasourceRemark ?? "";
  form.meta2dDatasourceStatus = row.meta2dDatasourceStatus ?? 1;
  dialogVisible.value = true;
}

/** 提交保存 */
async function submit(): Promise<void> {
  if (!form.meta2dDatasourceName.trim()) {
    msgWarning("请填写数据源名称");
    return;
  }
  if (!form.meta2dDatasourceType) {
    msgWarning("请选择类型");
    return;
  }
  if (form.meta2dDatasourceType === "local" && !form.meta2dDatasourceDeviceId.trim()) {
    msgWarning("本地设备台账需要填写设备标识");
    return;
  }
  if (form.meta2dDatasourceType === "thingsboard") {
    if (!form.meta2dDatasourceBaseUrl.trim()) {
      msgWarning("请填写 ThingsBoard 服务地址");
      return;
    }
    if (!form.meta2dDatasourceDeviceId.trim()) {
      msgWarning("请填写 ThingsBoard 设备 UUID");
      return;
    }
  }
  saving.value = true;
  try {
    await saveDatasource({
      meta2dDatasourceId: form.meta2dDatasourceId,
      meta2dDatasourceName: form.meta2dDatasourceName.trim(),
      meta2dDatasourceType: form.meta2dDatasourceType,
      meta2dDatasourceBaseUrl: form.meta2dDatasourceBaseUrl || null,
      meta2dDatasourceDeviceId: form.meta2dDatasourceDeviceId || null,
      meta2dDatasourceToken: form.meta2dDatasourceToken || null,
      meta2dDatasourceRemark: form.meta2dDatasourceRemark || null,
      meta2dDatasourceStatus: form.meta2dDatasourceStatus,
    });
    dialogVisible.value = false;
    msgSuccess("已保存");
    reload();
  } catch (e) {
    msgError(e instanceof Error ? e.message : "保存失败");
  } finally {
    saving.value = false;
  }
}

/**
 * 删除数据源（二次确认）。
 *
 * @param row 数据源行
 */
async function onRemove(row: Meta2dDatasource): Promise<void> {
  const confirmed = await confirmBox(`确认删除数据源「${row.meta2dDatasourceName}」？`);
  if (!confirmed) {
    return;
  }
  try {
    await removeDatasource(row.meta2dDatasourceId ?? "");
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
 * @returns 是否确认（取消时 msgBox 会 reject false）
 */
async function confirmBox(text: string): Promise<boolean> {
  try {
    return await message.confirm({ title: "请确认", message: text, type: "warning" });
  } catch {
    return false;
  }
}

onMounted(async () => {
  await loadTypes();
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

.m2d-target {
  font-family: var(--font-mono);
  font-size: 12px;
  word-break: break-all;
}

.m2d-ok {
  color: var(--status-success);
}

.m2d-muted {
  color: var(--text-secondary);
}

.m2d-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.m2d-form__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.m2d-form__label {
  font-size: 13px;
  color: var(--text-secondary);
  flex: 0 0 auto;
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
