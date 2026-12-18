<script setup lang="ts">
/**
 * 服务管理 —— Server 节点详情正文（请求编排视图）。
 *
 * <p>上一版把「详情」写成 10 项两列描述表 + 一条插件行列表，抽屉模式与嵌入模式
 * 各抄了整整一份模板（约 250 行重复），任何一处改动都得同步两遍。本组件把正文
 * 收成唯一实现，外壳（ReDrawer / ReTabs 页签）只决定挂到哪里。</p>
 *
 * <p>信息结构按「请求怎么穿过插件」组织：
 *   ① 头部：状态与启停动作；
 *   ② 请求编排：请求 → 各插件 → 上游，按真实链路顺序只读展示；
 *   ③ 规格带：监听 / 访问 / 引擎 / 自动启用 / 备注（原来占满一张描述表）；
 *   ④ 协议配置：默认收起，展开是参数 chips；
 *   ⑤ 插件配置页：保持原入口，按分区卡片编排参数。</p>
 *
 * <p>所有接口调用与业务行为保持原样：插件热启停、参数热更新、移除插件、深度查看、
 * 复制访问地址、启动/停止/重启节点，仍由父组件发起，本组件只发意图。</p>
 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { message } from '@repo/core';
import ReFlowGraph from '@repo/ui/re-flow-graph';
import type { FlowGraphData, FlowGraphEngine, FlowNodeTypeDef } from '@repo/ui/re-flow-graph';
import type { FilterTypeMeta, ServerFilterDescriptor, ServerNodeView } from '../api/serviceManage';
import ScFilterConfigPanel from './ScFilterConfigPanel.vue';
import { hasFilterDetail } from '../utils/filterDetail';
import { sameFilterParams } from '../utils/filterParams';
import { isSensitiveConfigKey, maskSensitiveValue } from '../utils/serverNodeForm';
import { copyText } from '@repo/utils';

const props = withDefaults(
  defineProps<{
    /** 节点数据（含运行态） */
    node: ServerNodeView | null;
    /** 加载中 */
    loading?: boolean;
    /** 节点操作进行中 */
    acting?: boolean;
    /** 插件元数据 */
    filterTypes: FilterTypeMeta[];
    /** 当前独立标签视图。 */
    view: 'detail' | 'orchestration' | 'plugins' | 'filter';
    /** 当前配置的插件下标 */
    activeIndex: number;
    /** 嵌入 ReTabs 工作区时为 true */
    embedded?: boolean;
    /** 最近一次成功保存的插件身份与参数；绝不重置当前其它插件的草稿。 */
    paramsSaved?: { identity: string; params: Record<string, string> } | null;
    /** 最近一次刷新失败，提供行内提示而不卸载正文。 */
    refreshError?: string;
  }>(),
  { loading: false, acting: false, embedded: false },
);

const emit = defineEmits<{
  (e: 'update:view', value: 'detail' | 'orchestration' | 'plugins' | 'filter'): void;
  (e: 'update:activeIndex', value: number): void;
  /** 重新拉取节点状态 */
  (e: 'refresh'): void;
  /** 启动 / 停止 / 重启节点 */
  (e: 'start'): void;
  (e: 'stop'): void;
  (e: 'restart'): void;
  /** 复制访问地址 */
  (e: 'copy-url'): void;
  /** 单个过滤器热启停 */
  (e: 'toggle-filter', index: number, enabled: boolean): void;
  /** 从过滤器链移除 */
  (e: 'remove-filter', index: number): void;
  /** 热更新当前插件参数 */
  (e: 'apply', index: number, params: Record<string, string>, baseline: Record<string, string>): void;
  (e: 'add-filter', type: string): void;
  (e: 'move-filter', index: number, delta: number): void;
  (e: 'firewall', enabled: boolean): void;
  (e: 'open-config', node: ServerNodeView, index: number): void;
  (e: 'open-overview', node: ServerNodeView): void;
  (e: 'open-workspace', node: ServerNodeView, kind: 'orchestration' | 'plugins' | 'log' | 'live-log'): void;
  /** 打开插件深度查看页 */
  (e: 'open-detail-page', node: ServerNodeView, index: number): void;
  /** 当前参数草稿是否有未保存修改（供工作区页签 dirty 标记） */
  (e: 'dirty-change', dirty: boolean): void;
}>();

/** 状态文案 */
const statusText: Record<string, string> = { RUNNING: '运行中', STOPPED: '已停止', ERROR: '异常' };

/** 是否运行中（决定插件能否热操作） */
const isLive = computed(() => props.node?.status === 'RUNNING');

/** 节点运行指标（无快照时为 null，模板据此显「暂无样本」而不是 0） */
const runtimeMetrics = computed(() => props.node?.runtimeMetrics ?? null);

/** 解析回显（老后端无此字段时为 null，整节不渲染） */
const resolvedSetting = computed(() => props.node?.resolvedSetting ?? null);

