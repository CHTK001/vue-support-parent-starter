<!--
  订单分表配置页。

  <p>真实对接 /api/order-config/partitions：配置列表、保存（PUT 按 businessType）、
  策略预览、手动触发建表/迁移。分表 DDL 与数据搬迁全部由后端执行，
  前端只做参数展示与下发；手动触发不可逆，执行前二次确认。</p>
-->
<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import PaymentSummary from "../components/PaymentSummary.vue";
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

/** 分表粒度（后端按字符串比对，仅 DAY/MONTH 有实际语义） */
const GRANULARITIES = [
  { value: "MONTH", label: "按月" },
  { value: "DAY", label: "按天" },
] as const;

const rows = ref<OrderPartitionConfigVO[]>([]);
const loading = ref(false);

async function load(): Promise<void> {
  loading.value = true;
  try {
    rows.value = await fetchOrderPartitionConfigs();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "加载分表配置失败");
  } finally {
    loading.value = false;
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

function openEdit(row: OrderPartitionConfigVO): void {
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

function toPositiveInt(value: string, label: string): number | undefined | null {
  const text = value.trim();
  if (!text) return undefined;
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 0) {
    ElMessage.warning(`${label}需为不小于 0 的整数`);
    return null;
  }
  return parsed;
}

async function submitEdit(): Promise<void> {
  const retentionDays = toPositiveInt(editForm.retentionDays, "保留天数");
  if (retentionDays === null) return;
  const createAheadDays = toPositiveInt(editForm.createAheadDays, "提前建表天数");
  if (createAheadDays === null) return;
  const migrateBeforeDays = toPositiveInt(editForm.migrateBeforeDays, "迁移截止天数");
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
    ElMessage.success("分表配置已保存");
    editVisible.value = false;
    await load();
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
  try {
    await ElMessageBox.confirm(
      `确认立即为「${row.businessType}」创建下一个分表？会按当前策略执行建表 DDL。`,
      "手动触发建表",
      { type: "warning" },
    );
  } catch {
    return; // 用户取消
  }
  triggering.value = `${row.businessType}:create`;
  try {
    await triggerPartitionCreate(row.businessType);
    ElMessage.success("建表任务已触发，结果见列表更新时间");
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "触发建表失败");
  } finally {
    triggering.value = "";
  }
}

