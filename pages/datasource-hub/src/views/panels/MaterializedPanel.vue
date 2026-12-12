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
      <ReTable
        :data="routeRows"
        :columns="routeColumns"
        :loading="matLoading"
        :pagination="false"
        :toolbar="false"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 520 }"
        :settings="{ border: true, size: 'small' }"
        table-id="ds-materialized-routes"
      >
        <template #col-method="{ row }">{{ row.classLevel ? "（类级）" : row.method }}</template>
        <template #col-annotations="{ row }">
          <ReTag v-for="a in (row.annotations as string[])" :key="a" size="small" class="detail-tag">{{ a }}</ReTag>
        </template>
        <template #col-threshold="{ row }">{{ row.threshold ?? "默认" }}</template>
        <template #col-dataSource="{ row }">{{ row.dataSource || "上下文/master" }}</template>
      </ReTable>
      <div class="member-head">
        物化缓存数据源（按前缀 {{ matConfig.cacheDataSourcePrefix }} 命中；未列出的名字路由时回落源库）
      </div>
      <ReTable
        :data="cacheRows"
        :columns="cacheColumns"
        :loading="matLoading"
        :pagination="false"
        :toolbar="false"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 520 }"
        :settings="{ border: true, size: 'small' }"
        table-id="ds-materialized-caches"
      />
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
import { onMounted, ref, watch, computed } from "vue";
import { ElMessage } from "element-plus";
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
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

const { activeTab } = useDsHubCore();

const matConfig = ref<MaterializedConfig | null>(null);
const matRoutes = ref<MaterializedRoutePoint[]>([]);
const matCaches = ref<MaterializedCache[]>([]);

/** ReTable 统一宽类型入口（与原 el-table 同一份盘点数据，不做分页截断） */
const routeRows = computed(() => matRoutes.value as unknown as Array<Record<string, unknown>>);
const cacheRows = computed(() => matCaches.value as unknown as Array<Record<string, unknown>>);

/** 注解声明点列定义与原 el-table 逐列对齐 */
const routeColumns: ReTableColumn[] = [
  { prop: "className", label: "类", minWidth: 280, showOverflowTooltip: true },
  { prop: "method", label: "方法", slot: "method", minWidth: 140 },
  { prop: "annotations", label: "注解", slot: "annotations", minWidth: 200 },
  { prop: "threshold", label: "阈值", slot: "threshold", width: 90 },
  { prop: "dataSource", label: "指定源库", slot: "dataSource", minWidth: 120 },
];

/** 物化缓存数据源列定义与原 el-table 逐列对齐 */
const cacheColumns: ReTableColumn[] = [
  { prop: "name", label: "数据源名", minWidth: 200 },
  { prop: "cacheKey", label: "缓存键", minWidth: 160 },
  { prop: "dataSourceClass", label: "实现类", minWidth: 260, showOverflowTooltip: true },
];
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
