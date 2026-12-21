
<template>
  <div class="dsm tel-page data-workspace data-console" :class="{ 'is-fullscreen': isFullscreen }">
    <!-- Winc 工作台外壳：顶栏（品牌徽标 / 标题 / 状态 / 工具）+ 页签条 + 内容区 + Winc 状态栏 -->
    <DsWincWorkbench
      title="Prometheus 服务管理"
      icon="DataLine"
      badge="PR"
      :status-text="statusText"
      :status-tone="statusTone"
      :meta="metaText"
      :tabs="workspaceTabs"
      :model-value="activeTab"
      :show-sidebar="false"
      :loading="overviewLoading"
      refresh-tip="刷新总览"
      refresh-test-id="prm-btn-refresh"
      :feature-panel="wincF"
      language="PromQL"
      :workspace="source?.name || 'Prometheus 控制台'"
      :breadcrumb="['数据源中心', source?.name || '未选择数据源', activeTabLabel]"
      :status-items="workspaceStatusItems"
      @update:model-value="onWorkspaceTabChange"
      @refresh="reloadOverview"
    >
      <template #toolbar>
        <div v-if="wincF.isOn('btn-select')" class="dsm-db-select">
          <ReSelect :model-value="datasourceId" data-testid="prm-select-source" placeholder="选择实例" @change="onSwitchSource">
            <ReOption
              v-for="d in sources"
              :key="d.id"
              :value="d.id ?? ''"
              :label="d.name || `${d.host}:${d.port || 9090}`"
            />
          </ReSelect>
        </div>

        <DsAutoRefreshSwitch v-if="wincF.isOn('btn-auto')" v-model="autoRefreshInterval" :countdown="autoRefreshCountdown" />
      </template>

      <!-- 重试要重新 bind + 重取总览：只 reloadOverview 的话，数据源类型不匹配
           这类 gap 永远清不掉，按钮就是死的（与 etcd/neo4j/nacos/zk/redis/influx 对齐） -->
      <MiddlewareGap v-if="gap" :text="gap" @retry="onGapRetry" />

      <section v-else class="prm-main">
        <PromOverviewPanel
          v-if="activeTab === 'overview'"
          v-loading="overviewLoading"
          :loading="overviewLoading"
          :data="overview"
        />
        <PromQueryPanel v-else-if="activeTab === 'query'" :datasource-id="datasourceId" />
        <PromMonitorPanel v-else-if="activeTab === 'monitor'" :datasource-id="datasourceId" />
        <PromConfigPanel v-else-if="activeTab === 'config'" :datasource-id="datasourceId" />
        <PromLayoutPanel v-else-if="activeTab === 'layout'" :datasource-id="datasourceId" />
      </section>
    </DsWincWorkbench>
  </div>
</template>

<script setup lang="ts" name="PrometheusManageView">
/**
 * Prometheus 控制台：总览 / 查询 / 监控 / 配置 / 自定义看板。
 */
// 卡片视觉统一底座（16px 圆角/透明边框/双层投影，见 packages/ui shared/re-surface.css）
import "@repo/ui/surface";
import { message } from "@repo/core";
import { computed, onMounted, ref, watch } from "vue";

import type { ReLayoutTab } from "@repo/ui/re-layout";
import ReSelect from "@repo/ui/re-select";
import { ReOption } from "@repo/ui/re-kit";
import DsWincWorkbench from "../../components/console/winc/DsWincWorkbench.vue";
import { useWincFeatures } from "../../composables/useWincFeatures";
import MiddlewareGap from "../../components/console/MiddlewareGap.vue";
import DsAutoRefreshSwitch from "../../components/console/DsAutoRefreshSwitch.vue";
import { useAutoRefresh } from "../../composables/useAutoRefresh";
import { useConsoleFullscreen } from "../../composables/useConsoleFullscreen";
import PromOverviewPanel from "../../components/console/prometheus/PromOverviewPanel.vue";
import PromQueryPanel from "../../components/console/prometheus/PromQueryPanel.vue";
import PromMonitorPanel from "../../components/console/prometheus/PromMonitorPanel.vue";
import PromConfigPanel from "../../components/console/prometheus/PromConfigPanel.vue";
import PromLayoutPanel from "../../components/console/prometheus/PromLayoutPanel.vue";
import { useMiddlewareSource } from "../../utils/middlewareSource";
import { fetchPrometheusOverview, fetchPrometheusSources, type PromOverview } from "../../api/prometheus/api";

