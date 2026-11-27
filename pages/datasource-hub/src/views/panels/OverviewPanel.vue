<template>
  <div>
    <div class="ov-grid">
      <div class="ov-card">
        <div class="ov-num">{{ overview?.federationTotal ?? "-" }}</div>
        <div class="ov-label">联邦配置（启用 {{ overview?.federationEnabled ?? 0 }}）</div>
      </div>
      <div class="ov-card">
        <div class="ov-num">{{ overview?.shardingTotal ?? "-" }}</div>
        <div class="ov-label">分片规则（启用 {{ overview?.shardingEnabled ?? 0 }}）</div>
      </div>
      <div class="ov-card" :class="{ 'ov-card--clickable': overview?.activeFederationSchemas?.length }"
        title="点击查看生效成员明细" @click="openOverviewDetail('fed')">
        <div class="ov-num">{{ overview?.activeCalciteMembers ?? "-" }}</div>
        <div class="ov-label">生效联邦成员</div>
      </div>
      <div class="ov-card" :class="{ 'ov-card--clickable': overview?.activeRuleTables?.length }"
        title="点击查看生效逻辑表明细" @click="openOverviewDetail('rule')">
        <div class="ov-num">{{ overview?.activeShardingTables ?? "-" }}</div>
        <div class="ov-label">生效逻辑表</div>
      </div>
    </div>
    <div class="ov-grid ov-grid--sub">
      <div class="ov-card ov-card--clickable" title="点击查看物化视图页签" @click="activeTab = 'materialized'">
        <div class="ov-num">{{ overview?.materializedRoutes ?? "-" }}</div>
        <div class="ov-label">物化声明点</div>
      </div>
      <div class="ov-card ov-card--clickable" title="点击查看物化视图页签" @click="activeTab = 'materialized'">
        <div class="ov-num">{{ overview?.materializedCaches ?? "-" }}</div>
        <div class="ov-label">物化缓存数据源</div>
      </div>
      <div class="ov-card ov-card--clickable" title="点击查看分区路由页签" @click="activeTab = 'partition'">
        <div class="ov-num">{{ overview?.partitionSources ?? "-" }}</div>
        <div class="ov-label">分区源表</div>
      </div>
      <div class="ov-card ov-card--clickable" title="点击查看分区路由页签" @click="activeTab = 'partition'">
        <div class="ov-num">{{ overview?.partitionTables ?? "-" }}</div>
        <div class="ov-label">分区表总数</div>
      </div>
    </div>
    <div class="ov-status">
      <div>
        Calcite 最近刷新：{{ overview?.calciteLastRefreshAt || "尚未刷新" }}
        <ReTag v-if="overview?.calciteLastRefreshResult" :type="refreshTone(overview?.calciteLastRefreshResult)" size="small" class="ov-status-tag">{{ overview?.calciteLastRefreshResult }}</ReTag>
        <ReTag v-else size="small" type="info" class="ov-status-tag">尚未刷新</ReTag>
      </div>
      <div>
        分片最近刷新：{{ overview?.shardingLastRefreshAt || "尚未刷新" }}
        <ReTag v-if="overview?.shardingLastRefreshResult" :type="refreshTone(overview?.shardingLastRefreshResult)" size="small" class="ov-status-tag">{{ overview?.shardingLastRefreshResult }}</ReTag>
        <ReTag v-else size="small" type="info" class="ov-status-tag">尚未刷新</ReTag>
      </div>
    </div>
    <div class="ov-actions">
      <ReButton :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新联邦</ReButton>
      <ReButton :loading="refreshing === 'sharding'" @click="doRefresh('sharding')">手动刷新分片</ReButton>
      <ReButton @click="loadAll">重新加载</ReButton>
      <ReButton :loading="exporting" @click="doExportConfig">导出配置</ReButton>
      <ReButton :loading="importing" @click="triggerImportConfig">导入配置</ReButton>
      <input ref="importFileRef" type="file" accept="application/json,.json" class="hidden-file-input" @change="onImportFile" />
    </div>
  </div>

  <!-- 概览下钻明细弹窗 -->
  <el-dialog v-model="detailVisible" :title="detailTitle" width="560px" append-to-body>
    <el-input v-model="detailFilter" size="small" clearable placeholder="按名称过滤明细" class="detail-filter" />
    <template v-if="detailFiltered.length">
      <ReTag v-for="item in detailFiltered" :key="item" size="small" class="detail-tag">{{ item }}</ReTag>
    </template>
    <span v-else class="detail-empty">{{ detailItems.length ? "无匹配明细" : "暂无生效数据" }}</span>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElDialog, ElInput, ElTag } from "element-plus";
import { useDsHubCore } from "../../composables/useDsHubCore";
import { useConfigIo } from "../../composables/useConfigIo";
import { refreshTone } from "../../dsHubUtils";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";

defineOptions({ name: "DsHubOverviewPanel" });

const { overview, activeTab, refreshing, doRefresh, loadAll } = useDsHubCore();
const { exporting, importing, importFileRef, doExportConfig, triggerImportConfig, onImportFile } = useConfigIo();

// ==================== 概览下钻明细 ====================
const detailVisible = ref(false);
const detailTitle = ref("");
const detailItems = ref<string[]>([]);
const detailFilter = ref("");
const detailFiltered = computed(() => {
  const kw = detailFilter.value.trim().toLowerCase();
  if (!kw) return detailItems.value;
  return detailItems.value.filter((item) => item.toLowerCase().includes(kw));
});

/** 点击概览「生效」卡片查看明细；无生效数据时不弹窗 */
function openOverviewDetail(kind: "fed" | "rule") {
  const items = kind === "fed"
    ? overview.value?.activeFederationSchemas ?? []
    : overview.value?.activeRuleTables ?? [];
  if (!items.length) return;
  detailTitle.value = kind === "fed" ? "生效联邦成员 Schema" : "生效分片逻辑表";
  detailItems.value = items;
  detailFilter.value = "";
  detailVisible.value = true;
}
</script>

<style scoped>
.ov-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.ov-card {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 16px;
  text-align: center;
}

.ov-num {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.2;
}

.ov-label {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.ov-card--clickable {
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.ov-card--clickable:hover {
  border-color: var(--el-color-primary);
  box-shadow: var(--el-box-shadow-light);
}

.detail-tag {
  margin: 0 8px 8px 0;
}

.detail-empty {
  color: var(--el-text-color-secondary);
}

.ov-status {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.9;
  margin-bottom: 12px;
}

.ov-actions {
  display: flex;
  gap: 8px;
}

.hidden-file-input {
  display: none;
}

/* 概览二级盘点卡：数字略小，与主盘点卡区分 */
.ov-grid--sub .ov-num {
  font-size: 22px;
}

.ov-status-tag {
  margin-left: 8px;
}

.detail-filter {
  margin-bottom: 10px;
}
</style>
