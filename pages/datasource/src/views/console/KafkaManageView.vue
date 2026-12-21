
<template>
  <div class="dsm tel-page data-workspace data-console" :class="{ 'is-fullscreen': isFullscreen }">
    <!-- Winc 工作台外壳：顶栏（品牌徽标 / 标题 / 状态 / 工具）+ 页签条 + 内容区 + Winc 状态栏 -->
    <DsWincWorkbench
      :title="source?.name || 'Kafka'"
      icon="Coin"
      badge="KF"
      :status-text="workbenchStatusText"
      :status-tone="workbenchStatusTone"
      :meta="source ? `${source.host}:${source.port || 9092}` : ''"
      :tabs="workspaceTabs"
      :model-value="activeTab"
      :show-sidebar="false"
      storage-key="datasource.kafka.workspace.v1"
      :loading="loading"
      refresh-tip="刷新"
      refresh-test-id="kafka-btn-refresh"
      :feature-panel="wincF"
      language="Kafka"
      :workspace="source?.name || 'Kafka'"
      :breadcrumb="['数据源中心', source?.name || '未选择数据源', activeTab === 'query' ? '只读查询' : '主题与消息']"
      :status-items="workbenchStatusItems"
      @update:model-value="onWorkspaceTabChange"
      @refresh="refresh"
    >
      <template #toolbar>
        <ReButton v-if="wincF.isOn('btn-capability')" size="small" icon="Setting" tip="能力声明" show-text data-testid="kafka-btn-capability" :loading="capabilityLoading" @click="loadCapability">能力声明</ReButton>
        <ReButton v-if="wincF.isOn('btn-test')" size="small" icon="Connection" tip="测试连接" show-text data-testid="kafka-btn-test" :disabled="!source" :loading="testing" @click="testConnection">测试连接</ReButton>
        <DsAutoRefreshSwitch v-if="wincF.isOn('btn-auto')" v-model="autoRefreshInterval" :countdown="autoRefreshCountdown" />
        <ReButton size="small" type="primary" icon="Search" tip="只读查询" show-text data-testid="kafka-btn-query" :disabled="!source" @click="activeTab = 'query'">只读查询</ReButton>
      </template>

      <MiddlewareGap v-if="(gap) && wincF.isOn('btn-query')" :text="gap" @retry="refresh" />

      <div v-else class="dsm-content">
    <!-- 统计卡：主题总数（有数据时展示，顶部 3px 色条） -->
        <div class="stat-grid" v-if="topics.length">
          <div class="stat-card" style="--accent: var(--brand-500, var(--apm-accent))">
            <div class="stat-label">主题总数</div>
            <div class="stat-value">{{ topics.length }}</div>
            <div class="stat-trend">{{ activeTopic ? '已选 ' + activeTopic : '—' }}</div>
          </div>
        </div>
        <div class="dsm-info-card re-surface">
          <div class="dsm-info-row">
            <span class="dsm-info-label">数据源</span>
            <span class="dsm-info-value">{{ source ? source.name : "未选择" }}</span>
          </div>
          <div class="dsm-info-row">
            <span class="dsm-info-label">连接地址</span>
            <span class="dsm-info-value mono">{{ source ? `${source.host}:${source.port || 9092}` : "—" }}</span>
          </div>
          <div class="dsm-info-row">
            <span class="dsm-info-label">能力</span>
            <span class="dsm-info-value">{{ capabilityText }}</span>
          </div>
          <div class="dsm-info-row">
            <span class="dsm-info-label">集群 ID</span>
            <span class="dsm-info-value mono">{{ testResult.version || "未测试" }}</span>
          </div>
          <div class="dsm-info-row">
            <span class="dsm-info-label">连接详情</span>
            <span class="dsm-info-value">{{ testResult.detail || "未测试" }}</span>
          </div>
        </div>

        <div v-if="activeTab === 'topics'" class="dsm-section">
          <div class="dsm-section-title">
            {{ topNodeLabel }}（{{ topics.length }}）
            <div class="dsm-section-actions">
              <ReButton text @click="loadTopics">
                <template #icon><ReIcon name="Refresh" size="12" /></template>刷新
              </ReButton>
            </div>
          </div>
          <ReTable
            :data="topics"
            :columns="topicColumns"
            :loading="loading"
            stripe
            border
            height="320px"
            @row-click="selectTopic"
            :config="{ pagination: { enable: false } }"
          >
            <template #col-label="{ row }">
              <span class="mono">{{ (row as KafkaTreeNode).label }}</span>
            </template>
            <template #col-actions="{ row }">
              <!--
                .stop 必须加：表格上挂了 @row-click="selectTopic"，按钮的 click
                会继续冒泡到行，于是「分区」与行点击同时触发 selectTopic，
                同一个 Topic 发两次 /children（与 ES 页同源缺陷）。
              -->
              <ReButton text type="primary" @click.stop="selectTopic(row)">
                <template #icon><ReIcon name="FolderOpened" size="12" /></template>分区
              </ReButton>
            </template>
          </ReTable>
          <ReEmpty v-if="!loading && topics.length === 0" description="未读取到 Topic，可先执行只读查询 topics" />
        </div>

        <div v-if="activeTab === 'topics' && activeTopic" class="dsm-section">
          <div class="dsm-section-title">
            {{ childNodeLabel }} - {{ activeTopic }}
            <div class="dsm-section-actions">
              <ReButton text @click="loadChildren(activeTopic)">
                <template #icon><ReIcon name="Refresh" size="12" /></template>刷新
              </ReButton>
            </div>
          </div>
          <ReTable
            :data="children"
            :columns="childColumns"
            :loading="loading"
            stripe
            border
            height="240px"
            :config="{ pagination: { enable: false } }"
          />
        </div>

        <div v-if="activeTab === 'query'" class="dsm-query-area">
          <div class="dsm-query-toolbar">
            <ReInput
              v-model="queryExpression"
              :placeholder="queryPlaceholder"
              class="dsm-query-input"
              data-testid="kafka-query-expression"
              @keyup.enter="executeQuery"
            />
            <ReButton
              type="primary"
              :loading="queryLoading"
              data-testid="kafka-btn-execute"
              @click="executeQuery"
            >
              <template #icon><ReIcon name="VideoPlay" size="12" /></template>执行
            </ReButton>
          </div>
          <ReAlert v-if="capability?.queryDescription" type="info" :closable="false" :title="capability.queryDescription" class="dsm-query-hint" />
          <div class="dsm-query-result">
            <div class="dsm-query-header">
              查询结果
              <span v-if="queryResult" class="dsm-query-meta">
                {{ queryResult.rowCount }} 行 · {{ queryResult.executionTimeMs }} ms
                <DsQueryTruncatedHint
                  :truncated="queryResult.truncated"
                  :shown="queryResult.rows.length"
                  :total="queryResult.totalRows"
                  dialect="kafka"
                />
              </span>
            </div>
            <ReTable
              v-if="queryResult && queryResult.columns.length > 0"
              :data="queryResult.rows"
              :columns="queryColumns"
              stripe
              border
              :layout-table="{ height: '360px' }"
            />
            <ReEmpty v-else :description="queryEmptyText" />
          </div>
        </div>
      </div>
    </DsWincWorkbench>
  </div>