/** 运行指标明细默认展开；收起只隐藏明细，不清空快照、不触发重拉。 */
const metricsExpanded = ref(true);

function fmtRateText(v: number | undefined): string {
  return v == null ? '—' : `${(v * 100).toFixed(1)}%`;
}

function fmtMsText(v: number | undefined): string {
  return v == null ? '—' : `${v}ms`;
}

function fmtIntText(v: number | undefined): string {
  return v == null ? '—' : String(v);
}

/**
 * 运行时长：毫秒转「N天N小时N分」。
 *
 * <p>后端 {@code uptimeMillis} 只在实现提供时才有；缺失返回「—」，
 * 不拿进程启动时间或别的字段推算。</p>
 */
function fmtUptimeText(ms: number | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return '—';
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}天${hours}小时`;
  if (hours > 0) return `${hours}小时${mins}分`;
  return `${mins}分`;
}

/** 过滤器链 */
const filters = computed<ServerFilterDescriptor[]>(() => props.node?.filters ?? []);

/** 编排画布只呈现后端当前过滤器顺序，不提供拖拽改序，避免制造未接入 API 的假编辑能力。 */
const flowGraph = ref<{ fit: () => void; engine?: FlowGraphEngine | null } | null>(null);
const flowNodeTypes: FlowNodeTypeDef[] = [
  { type: 'request-entry', label: '请求入口', color: 'var(--brand-500)', fixed: true },
  { type: 'server-filter-enabled', label: 'ServerFilter', color: 'var(--brand-600)', fixed: true },
  { type: 'server-filter-bypassed', label: 'ServerFilter', color: 'var(--text-tertiary)', fixed: true },
  { type: 'upstream-exit', label: '上游出口', color: 'var(--status-success)', fixed: true },
];

/** 将真实过滤器数组映射为只读编排图；节点点击仍由现有参数面板承接。 */
const orchestration = computed<FlowGraphData>(() => {
  const nodes: FlowGraphData['nodes'] = [
    { id: 'request-entry', type: 'request-entry', label: '请求', x: 0, y: 72 },
    ...filters.value.map((filter, index) => ({
      id: `filter-${index}`,
      type: filter.enabled === false ? 'server-filter-bypassed' : 'server-filter-enabled',
      label: filter.name || filter.type || `过滤器 ${index + 1}`,
      x: (index + 1) * 300,
      y: 72,
      data: {
        presentation: {
          summary: `${filter.type || filter.name || 'ServerFilter'} · ${paramCount(index)} 参数`,
          badges: [filter.enabled === false ? '旁路' : '启用'],
        },
      },
    })),
    { id: 'upstream-exit', type: 'upstream-exit', label: '上游', x: (filters.value.length + 1) * 300, y: 72 },
  ];
  const edges: FlowGraphData['edges'] = nodes.slice(1).map((node, index) => ({
    id: `pipeline-${index}`,
    from: nodes[index].id,
    to: node.id,
    fromPort: 'right',
    toPort: 'left',
    kind: 'normal',
    transfer: true,
  }));
  return { nodes, edges };
});

function fitOrchestration(readyEngine?: FlowGraphEngine): void {
  const engine = flowGraph.value?.engine ?? readyEngine;
  if (engine) engine.fitCenter();
  else flowGraph.value?.fit();
}

function onOrchestrationReady(engine: FlowGraphEngine): void {
  nextTick(() => {
    // 图首次装入时画布尺寸尚未稳定，等视图挂载后再适配。
    fitOrchestration(engine);
    if (filters.value.length) engine.selectNode('filter-0');
  });
}

function onOrchestrationNodeClick(node: { id: string }): void {
  const match = /^filter-(\d+)$/.exec(node.id);
  if (!match) return;
  const index = Number(match[1]);
  openConfig(index);
}

watch(
  () => filters.value.map(filter => `${filter.name}:${filter.type}:${filter.enabled !== false}`).join('|'),
  () => nextTick(fitOrchestration),
);

/** 当前配置页的过滤器 */
const activeFilter = computed<ServerFilterDescriptor | null>(() => filters.value[props.activeIndex] ?? null);

/** 插件元数据查找 */
function metaOf(index: number): FilterTypeMeta | undefined {
  const f = filters.value[index];
  if (!f) return undefined;
  return props.filterTypes.find(t => t.type === (f.type || f.name));
}

/** 当前配置页插件元数据 */
const activeMeta = computed<FilterTypeMeta | null>(() => metaOf(props.activeIndex) ?? null);

/** 当前配置页插件类型 */
const activeFilterType = computed(() => activeFilter.value?.type || activeFilter.value?.name || '');

/** 该插件是否提供深度查看入口 */
function hasDetail(index: number): boolean {
  return hasFilterDetail(metaOf(index));
}

/** 过滤器参数条目（敏感值掩码展示，真实值只留在草稿编辑面板） */
function paramEntries(index: number): Array<{ key: string; value: string; masked: boolean }> {
  const params = filters.value[index]?.params || {};
  return Object.entries(params).map(([key, value]) => {
    const text = String(value);
    const masked = isSensitiveConfigKey(key) && text !== '';
    return { key, value: masked ? maskSensitiveValue(text) : text, masked };
  });
}

/** 参数条数（流水线每环的角标） */
function paramCount(index: number): number {
  return Object.keys(filters.value[index]?.params || {}).length;
}

/** 协议配置条目（敏感值掩码展示） */
const configEntries = computed(() =>
  Object.entries(props.node?.config || {}).map(([key, value]) => {
    const text = String(value);
    const masked = isSensitiveConfigKey(key) && text !== '';
    return { key, value: masked ? maskSensitiveValue(text) : text, masked };
  }),
);

/**
 * 反向代理的目标后端：`host:port`。
 *
 * <p>详情页拿到的是后端原始行（不是清单层的展示对象），所以这里按 config 的两个
 * 约定键拼一次，而不是复用 `ServiceNodeCard.backendText`——那条在清单层用。</p>
 */
const backendText = computed(() => {
  const config = props.node?.config || {};
  const host = config.backendHost ?? config.host;
  const port = config.backendPort ?? config.port;
  return host && port ? `${host}:${port}` : '';
});

/**
 * 访问地址是否可直达：bind 在通配地址（0.0.0.0 / ::）上时，浏览器打开
 * `http://0.0.0.0:port/` 只会连到访问者自己，必然失败 —— 此时只展示、可复制，
 * 不提供「点击打开」；真实可达地址是该服务器实际 IP。
 */