const { datasourceId, source, gap, bind, ready, fail } = useMiddlewareSource();
/** 弹出新页面（/prometheus/full standalone 路由，纯组件沉浸式） */
const { isFullscreen } = useConsoleFullscreen();

const tabs = [
  { name: "overview", label: "总览", icon: "Odometer" },
  { name: "query", label: "查询", icon: "Search" },
  { name: "monitor", label: "监控", icon: "Monitor" },
  { name: "config", label: "配置", icon: "Setting" },
  { name: "layout", label: "自定义布局", icon: "Grid" },
] as const;

const activeTab = ref<(typeof tabs)[number]["name"]>("overview");

/**
 * Prometheus 控制台「功能面板」：按钮 / 页签逐项开关，按「当前用户 + prometheus」持久化。
 * 页签类 id 统一为 `tab-<name>`；未列出的核心页签（总览 / 查询）始终显示。
 */
const wincF = useWincFeatures("prometheus", [
  { id: "btn-select", label: "实例选择", hint: "切换 Prometheus 数据源", group: "button" },
  { id: "btn-auto", label: "自动刷新", group: "button" },
  { id: "tab-monitor", label: "页签 · 监控", hint: "采集目标与告警监控", group: "feature" },
  { id: "tab-config", label: "页签 · 配置", hint: "prometheus.yml 配置管理", group: "feature" },
  { id: "tab-layout", label: "页签 · 自定义布局", hint: "看板卡片排布", group: "feature" },
]);
/** 可在功能面板里关闭的页签（feature id = `tab-<name>`） */
const OPTIONAL_TABS = new Set(["monitor", "config", "layout"]);
/** 当前功能面板下可见的页签 */
const visibleTabs = computed(() => tabs.filter((t) => !OPTIONAL_TABS.has(t.name) || wincF.isOn(`tab-${t.name}`)));

/** ReLayout 页签条数据：id 与 activeTab 同名，图标沿用分区图标 */
const workspaceTabs = computed<ReLayoutTab[]>(() =>
  visibleTabs.value.map((t) => ({ id: t.name, label: t.label, icon: t.icon, closable: false, testId: `prm-tab-${t.name}` })),
);
const activeTabLabel = computed(() => visibleTabs.value.find((t) => t.name === activeTab.value)?.label || "");
/** 功能面板关闭了当前所在页签时，自动回到第一个仍可见的页签 */
watch(visibleTabs, (list) => {
  if (!list.some((t) => t.name === activeTab.value)) activeTab.value = list[0]?.name || "overview";
});

const sources = ref<Awaited<ReturnType<typeof fetchPrometheusSources>>>([]);
const overview = ref<PromOverview | null>(null);
const overviewLoading = ref(false);

/** 顶栏状态：可达 / 不可达 / 加载中 / 未知 */
const statusText = computed(() => {
  if (overviewLoading.value) {
    return "加载中";
  }
  if (!overview.value) {
    return "状态未知";
  }
  return overview.value.reachable ? "运行中" : "不可达";
});

/** 顶栏状态语义色（DsWincWorkbench statusTone） */
const statusTone = computed<"running" | "stopped" | "error" | "loading" | "unknown">(() => {
  if (overviewLoading.value && !overview.value) return "loading";
  if (!overview.value) return "unknown";
  return overview.value.reachable ? "running" : "stopped";
});

/** Winc 状态栏右侧附加项：只放真实取到的实例地址 / 版本 / Revision */
const workspaceStatusItems = computed(() => {
  const items: { id: string; label: string; title?: string }[] = [];
  if (source.value) items.push({ id: "endpoint", label: `${source.value.host}:${source.value.port || 9090}`, title: "实例地址" });
  if (overview.value?.version) items.push({ id: "version", label: `v${overview.value.version}`, title: "Prometheus 版本" });
  if (overview.value?.revision) items.push({ id: "revision", label: overview.value.revision.slice(0, 8), title: "Revision" });
  return items;
});

const stateClass = computed(() => ({
  "is-running": !overviewLoading.value && overview.value?.reachable === true,
  "is-stopped": !overviewLoading.value && overview.value?.reachable === false,
  "is-unknown": !overviewLoading.value && !overview.value,
  "is-loading": overviewLoading.value,
}));

