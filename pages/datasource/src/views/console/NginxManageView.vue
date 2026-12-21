
<template>
  <div class="dsm tel-page data-workspace data-console" :class="{ 'is-fullscreen': isFullscreen }">
    <!-- Winc 工作台外壳：顶栏（品牌徽标 / 标题 / 状态 / 工具）+ 页签条 + 内容区 + Winc 状态栏 -->
    <DsWincWorkbench
      title="Nginx 服务管理"
      icon="Connection"
      badge="NG"
      :status-text="statusText"
      :status-tone="statusTone"
      :meta="metaText"
      :tabs="workspaceTabs"
      :model-value="activeTab"
      :show-sidebar="false"
      :loading="overviewLoading"
      refresh-tip="刷新总览"
      refresh-test-id="ngm-btn-refresh"
      language="Nginx"
      :workspace="source?.name || 'Nginx 控制台'"
      :breadcrumb="['数据源中心', source?.name || '未选择数据源', activeTabLabel]"
      :status-items="workspaceStatusItems"
      :feature-panel="wincF"
      @update:model-value="onWorkspaceTabChange"
      @refresh="reloadOverview"
    >
      <template #toolbar>
        <ReButtonGroup v-if="wincF.isOn('btn-mode')" v-model="mode" :options="usageModes" ariaLabel="使用模式" density="compact" />

        <div v-if="wincF.isOn('btn-select')" class="dsm-db-select">
          <ReSelect
            :model-value="datasourceId"
            placeholder="选择实例"
            @change="onSwitchSource"
          >
            <ReOption
              v-for="d in sources"
              :key="d.id"
              :value="d.id ?? ''"
              :label="d.name || `${d.host}:${d.port || 22}`"
            />
          </ReSelect>
        </div>

        <DsAutoRefreshSwitch v-if="wincF.isOn('btn-auto')" v-model="autoRefreshInterval" :countdown="autoRefreshCountdown" />

        <NginxLifecycleBar
          v-if="wincF.isOn('btn-lifecycle')"
          :datasource-id="datasourceId"
          :running="overview?.running"
          @changed="onLifecycleChanged"
        />
      </template>

    <!-- 新人模式引导条 -->
    <ReAlert v-if="isNewbie" type="success" class="ngm-guide">
      <template #title>
        <div class="ngm-guide-body">
          <div>
            <strong>第一次用？</strong>
            建议按这个顺序：
            <a class="ngm-link" @click="goTab('template')">① 挑模板生成配置</a>
            →
            <a class="ngm-link" @click="goTab('config')">② 在表单模式里微调</a>
            →
            <a class="ngm-link" @click="goTab('overview')">③ 看总览确认状态</a>
            →
            点顶部「重载」生效。
          </div>
          <div class="ngm-guide-sub">
            任何一步不确定，都可以先点「校验配置」——它只做语法检查，不会动正在跑的服务。
          </div>
        </div>
      </template>
    </ReAlert>

    <!-- 重试要重新 bind + 重取总览：只 reloadOverview 的话，数据源类型不匹配
         这类 gap 永远清不掉，按钮就是死的（与 etcd/neo4j/nacos/zk/redis/influx 对齐） -->
    <MiddlewareGap v-if="gap" :text="gap" @retry="onGapRetry" />

      <section v-else class="ngm-main">
        <NginxOverviewPanel
          v-if="activeTab === 'overview'"
          :loading="overviewLoading"
          :datasource-id="datasourceId"
          :overview="overview"
          :load-error="overviewError"
          :endpoint="endpointText"
          @changed="reloadOverview"
        />
        <NginxSitePanel
          v-else-if="activeTab === 'site'"
          :datasource-id="datasourceId"
          @edit="onEditSite"
        />
        <NginxGatewayPanel
          v-else-if="activeTab === 'gateway'"
          :datasource-id="datasourceId"
          @edit="onGatewayEdit"
        />
        <NginxConfigPanel
          v-else-if="activeTab === 'config'"
          ref="configPanel"
          :datasource-id="datasourceId"
          :newbie="isNewbie"
          :focus-node-path="focusNodePath"
          @changed="reloadOverview"
        />
        <NginxLogPanel v-else-if="activeTab === 'log'" :datasource-id="datasourceId" />
        <NginxBackupPanel
          v-else-if="activeTab === 'backup'"
          :datasource-id="datasourceId"
          @changed="reloadOverview"
        />
        <NginxTemplatePanel
          v-else-if="activeTab === 'template'"
          :datasource-id="datasourceId"
          @saved="onTemplateSaved"
        />
        <NgxLayoutPanel v-else-if="activeTab === 'layout'" :datasource-id="datasourceId" />
      </section>
    </DsWincWorkbench>
  </div>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { computed, nextTick, onMounted, ref, watch } from "vue";

