<script setup lang="ts">
/**
 * 发现服务 —— 服务发现状态、协议查询与服务实例列表
 * 后端端点：/ms/monitor/discovery（status / protocols / services）
 * 未启用发现服务时降级展示空列表与提示，不报错。
 * @author CH
 * @since 4.0.0
 */
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import ReIcon from "@repo/ui/re-icon";
import {
  getDiscoveryStatus, queryDiscoveryInstances, listDiscoveryProtocols,
  type DiscoveryStatus, type DiscoveryInstance,
} from "../api";

/** 发现服务状态 */
const status = ref<DiscoveryStatus | null>(null);
/** 服务实例列表 */
const instances = ref<DiscoveryInstance[]>([]);
/** 实例查询说明文案（未启用 / 查询失败时由后端返回） */
const message = ref("");
/** 可用的发现协议选项 */
const protocolOptions = ref<string[]>([]);
/** 查询条件：协议（可选） */
const queryProtocol = ref("");
/** 查询条件：服务标识 uriSpec（可选） */
const queryUriSpec = ref("");
/** 加载中 */
const loading = ref(false);
/** 是否按服务标识（uriSpec）分组展示实例 */
const groupByService = ref(false);
/** 分组模式下被折叠的组 key 集合（按 key 保留，重新查询不打断） */
const collapsedGroups = ref<ReadonlySet<string>>(new Set());

/** 下拉选项（首项为空 = 全部） */
const protocolSelectOptions = () => [
  { label: "全部", value: "" },
  ...protocolOptions.value.map(p => ({ label: p, value: p })),
];

/** 实例表列定义（平铺与分组子表共用） */
const instanceColumns = [
  { prop: "id", label: "ID", width: 100 },
  { prop: "host", label: "主机", width: 150 },
  { prop: "port", label: "端口", width: 80 },
  { prop: "protocol", label: "协议", width: 100 },
  { prop: "weight", label: "权重", width: 80 },
  { prop: "env", label: "环境", width: 90 },
  { prop: "uriSpec", label: "服务标识", minWidth: 140, showOverflowTooltip: true },
  { prop: "metadata", label: "元数据", minWidth: 160, slot: "metadata", showOverflowTooltip: true },
];