</template>

<script setup lang="ts">
/**
 * Kafka 管理页
 *
 * <p>只消费宿主通用中间件 SPI 契约（/ms/monitor/middleware/**），不在前端写死
 * 旧版 Kafka 专属接口。Kafka 能力包未安装时后端返回「功能未开放」，页面展示原因；
 * 已安装但当前环境没有真实 Broker 时，能力声明与优雅失败仍可验收。</p>
 *
 * @author CH
 * @since 4.0.0.46
 */
import { computed, onMounted, ref, watch } from "vue";
import { message } from "@repo/core";
import { ReAlert } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import type { ReLayoutTab } from "@repo/ui/re-layout";
import ReTable from "@repo/ui/re-table";
import DsWincWorkbench from "../../components/console/winc/DsWincWorkbench.vue";
import { useWincFeatures } from "../../composables/useWincFeatures";
import MiddlewareGap from "../../components/console/MiddlewareGap.vue";
import DsAutoRefreshSwitch from "../../components/console/DsAutoRefreshSwitch.vue";
import DsQueryTruncatedHint from "../../components/console/DsQueryTruncatedHint.vue";
import { useAutoRefresh } from "../../composables/useAutoRefresh";
import { useConsoleFullscreen } from "../../composables/useConsoleFullscreen";
import { useMiddlewareSource } from "../../utils/middlewareSource";
import {
  fetchKafkaCapability,
  fetchKafkaChildren,
  fetchKafkaTopNodes,
  queryKafka,
  testKafkaConnection,
  type KafkaCapability,
  type KafkaQueryResult,
  type KafkaTreeNode,
} from "../../api/kafkaManageApi";

