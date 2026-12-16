<!--
  订单分表配置页。

  <p>真实对接 /api/order-config/partitions：配置列表、保存（PUT 按 businessType）、
  策略预览、手动触发建表/迁移。分表 DDL 与数据搬迁全部由后端执行，
  前端只做参数展示与下发；手动触发不可逆，执行前二次确认。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { InfoFilled } from "@element-plus/icons-vue";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import PaymentSummary from "../components/PaymentSummary.vue";
import PayTableState from "../components/PayTableState.vue";
import {
  fetchOrderPartitionConfigs,
  previewOrderPartition,
  triggerPartitionCreate,
  triggerPartitionMigrate,
  updateOrderPartitionConfig,
  type OrderPartitionConfigDTO,
  type OrderPartitionConfigVO,
  type OrderPartitionPreviewVO,
} from "../api/paymentApi";
import { fmtTime } from "./payCommon";
import { ReFormItem, ReOption, ReDivider, ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";

/** 分表粒度（后端按字符串比对，仅 DAY/MONTH 有实际语义） */
const GRANULARITIES = [
  { value: "MONTH", label: "按月" },
  { value: "DAY", label: "按天" },
] as const;

const rows = ref<OrderPartitionConfigVO[]>([]);
/** ReTable 统一宽类型入口（与原 element 引擎子列同一份全量配置数据） */
const partitionRows = computed<Array<Record<string, unknown>>>(
  () => rows.value as unknown as Array<Record<string, unknown>>
);

/** 分表配置列定义与原 el-table 子列逐列对齐 */
const partitionColumns: ReTableColumn[] = [
  { prop: "businessType", label: "业务类型", slot: "businessType", width: 150, fixed: "left" },
  { prop: "sourceTable", label: "源表", slot: "sourceTable", minWidth: 180, showOverflowTooltip: true },
  { prop: "partitionPrefix", label: "分表前缀", slot: "partitionPrefix", minWidth: 160, showOverflowTooltip: true },
  { prop: "partitionGranularity", label: "粒度", slot: "granularity", width: 80 },
  { prop: "retentionDays", label: "保留天数", width: 90, align: "right" },
  { prop: "createAheadDays", label: "提前建表", width: 90, align: "right" },
  { prop: "migrateBeforeDays", label: "迁移截止", width: 90, align: "right" },
  { prop: "autoCreateEnabled", label: "自动建表", slot: "autoCreate", width: 90 },
  { prop: "autoMigrateEnabled", label: "自动迁移", slot: "autoMigrate", width: 90 },
  { prop: "migrationDryRun", label: "迁移模式", slot: "migrationMode", width: 100 },
  { prop: "lastPartitionTable", label: "当前分表", slot: "lastPartitionTable", minWidth: 170, showOverflowTooltip: true },
  { prop: "lastPartitionAt", label: "最近建表", slot: "lastPartitionAt", width: 170 },
  { prop: "lastMigrateAt", label: "最近迁移", slot: "lastMigrateAt", width: 170 },
  { prop: "actions", label: "操作", slot: "actions", width: 250, fixed: "right" },
];
const loading = ref(false);
/** 首载完成标志（含失败），驱动骨架屏 */
const ready = ref(false);
const loadError = ref("");

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    rows.value = await fetchOrderPartitionConfigs();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "加载分表配置失败";
  } finally {
    loading.value = false;
    ready.value = true;
  }
}

// ---------- 编辑 ----------
const editVisible = ref(false);
const editSubmitting = ref(false);
const editBusinessType = ref("");
const editForm = reactive({
  sourceTable: "",
  partitionPrefix: "",
  partitionGranularity: "MONTH",
  retentionDays: "",
  createAheadDays: "",
  migrateBeforeDays: "",
  autoCreateEnabled: true,
  autoMigrateEnabled: true,
  keepSourceData: false,
  migrationDryRun: true,
  tableTimeColumn: "",
  tableIdColumn: "",
  remark: "",
});