/** 按 uriSpec 分组（保持出现顺序，空标识归入「（未设置）」） */
const groupedInstances = computed(() => {
  const map = new Map<string, DiscoveryInstance[]>();
  for (const item of instances.value) {
    const key = item.uriSpec || "（未设置）";
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return Array.from(map, ([key, items]) => ({ key, items }));
});

/** 组是否处于折叠态 */
const isGroupCollapsed = (key: string) => collapsedGroups.value.has(key);

/** 切换分组折叠/展开 */
function toggleGroup(key: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsedGroups.value = next;
}

/**
 * 加载状态 + 协议列表
 */
async function loadStatus() {
  loading.value = true;
  try {
    [status.value, protocolOptions.value] = await Promise.all([
      getDiscoveryStatus(),
      listDiscoveryProtocols().catch(() => []),
    ]);
  } catch (e: any) {
    ElMessage.error(`加载失败：${e?.message ?? e}`);
  } finally {
    loading.value = false;
  }
}

/**
 * 查询服务实例列表
 */
async function loadServices() {
  loading.value = true;
  message.value = "";
  try {
    const result = await queryDiscoveryInstances(
      queryProtocol.value || undefined,
      queryUriSpec.value || undefined,
    );
    instances.value = result?.instances ?? [];
    message.value = result?.message && result.message !== "ok" ? result.message : "";
  } catch (e: any) {
    instances.value = [];
    message.value = `查询失败：${e?.message ?? e}`;
  } finally {
    loading.value = false;
  }
}

/**
 * 刷新状态
 */
function refresh() {
  loadStatus();
  loadServices();
}

onMounted(refresh);
</script>

<template>
  <div class="px disc-page">
    <!-- 状态卡片 -->
    <ReSectionHead description="服务发现能力由可选模块提供，未启用时降级返回空数据">
      <template #title>发现服务</template>
      <template #actions>
        <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="refresh">
          刷新
        </ReButton>
      </template>
    </ReSectionHead>

    <ReCard :radius="12" shadow="never">
      <template #header><span class="card-h">服务发现状态</span></template>
      <div class="status-row">
        <span :class="['status-badge', status?.enabled ? 'status-on' : 'status-off']">
          {{ status?.enabled ? "已启用" : "未启用" }}
        </span>
        <span v-if="status?.enabled && status.availableProtocols?.length" class="muted">
          支持协议：{{ status.availableProtocols.join("、") }}
        </span>
        <span v-else-if="status" class="muted">暂无启用的发现协议配置</span>
        <span v-if="status" class="muted">运行中发现插件：{{ status.runningDiscoveryFilters }} 个</span>
        <span v-else class="muted">加载中…</span>
      </div>
      <div v-if="!status?.enabled" class="hint">
        服务发现未启用：请在 plugin.discovery 配置中开启并声明协议，然后刷新查看。
      </div>
    </ReCard>

    <!-- 查询 + 实例列表 -->
    <ReCard :radius="12" shadow="never">
      <template #header><span class="card-h">服务实例列表</span></template>
      <div class="query-bar">
        <ReSelect
          v-model="queryProtocol"
          :options="protocolSelectOptions()"
          placeholder="协议（全部）"

          clearable
          style="width: 180px"
        />
        <ReInput v-model="queryUriSpec" placeholder="服务标识 uriSpec（可选）" clearable style="width: 240px" />
        <ReButton icon="Search" type="primary" :loading="loading" @click="loadServices">查询</ReButton>
        <div class="group-toggle" title="按服务标识分组展示实例，点击组头可折叠/展开">
          <span class="muted">按服务分组</span>
          <ReSwitch v-model="groupByService" />
        </div>
        <span class="count">
          {{ groupByService ? `共 ${groupedInstances.length} 组 / ${instances.length} 条` : `共 ${instances.length} 条` }}
        </span>
      </div>
      <ReEmpty v-if="message" :description="message" :image-size="70" style="padding: 16px 0" />
      <ReEmpty v-else-if="!instances.length" description="暂无服务实例" :image-size="70" style="padding: 16px 0" />
      <!-- 分组模式：按 uriSpec 分组，组头可折叠/展开，组内为子表 -->
      <template v-else-if="groupByService">
        <div
          v-for="group in groupedInstances"
          :key="group.key"
          class="group-block"
        >
          <div class="group-head" @click="toggleGroup(group.key)">
            <ReIcon
              :name="isGroupCollapsed(group.key) ? 'CaretRight' : 'CaretBottom'"
              :size="12"
              class="group-arrow"
            />
            <span class="group-uri mono">{{ group.key }}</span>
            <span class="group-count">{{ group.items.length }} 个实例</span>
          </div>
          <ReTable
            v-if="!isGroupCollapsed(group.key)"
            :data="group.items"
            :columns="instanceColumns"
            :loading="loading"
            table-id="discovery-instances"
          >
            <template #col-metadata="{ row }">
              <span class="mono">{{ row.metadata ? JSON.stringify(row.metadata) : "—" }}</span>
            </template>
          </ReTable>
        </div>
      </template>
      <ReTable
        v-else
        :data="instances"
        :columns="instanceColumns"
        :loading="loading"

        table-id="discovery-instances"
      >
        <template #col-metadata="{ row }">
          <span class="mono">{{ row.metadata ? JSON.stringify(row.metadata) : "—" }}</span>
        </template>
      </ReTable>
    </ReCard>
  </div>
</template>

<style scoped lang="scss">
.card-h { font-size: 15px; font-weight: 600; }
.px { display: flex; flex-direction: column; gap: 14px; }
.status-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.status-badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
}
.status-on {
  background: rgba(34, 197, 94, 0.15);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.3);
}
.status-off {
  background: rgba(148, 163, 184, 0.15);
  color: #94a3b8;
  border: 1px solid rgba(148, 163, 184, 0.3);
}
.hint {
  margin-top: 10px;
  padding: 10px 12px;
  background: rgba(255, 196, 0, 0.08);
  border: 1px solid rgba(255, 196, 0, 0.25);
  border-radius: 8px;
  color: var(--text-secondary, #cbd5e1);
  font-size: 13px;
}
.muted { color: var(--text-muted, #94a3b8); font-size: 12px; }
.mono { font-family: monospace; font-size: 12px; }
.query-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.count { margin-left: auto; font-size: 12px; color: var(--text-muted, #94a3b8); }
.group-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
}
.group-block {
  margin-bottom: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 8px;
  overflow: hidden;
}
.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  user-select: none;
  background: rgba(148, 163, 184, 0.08);
  transition: background 0.15s;
  &:hover { background: rgba(148, 163, 184, 0.16); }
}
.group-arrow { flex-shrink: 0; color: var(--text-muted, #94a3b8); }
.group-uri { font-size: 13px; font-weight: 600; }
.group-count { margin-left: auto; font-size: 12px; color: var(--text-muted, #94a3b8); }
</style>
