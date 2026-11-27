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
      <el-table :data="partInventory.tables" border size="small">
        <el-table-column label="源表" prop="sourceTable" min-width="150" />
        <el-table-column label="分区前缀" prop="partitionPrefix" min-width="170" />
        <el-table-column label="自动建分区" width="100">
          <template #default="{ row }">{{ row.autoCreateEnabled == null ? "-" : row.autoCreateEnabled ? "是" : "否" }}</template>
        </el-table-column>
        <el-table-column label="分区表数" width="90">
          <template #default="{ row }">{{ row.partitionTables?.length ?? 0 }}</template>
        </el-table-column>
        <el-table-column label="分区表明细" min-width="300">
          <template #default="{ row }">
            <template v-if="row.partitionTables?.length">
              <ReTag v-for="t in row.partitionTables" :key="t" size="small" class="detail-tag">{{ t }}</ReTag>
            </template>
            <span v-else class="detail-empty">未发现</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <ReButton link type="primary" size="small" @click="fillPartitionPreview(row as PartitionTableInfo)">预览区间</ReButton>
          </template>
        </el-table-column>
      </el-table>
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
        <el-table :data="partPreviewRows" border size="small" max-height="320">
          <el-table-column label="表名" prop="name" min-width="220" />
          <el-table-column label="存在性" width="100">
            <template #default="{ row }">
              <ReTag :type="row.exists ? 'success' : 'info'" size="small">{{ row.exists ? "已存在" : "不存在" }}</ReTag>
            </template>
          </el-table-column>
        </el-table>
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
import { ElButton, ElDatePicker, ElEmpty, ElForm, ElFormItem, ElInput, ElMessage, ElOption, ElSelect, ElSwitch, ElTable, ElTableColumn, ElTag } from "element-plus";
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

const { activeTab } = useDsHubCore();

const partInventory = ref<PartitionInventory | null>(null);
const partLoading = ref(false);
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