const urlOpenable = computed(() => {
  if (!props.node?.serverUrl) return false;
  const host = (props.node?.host || '').trim().replace(/^\[|\]$/g, '');
  return host !== '' && host !== '0.0.0.0' && host !== '::';
});

// ===== 插件配置页 =====

/** 参数草稿按插件身份保活，不能因整行状态刷新被覆盖。 */
const drafts = reactive(new Map<string, { params: Record<string, string>; baseline: Record<string, string> }>());
const selectedAddType = ref('');
const customFilterType = ref('');
const customSelected = computed(() => props.filterTypes.find(meta => meta.type === selectedAddType.value)?.group === 'custom');
const filterTypeOptions = computed(() => props.filterTypes.map((meta: FilterTypeMeta) => ({
  label: `${meta.type} · ${meta.desc}`,
  value: meta.type,
})));
const addingType = computed(() => customSelected.value ? customFilterType.value.trim() : selectedAddType.value);
const draftIdentity = computed(() => {
  const f = activeFilter.value;
  return JSON.stringify([props.node?.id, f?.name, f?.type || f?.name]);
});
const activeDraft = computed(() => drafts.get(draftIdentity.value));
const filterParams = computed({
  get: () => activeDraft.value?.params ?? {},
  set: (params: Record<string, string>) => { if (activeDraft.value) activeDraft.value.params = params; },
});
const filterBaseline = computed(() => activeDraft.value?.baseline ?? {});
/** 当前参数页草稿是否已改（params 与 baseline 不一致）；保存成功回写 baseline 后自动归零 */
const draftDirty = computed(() => activeDraft.value != null && !sameFilterParams(activeDraft.value.params, activeDraft.value.baseline));
watch(draftDirty, dirty => emit('dirty-change', dirty), { immediate: true });
const remoteParamsChanged = computed(() => {
  const remote = activeFilter.value?.params ?? {};
  return !sameFilterParams(remote, filterBaseline.value);
});
const firewallIndices = computed(() => filters.value.flatMap((filter, index) =>
  (filter.type || filter.name).toLowerCase() === 'firewall' ? [index] : []));
const firewallEnabled = computed(() => firewallIndices.value.length > 0 &&
  firewallIndices.value.every(index => filters.value[index].enabled !== false));
const firewallAvailable = computed(() => props.filterTypes.some(meta => meta.type.toLowerCase() === 'firewall'));

/** 已打开的参数标签只切换导航，草稿由标签实例持有。 */
function openConfig(index: number) {
  if (!filters.value[index] || !props.node) return;
  emit('open-config', props.node, index);
}

/** 回到详情视图 */
function backToDetail() {
  if (props.node) emit('open-overview', props.node);
}

/** 只有用户明确放弃草稿，才重新载入当前服务端参数。 */
async function reloadParams() {
  if (!activeFilter.value || props.acting) return;
  const identity = draftIdentity.value;
  try { await message.confirm('重新载入会放弃当前未保存的参数，是否继续？', '重新载入参数'); }
  catch { return; }
  if (draftIdentity.value !== identity || !activeFilter.value) return;
  resetDraft();
}

