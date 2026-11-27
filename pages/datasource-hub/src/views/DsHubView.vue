<style src="@repo/theme/styles/data-workspace.css"></style>
<template>
  <div class="ds-hub data-workspace">
    <div class="hub-back-row">
      <ReButton size="small" link :icon="ArrowLeft" @click="goBackToCenter">返回数据源中心</ReButton>
    </div>
    <el-tabs v-model="activeTab">
      <el-tab-pane label="概览" name="overview">
        <OverviewPanel />
      </el-tab-pane>
      <el-tab-pane label="Calcite 联邦" name="calcite">
        <CalcitePanel />
      </el-tab-pane>
      <el-tab-pane label="分库分表" name="sharding">
        <ShardingPanel />
      </el-tab-pane>
      <el-tab-pane label="物理表管理" name="tables">
        <TablesPanel />
      </el-tab-pane>
      <el-tab-pane label="物化视图" name="materialized" lazy>
        <MaterializedPanel />
      </el-tab-pane>
      <el-tab-pane label="分区路由" name="partition" lazy>
        <PartitionPanel />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts">
/**
 * 数据源运行时管理页（编排层，A1 页签拆分）。
 *
 * <p>本组件只负责：返回数据源中心入口、页签编排与 activeTab 的路由
 * query.tab 双向同步（刷新 / 分享链接可直达指定页签）。各页签的业务面板
 * 拆分至 ./panels/*，跨页签共享状态收敛在 useDsHubCore 单例；物化视图 /
 * 分区路由两个页签保持 lazy，由各自面板在首次激活 / 直链进入时惰性加载。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowLeft } from "@element-plus/icons-vue";
import { ElButton, ElTabPane, ElTabs } from "element-plus";
import { normalizeTab, useDsHubCore } from "../composables/useDsHubCore";
import OverviewPanel from "./panels/OverviewPanel.vue";
import CalcitePanel from "./panels/CalcitePanel.vue";
import ShardingPanel from "./panels/ShardingPanel.vue";
import TablesPanel from "./panels/TablesPanel.vue";
import MaterializedPanel from "./panels/MaterializedPanel.vue";
import PartitionPanel from "./panels/PartitionPanel.vue";
import ReButton from "@repo/ui/re-button";

defineOptions({ name: "DsHubView" });

const route = useRoute();
const router = useRouter();
const { activeTab, loadAll } = useDsHubCore();

/** A1 页签持久化：与路由 query.tab 双向同步，刷新 / 分享链接可直达指定页签 */
watch(activeTab, (tab) => {
  if (route.query.tab !== tab) {
    router.replace({ query: { ...route.query, tab } }).catch(() => undefined);
  }
});

watch(() => route.query.tab, (v) => {
  const tab = normalizeTab(v);
  if (activeTab.value !== tab) {
    activeTab.value = tab;
  }
});

/** A8 返回数据源中心 */
function goBackToCenter() {
  router.push("/datasource");
}

onMounted(() => {
  loadAll();
});
</script>

<style scoped>
.ds-hub {
  padding: 12px 16px;
}

.hub-back-row {
  margin-bottom: 8px;
}
</style>
