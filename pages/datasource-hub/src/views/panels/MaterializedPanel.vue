<template>
  <div>
    <ReAlert type="info" :closable="false" show-icon class="pane-note"
      title="只读盘点：查询按注解阈值命中内存副本，未命中回落源库；当前实现写后刷新为 no-op，不具备主动重建副本能力。" />
    <template v-if="matConfig?.enabled">
      <div class="ov-grid">
        <div class="ov-card">
          <div class="ov-num">{{ matConfig.defaultThreshold }}</div>
          <div class="ov-label">默认行数阈值</div>
        </div>
        <div class="ov-card">
          <div class="ov-num">{{ matConfig.refreshIntervalSeconds > 0 ? `${matConfig.refreshIntervalSeconds}s` : "关闭" }}</div>
          <div class="ov-label">自动刷新间隔</div>
        </div>
        <div class="ov-card">
          <div class="ov-num">{{ matRoutes.length }}</div>
          <div class="ov-label">注解声明点</div>
        </div>
        <div class="ov-card">
          <div class="ov-num">{{ matCaches.length }}</div>
          <div class="ov-label">物化缓存数据源</div>
        </div>
      </div>
      <div class="ov-actions">
        <ReButton :loading="matRefreshing" @click="doMaterializedRefresh">尝试触发刷新</ReButton>
        <ReButton :loading="matLoading" @click="loadMaterialized">重新加载</ReButton>
      </div>
      <div class="member-head">注解声明点（@MaterializedRoute / @MaterializedRefresh）</div>
      <el-table :data="matRoutes" border size="small">
        <el-table-column label="类" prop="className" min-width="280" show-overflow-tooltip />
        <el-table-column label="方法" min-width="140">
          <template #default="{ row }">{{ row.classLevel ? "（类级）" : row.method }}</template>
        </el-table-column>
        <el-table-column label="注解" min-width="200">
          <template #default="{ row }">
            <ReTag v-for="a in row.annotations" :key="a" size="small" class="detail-tag">{{ a }}</ReTag>
          </template>
        </el-table-column>
        <el-table-column label="阈值" width="90">
          <template #default="{ row }">{{ row.threshold ?? "默认" }}</template>
        </el-table-column>
        <el-table-column label="指定源库" min-width="120">
          <template #default="{ row }">{{ row.dataSource || "上下文/master" }}</template>
        </el-table-column>
      </el-table>
      <div class="member-head">
        物化缓存数据源（按前缀 {{ matConfig.cacheDataSourcePrefix }} 命中；未列出的名字路由时回落源库）
      </div>
      <el-table :data="matCaches" border size="small">
        <el-table-column label="数据源名" prop="name" min-width="200" />
        <el-table-column label="缓存键" prop="cacheKey" min-width="160" />
        <el-table-column label="实现类" prop="dataSourceClass" min-width="260" show-overflow-tooltip />
      </el-table>
    </template>
    <ReEmpty v-else-if="!matLoading"
      :description="matConfig === null ? '未取到物理化配置（后端未启用或接口异常）' : '后端未启用 SQL 物理化（plugin.datasource.materialized.enabled=false）'" />
  </div>
</template>

<script setup lang="ts">
/**
 * 物化视图页签（A1 页签拆分）。
 *
 * <p>只读盘点：SQL 物理化配置、注解声明点与物化缓存数据源。页签首次激活时
 * 惰性加载（watch activeTab）；直链进入时由 onMounted 补触发，与台账惰性
 * 加载同口径。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { onMounted, ref, watch } from "vue";
import { ElAlert, ElButton, ElEmpty, ElMessage, ElTable, ElTableColumn, ElTag } from "element-plus";
import {
  fetchMaterializedConfig,
  listMaterializedCaches,
  listMaterializedRoutes,
  refreshMaterialized,
  type MaterializedCache,
  type MaterializedConfig,
  type MaterializedRoutePoint,
} from "../../api/dsHubApi";
import { useDsHubCore } from "../../composables/useDsHubCore";
import { errMsg } from "../../dsHubUtils";
import { ReAlert } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";

const { activeTab } = useDsHubCore();

const matConfig = ref<MaterializedConfig | null>(null);
const matRoutes = ref<MaterializedRoutePoint[]>([]);
const matCaches = ref<MaterializedCache[]>([]);
const matLoading = ref(false);
const matRefreshing = ref(false);
let matLoaded = false;

async function loadMaterialized() {
  matLoading.value = true;
  try {
    const [config, routes, caches] = await Promise.all([
      fetchMaterializedConfig(),
      listMaterializedRoutes(),
      listMaterializedCaches(),
    ]);
    matConfig.value = config;
    matRoutes.value = routes ?? [];
    matCaches.value = caches ?? [];
  } catch (e) {
    ElMessage.error(`物化盘点加载失败：${errMsg(e)}`);
  } finally {
    matLoading.value = false;
  }
}

async function doMaterializedRefresh() {
  matRefreshing.value = true;
  try {
    const r = await refreshMaterialized();
    if (r?.supported) {
      ElMessage.success("刷新已触发");
    } else {
      ElMessage.warning(r?.message || "当前实现不支持主动刷新");
    }
  } catch (e) {
    ElMessage.error(`刷新失败：${errMsg(e)}`);
  } finally {
    matRefreshing.value = false;
  }
}

// 页签首次激活时加载数据（与台账惰性加载同口径）
watch(activeTab, (tab) => {
  if (tab === "materialized" && !matLoaded) {
    matLoaded = true;
    loadMaterialized();
  }
});

// 直链进入（query.tab=materialized）时 activeTab 初始即命中，watch 不会触发，这里补一次
onMounted(() => {
  if (activeTab.value === "materialized" && !matLoaded) {
    matLoaded = true;
    loadMaterialized();
  }
});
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

.ov-actions {
  display: flex;
  gap: 8px;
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

.pane-note {
  margin-bottom: 12px;
}
</style>