function resetDraft() {
  const params = { ...(activeFilter.value?.params ?? {}) };
  drafts.set(draftIdentity.value, { params, baseline: { ...params } });
}

/** 保存结果仅回写其所属插件身份；切换页签不会重复应用旧保存结果。 */
watch(() => props.paramsSaved, saved => {
  if (saved) {
    const params = { ...saved.params };
    drafts.set(saved.identity, { params, baseline: { ...params } });
  }
}, { immediate: true });

/** 首次进入某个插件参数页时初始化；SSE 刷新不触碰已存在的草稿。 */
watch(draftIdentity, identity => {
  if (activeFilter.value && !drafts.has(identity)) resetDraft();
}, { immediate: true });

watch(() => filters.value.map(filter => JSON.stringify([
  props.node?.id,
  filter.name,
  filter.type || filter.name,
])).sort().join('\u0001'), () => {
  const currentNodeId = props.node?.id;
  if (currentNodeId == null) return;
  const identities = new Set(filters.value.map(filter => JSON.stringify([
    currentNodeId,
    filter.name,
    filter.type || filter.name,
  ])));
  for (const identity of drafts.keys()) {
    const [nodeId] = JSON.parse(identity) as [number | undefined];
    if (nodeId === currentNodeId && !identities.has(identity)) drafts.delete(identity);
  }
});

/** 提交热更新：把草稿交给父组件发请求 */
function onApply() {
  if (remoteParamsChanged.value) {
    message.warning('服务端参数已变化；草稿已保留，请先重新载入再保存');
    return;
  }
  emit('apply', props.activeIndex, { ...filterParams.value }, { ...filterBaseline.value });
}

/**
 * 复制文本并给一次反馈。
 *
 * @param text  要复制的文本
 * @param label 提示里怎么称呼它
 */
async function copyWithToast(text: string, label: string): Promise<void> {
  if (!text) return;
  try {
    if (!await copyText(text)) throw new Error('请手动复制');
    message.success(`${label}已复制`);
  } catch (e) {
    message.error(`复制失败：${(e as Error).message}`);
  }
}

/**
 * 在新窗口打开访问地址。
 *
 * @param url 访问地址
 */
function openUrl(url: string): void {
  if (url) window.open(url, '_blank', 'noopener');
}
</script>