defineOptions({ name: "KafkaManageView" });

const { datasourceId, source, gap, bind, ready } = useMiddlewareSource();
/** 弹出新页面（/kafka/full standalone 路由，纯组件沉浸式） */
const { isFullscreen } = useConsoleFullscreen();

const capability = ref<KafkaCapability | null>(null);
const capabilityLoading = ref(false);
const topics = ref<KafkaTreeNode[]>([]);
const children = ref<KafkaTreeNode[]>([]);
const activeTopic = ref("");
const loading = ref(false);
const testing = ref(false);
const queryLoading = ref(false);
const activeTab = ref<"topics" | "query">("topics");

/**
 * Kafka 控制台「功能面板」：按钮 / 页签逐项开关，按「当前用户 + kafka」持久化。
 */
const wincF = useWincFeatures("kafka", [
  { id: "btn-capability", label: "能力声明", hint: "查看后端声明的 Kafka 能力", group: "button" },
  { id: "btn-test", label: "测试连接", group: "button" },
  { id: "btn-auto", label: "自动刷新", group: "button" },
  { id: "btn-query", label: "只读查询入口", hint: "顶栏「只读查询」快捷按钮", group: "button" },
  { id: "tab-query", label: "页签 · 只读查询", hint: "关闭后只保留主题列表页签", group: "feature" },
]);
const OPTIONAL_TABS = new Set(["query"]);
/** 全部页签：主题列表 / 只读查询（原 .dsm-tabs 两个按钮） */
const ALL_TABS: ReLayoutTab[] = [
  { id: "topics", label: "主题列表", icon: "Collection", closable: false, testId: "kafka-tab-topics" },
  { id: "query", label: "只读查询", icon: "Search", closable: false, testId: "kafka-tab-query" },
];
/** ReLayout 页签条数据：按功能面板过滤 */
const workspaceTabs = computed<ReLayoutTab[]>(() => ALL_TABS.filter((t) => !OPTIONAL_TABS.has(String(t.id)) || wincF.isOn(`tab-${t.id}`)));
/** 功能面板关闭了当前所在页签时，自动回到第一个仍可见的页签 */
watch(workspaceTabs, (list) => {
  if (!list.some((t) => t.id === activeTab.value)) activeTab.value = String(list[0]?.id || "topics") === "query" ? "query" : "topics";
});

/** ReLayout 页签条切换 */
function onWorkspaceTabChange(id: string | number): void {
  activeTab.value = String(id) === "query" ? "query" : "topics";
}
/** 顶栏状态语义色：gap=异常；测试成功或已取到主题=运行中；其余按加载态 / 未知 */
const workbenchStatusTone = computed<"running" | "stopped" | "error" | "loading" | "unknown">(() => {
  if (gap.value) return "error";
  if (loading.value && !topics.value.length) return "loading";
  if (testResult.value.version || topics.value.length) return "running";
  return "unknown";
});

/** 顶栏状态文案（真实数据：gap / 连接测试结果 / 主题数） */
const workbenchStatusText = computed(() => {
  if (gap.value) return "不可用";
  if (loading.value && !topics.value.length) return "加载中";
  if (testResult.value.version) return "已连接";
  if (topics.value.length) return `运行中 · ${topics.value.length} 主题`;
  return "未测试";
});

/** Winc 状态栏右侧附加项：只放真实取到的主题数 / 集群版本 / 能力文案 */
const workbenchStatusItems = computed(() => {
  const items: { id: string; label: string; title?: string }[] = [];
  if (topics.value.length) items.push({ id: "topics", label: `主题 ${topics.value.length}`, title: "主题总数" });
  if (testResult.value.version) items.push({ id: "version", label: testResult.value.version, title: testResult.value.detail || "集群 ID" });
  if (capability.value) items.push({ id: "capability", label: capabilityText.value, title: "Kafka 能力声明" });
  return items;
});

const queryExpression = ref("topics");
const queryResult = ref<KafkaQueryResult | null>(null);
const testResult = ref<{ version: string; detail: string }>({ version: "", detail: "" });

const topNodeLabel = computed(() => capability.value?.topNodeLabel || "主题");
const childNodeLabel = computed(() => capability.value?.childNodeLabel || "分区");
const queryPlaceholder = computed(
  () => capability.value?.queryHint || "输入查询：topics / brokers / groups / describe <topic> / preview <topic>",
);