import ReButtonGroup from "@repo/ui/re-button-group";
import ReSelect from "@repo/ui/re-select";
import { ReAlert, ReOption } from "@repo/ui/re-kit";
import type { ReLayoutTab } from "@repo/ui/re-layout";
import DsWincWorkbench from "../../components/console/winc/DsWincWorkbench.vue";
import MiddlewareGap from "../../components/console/MiddlewareGap.vue";
import DsAutoRefreshSwitch from "../../components/console/DsAutoRefreshSwitch.vue";
import NginxGatewayPanel from "../../components/console/nginx/NginxGatewayPanel.vue";
import { useAutoRefresh } from "../../composables/useAutoRefresh";
import { useConsoleFullscreen } from "../../composables/useConsoleFullscreen";
import { useWincFeatures } from "../../composables/useWincFeatures";
import NginxLifecycleBar from "../../components/console/NginxLifecycleBar.vue";
import NginxOverviewPanel from "../../components/console/NginxOverviewPanel.vue";
import NginxSitePanel from "../../components/console/NginxSitePanel.vue";
import NginxConfigPanel from "../../components/console/NginxConfigPanel.vue";
import NginxLogPanel from "../../components/console/NginxLogPanel.vue";
import NginxBackupPanel from "../../components/console/NginxBackupPanel.vue";
import NginxTemplatePanel from "../../components/console/NginxTemplatePanel.vue";
import NgxLayoutPanel from "../../components/console/nginx/NgxLayoutPanel.vue";
import { useMiddlewareSource } from "../../utils/middlewareSource";
import { fetchNginxOverview, fetchNginxSources, type NginxOverview, type NginxSite } from "../../api/nginx/api";

type Instance = InstanceType<typeof NginxConfigPanel>;

const { datasourceId, source, gap, bind, ready } = useMiddlewareSource();
/** 弹出新页面（/nginx/full standalone 路由，纯组件沉浸式） */
const { isFullscreen } = useConsoleFullscreen();

/** 使用模式：新人模式会打开中文说明、引导条，并把默认页签落在模板库 */
const mode = ref<"standard" | "newbie">("standard");
const usageModes = [
  { value: "standard", label: "标准", testId: "ngm-mode-standard" },
  { value: "newbie", label: "新人", testId: "ngm-mode-newbie" },
];
const isNewbie = computed(() => mode.value === "newbie");

/**
 * Nginx 控制台「功能面板」：按钮 / 页签逐项开关，按「当前用户 + nginx」持久化。
 * 页签类功能 id 统一为 `tab-<name>`，未列出的核心页签（总览 / 站点 / 配置 / 日志）始终显示。
 */
const wincF = useWincFeatures("nginx", [
  { id: "btn-mode", label: "使用模式", hint: "标准 / 新人", group: "button" },
  { id: "btn-select", label: "实例选择", hint: "切换 Nginx 数据源", group: "button" },
  { id: "btn-auto", label: "自动刷新", group: "button" },
  { id: "btn-lifecycle", label: "生命周期操作", hint: "校验 / 重载 / 重启 / 停止", group: "button" },
  { id: "tab-gateway", label: "页签 · 上游与证书", hint: "upstream / 四层转发 / SSL 证书 / ACME 托管", group: "feature" },
  { id: "tab-backup", label: "页签 · 备份", hint: "配置备份与回滚", group: "feature" },
  { id: "tab-template", label: "页签 · 模板库", hint: "常用站点 / 反向代理模板", group: "feature" },
  { id: "tab-layout", label: "页签 · 自定义布局", hint: "看板卡片排布", group: "feature" },
]);
/** 可在功能面板里关闭的页签（feature id = `tab-<name>`）；其余核心页签始终显示 */
const OPTIONAL_TABS = new Set(["gateway", "backup", "template", "layout"]);