/** 必填项的内联校验提示（对应 ReFormItem 的 error） */
const formErrors = reactive({
  sourceTable: "",
  partitionPrefix: "",
  tableTimeColumn: "",
  tableIdColumn: "",
  retentionDays: "",
  createAheadDays: "",
  migrateBeforeDays: "",
});

/** 清空内联校验提示 */
function clearFormErrors(): void {
  formErrors.sourceTable = "";
  formErrors.partitionPrefix = "";
  formErrors.tableTimeColumn = "";
  formErrors.tableIdColumn = "";
  formErrors.retentionDays = "";
  formErrors.createAheadDays = "";
  formErrors.migrateBeforeDays = "";
}

function openEdit(row: OrderPartitionConfigVO): void {
  clearFormErrors();
  editBusinessType.value = row.businessType;
  editForm.sourceTable = row.sourceTable ?? "";
  editForm.partitionPrefix = row.partitionPrefix ?? "";
  editForm.partitionGranularity = row.partitionGranularity ?? "MONTH";
  editForm.retentionDays = row.retentionDays == null ? "" : String(row.retentionDays);
  editForm.createAheadDays = row.createAheadDays == null ? "" : String(row.createAheadDays);
  editForm.migrateBeforeDays = row.migrateBeforeDays == null ? "" : String(row.migrateBeforeDays);
  editForm.autoCreateEnabled = row.autoCreateEnabled ?? true;
  editForm.autoMigrateEnabled = row.autoMigrateEnabled ?? true;
  editForm.keepSourceData = row.keepSourceData ?? false;
  editForm.migrationDryRun = row.migrationDryRun ?? true;
  editForm.tableTimeColumn = row.tableTimeColumn ?? "";
  editForm.tableIdColumn = row.tableIdColumn ?? "";
  editForm.remark = row.remark ?? "";
  editVisible.value = true;
}

/** 必填整数字段：空值 / 非法值写入内联提示并返回 null */
type RequiredIntKey = "retentionDays" | "createAheadDays" | "migrateBeforeDays";

function parseRequiredInt(value: string, label: string, key: RequiredIntKey): number | null {
  const text = value.trim();
  if (!text) {
    formErrors[key] = `请填写${label}`;
    return null;
  }
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 0) {
    formErrors[key] = `${label}需为不小于 0 的整数`;
    return null;
  }
  return parsed;
}

async function submitEdit(): Promise<void> {
  if (editSubmitting.value) return;
  clearFormErrors();
  if (!editForm.sourceTable.trim()) {
    formErrors.sourceTable = "请填写源表";
    return;
  }
  if (!editForm.partitionPrefix.trim()) {
    formErrors.partitionPrefix = "请填写分表前缀";
    return;
  }
  if (!editForm.tableTimeColumn.trim()) {
    formErrors.tableTimeColumn = "请填写时间列";
    return;
  }
  if (!editForm.tableIdColumn.trim()) {
    formErrors.tableIdColumn = "请填写主键列";
    return;
  }
  const retentionDays = parseRequiredInt(editForm.retentionDays, "保留天数", "retentionDays");
  if (retentionDays === null) return;
  const createAheadDays = parseRequiredInt(editForm.createAheadDays, "提前建表天数", "createAheadDays");
  if (createAheadDays === null) return;
  const migrateBeforeDays = parseRequiredInt(editForm.migrateBeforeDays, "迁移截止天数", "migrateBeforeDays");
  if (migrateBeforeDays === null) return;
  const body: OrderPartitionConfigDTO = {
    sourceTable: editForm.sourceTable.trim() || undefined,
    partitionPrefix: editForm.partitionPrefix.trim() || undefined,
    partitionGranularity: editForm.partitionGranularity || undefined,
    retentionDays,
    createAheadDays,
    migrateBeforeDays,
    autoCreateEnabled: editForm.autoCreateEnabled,
    autoMigrateEnabled: editForm.autoMigrateEnabled,
    keepSourceData: editForm.keepSourceData,
    migrationDryRun: editForm.migrationDryRun,
    tableTimeColumn: editForm.tableTimeColumn.trim() || undefined,
    tableIdColumn: editForm.tableIdColumn.trim() || undefined,
    remark: editForm.remark.trim() || undefined,
  };
  editSubmitting.value = true;
  try {
    await updateOrderPartitionConfig(editBusinessType.value, body);
    editVisible.value = false;
    await load();
    ElMessage.success("分表配置已保存");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "保存分表配置失败");
  } finally {
    editSubmitting.value = false;
  }
}