const capabilityText = computed(() => {
  const c = capability.value;
  if (!c) return "未加载";
  const parts: string[] = [];
  if (c.topNodeSupported) parts.push("主题浏览");
  if (c.childNodeSupported) parts.push("分区浏览");
  if (c.querySupported) parts.push("只读查询");
  if (c.documentSupported) parts.push("消息详情");
  return parts.join(" / ");
});

const topicColumns = [
  { prop: "label", label: "主题", minWidth: 220, slot: "col-label" },
  { prop: "comment", label: "说明", minWidth: 120 },
  { prop: "estimatedCount", label: "条目数", width: 100 },
  { prop: "actions", label: "操作", width: 110, fixed: "right" as const, slot: "col-actions" },
];

const childColumns = [
  { prop: "label", label: "分区", minWidth: 180 },
  { prop: "key", label: "节点标识", minWidth: 220 },
  { prop: "comment", label: "说明", minWidth: 180 },
];

const queryColumns = computed(() =>
  (queryResult.value?.columns || []).map(c => ({ prop: c, label: c, minWidth: 140 })),
);

const queryEmptyText = computed(() =>
  queryResult.value?.message
    ? `查询未返回数据：${queryResult.value.message}`
    : "执行查询后显示结果",
);

function showError(error: unknown, api: string) {
  const msg = String((error as Error)?.message ?? error ?? "");
  if (/功能未开放/.test(msg)) {
    gap.value = msg;
    return;
  }
  if (/status code 404|No static resource|no handler|资源不存在/i.test(msg)) {
    gap.value = `后端未提供 ${api}（HTTP 404），本页无真实数据可显示`;
    return;
  }
  gap.value = `调用 ${api} 失败：${msg || "未知错误"}`;
}

async function loadCapability() {
  capabilityLoading.value = true;
  try {
    capability.value = await fetchKafkaCapability();
    if (source.value && !gap.value) ready();
  } catch (e) {
    showError(e, "/ms/monitor/middleware/capability");
  } finally {
    capabilityLoading.value = false;
  }
}

async function loadTopics() {
  if (!datasourceId.value) return;
  loading.value = true;
  try {
    topics.value = (await fetchKafkaTopNodes(datasourceId.value)) || [];
    if (source.value && !gap.value) ready();
  } catch (e) {
    showError(e, "/ms/monitor/middleware/nodes");
  } finally {
    loading.value = false;
  }
}

async function loadChildren(topic: string) {
  if (!datasourceId.value) return;
  loading.value = true;
  try {
    children.value = (await fetchKafkaChildren(topic, datasourceId.value)) || [];
  } catch (e) {
    showError(e, "/ms/monitor/middleware/children");
  } finally {
    loading.value = false;
  }
}

function selectTopic(row: KafkaTreeNode) {
  activeTopic.value = row.key;
  loadChildren(row.key);
}

async function testConnection() {
  if (!datasourceId.value) return;
  testing.value = true;
  try {
    const res = await testKafkaConnection(datasourceId.value);
    testResult.value = { version: res.version, detail: res.detail };
    if (res.connected) {
      message.success(`Kafka 连接正常${res.detail ? `：${res.detail}` : ""}`);
    } else {
      message.error(`Kafka 连接失败：${res.message}`);
    }
  } catch (e) {
    showError(e, "/ms/monitor/middleware/test");
  } finally {
    testing.value = false;
  }
}

async function executeQuery() {
  const expression = queryExpression.value.trim();
  if (!expression) {
    message.warning("请输入查询表达式");
    return;
  }
  if (!datasourceId.value) return;
  queryLoading.value = true;
  try {
    const res = await queryKafka(expression, datasourceId.value);
    queryResult.value = res;
    if (res.message) message.error(res.message);
    else if (source.value && !gap.value) ready();
  } catch (e) {
    showError(e, "/ms/monitor/middleware/query");
  } finally {
    queryLoading.value = false;
  }
}

async function refresh() {
  await loadCapability();
  await loadTopics();
  if (activeTopic.value) await loadChildren(activeTopic.value);
}

/**
 * 自动刷新：复用 useAutoRefresh 的档位与在途保护。
 *
 * <p>直接复用页面已有的 {@link refresh}，所以轮询一次 = 能力声明 + 主题列表 +
 * 当前选中分区，与用户点「刷新」的效果完全一致，不会出现「自动刷新只更新一半」。</p>
 */