/**
 * 左侧资源管理器分区条目（同时驱动 ReLayout 页签条）。
 * `gateway`（上游与证书）为参考 nginx-ui 新增：负载均衡上游 / 四层转发 / SSL 证书。
 */
const tabs = computed(() => [
  { name: "overview", label: "总览", icon: "HomeFilled" },
  { name: "site", label: "站点", icon: "Link" },
  { name: "gateway", label: "上游与证书", icon: "Share" },
  { name: "config", label: "配置", icon: "Tools" },
  { name: "log", label: "日志", icon: "Document" },
  { name: "backup", label: "备份", icon: "Files" },
  { name: "template", label: "模板库", icon: "Grid" },
  { name: "layout", label: "自定义布局", icon: "DataBoard" },
]);

type NginxTabName = "overview" | "site" | "gateway" | "config" | "log" | "backup" | "template" | "layout";

/** 当前功能面板下可见的页签（可关闭页签受 wincF 控制） */
const visibleTabs = computed(() => tabs.value.filter((t) => !OPTIONAL_TABS.has(t.name) || wincF.isOn(`tab-${t.name}`)));

/** ReLayout 页签条数据：id 与 activeTab 同名，图标沿用分区图标 */
const workspaceTabs = computed<ReLayoutTab[]>(() =>
  visibleTabs.value.map((t) => ({ id: t.name, label: t.label, icon: t.icon, closable: false, testId: `ngm-tab-${t.name}` })),
);
const activeTabLabel = computed(() => visibleTabs.value.find((t) => t.name === activeTab.value)?.label || "");

const activeTab = ref("overview");
/** 功能面板关闭了当前所在页签时，自动回到第一个仍可见的页签 */
watch(visibleTabs, (list) => {
  if (!list.some((t) => t.name === activeTab.value)) {
    activeTab.value = list[0]?.name || "overview";
  }
});
const sources = ref<Awaited<ReturnType<typeof fetchNginxSources>>>([]);
const overview = ref<NginxOverview | null>(null);
const overviewLoading = ref(false);
/** 总览加载失败原因；非空时面板显示错误而不是「一切正常」 */
const overviewError = ref("");
const configPanel = ref<Instance | null>(null);
/** 从站点页签跳转过来时要定位的节点；由 NginxConfigPanel 消费后清空 */
const focusNodePath = ref<string | null>(null);

/**
 * 顶栏状态文案。
 *
 * <p>必须把「还没取到」「取失败了」「取到了但状态字段为空」分成三态。
 * 早先只判 RUNNING / STOPPED，剩下全回落成「状态未知」，于是首屏加载的那一秒
 * 也显示「状态未知」——和「nginx 真的停了」视觉上完全一样，排查时极易误判。
 * 加载中显示「加载中」，取失败显示「未取到数据」，都带各自的语义色。</p>
 */
const statusText = computed(() => {
  const r = overview.value?.running;
  if (r === "RUNNING") {
    return "运行中";
  }
  if (r === "STOPPED") {
    return "已停止";
  }
  if (overviewError.value) {
    return "未取到数据";
  }
  if (overviewLoading.value && !overview.value) {
    return "加载中";
  }
  return "状态未知";
});

/** 顶栏状态语义色（DsWincWorkbench statusTone） */
const statusTone = computed<"running" | "stopped" | "error" | "loading" | "unknown">(() => {
  const r = overview.value?.running;
  if (r === "RUNNING") return "running";
  if (r === "STOPPED") return "stopped";
  if (overviewError.value) return "error";
  if (overviewLoading.value && !overview.value) return "loading";
  return "unknown";
});