// ---------- 预览 ----------
const previewVisible = ref(false);
const previewLoading = ref(false);
const preview = ref<OrderPartitionPreviewVO | null>(null);
const previewBusinessType = ref("");

async function openPreview(row: OrderPartitionConfigVO): Promise<void> {
  previewBusinessType.value = row.businessType;
  preview.value = null;
  previewVisible.value = true;
  previewLoading.value = true;
  try {
    preview.value = await previewOrderPartition(row.businessType);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "预览分表策略失败");
  } finally {
    previewLoading.value = false;
  }
}

// ---------- 手动触发 ----------
const triggering = ref("");

async function onCreateNow(row: OrderPartitionConfigVO): Promise<void> {
  if (triggering.value) return;
  try {
    await ElMessageBox.confirm(
      `确认立即为「${row.businessType}」创建下一个分表？会按当前策略执行建表 DDL。`,
      "手动触发建表",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (triggering.value) return;
  triggering.value = `${row.businessType}:create`;
  try {
    await triggerPartitionCreate(row.businessType);
    await load();
    ElMessage.success("建表任务已触发，结果见列表更新时间");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "触发建表失败");
  } finally {
    triggering.value = "";
  }
}

async function onMigrateNow(row: OrderPartitionConfigVO): Promise<void> {
  if (triggering.value) return;
  const dryRunTip = row.migrationDryRun ? "\n当前为「演练模式」：只统计不搬数据。" : "\n当前为「真实迁移」：会把源表数据搬入分表。";
  try {
    await ElMessageBox.confirm(
      `确认立即为「${row.businessType}」执行数据迁移？${dryRunTip}`,
      "手动触发迁移",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  if (triggering.value) return;
  triggering.value = `${row.businessType}:migrate`;
  try {
    await triggerPartitionMigrate(row.businessType);
    await load();
    ElMessage.success("迁移任务已触发，结果见列表更新时间");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "触发迁移失败");
  } finally {
    triggering.value = "";
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="pay-page pay-page--partition">
    <PaymentSummary scope="全部业务分表策略 · 以服务端当前配置为准" :loading="loading" :items="[
      { label: '业务策略', value: rows.length, unit: '项' },
      { label: '自动建表', value: rows.filter((row: OrderPartitionConfigVO) => row.autoCreateEnabled === true).length, unit: '项', tone: 'brand' },
      { label: '自动迁移', value: rows.filter((row: OrderPartitionConfigVO) => row.autoMigrateEnabled === true).length, unit: '项' },
      { label: '迁移演练', value: rows.filter((row: OrderPartitionConfigVO) => row.migrationDryRun === true).length, unit: '项' },
    ]" />
    <div class="pay-card pay-card--partition">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">订单分表配置</span>
        <span class="pay-toolbar-tip">共 {{ rows.length }} 个业务</span>
        <div class="pay-toolbar-actions">
          <el-tooltip
            placement="top"
            content="业务类型不可修改（作为配置主键）；改源表/时间列属高风险操作，保存前请确认与真实表结构一致。建表/迁移由后端定时任务与手动触发共同驱动。"
          >
            <ReButton size="small" icon="InfoFilled" tip="分表配置说明" aria-label="查看分表配置说明">说明</ReButton>
          </el-tooltip>
        </div>
      </div>
      <PayTableState :bootstrapped="ready" :error="loadError" @retry="load">
      <ReTable
        :data="partitionRows"
        :columns="partitionColumns"
        table-id="payment-order-partitions"
        :loading="loading"
        class="pay-table"
        :pagination="false"
        :toolbar="false"
        :virtual-scroll="true"
        :layout-table="{ fill: true }"
        :config="{ selection: { enable: false } }"
        row-key="businessType"
        empty-text="暂无分表配置（后端按业务类型内置默认，只在保存后出现在本表）"
      >
        <template #col-businessType="{ row }">
          <ReTag size="small" type="info">{{ (row as unknown as OrderPartitionConfigVO).businessType }}</ReTag>
        </template>
        <template #col-sourceTable="{ row }"><span class="pay-no">{{ (row as unknown as OrderPartitionConfigVO).sourceTable ?? "-" }}</span></template>
        <template #col-partitionPrefix="{ row }"><span class="pay-no">{{ (row as unknown as OrderPartitionConfigVO).partitionPrefix ?? "-" }}</span></template>
        <template #col-granularity="{ row }">
          {{ (row as unknown as OrderPartitionConfigVO).partitionGranularity === "DAY" ? "按天" : (row as unknown as OrderPartitionConfigVO).partitionGranularity === "MONTH" ? "按月" : ((row as unknown as OrderPartitionConfigVO).partitionGranularity ?? "-") }}
        </template>
        <template #col-autoCreate="{ row }">
          <ReTag :type="(row as unknown as OrderPartitionConfigVO).autoCreateEnabled ? 'success' : 'info'" size="small">
            {{ (row as unknown as OrderPartitionConfigVO).autoCreateEnabled ? "开" : "关" }}
          </ReTag>
        </template>
        <template #col-autoMigrate="{ row }">
          <ReTag :type="(row as unknown as OrderPartitionConfigVO).autoMigrateEnabled ? 'success' : 'info'" size="small">
            {{ (row as unknown as OrderPartitionConfigVO).autoMigrateEnabled ? "开" : "关" }}
          </ReTag>
        </template>
        <template #col-migrationMode="{ row }">
          <ReTag :type="(row as unknown as OrderPartitionConfigVO).migrationDryRun ? 'warning' : 'danger'" size="small">
            {{ (row as unknown as OrderPartitionConfigVO).migrationDryRun ? "演练" : "真实" }}
          </ReTag>
        </template>
        <template #col-lastPartitionTable="{ row }">
          <span class="pay-no">{{ (row as unknown as OrderPartitionConfigVO).lastPartitionTable ?? "-" }}</span>
        </template>
        <template #col-lastPartitionAt="{ row }">{{ fmtTime((row as unknown as OrderPartitionConfigVO).lastPartitionAt) }}</template>
        <template #col-lastMigrateAt="{ row }">{{ fmtTime((row as unknown as OrderPartitionConfigVO).lastMigrateAt) }}</template>
        <template #col-actions="{ row }">
          <ReButton layout="square" icon="EditPen" tip="编辑" aria-label="编辑" @click="openEdit(row as unknown as OrderPartitionConfigVO)" />
          <ReButton layout="square" type="primary" icon="View" tip="预览" aria-label="预览" @click="openPreview(row as unknown as OrderPartitionConfigVO)" />
          <ReButton
            layout="square"
            type="primary"
            icon="Plus"
            tip="建表"
            aria-label="建表"
            :loading="triggering === `${(row as unknown as OrderPartitionConfigVO).businessType}:create`"
            @click="onCreateNow(row as unknown as OrderPartitionConfigVO)"
          />
          <ReButton
            layout="square"
            type="warning"
            icon="Refresh"
            tip="迁移"
            aria-label="迁移"
            :loading="triggering === `${(row as unknown as OrderPartitionConfigVO).businessType}:migrate`"
            @click="onMigrateNow(row as unknown as OrderPartitionConfigVO)"
          />
        </template>
      </ReTable>
      </PayTableState>
    </div>

    <!-- 编辑 -->
    <ReDialog v-model="editVisible" :title="`编辑分表配置：${editBusinessType}`" width="660px" destroy-on-close>
      <el-form label-width="130px">
        <ReFormItem label="源表" required :error="formErrors.sourceTable">
          <el-input v-model="editForm.sourceTable" placeholder="源表名" style="width: 280px" />
        </ReFormItem>
        <ReFormItem label="分表前缀" required :error="formErrors.partitionPrefix">
          <el-input v-model="editForm.partitionPrefix" placeholder="如 pay_order_2" style="width: 280px" />
        </ReFormItem>
        <ReFormItem label="分表粒度" required>
          <el-select v-model="editForm.partitionGranularity" style="width: 160px">
            <ReOption
              v-for="item in GRANULARITIES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </ReFormItem>
        <ReDivider content-position="left">保留与迁移周期</ReDivider>
        <ReFormItem label="保留天数" required :error="formErrors.retentionDays">
          <el-input v-model="editForm.retentionDays" placeholder="如 365" style="width: 160px" />
        </ReFormItem>
        <ReFormItem label="提前建表天数" required :error="formErrors.createAheadDays">
          <el-input v-model="editForm.createAheadDays" placeholder="如 7" style="width: 160px" />
        </ReFormItem>
        <ReFormItem label="迁移截止天数" required :error="formErrors.migrateBeforeDays">
          <el-input v-model="editForm.migrateBeforeDays" placeholder="如 90" style="width: 160px" />
        </ReFormItem>
        <ReFormItem label="时间列" required :error="formErrors.tableTimeColumn">
          <el-input v-model="editForm.tableTimeColumn" placeholder="分表时间字段" style="width: 280px" />
        </ReFormItem>
        <ReFormItem label="主键列" required :error="formErrors.tableIdColumn">
          <el-input v-model="editForm.tableIdColumn" placeholder="分表主键字段" style="width: 280px" />
        </ReFormItem>
        <ReDivider content-position="left">执行与数据保留</ReDivider>
        <ReFormItem label="自动建表">
          <el-switch v-model="editForm.autoCreateEnabled" />
        </ReFormItem>
        <ReFormItem label="自动迁移">
          <el-switch v-model="editForm.autoMigrateEnabled" />
        </ReFormItem>
        <ReFormItem label="保留源数据">
          <div class="pay-field-with-tip">
            <el-switch v-model="editForm.keepSourceData" />
            <el-tooltip placement="top" content="迁移后是否在源表保留原行" trigger="hover focus click">
              <el-icon class="pay-input-tip" tabindex="0" aria-label="保留源数据说明"><InfoFilled /></el-icon>
            </el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem label="迁移演练模式">
          <div class="pay-field-with-tip">
            <el-switch v-model="editForm.migrationDryRun" />
            <el-tooltip placement="top" content="关闭后迁移会真实搬数据" trigger="hover focus click">
              <el-icon class="pay-input-tip" tabindex="0" aria-label="迁移演练模式说明"><InfoFilled /></el-icon>
            </el-tooltip>
          </div>
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="editForm.remark" type="textarea" :rows="2" placeholder="请输入备注（选填）" maxlength="500" show-word-limit style="width: 340px" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="editVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="editSubmitting" @click="submitEdit">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 预览 -->
    <ReDialog v-model="previewVisible" :title="`分表策略预览：${previewBusinessType}`" width="640px" destroy-on-close>
      <div v-loading="previewLoading">
        <ReDescriptions v-if="preview" :column="1" border size="small" class="pay-desc">
          <ReDescriptionsItem label="业务类型">{{ preview.businessType }}</ReDescriptionsItem>
          <ReDescriptionsItem label="源表">{{ preview.sourceTable ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="下次建表">{{ preview.nextPartitionTable ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="迁移目标表">{{ preview.migrateTargetTable ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="迁移截止时间">{{ fmtTime(preview.migrateBeforeTime) }}</ReDescriptionsItem>
          <ReDescriptionsItem label="建表任务键">{{ preview.createTaskKey ?? "-" }}</ReDescriptionsItem>
          <ReDescriptionsItem label="迁移任务键">{{ preview.migrateTaskKey ?? "-" }}</ReDescriptionsItem>
        </ReDescriptions>
        <div v-else-if="!previewLoading" class="pay-empty">暂无预览数据</div>
      </div>
      <template #footer>
        <ReButton @click="previewVisible = false">关闭</ReButton>
      </template>
    </ReDialog>
  </div>
</template>
