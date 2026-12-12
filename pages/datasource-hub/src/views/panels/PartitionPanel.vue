<template>
  <div>
    <div class="pane-toolbar">
      <ReButton type="primary" :loading="partLoading" @click="loadPartition">加载分区盘点</ReButton>
      <span v-if="partInventory" class="pane-note-text">
        配置来源：{{ partInventory.configSource === "pay_partition_config"
          ? "pay_partition_config 配置表"
          : "information_schema 扫描（无前缀配置，前缀按「模式名_part」推定）" }}
      </span>
    </div>
    <template v-if="partInventory">
      <ReTable
        :data="inventoryRows"
        :columns="inventoryColumns"
        :loading="partLoading"
        :pagination="false"
        :toolbar="false"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 520 }"
        :settings="{ border: true, size: 'small' }"
        table-id="ds-partition-inventory"
      >
        <template #col-autoCreate="{ row }">{{ row.autoCreateEnabled == null ? "-" : row.autoCreateEnabled ? "是" : "否" }}</template>
        <template #col-partitionCount="{ row }">{{ (row.partitionTables as string[])?.length ?? 0 }}</template>
        <template #col-partitionTables="{ row }">
          <template v-if="(row.partitionTables as string[])?.length">
            <ReTag v-for="t in (row.partitionTables as string[])" :key="t" size="small" class="detail-tag">{{ t }}</ReTag>
          </template>
          <span v-else class="detail-empty">未发现</span>
        </template>
        <template #col-actions="{ row }">
          <ReButton layout="square" icon="View" tip="预览区间" aria-label="预览区间" type="primary" size="small" @click="fillPartitionPreview(row as unknown as PartitionTableInfo)" />
        </template>
      </ReTable>
      <ReEmpty v-if="!partInventory.tables.length" description="未发现分区配置或分区表" />
    </template>
    <div class="pane-preview">
      <div class="member-head">日期范围预览（按前缀+粒度推算分区表名并核对存在性，不执行 DDL）</div>
      <el-form inline>
        <ReFormItem label="分区前缀">
          <el-input v-model="partPreviewForm.prefix" placeholder="如 t_order_part" style="width: 180px" />
        </ReFormItem>
        <ReFormItem label="粒度">
          <el-select v-model="partPreviewForm.granularity" style="width: 110px">
            <ReOption label="MONTH" value="MONTH" />
            <ReOption label="DAY" value="DAY" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="开始日期">
          <ReDatePicker v-model="partPreviewForm.start" type="date" value-format="YYYY-MM-DD" placeholder="yyyy-MM-dd" />
        </ReFormItem>
        <ReFormItem label="结束日期">
          <ReDatePicker v-model="partPreviewForm.end" type="date" value-format="YYYY-MM-DD" placeholder="yyyy-MM-dd" />
        </ReFormItem>
        <ReFormItem>
          <ReButton type="primary" :loading="partPreviewing" @click="doPartitionPreview">预览</ReButton>
        </ReFormItem>
      </el-form>
      <template v-if="partPreviewResult">
        <div class="route-preview-result">
          覆盖 {{ partPreviewResult.start }} ~ {{ partPreviewResult.end }}：推算 {{ partPreviewResult.total }} 个表名，其中已存在 {{ partPreviewResult.existingCount }} 个
          <el-switch v-model="partPreviewOnlyMissing" size="small" active-text="仅看不存在" class="part-filter-switch" />
        </div>
        <ReTable
          :data="previewTableRows"
          :columns="previewColumns"
          :pagination="false"
          :toolbar="false"
          :virtual-scroll="true"
          :layout-table="{ fill: false, height: 320 }"
          :settings="{ border: true, size: 'small' }"
          table-id="ds-partition-preview"
        >
          <template #col-exists="{ row }">
            <ReTag :type="row.exists ? 'success' : 'info'" size="small">{{ row.exists ? "已存在" : "不存在" }}</ReTag>
          </template>
        </ReTable>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 分区路由页签（A1 页签拆分）。
 *
 * <p>分区表盘点（配置表 / information_schema 扫描两种来源）与日期范围预览
 * （按前缀+粒度推算分区表名并核对存在性，不执行 DDL）。页签首次激活时
 * 惰性加载；直链进入时由 onMounted 补触发，与台账惰性加载同口径。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, onMounted, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import {
  listPartitionTables,
  previewPartitionRange,
  type PartitionInventory,
  type PartitionPreviewResult,
  type PartitionTableInfo,
} from "../../api/dsHubApi";
import { useDsHubCore } from "../../composables/useDsHubCore";
import { errMsg } from "../../dsHubUtils";
import { ReFormItem, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

const { activeTab } = useDsHubCore();

const partInventory = ref<PartitionInventory | null>(null);
const partLoading = ref(false);

/** ReTable 统一宽类型入口（与原 el-table 同一份盘点数据，不做分页截断） */
const inventoryRows = computed(() => (partInventory.value?.tables ?? []) as unknown as Array<Record<string, unknown>>);

/** 分区盘点列定义与原 el-table 逐列对齐；操作列收敛为单枚方形按钮 */
const inventoryColumns: ReTableColumn[] = [
  { prop: "sourceTable", label: "源表", minWidth: 150 },
  { prop: "partitionPrefix", label: "分区前缀", minWidth: 170 },
  { prop: "autoCreate", label: "自动建分区", slot: "autoCreate", width: 100, align: "center" },
  { prop: "partitionCount", label: "分区表数", slot: "partitionCount", width: 90, align: "center" },
  { prop: "partitionTables", label: "分区表明细", slot: "partitionTables", minWidth: 300 },
  { prop: "actions", label: "操作", slot: "actions", width: 50, fixed: "right", align: "right" },
];
const partPreviewing = ref(false);
const partPreviewResult = ref<PartitionPreviewResult | null>(null);
const partPreviewForm = reactive({ prefix: "", granularity: "MONTH", start: "", end: "" });
let partLoaded = false;

async function loadPartition() {
  partLoading.value = true;
  try {
    partInventory.value = await listPartitionTables();
  } catch (e) {
    ElMessage.error(`分区盘点加载失败：${errMsg(e)}`);
  } finally {
    partLoading.value = false;
  }
}

/** 用盘点行的前缀填充预览表单 */
function fillPartitionPreview(row: PartitionTableInfo) {
  partPreviewForm.prefix = row.partitionPrefix;
  partPreviewResult.value = null;
}

async function doPartitionPreview() {
  if (!partPreviewForm.prefix?.trim()) {
    ElMessage.warning("请先填写分区前缀");
    return;
  }
  if (!partPreviewForm.start || !partPreviewForm.end) {
    ElMessage.warning("请选择开始与结束日期");
    return;
  }
  if (partPreviewForm.end < partPreviewForm.start) {
    ElMessage.warning("结束日期不能早于开始日期");
    return;
  }
  partPreviewing.value = true;
  try {
    partPreviewResult.value = await previewPartitionRange({ ...partPreviewForm });
  } catch (e) {
    ElMessage.error(`预览失败：${errMsg(e)}`);
  } finally {
    partPreviewing.value = false;
  }
}

/** A5：预览结果「仅看不存在」开关与过滤后的行 */
const partPreviewOnlyMissing = ref(false);
const partPreviewRows = computed(() => {
  const tables = partPreviewResult.value?.tables ?? [];
  return partPreviewOnlyMissing.value ? tables.filter((t) => !t.exists) : tables;
});

/** ReTable 统一宽类型入口（与原 el-table 同一份预览结果） */
const previewTableRows = computed(() => partPreviewRows.value as unknown as Array<Record<string, unknown>>);

/** 日期范围预览列定义与原 el-table 逐列对齐 */
const previewColumns: ReTableColumn[] = [
  { prop: "name", label: "表名", minWidth: 220 },
  { prop: "exists", label: "存在性", slot: "exists", width: 100, align: "center" },
];

// 页签首次激活时加载数据（与台账惰性加载同口径）
watch(activeTab, (tab) => {
  if (tab === "partition" && !partLoaded) {
    partLoaded = true;
    loadPartition();
  }
});

// 直链进入（query.tab=partition）时 activeTab 初始即命中，watch 不会触发，这里补一次
onMounted(() => {
  if (activeTab.value === "partition" && !partLoaded) {
    partLoaded = true;
    loadPartition();
  }
});
</script>

<style scoped>
.pane-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.pane-note-text {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.pane-preview {
  margin-top: 16px;
}

.member-head {
  font-size: 13px;
  font-weight: 600;
  margin: 4px 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.detail-tag {
  margin: 0 8px 8px 0;
}

.detail-empty {
  color: var(--el-text-color-secondary);
}

.route-preview-result {
  font-size: 13px;
  color: var(--el-color-success);
}

.part-filter-switch {
  margin-left: 12px;
}
</style>