<template>
  <div class="sdb" :class="{ 'is-embedded': embedded }">
    <ReSkeleton :loading="loading && !node" :rows="6" :count="1" animated>
      <template v-if="node">
        <header class="sdb-head">
          <div class="sdb-who">
            <span class="sdb-dot" :class="node.status === 'RUNNING' ? 'is-up' : node.status === 'ERROR' ? 'is-err' : 'is-down'" aria-hidden="true" />
            <div class="sdb-who-text">
              <div class="sdb-name">{{ node.name }} <span class="sdb-id">#{{ node.id }}</span></div>
              <div class="sdb-sub"><span :class="{ 'is-err-text': node.status === 'ERROR' }">{{ statusText[node.status] || node.status }}</span><i>·</i><span>{{ node.protocolDesc || node.protocol }} · {{ node.engine || '-' }}</span><i>·</i><span>{{ filters.length }} 个插件</span></div>
            </div>
          </div>
          <div class="sdb-head-ops">
            <ReButton layout="square" icon="Refresh" tip="刷新状态" :loading="loading" @click="emit('refresh')" />
            <ReButton layout="square" icon="Connection" tip="请求编排" @click="emit('open-workspace', node, 'orchestration')" />
            <ReButton layout="square" icon="Grid" tip="插件管理" @click="emit('open-workspace', node, 'plugins')" />
            <ReButton v-if="node.status === 'ERROR'" layout="square" icon="Refresh" type="warning" tip="重启服务" :loading="acting" @click="emit('restart')" />
            <ReButton v-else-if="node.status === 'RUNNING'" layout="square" icon="VideoPause" type="warning" tip="停止服务" :loading="acting" @click="emit('stop')" />
            <ReButton v-else layout="square" icon="VideoPlay" type="success" tip="启动服务" :loading="acting" @click="emit('start')" />
            <ReButton layout="square" icon="Tickets" tip="实时日志" aria-label="实时日志" @click="emit('open-workspace', node, 'live-log')" />
            <ReButton layout="square" icon="Document" tip="操作日志" @click="emit('open-workspace', node, 'log')" />
          </div>
        </header>
        <div v-if="refreshError" class="sdb-refresh-error" role="status">实时状态刷新失败，当前仍显示最近一次成功数据。<ReButton layout="square" icon="Refresh" tip="重试刷新" @click="emit('refresh')" /></div>

        <!-- ============ 详情 ============ -->
        <template v-if="view === 'detail'">
          <div class="sdb-spec">
            <div class="sdb-spec-item">
              <span>监听</span>
              <b class="sdb-mono">{{ node.host || '0.0.0.0' }}:{{ node.port ?? '-' }}</b>
            </div>
            <div class="sdb-spec-item">
              <span>访问</span>
              <b
                v-if="node.serverUrl && urlOpenable"
                class="sdb-mono sdb-url"
                :title="`${node.serverUrl}（点击打开）`"
                role="link"
                tabindex="0"
                @click="openUrl(node.serverUrl)"
                @keydown.enter.prevent="openUrl(node.serverUrl)"
              >{{ node.serverUrl }}</b>
              <b
                v-else-if="node.serverUrl"
                class="sdb-mono"
                :title="`监听 ${node.host || '0.0.0.0'}，该地址不可直达；请用该服务器实际 IP 访问`"
              >{{ node.serverUrl }}</b>
              <b v-else class="sdb-dim">{{ node.status === 'ERROR' ? '启动失败，修复后可用' : '未运行' }}</b>
              <ReButton
                v-if="node.serverUrl"
                icon="Copy"
                layout="square"
                tip="复制地址"
                @click="copyWithToast(node.serverUrl, '访问地址')"
              />
            </div>
            <div v-if="backendText" class="sdb-spec-item">
              <span>目标后端</span>
              <b class="sdb-mono sv-ellipsis" :title="backendText">{{ backendText }}</b>
              <ReButton
                icon="Copy"
                layout="square"
                tip="复制后端地址"
                @click="copyWithToast(backendText, '后端地址')"
              />
            </div>
            <div class="sdb-spec-item">
              <span>协议 / 引擎</span>
              <b>{{ node.protocolDesc || node.protocol }} · {{ node.engine || '-' }}</b>
            </div>
            <div class="sdb-spec-item">
              <span>自动启用</span>
              <b>{{ node.enabled === 1 ? '是' : '否' }}</b>
            </div>
            <div class="sdb-spec-item is-wide">
              <span>备注</span>
              <b class="sdb-dim">{{ node.remark || '-' }}</b>
            </div>
            <div v-if="node.error" class="sdb-spec-item is-wide">
              <span>最近错误</span>
              <b class="sdb-error-text" :title="node.error">{{ node.error }}</b>
            </div>
          </div>

          <details class="sdb-card sdb-proto" :open="metricsExpanded" @toggle="metricsExpanded = ($event.target as HTMLDetailsElement).open">
            <summary aria-label="运行指标明细">
              运行指标
              <span class="sdb-count">{{ runtimeMetrics ? '样本已就绪' : '暂无样本' }}</span>
              <span class="sdb-hint">{{ metricsExpanded ? '点击收起明细' : '点击展开明细' }}</span>
            </summary>
            <div v-if="runtimeMetrics && metricsExpanded" class="sdb-spec">
              <div class="sdb-spec-item">
                <span>累计平均 RPS</span>
                <b>{{ runtimeMetrics.averageRps ?? runtimeMetrics.averageQps ?? '—' }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>错误率</span>
                <b>{{ fmtRateText(runtimeMetrics.errorRate) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>成功率</span>
                <b>{{ fmtRateText(runtimeMetrics.successRate) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>连接拒绝率</span>
                <b>{{ fmtRateText(runtimeMetrics.rejectRate) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>p50 / p99</span>
                <b>{{ fmtMsText(runtimeMetrics.p50Ms) }} / {{ fmtMsText(runtimeMetrics.p99Ms) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>最大耗时</span>
                <b>{{ fmtMsText(runtimeMetrics.maxMs) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>平均耗时</span>
                <b>{{ fmtMsText(runtimeMetrics.avgMs) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>运行时长</span>
                <b>{{ fmtUptimeText(runtimeMetrics.uptimeMillis) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>并发请求 / 峰值</span>
                <b>{{ fmtIntText(runtimeMetrics.activeRequests) }} / {{ fmtIntText(runtimeMetrics.peakActive) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>活跃连接 / 峰值</span>
                <b>{{ fmtIntText(runtimeMetrics.activeConnections) }} / {{ fmtIntText(runtimeMetrics.peakConnections) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>累计连接 / 拒绝</span>
                <b>{{ fmtIntText(runtimeMetrics.totalConnections) }} / {{ fmtIntText(runtimeMetrics.rejectedConnections) }}</b>
              </div>
              <div class="sdb-spec-item">
                <span>总请求 / 错误</span>
                <b>{{ fmtIntText(runtimeMetrics.totalRequests) }} / {{ fmtIntText(runtimeMetrics.errorCount) }}</b>
              </div>
            </div>
            <div v-else-if="metricsExpanded" class="sdb-hint">暂无样本（未运行或该实现未提供指标），启动后有请求时再看</div>
          </details>

          <section class="sdb-card sdb-firewall">
            <div><strong>服务防火墙</strong><span class="sdb-hint">{{ firewallAvailable || firewallIndices.length ? (isLive ? '修改后立即生效' : '修改后随下次启动生效') : '后端未提供防火墙能力' }}</span></div>
            <ReSwitch :model-value="firewallEnabled" :disabled="acting || (!firewallAvailable && !firewallIndices.length)" aria-label="服务防火墙" @change="(v: string | number | boolean) => emit('firewall', Boolean(v))" />
          </section>
          <details class="sdb-card sdb-proto">
            <summary>
              协议配置
              <span class="sdb-count">{{ configEntries.length }}</span>
            </summary>
            <div v-if="configEntries.length" class="sdb-chips">
              <span v-for="c in configEntries" :key="c.key" class="sdb-chip">
                {{ c.key }}<b :title="c.masked ? '敏感值已掩码' : undefined">{{ c.value }}</b>
              </span>
            </div>
            <div v-else class="sdb-hint">未配置协议专属参数</div>
          </details>

          <details class="sdb-card sdb-proto" open>
            <summary>
              线程与缓冲（解析值 · 只读）
              <span class="sdb-count">{{ resolvedSetting ? '已解析' : '无回显' }}</span>
            </summary>
            <div v-if="resolvedSetting" class="sdb-spec">
              <div class="sdb-spec-item">
                <span>事件循环</span>
                <b>{{ fmtIntText(resolvedSetting.eventLoops) }} <small>{{ resolvedSetting.eventLoopsExplicit ? '显式' : '自动' }}</small></b>
              </div>
              <div class="sdb-spec-item">
                <span>工作线程</span>
                <b>{{ fmtIntText(resolvedSetting.workerThreads) }} <small>{{ resolvedSetting.workerThreadsExplicit ? '显式' : '自动' }}</small></b>
              </div>
              <div class="sdb-spec-item">
                <span>Boss 线程</span>
                <b>{{ fmtIntText(resolvedSetting.bossThreads) }} <small>{{ resolvedSetting.bossThreadsExplicit ? '显式' : '自动' }}</small></b>
              </div>
              <div class="sdb-spec-item">
                <span>缓冲大小</span>
                <b>{{ fmtIntText(resolvedSetting.bufferSize) }} <small>{{ resolvedSetting.bufferSizeExplicit ? '显式' : '自动' }}</small></b>
              </div>
              <div class="sdb-spec-item">
                <span>接收缓冲 SO_RCVBUF</span>
                <b>{{ fmtIntText(resolvedSetting.soRcvBuf) }} <small>{{ resolvedSetting.soRcvBufExplicit ? '显式' : '自动' }}</small></b>
              </div>
              <div class="sdb-spec-item">
                <span>发送缓冲 SO_SNDBUF</span>
                <b>{{ fmtIntText(resolvedSetting.soSndBuf) }} <small>{{ resolvedSetting.soSndBufExplicit ? '显式' : '自动' }}</small></b>
              </div>
            </div>
            <div v-else class="sdb-hint">后端未下发解析回显，线程与缓冲以节点配置为准</div>
          </details>

        </template>

        <!-- ============ 请求编排标签 ============ -->
        <section v-else-if="view === 'orchestration'" class="sdb-card sdb-orchestration">
          <div class="sdb-sec"><span class="sdb-sec-title">请求编排</span><span class="sdb-hint">根据当前服务过滤器顺序生成 · 点击节点打开参数标签</span><ReButton class="sdb-fit" layout="square" icon="FullScreen" tip="适应画布" @click="fitOrchestration" /></div>
          <div class="sdb-orchestration__canvas"><ReFlowGraph ref="flowGraph" :data="orchestration" :node-types="flowNodeTypes" :height="228" :show-toolbar="false" :editable="false" :node-draggable="false" :show-minimap="false" :trace-on-select="true" :menu-items="[]" @ready="onOrchestrationReady" @node-click="onOrchestrationNodeClick" /></div>
          <div v-if="filters.length" class="sdb-stage-list">
            <article v-for="(filter, index) in filters" :key="`${filter.name}:${filter.type}`" class="sdb-stage">
              <div class="sdb-stage-head"><span class="sdb-stage-order">{{ String(index + 1).padStart(2, '0') }}</span><span class="sdb-stage-name">{{ filter.name }}</span><ReTag :type="filter.enabled === false ? 'info' : 'success'">{{ filter.enabled === false ? '旁路' : '启用' }}</ReTag><ReButton layout="square" icon="Setting" :tip="`配置 ${filter.name}`" @click="openConfig(index)" /></div>
              <div class="sdb-stage-desc">{{ metaOf(index)?.desc || filter.type || filter.name }}</div>
              <div v-if="paramCount(index)" class="sdb-params"><div v-for="param in paramEntries(index)" :key="param.key" class="sdb-param"><span class="sdb-param-k" :title="param.key">{{ param.key }}</span><span class="sdb-param-v" :title="param.masked ? '敏感值已掩码，完整值见参数配置' : param.value">{{ param.value }}</span></div></div>
              <div v-else class="sdb-hint">未配置参数</div>
            </article>
          </div>
          <div v-else class="sdb-empty">当前没有挂载过滤器；请求将直接转发至上游。</div>
        </section>

        <!-- ============ 插件管理标签 ============ -->
        <section v-else-if="view === 'plugins'" class="sdb-card sdb-plugin-manager">
          <div class="sdb-sec"><span class="sdb-sec-title">插件管理</span><span class="sdb-hint">{{ isLive ? '调整后立即更新请求处理链' : '调整后随下次启动生效' }}</span></div>
          <div class="sdb-plugin-add"><ReSelect v-model="selectedAddType" :data="filterTypeOptions" placeholder="选择可用插件" aria-label="选择要添加的插件" :disabled="acting" /><ReInput v-if="customSelected" v-model="customFilterType" aria-label="自定义插件全限定类名" placeholder="com.example.MyServerFilter" :disabled="acting" /><ReButton layout="square" icon="Plus" type="primary" tip="添加插件" :disabled="!addingType || acting" :loading="acting" @click="emit('add-filter', addingType)" /></div>
          <div v-if="filters.length" class="sdb-plugin-list">
            <article v-for="(filter, index) in filters" :key="`${filter.name}:${filter.type}`" class="sdb-plugin-row">
              <div class="sdb-plugin-copy"><strong>{{ filter.name }}</strong><span>{{ filter.type || filter.name }} · {{ paramCount(index) }} 个参数</span><small>{{ metaOf(index)?.desc || '暂无插件说明' }}</small></div>
              <ReSwitch :model-value="filter.enabled !== false" :disabled="acting" :aria-label="`${filter.name}启用状态`" @change="(v: string | number | boolean) => emit('toggle-filter', index, Boolean(v))" />
              <ReButton layout="square" icon="Top" tip="上移" :disabled="index === 0 || acting" @click="emit('move-filter', index, -1)" />
              <ReButton layout="square" icon="Bottom" tip="下移" :disabled="index === filters.length - 1 || acting" @click="emit('move-filter', index, 1)" />
              <ReButton layout="square" icon="Setting" tip="参数配置" @click="openConfig(index)" />
              <ReButton v-if="hasDetail(index)" layout="square" icon="TopRight" :tip="metaOf(index)?.detailLabel || '查看详情'" @click="node && emit('open-detail-page', node, index)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="移除插件" :disabled="acting" @click="emit('remove-filter', index)" />
            </article>
          </div>
          <div v-else class="sdb-empty">暂无插件。选取后添加到服务请求链。</div>
        </section>

        <!-- ============ 插件参数标签 ============ -->
        <template v-else>
          <div class="sdb-filter-bar">
            <span class="sdb-hint">{{ activeFilter?.name }} · {{ activeFilterType }}</span>
            <ReButton layout="square" icon="ArrowLeft" tip="返回服务详情" @click="backToDetail" />
            <ReButton layout="square" icon="RefreshLeft" tip="重新载入参数并放弃草稿" :disabled="!activeFilter || acting || loading" @click="reloadParams" />
          </div>
          <div v-if="activeFilter && remoteParamsChanged" class="sdb-refresh-error" role="alert">服务端参数已更新，本地草稿已保留。核对后可点击「重新载入参数」。</div>
          <div v-if="activeFilter" :inert="acting" :aria-busy="acting"><ScFilterConfigPanel v-model="filterParams" :meta="activeMeta" :filter-type="activeFilterType" :live="isLive" :applying="acting" @apply="onApply" @open-detail-page="node && emit('open-detail-page', node, activeIndex)" /></div>
          <div v-else class="sdb-empty">该插件已被移除，无法编辑参数。<ReButton layout="square" icon="Grid" tip="打开插件管理" @click="emit('open-workspace', node, 'plugins')" /></div>
        </template>
      </template>
    </ReSkeleton>
  </div>
</template>

<style scoped lang="scss">
/* 本组件统一走 Element Plus 语义令牌，亮暗色自动跟随。
   不再引用 pages/server/src/styles/tokens.css 的私有令牌（那份只有 :root、无暗色变体）。 */
.sdb {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sdb.is-embedded {
  flex: 1 1 auto;
  min-height: 0;
  padding: 14px 14px 18px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* ---------- 头部 ---------- */
.sdb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 11px 14px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
}
.sdb-who {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.sdb-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.sdb-dot.is-up {
  background: var(--el-color-success);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--el-color-success) 18%, transparent);
}
.sdb-dot.is-down {
  background: var(--el-text-color-placeholder);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--el-text-color-placeholder) 16%, transparent);
}
.sdb-dot.is-err {
  background: var(--el-color-danger);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--el-color-danger) 18%, transparent);
}
.sdb-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.sdb-id {
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-placeholder);
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.sdb-sub {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  i {
    font-style: normal;
    color: var(--el-text-color-placeholder);
  }
}
.sdb-head-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

/* ---------- 通用卡片 ---------- */
.sdb-card {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  padding: 12px 14px;
}
.sdb-sec {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.sdb-sec-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.sdb-hint {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
.sdb-dim {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.sdb-mono {
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: 12px;
}
/* 后端地址过长时单行省略：原先依赖 service-kit.css 里的全局 .sv-ellipsis，
   那份 CSS 随服务管理旧外壳一起删掉了，这里补成本组件的局部样式 */
.sv-ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sdb-empty {
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter);
  border-radius: var(--el-radius-md, 8px);
}

.sdb-refresh-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning-dark-2);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.sdb-firewall {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  > div {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
  strong { color: var(--el-text-color-primary); font-size: 12px; }
}

/* ---------- 请求编排图 ---------- */
.sdb-orchestration {
  min-width: 0;
}
.sdb-orchestration .sdb-sec {
  margin-bottom: 8px;
}
.sdb-fit {
  margin-left: auto;
}
.sdb-orchestration__canvas {
  width: 100%;
  height: 228px;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-page);
}
/* 插件配置卡片。 */
.sdb-stage {
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-blank);
}
.sdb-stage-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: 10px;
  margin-top: 10px;
}
.sdb-stage-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.sdb-stage-name {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.sdb-stage-order {
  color: var(--el-text-color-placeholder);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.sdb-stage-desc {
  margin-top: 3px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
.sdb-params {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 4px 16px;
  margin-top: 8px;
}
.sdb-param {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 2px 0;
  border-bottom: 1px dashed var(--el-border-color-lighter);
}
.sdb-param-k {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  font-family: ui-monospace, SFMono-Regular, monospace;
  flex-shrink: 0;
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sdb-param-v {
  font-size: 12px;
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---------- 规格带 ---------- */
/* 用 1px 缝拼成一张小规格表：字段再多也只是换行，不会把每格挤成两行字 */
.sdb-spec {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 1px;
  overflow: hidden;
  background: var(--el-border-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
}
.sdb-spec-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 8px 12px;
  font-size: 12px;
  background: var(--el-bg-color);
  > span {
    font-size: 11px;
    color: var(--el-text-color-secondary);
    flex-shrink: 0;
  }
  > b {
    font-weight: 500;
    color: var(--el-text-color-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
.sdb-spec-item.is-wide {
  grid-column: 1 / -1;
  align-items: flex-start;
  > b {
    white-space: normal;
  }
}
.sdb-url {
  color: var(--el-color-primary) !important;
  cursor: pointer;
}

.sdb-url:hover {
  text-decoration: underline;
}

@media (max-width: 720px) {
  .sdb-head { padding: 9px 10px; }
  .sdb-spec { grid-template-columns: minmax(0, 1fr); }
  .sdb-spec-item { padding: 7px 10px; }
  .sdb-orchestration__canvas { height: 190px; }
  .sdb-plugin-add { flex-wrap: wrap; }
}
.sdb-error-text {
  color: var(--el-color-danger) !important;
  font-size: 12px;
  font-weight: 400 !important;
}

/* ---------- 协议配置 ---------- */
.sdb-proto summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--el-text-color-regular);
  display: flex;
  align-items: center;
  gap: 6px;
  list-style: none;
}
.sdb-proto summary::-webkit-details-marker {
  display: none;
}
.sdb-proto[open] summary {
  font-weight: 600;
  margin-bottom: 8px;
}
.sdb-count {
  font-size: 11px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: var(--el-radius-full, 9999px);
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
}
.sdb-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.sdb-chip {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: var(--el-radius-xs, 4px);
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-family: ui-monospace, SFMono-Regular, monospace;
  b {
    margin-left: 4px;
    color: var(--el-text-color-primary);
  }
}
/* ---------- 插件配置页 ---------- */
.sdb-filter-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.sdb-plugin-manager { min-width: 0; }
.sdb-plugin-add {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-bottom: 10px;
  > :first-child { flex: 1 1 220px; min-width: 150px; }
  :deep(.re-input) { flex: 1 1 260px; min-width: 180px; }
}
.sdb-plugin-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sdb-plugin-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-blank);
}
.sdb-plugin-copy {
  display: flex;
  flex: 1 1 280px;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  strong, span, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  strong { color: var(--el-text-color-primary); font-size: 12px; font-weight: 600; }
  span { color: var(--el-text-color-secondary); font-size: 11px; }
  small { color: var(--el-text-color-placeholder); font-size: 10px; }
}

/* 窄屏：编排图保持画布平移/缩放交互，规格带改两列 */
@media (max-width: 720px) {
  .sdb-orchestration__canvas {
    height: 210px;
  }
  .sdb-spec-item {
    flex: 1 1 45%;
  }
  .sdb-plugin-add {
    flex-wrap: wrap;
    > :first-child, :deep(.re-input) { flex-basis: calc(100% - 42px); }
  }
}

</style>