/** Winc 状态栏右侧附加项：只放真实取到的实例地址 / 版本 / 监听端口 */
const workspaceStatusItems = computed(() => {
  const items: { id: string; label: string; title?: string }[] = [];
  if (endpointText.value) items.push({ id: "endpoint", label: endpointText.value, title: "实例地址" });
  if (overview.value?.version?.version) items.push({ id: "version", label: overview.value.version.version, title: "Nginx 版本" });
  if (overview.value?.listenPorts?.length) {
    items.push({ id: "ports", label: `监听 ${overview.value.listenPorts.map((p) => `:${p}`).join(" ")}`, title: "监听端口" });
  }
  return items;
});

const stateClass = computed(() => {
  const r = overview.value?.running;
  if (r === "RUNNING") {
    return "is-running";
  }
  if (r === "STOPPED") {
    return "is-stopped";
  }
  if (overviewError.value) {
    return "is-error";
  }
  if (overviewLoading.value && !overview.value) {
    return "is-loading";
  }
  return "is-unknown";
});

/** 版本 / PID / 运行时长，拼成一行元信息并进顶栏 */
const metaText = computed(() => {
  const o = overview.value;
  if (!o) {
    return "";
  }
  const parts: string[] = [];
  if (o.version?.version) {
    parts.push(o.version.version);
  }
  if (o.masterPid) {
    parts.push(`PID ${o.masterPid}`);
  }
  if (o.uptimeText) {
    parts.push(`已运行 ${o.uptimeText}`);
  }
  return parts.join(" · ");
});

/** 实例接入点，形如 host:port，供总览 Hero 的「监听地址」使用 */
const endpointText = computed(() => {
  const s = source.value;
  if (!s) {
    return "";
  }
  return `${s.host}:${s.port || 22}`;
});

/** 跳到配置页签并定位到指定站点 */
async function onEditSite(site: NginxSite) {
  focusNodePath.value = site.nodePath;
  activeTab.value = "config";
  // 等配置面板挂载并读到新的 focusNodePath
  await nextTick();
  await configPanel.value?.openFile(site.file);
}

/** 从「上游与证书」面板跳到配置页签并打开对应配置文件（定位到节点） */
async function onGatewayEdit(payload: { file: string; nodePath?: string }) {
  focusNodePath.value = payload.nodePath || null;
  activeTab.value = "config";
  await nextTick();
  await configPanel.value?.openFile(payload.file);
}

/** ReLayout 页签条 / 侧栏切换：统一收敛成 NginxTabName */
function onWorkspaceTabChange(id: string | number) {
  goTab(String(id));
}

async function onSwitchSource(id: number) {
  datasourceId.value = id;
  overview.value = null;
  await bind("nginx");
  if (datasourceId.value) {
    await reloadOverview();
  }
}

async function onGapRetry() {
  await bind("nginx");
  if (datasourceId.value) {
    await reloadOverview();
  }
}

async function reloadOverview() {
  if (!datasourceId.value) {
    return;
  }
  overviewLoading.value = true;
  overviewError.value = "";
  try {
    overview.value = await fetchNginxOverview(datasourceId.value);
    ready();
  } catch (e) {
    // 原来这里是空 catch，总览取不到时页面仍显示「状态未知 / 一切正常」，
    // 既骗人又让「按状态显示按钮」这类逻辑拿不到 running。改成留痕 + 上报。
    overviewError.value = (e as Error)?.message || String(e);
    overview.value = null;
    console.error("[nginx] 总览加载失败", datasourceId.value, e);
    message.error(`总览加载失败：${overviewError.value}`);
  } finally {
    overviewLoading.value = false;
  }
}

function onLifecycleChanged() {
  reloadOverview();
}

/**
 * 自动刷新：Nginx 总览（运行状态 / 版本 / 站点数）。
 *
 * <p>默认关闭。Nginx 的启停由 {@code NginxLifecycleBar} 触发，这里只做读侧轮询，
 * 不会因为开了档位就自动重启服务。</p>
 */