const {
  interval: autoRefreshInterval,
  countdown: autoRefreshCountdown,
} = useAutoRefresh({
  onRefresh: refresh,
  storageKey: "datasource.kafka",
  defaultInterval: 0,
});

onMounted(async () => {
  await bind("kafka");
  await loadCapability();
  if (datasourceId.value) {
    await loadTopics();
  }
});
</script>

<style scoped lang="scss">
/* ========================================================
   Kafka 消息队列管理 · koi 令牌
   颜色/圆角/阴影/过渡取 koi 令牌，--apm-* 兜底（hotsport 不加载 koi，var(--koi, var(--apm-*)) 不会崩）
   ======================================================== */
.dsm {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ReLayout 作为主体：只保留高度链，不写 display:flex，避免覆盖 ReLayout 的纵向结构 */
.dsm-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 页头（ReSectionHead 根元素承接 class，内部标题/描述/操作区通过 :deep 定制） */
.page-head {
  flex-wrap: wrap;
}

.page-head :deep(.re-section-head__title) {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: var(--text-primary, var(--apm-fg));
  white-space: nowrap;
}

.page-head :deep(.re-section-head__desc) {
  color: var(--text-tertiary, var(--apm-muted));
  line-height: 1.5;
}

.page-head :deep(.re-section-head__actions) {
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

/* 统计卡：4 列网格，大数字 + 顶部 3px 色条 */
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.stat-card {
  position: relative;
  overflow: hidden;
  background: var(--bg-container, var(--apm-panel));
  border: 1px solid var(--border-subtle, var(--apm-border-soft));
  border-radius: var(--radius-lg, var(--apm-radius-lg));
  padding: 16px 20px;
  box-shadow: var(--shadow-sm, var(--apm-shadow-card));
  transition: box-shadow var(--transition-base, var(--apm-t-base)), transform var(--transition-base, var(--apm-t-base));
}

.stat-card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: var(--accent, var(--brand-500, var(--apm-accent)));
  border-radius: var(--radius-lg, var(--apm-radius-lg)) var(--radius-lg, var(--apm-radius-lg)) 0 0;
}

.stat-card:hover {
  box-shadow: var(--shadow-md, var(--apm-shadow-card-hover));
  transform: translateY(-1px);
}

.stat-label {
  font-size: 12px;
  color: var(--text-secondary, var(--apm-fg-regular));
  font-weight: 500;
  margin-bottom: 8px;
  letter-spacing: 0.02em;
}

.stat-value {
  font-size: 28px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary, var(--apm-fg));
  line-height: 1.1;
  margin-bottom: 6px;
}

.stat-trend {
  font-size: 11px;
  color: var(--text-tertiary, var(--apm-muted));
  font-weight: 500;
}

.dsm-body {
  display: flex;
  flex: 1;
  gap: 6px;
  overflow: hidden;
}

.dsm-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  overflow: auto;
}

.dsm-info-card {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 20px;
  padding: 14px 16px;
}

.dsm-info-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dsm-info-label {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--text-tertiary, var(--apm-muted));
}

.dsm-info-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--text-primary, var(--apm-fg));
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.dsm-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  border-bottom: 1px solid var(--border-subtle, var(--apm-border-soft));
}

.dsm-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--text-secondary, var(--apm-fg-regular));
  font-size: 13px;
  cursor: pointer;
  transition: color var(--transition-base, var(--apm-t-base));
}

.dsm-tab.active {
  color: var(--brand-600, var(--apm-accent));
  border-bottom-color: var(--brand-500, var(--apm-accent));
  font-weight: 600;
}

.dsm-tab:hover:not(.active) {
  color: var(--text-primary, var(--apm-fg));
}

.dsm-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsm-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, var(--apm-fg));
}

.dsm-section-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.dsm-query-area {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dsm-query-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsm-query-input {
  flex: 1;
  max-width: 760px;
}

.dsm-query-hint {
  margin: 0;
}

.dsm-query-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsm-query-header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 24px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, var(--apm-fg));
}

.dsm-query-meta {
  font-weight: 400;
  color: var(--text-tertiary, var(--apm-muted));
}

/* 响应式：≤768px 2 列统计 */
@media (max-width: 768px) {
  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .dsm-body {
    gap: 4px;
  }
}

/* 尊重「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  .stat-card,
  .stat-card:hover,
  .dsm-tab {
    transition: none;
    transform: none;
  }
}
</style>