async function onMigrateNow(row: OrderPartitionConfigVO): Promise<void> {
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
  triggering.value = `${row.businessType}:migrate`;
  try {
    await triggerPartitionMigrate(row.businessType);
    ElMessage.success("迁移任务已触发，结果见列表更新时间");
    await load();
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
  <div class="pay-page">
    <header class="pay-hero">
      <div class="pay-hero__copy">
        <p class="pay-hero__eyebrow">Payment operations</p>
        <h1 class="pay-hero__title">订单分表配置</h1>
        <p class="pay-hero__description">检查分表规则、预览后端执行计划，并审慎触发建表或数据迁移。</p>
      </div>
      <div class="pay-hero__aside"><span class="pay-hero__mark">PT</span><span>存储策略</span></div>
    </header>
    <PaymentSummary scope="全部业务分表策略 · 以服务端当前配置为准" :loading="loading" :items="[
      { label: '业务策略', value: rows.length, unit: '项' },
      { label: '自动建表', value: rows.filter((row: OrderPartitionConfigVO) => row.autoCreateEnabled === true).length, unit: '项', tone: 'brand' },
      { label: '自动迁移', value: rows.filter((row: OrderPartitionConfigVO) => row.autoMigrateEnabled === true).length, unit: '项' },
      { label: '迁移演练', value: rows.filter((row: OrderPartitionConfigVO) => row.migrationDryRun === true).length, unit: '项' },
    ]" />
    <div class="pay-card">
      <div class="pay-toolbar">
        <span class="pay-toolbar-title">订单分表配置</span>
        <span class="pay-toolbar-tip">
          共 {{ rows.length }} 个业务 · 建表/迁移由后端定时任务与手动触发共同驱动
        </span>
      </div>
      <el-table v-loading="loading" :data="rows" class="pay-table" border stripe>
        <el-table-column label="业务类型" width="150" fixed="left">
          <template #default="{ row }">
            <el-tag size="small" type="info">{{ row.businessType }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="源表" min-width="180" show-overflow-tooltip>
          <template #default="{ row }"><span class="pay-no">{{ row.sourceTable ?? "-" }}</span></template>
        </el-table-column>
        <el-table-column label="分表前缀" min-width="160" show-overflow-tooltip>
          <template #default="{ row }"><span class="pay-no">{{ row.partitionPrefix ?? "-" }}</span></template>
        </el-table-column>
        <el-table-column label="粒度" width="80">
          <template #default="{ row }">
            {{ row.partitionGranularity === "DAY" ? "按天" : row.partitionGranularity === "MONTH" ? "按月" : (row.partitionGranularity ?? "-") }}
          </template>
        </el-table-column>
        <el-table-column label="保留天数" width="90" align="right">
          <template #default="{ row }">{{ row.retentionDays ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="提前建表" width="90" align="right">
          <template #default="{ row }">{{ row.createAheadDays ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="迁移截止" width="90" align="right">
          <template #default="{ row }">{{ row.migrateBeforeDays ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="自动建表" width="90">
          <template #default="{ row }">
            <el-tag :type="row.autoCreateEnabled ? 'success' : 'info'" size="small">
              {{ row.autoCreateEnabled ? "开" : "关" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="自动迁移" width="90">
          <template #default="{ row }">
            <el-tag :type="row.autoMigrateEnabled ? 'success' : 'info'" size="small">
              {{ row.autoMigrateEnabled ? "开" : "关" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="迁移模式" width="100">
          <template #default="{ row }">
            <el-tag :type="row.migrationDryRun ? 'warning' : 'danger'" size="small">
              {{ row.migrationDryRun ? "演练" : "真实" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="当前分表" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="pay-no">{{ row.lastPartitionTable ?? "-" }}</span>
          </template>
        </el-table-column>
        <el-table-column label="最近建表" width="170">
          <template #default="{ row }">{{ fmtTime(row.lastPartitionAt) }}</template>
        </el-table-column>
        <el-table-column label="最近迁移" width="170">
          <template #default="{ row }">{{ fmtTime(row.lastMigrateAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="250" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link type="primary" @click="openPreview(row)">预览</el-button>
            <el-button
              link
              type="primary"
              :loading="triggering === `${row.businessType}:create`"
              @click="onCreateNow(row)"
            >
              建表
            </el-button>
            <el-button
              link
              type="warning"
              :loading="triggering === `${row.businessType}:migrate`"
              @click="onMigrateNow(row)"
            >
              迁移
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="pay-empty">暂无分表配置（后端按业务类型内置默认，只在保存后出现在本表）</div>
        </template>
      </el-table>
    </div>

    <!-- 编辑 -->
    <el-dialog v-model="editVisible" :title="`编辑分表配置：${editBusinessType}`" width="660px" destroy-on-close>
      <el-form label-width="130px">
        <el-form-item label="源表">
          <el-input v-model="editForm.sourceTable" placeholder="源表名" style="width: 280px" />
        </el-form-item>
        <el-form-item label="分表前缀">
          <el-input v-model="editForm.partitionPrefix" placeholder="如 pay_order_2" style="width: 280px" />
        </el-form-item>
        <el-form-item label="分表粒度">
          <el-select v-model="editForm.partitionGranularity" style="width: 160px">
            <el-option
              v-for="item in GRANULARITIES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-divider content-position="left">保留与迁移周期</el-divider>
        <el-form-item label="保留天数">
          <el-input v-model="editForm.retentionDays" placeholder="如 365" style="width: 160px" />
        </el-form-item>
        <el-form-item label="提前建表天数">
          <el-input v-model="editForm.createAheadDays" placeholder="如 7" style="width: 160px" />
        </el-form-item>
        <el-form-item label="迁移截止天数">
          <el-input v-model="editForm.migrateBeforeDays" placeholder="如 90" style="width: 160px" />
        </el-form-item>
        <el-form-item label="时间列">
          <el-input v-model="editForm.tableTimeColumn" placeholder="分表时间字段" style="width: 280px" />
        </el-form-item>
        <el-form-item label="主键列">
          <el-input v-model="editForm.tableIdColumn" placeholder="分表主键字段" style="width: 280px" />
        </el-form-item>
        <el-divider content-position="left">执行与数据保留</el-divider>
        <el-form-item label="自动建表">
          <el-switch v-model="editForm.autoCreateEnabled" />
        </el-form-item>
        <el-form-item label="自动迁移">
          <el-switch v-model="editForm.autoMigrateEnabled" />
        </el-form-item>
        <el-form-item label="保留源数据">
          <el-switch v-model="editForm.keepSourceData" />
          <span class="pay-form-tip" style="margin-left: 8px">迁移后是否在源表保留原行</span>
        </el-form-item>
        <el-form-item label="迁移演练模式">
          <el-switch v-model="editForm.migrationDryRun" />
          <span class="pay-form-tip" style="margin-left: 8px">关闭后迁移会真实搬数据</span>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="editForm.remark" type="textarea" :rows="2" style="width: 340px" />
        </el-form-item>
      </el-form>
      <div class="pay-form-tip">
        业务类型不可修改（作为配置主键）；改源表/时间列属高风险操作，保存前请确认与真实表结构一致。
      </div>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="editSubmitting" @click="submitEdit">保存</el-button>
      </template>
    </el-dialog>

    <!-- 预览 -->
    <el-dialog v-model="previewVisible" :title="`分表策略预览：${previewBusinessType}`" width="640px" destroy-on-close>
      <div v-loading="previewLoading">
        <el-descriptions v-if="preview" :column="1" border size="small" class="pay-desc">
          <el-descriptions-item label="业务类型">{{ preview.businessType }}</el-descriptions-item>
          <el-descriptions-item label="源表">{{ preview.sourceTable ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="下次建表">{{ preview.nextPartitionTable ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="迁移目标表">{{ preview.migrateTargetTable ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="迁移截止时间">{{ fmtTime(preview.migrateBeforeTime) }}</el-descriptions-item>
          <el-descriptions-item label="建表任务键">{{ preview.createTaskKey ?? "-" }}</el-descriptions-item>
          <el-descriptions-item label="迁移任务键">{{ preview.migrateTaskKey ?? "-" }}</el-descriptions-item>
        </el-descriptions>
        <div v-else-if="!previewLoading" class="pay-empty">暂无预览数据</div>
      </div>
      <template #footer>
        <el-button @click="previewVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>