const {
  interval: autoRefreshInterval,
  countdown: autoRefreshCountdown,
} = useAutoRefresh({
  onRefresh: reloadOverview,
  storageKey: "datasource.nginx",
});

function onTemplateSaved() {
  reloadOverview();
  // 模板写入后直接跳到配置页，方便立刻检查
  activeTab.value = "config";
}

function goTab(name: string) {
  activeTab.value = name as NginxTabName;
}

watch(mode, m => {
  // 新人模式默认落在模板库，标准模式落在总览
  activeTab.value = m === "newbie" ? "template" : "overview";
});

onMounted(async () => {
  try {
    sources.value = (await fetchNginxSources()) || [];
  } catch {
    // 列表拿不到时下拉为空，不影响已选数据源的使用
  }
  await bind("nginx", sources.value);
  if (datasourceId.value) {
    await reloadOverview();
  }
});
</script>

<style scoped lang="scss">
/* 整页：与 Redis/ZK/etcd 控制台同款 dsm 壳。
   色值全部走 koi 设计令牌（--brand-* / --text-* / --border-* / --bg-*），暗色自动覆盖。
   背景用 --bg-fill 铺底（用户要求非白底）：白卡片落在浅灰画布上，边界一眼可分。 */
.dsm {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 100%;
  background: var(--bg-fill);
}

/* ============ 顶栏 ============ */
/* 顶部工具条：视觉（圆角/边框/投影/底色/内距）由模板上的 re-surface 类统一提供
   （16px 圆角、透明边框 + 双层柔光投影），这里只留布局——不再自写一套卡片壳防漂移 */
.dsm-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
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

.dsm-nginx-icon {
  color: #009639;
}

.dsm-toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.dsm-toolbar-right :deep(.rs-btn) {
  margin: 0;
}

.dsm-db-select {
  width: 200px;
  flex-shrink: 0;
}

/* 运行状态胶囊：五种状态各自语义色 */
.ngm-state {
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

  /* 加载中：品牌色 + 呼吸动画，与「已停止」的红色明确区分开 */
  &.is-loading {
    color: var(--brand-500);
    background: color-mix(in srgb, var(--brand-500) 12%, transparent);
    border-color: color-mix(in srgb, var(--brand-500) 32%, transparent);
  }

  /* 取数失败：橙红警示，明确区别于「运行中/已停止」这两个真实状态 */
  &.is-error {
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    border-color: color-mix(in srgb, var(--status-warning) 32%, transparent);
  }
}

/* 加载中状态点做呼吸动画，静止的灰点容易被当成「卡住了」 */
.ngm-state.is-loading .ngm-state-dot {
  animation: ngm-pulse 1.2s ease-in-out infinite;
}

@keyframes ngm-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.25;
  }
}

.ngm-state-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
}

.ngm-meta {
  font-size: 12px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ============ 主体：ReLayout 工作台（左资源管理器 + 页签条 + 内容 + 状态栏） ============
   分栏、页签、状态栏由 ReLayout 提供；树行 / 导航行 / 1px 分隔线由主题层
   data-console-ide.css 统一成 IDE 皮肤（--ws-* 令牌），这里只保留本页内容区的滚动与高度。 */
.ngm-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  background: var(--el-card-bg-color, var(--ws-card));
}

/* 各子面板是 .ngm-main 的直接子元素，自身按内容高度收缩。
   铺满后 v-loading 的 .el-loading-mask（position:absolute; inset:0 贴在面板根元素上）
   才能盖住整块内容区，而不是只盖住上半截。
   .ngm-main 是 .dsm-body 的 flex 子项、.dsm 有 height:100%，所以这里的百分比高度能解析；
   面板内容更高时按内容撑开并由 .ngm-main 滚动。 */
.ngm-main > * {
  min-height: 100%;
}

/* ============ 新人引导 ============ */
.ngm-guide {
  margin: 0 0 16px;
}

.ngm-guide-body {
  font-size: 13px;
  line-height: 1.8;
}

.ngm-guide-sub {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.ngm-link {
  color: var(--brand-500);
  cursor: pointer;
  text-decoration: underline;
  margin: 0 2px;
}
</style>