/** 版本信息进顶栏 */
const metaText = computed(() => {
  const o = overview.value;
  if (!o) {
    return "";
  }
  const parts: string[] = [];
  if (o.version) {
    parts.push(`v${o.version}`);
  }
  if (o.revision) {
    parts.push(o.revision.slice(0, 8));
  }
  if (source.value) {
    parts.push(`${source.value.host}:${source.value.port || 9090}`);
  }
  return parts.join(" · ");
});

function goTab(name: string): void {
  activeTab.value = name as (typeof tabs)[number]["name"];
}

/** ReLayout 页签条切换（id 即分区名） */
function onWorkspaceTabChange(id: string | number): void {
  goTab(String(id));
}

async function onGapRetry(): Promise<void> {
  await bind("prometheus");
  if (datasourceId.value) {
    await reloadOverview();
  }
}

async function reloadOverview(): Promise<void> {
  if (!datasourceId.value) {
    overview.value = null;
    return;
  }
  overviewLoading.value = true;
  try {
    overview.value = await fetchPrometheusOverview(datasourceId.value);
    ready();
  } catch (e) {
    overview.value = null;
    fail(e, "/ms/monitor/prometheus/overview");
    message.error(`总览加载失败：${(e as Error)?.message ?? e}`);
  } finally {
    overviewLoading.value = false;
  }
}

async function onSwitchSource(id: number): Promise<void> {
  datasourceId.value = id;
  overview.value = null;
  await bind("prometheus");
  if (datasourceId.value) {
    await reloadOverview();
  }
}

/**
 * 自动刷新：总览（实例状态 / 抓取目标 / 告警）。
 *
 * <p>默认关闭。Prometheus 的管理页会顺带读 targets 与 alerts，属于运维巡检场景，
 * 用户开了档位就是明确想要轮询。</p>
 */
const {
  interval: autoRefreshInterval,
  countdown: autoRefreshCountdown,
} = useAutoRefresh({
  onRefresh: reloadOverview,
  storageKey: "datasource.prometheus",
});

onMounted(async () => {
  try {
    sources.value = (await fetchPrometheusSources()) || [];
  } catch {
    // 列表拿不到时下拉为空，不影响已选数据源的使用
  }
  await bind("prometheus", sources.value);
  if (datasourceId.value) {
    await reloadOverview();
  }
});
</script>

<style scoped lang="scss">
/* 整页：IDE 工作台皮肤由主题层 data-console-ide.css 统一（--ws-* 令牌扁平画布） */
.dsm {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--el-card-bg-color, var(--ws-card));
}

.dsm-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 0;
}

.dsm-toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.dsm-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}

.dsm-prom-icon {
  color: #e6522c;
}

.dsm-toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.dsm-db-select {
  width: 200px;
  flex-shrink: 0;
}

/* 运行状态胶囊：与 nginx 同款五态 */
.prm-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 9999px;
  font-size: 12px;
  line-height: 18px;
  border: 1px solid transparent;
  white-space: nowrap;

  &.is-running {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 12%, transparent);
    border-color: color-mix(in srgb, var(--status-success) 32%, transparent);
  }

  &.is-stopped {
    color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 12%, transparent);
    border-color: color-mix(in srgb, var(--status-error) 32%, transparent);
  }

  &.is-unknown {
    color: var(--text-secondary);
    background: var(--bg-fill);
    border-color: var(--border-subtle);
  }

  &.is-loading {
    color: var(--brand-500);
    background: color-mix(in srgb, var(--brand-500) 12%, transparent);
    border-color: color-mix(in srgb, var(--brand-500) 32%, transparent);
  }
}

.prm-state-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
}

.prm-meta {
  font-size: 12px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 主体布局（对齐 nginx：侧栏白卡片 + 6px 间距） */
.dsm-body {
  display: flex;
  flex: 1;
  gap: 6px;
  overflow: hidden;
  min-height: 0;
}

/* 主体 ReLayout：分区只在顶部页签条（左侧导航与页签重复已删），内容区吃满宽度并自滚动 */
.prm-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  background: var(--el-card-bg-color, var(--ws-card));
}

.prm-main > * {
  min-height: 100%;
}
</style>
