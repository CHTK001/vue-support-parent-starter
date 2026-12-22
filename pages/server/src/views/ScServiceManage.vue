<script setup lang="ts">
/**
 * 服务管理 —— 协议服务器节点（Server 接口 + ServerFilter 插件）
 *
 * <p>版式：<b>服务工作台</b>。左侧独立滚动的服务清单与筛选，右侧以标签承载详情和管理功能。</p>
 * <ul>
 *   <li><b>左栏</b>：新增入口、搜索、状态/协议筛选和独立滚动分页服务清单。</li>
 *   <li><b>右侧</b>：点击服务后默认显示详情；右键提供服务操作菜单。</li>
 *   <li><b>右键「配置 ▸」二级菜单</b>：列出该服务实际挂载的 ServerFilter，按插件身份打开独立参数标签。</li>
 *   <li><b>工作区</b>：ReTags 分别承载详情、请求编排、插件管理、操作日志与参数配置。</li>
 * </ul>
 *
 * <p><b>每个 ServerFilter 的 UI 不是换色</b>：{@link ScFilterConfigPanel} 按
 * {@code components/filters} 注册表分派 —— file-storage 分区开关墙 / service-discovery
 * 路由表 / firewall·ip 名单与限流 / 映射表 / 通用 schema 表单，字段全部来自
 * {@code /server/filters} 下发的 params schema。插件动作由详情动作层统一发起。</p>
 *
 * <p><b>真实链路保持不变</b>：取数与启停删改仍只走 {@link useServiceNodes} 门面；
 * 详情、插件参数与编排动作由 {@link ScServerDetailDrawer} 统一处理；本页面负责目录、标签导航、
 * 服务级菜单以及操作日志。服务状态仍复用单一全局 POST SSE。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { confirmThen, message } from '@repo/core';
import { useRoute } from 'vue-router';
import ReButton from '@repo/ui/re-button';
import ReInput from '@repo/ui/re-input';
import ReSelect from '@repo/ui/re-select';
import ReRailColumns from '@repo/ui/re-rail-columns';
import type { ReRailColumn } from '@repo/ui/re-rail-columns';
import ReContextMenu from '@repo/ui/re-context-menu';
import type { ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReTags from '@repo/ui/re-tags';
import type { ReTagsContextItem, ReTagsItem } from '@repo/ui/re-tags';
import ReEmpty from '@repo/ui/re-empty';
import { RoomView } from '@pages/room';
import ScServerFormDrawer from '../components/ScServerFormDrawer.vue';
import ScServerDetailDrawer from '../components/ScServerDetailDrawer.vue';
import ScServerOperLogPanel from '../components/ScServerOperLogPanel.vue';
import ScServerLiveLogPanel from '../components/ScServerLiveLogPanel.vue';
import ScFrpPanel from '../components/ScFrpPanel.vue';
import { normalizeFilterType, hasDedicatedFilterPanel } from '../components/filters';
import { copyText } from '@repo/utils';
import { deriveStatusMeta } from '../utils/nodeList';
import { issueComTicket, listServerNodes, type ServerNodeView, type ServerFilterDescriptor } from '../api/serviceManage';
import { reasonText, useServiceNodes } from './service/useServiceNodes';
import { ReAlert } from '@repo/ui/re-kit';
import ReTag from '@repo/ui/re-tag';

const vm = useServiceNodes();
const route = useRoute();

/* ==================== 服务目录（独立滚动列表 + 后端分页） ==================== */

const listViewport = ref<HTMLElement | null>(null);
const serviceRecords = ref<ServerNodeView[]>([]);
const listPage = ref(0);
const listTotal = ref(0);
const listLoading = ref(false);
const listError = ref('');
const failedReset = ref(true);
const listExhausted = ref(false);
const listHasMore = computed(() => !listExhausted.value && serviceRecords.value.length < listTotal.value);

/** 搜索框生效值：输入 320ms 后才进查询条件，避免每敲一个字打一次请求 */
const appliedKeyword = ref(vm.keyword.trim());
/** 搜索防抖计时器 */
let keywordTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => vm.keyword,
  value => {
    if (keywordTimer) clearTimeout(keywordTimer);
    keywordTimer = setTimeout(() => {
      appliedKeyword.value = value.trim();
      keywordTimer = null;
    }, 320);
  },
);

/** 列表查询条件；筛选变化时回到首批。 */
const tableParams = computed(() => ({
  keyword: appliedKeyword.value,
  protocol: vm.protocol,
  status: vm.status,
  sort: vm.sort,
}));

const sortOptions = [
  { label: '排序：名称', value: 'name' },
  { label: '排序：端口', value: 'port' },
  { label: '排序：状态', value: 'status' },
];

function listenText(node: ServerNodeView): string {
  return `${node.host || '0.0.0.0'}:${node.port ?? '-'}`;
}

/**
 * 异常节点的错误首行：直接显示在服务清单，完整内容仍可进入详情查看。
 *
 * <p>只做一行摘要（取第一个非空行，超长截断）；完整报错仍以节点详情为准，
 * 由 title 带全文。非 ERROR 状态恒为空串，模板侧无需再判状态。</p>
 */
function errorBrief(node: ServerNodeView): string {
  if (node.status !== 'ERROR') return '';
  const line =
    String(node.error ?? '')
      .split(/\r?\n/)
      .map(part => part.trim())
      .find(Boolean) ?? '';
  return line.length > 72 ? `${line.slice(0, 71)}…` : line;
}

function statusDotClass(node: ServerNodeView): string {
  const tone = deriveStatusMeta(node).tone;
  return tone === 'success' ? 'is-run' : tone === 'danger' ? 'is-err' : 'is-stop';
}

/**
 * 报障用的整段服务信息（右键「复制服务信息」）。
 *
 * <p>只拼界面上已有的真实字段：状态、协议/引擎、监听、访问、插件启用数、
 * 备注与错误首行。取不到的写「—」，不猜也不补默认值。</p>
 */
function serviceInfoText(node: ServerNodeView): string {
  const meta = deriveStatusMeta(node);
  const filters = node.filters ?? [];
  const enabled = filters.filter(f => f.enabled !== false).length;
  return [
    `服务：${node.name}（#${node.id}）`,
    `状态：${meta.text}`,
    `协议：${node.protocolDesc || node.protocol || '—'} · ${node.engine || '—'}`,
    `监听：${listenText(node)}`,
    `访问：${node.serverUrl || '—'}`,
    `插件：${enabled}/${filters.length}`,
    `备注：${node.remark || '—'}`,
    `最近错误：${errorBrief(node) || '—'}`,
  ].join('\n');
}

/**
 * 左栏运行指标摘要。
 *
 * <p>只读后端快照（{@code runtimeMetrics}），不计算、不探活：有样本时显示
 * 平均 RPS、错误率与 p99；无样本（未运行或实现未提供）返回空串，模板不渲染，
 * 绝不把「暂无样本」画成 0。完整口径见详情「运行指标」。</p>
 */
function metricsBrief(node: ServerNodeView): string {
  const m = node.runtimeMetrics;
  if (!m) return '';
  const rps = m.averageRps ?? m.averageQps;
  const parts: string[] = [];
  if (typeof rps === 'number' && Number.isFinite(rps)) parts.push(`${rps} RPS`);
  if (typeof m.errorRate === 'number' && Number.isFinite(m.errorRate)) parts.push(`错误 ${(m.errorRate * 100).toFixed(1)}%`);
  if (typeof m.p99Ms === 'number' && Number.isFinite(m.p99Ms)) parts.push(`p99 ${m.p99Ms}ms`);
  return parts.join(' · ');
}

/** 指标告警阈值：错误率 / 拒绝率达到 5% 就把摘要标成告警色（纯展示，不改数据口径）。 */
const METRICS_ALERT_RATE = 0.05;

/**
 * 摘要色调：仅当后端样本真的越线时返回告警类。
 *
 * <p>没样本恒为普通色——不能因为「看起来没数据」就染红。</p>
 */
function metricsTone(node: ServerNodeView): string {
  const m = node.runtimeMetrics;
  if (!m) return '';
  const err = typeof m.errorRate === 'number' && Number.isFinite(m.errorRate) ? m.errorRate : 0;
  const rej = typeof m.rejectRate === 'number' && Number.isFinite(m.rejectRate) ? m.rejectRate : 0;
  return Math.max(err, rej) >= METRICS_ALERT_RATE ? 'is-warn' : '';
}

/** 行内过滤器摘要：启用数/总数，与左栏「× 个过滤器」同一口径（总数含旁路） */
function filterBrief(node: ServerNodeView): string {
  const filters = node.filters ?? [];
  if (!filters.length) return '';
  const enabled = filters.filter(f => f.enabled !== false).length;
  return `过滤器 ${enabled}/${filters.length}`;
}

/** 行忙碌态：启停/删除进行中（actingId 在门面层维护），行上明确标出且主操作禁用 */
function isRowBusy(node: ServerNodeView): boolean {
  return vm.actingId != null && vm.actingId === node.id;
}

function isRoomNode(node: ServerNodeView): boolean {
  return String(node.protocol || '').trim().toLowerCase() === 'room';
}

function isFrpNode(node: ServerNodeView): boolean {
  return String(node.protocol || '').trim().toLowerCase() === 'frp';
}

function isComProxyNode(node: ServerNodeView): boolean {
  const p = String(node.protocol || '').trim().toLowerCase();
  return p === 'com-proxy' || p === 'com';
}

let listRequest = 0;
let refreshPending = false;
let disposed = false;

/**
 * 用户显式关闭全部页签后，后台刷新不得自动重开第一个服务。
 *
 * <p>列表首批加载成功时自动选中第一条是首屏体验；但「关闭全部」的语义是
 * 回到工作区空态。SSE 只推状态变化，刷新后若仍按 {@code selectedId == null}
 * 自动选中，会把用户刚关掉的页签重新弹出来。用户再次点行或菜单时清除此标记。</p>
 */
const workspaceClosed = ref(false);

async function loadServicePage(reset = false): Promise<void> {
  if (disposed || (!reset && (listLoading.value || !listHasMore.value))) return;
  const request = ++listRequest;
  refreshPending = false;
  const page = reset ? 1 : listPage.value + 1;
  failedReset.value = reset;
  listLoading.value = true;
  listError.value = '';
  try {
    const result = await vm.loadPage({
      ...tableParams.value,
      page,
      size: 20,
    });
    if (disposed || request !== listRequest) return;
    // 列表变动与触底可能交错；同一服务只保留最新一行。
    serviceRecords.value = [...new Map(
      (reset ? result.records : [...serviceRecords.value, ...result.records]).map(node => [node.id, node]),
    ).values()];
    listPage.value = page;
    listTotal.value = result.total;
    listExhausted.value = result.records.length < 20;
    if (reset && listViewport.value) listViewport.value.scrollTop = 0;
    if (selectedId.value == null && !workspaceClosed.value && !openTabs.value.length && result.records.length) {
      openOverview(result.records[0]);
    }
  } catch (e) {
    if (disposed || request !== listRequest) return;
    listError.value = reasonText(e);
  } finally {
    if (!disposed && request === listRequest) {
      listLoading.value = false;
      if (refreshPending) void loadServicePage(true);
      else if (!listError.value) void nextTick(onListScroll);
    }
  }
}

/** 推送刷新合并到在途请求之后，筛选变化则直接用新序号隔离旧响应。 */
function refreshServiceList(): void {
  if (listLoading.value) refreshPending = true;
  else void loadServicePage(true);
}

watch(tableParams, () => {
  selectedId.value = null;
  checkedIds.value = new Set();
  serviceRecords.value = [];
  listPage.value = 0;
  listTotal.value = 0;
  void loadServicePage(true);
});

function onListScroll(): void {
  const el = listViewport.value;
  if (!el || listLoading.value || listError.value || !listHasMore.value) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 96) void loadServicePage();
}

/** 当前在清单高亮（= 右侧工作区当前服务） */
const selectedId = ref<number | null>(null);

/** 批量勾选集（按节点 id 记；筛选变化清空，滚动追加不清空已勾） */
const checkedIds = ref<Set<number>>(new Set());
const checkedCount = computed(() => checkedIds.value.size);
const batchBusy = computed(() => vm.batchBusy);
const importInputRef = ref<HTMLInputElement | null>(null);
const importConflict = ref<'skip' | 'rename'>('skip');
const importResult = ref<import('../api/serviceManage').ServerNodeImportResult | null>(null);
const templateNotice = ref('');

function toggleChecked(node: ServerNodeView, checked: boolean): void {
  const next = new Set(checkedIds.value);
  if (checked) next.add(node.id);
  else next.delete(node.id);
  checkedIds.value = next;
}

function clearChecked(): void {
  checkedIds.value = new Set();
}

/** 批量启动/停止：走门面批量端点，单条失败不中断整批，完成后清勾选并回读汇总 */
async function runBatch(action: 'start' | 'stop', label: string): Promise<void> {
  if (!checkedIds.value.size || batchBusy.value) return;
  const ids = [...checkedIds.value];
  const result = await vm.batchAction(action, ids);
  if (result) clearChecked();
}

/** 批量删除：先确认再逐条删除；取消零请求。删成功才摘对应页签，与单条删除同口径 */
async function runBatchDelete(): Promise<void> {
  if (!checkedIds.value.size || batchBusy.value) return;
  const ids = [...checkedIds.value];
  const names = serviceRecords.value.filter(n => ids.includes(n.id)).map(n => n.name);
  const confirmed = await confirmThen(
    message.confirm,
    `确认删除已选 ${ids.length} 个服务（${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''}）？运行中的实例会先被停止。`,
    '批量删除服务',
  );
  if (!confirmed) return;
  const result = await vm.batchAction('delete', ids);
  if (result) {
    const deleted = result.items.filter(i => i.ok).map(i => i.id);
    deleted.forEach(dropTabsOf);
    if (selectedId.value != null && deleted.includes(selectedId.value)) selectedId.value = null;
    clearChecked();
  }
}

/**
 * 导出：只导已勾选节点（左栏为滚动分页，未勾选时拿到的是已加载首批而非全量，静默导出会误导）。
 * 敏感值由后端导出时掩码，前端不接触明文。
 */
async function onExportNodes(): Promise<void> {
  if (!checkedIds.value.size) {
    message.warning(checkedIds.value.size === 0 && serviceRecords.value.length
      ? `请先勾选要导出的服务（当前未勾选，已加载 ${serviceRecords.value.length} 个不等于全量）`
      : '暂无可导出的服务，请先勾选');
    return;
  }
  await vm.exportNodes([...checkedIds.value]);
}

/** 导入：选文件后解析并经后端逐条建成停止态；结果汇总留在工具条下方供核对 */
function pickImportFile(): void {
  importInputRef.value?.click();
}

async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const result = await vm.importNodes(file, importConflict.value);
    importResult.value = result;
    if (result.failed > 0) {
      const first = result.items.find(i => i.outcome === 'failed');
      message.warning(`导入完成：建成 ${result.created} / 跳过 ${result.skipped} / 失败 ${result.failed}${first ? `；首条失败「${first.name}」${first.message}` : ''}`);
    } else {
      message.success(`导入完成：建成 ${result.created} / 跳过 ${result.skipped}（均为停止态）`);
    }
  } catch (e) {
    message.error(reasonText(e));
  }
}

/** 模板入口：拉后端清单后逐条以小条展示，点一条即以该预设打开新建抽屉（不落库） */
async function openTemplates(): Promise<void> {
  try {
    await vm.loadTemplates();
    templateNotice.value = vm.templates.length ? `共 ${vm.templates.length} 个模板，点下方任意模板以预设打开新建` : '后端暂无可用模板';
  } catch (e) {
    message.error(`模板加载失败：${reasonText(e)}`);
  }
}

/** 左侧服务栏宽度偏好键；宽度本身由 ReRailColumns 记忆（沿用旧键，升级后不跳回默认） */
const SERVICE_RAIL_WIDTH_KEY = 'service-manage.rail.width.v1';
const SERVICE_WIDTH_KEYS = { rail: SERVICE_RAIL_WIDTH_KEY, aux: 'service-manage.aux.width.v1' };

/** 点服务行：切到 / 打开该服务的详情 Tab */
function onRowClick(node: ServerNodeView): void {
  selectedId.value = node.id;
  openOverview(node);
}

/* ==================== 右侧 ReTags 工作区 ==================== */

/** 页签业务类型，携带服务与插件身份。 */
type TabKind = 'overview' | 'orchestration' | 'plugins' | 'log' | 'live-log' | 'filter';
interface ServiceTab extends ReTagsItem {
  kind: TabKind;
  nodeId: number;
  nodeName: string;
  /** kind=filter 时：该过滤器在链上的下标（提交参数用） */
  filterIndex?: number;
  /** kind=filter 时：过滤器展示名 / 类型 */
  filterName?: string;
  filterIdentityName?: string;
  filterType?: string;
}

/** 页签名：概览按服务、参数按「服务 + 插件身份」去重 */
function overviewTabName(nodeId: number): string {
  return `svc:${nodeId}:overview`;
}
function filterTabName(nodeId: number, filter: ServerFilterDescriptor): string {
  return `svc:${nodeId}:filter:${encodeURIComponent(JSON.stringify([filter.name, filter.type || filter.name]))}`;
}

const openTabs = ref<ServiceTab[]>([]);
const activeTab = ref('');

/** 工作区页签持久化键：只存页签身份（name/kind/nodeId/过滤器身份/活动页签），不存草稿内容与节点全量快照 */
const SERVICE_TABS_KEY = 'service-manage.tabs.v1';

/** 读上次打开的页签（刷新恢复）；解析失败或结构不符按空处理，不抛错打断挂载 */
function readPersistedTabs(): { tabs: ServiceTab[]; active: string } {
  try {
    const raw = localStorage.getItem(SERVICE_TABS_KEY);
    if (!raw) return { tabs: [], active: '' };
    const parsed = JSON.parse(raw) as { tabs?: unknown; active?: unknown };
    if (!Array.isArray(parsed.tabs)) return { tabs: [], active: '' };
    const tabs = parsed.tabs.filter((t): t is ServiceTab => {
      if (!t || typeof t !== 'object') return false;
      const tab = t as Record<string, unknown>;
      return typeof tab.name === 'string' && tab.name !== ''
        && typeof tab.kind === 'string'
        && typeof tab.nodeId === 'number' && Number.isFinite(tab.nodeId)
        && typeof tab.nodeName === 'string';
    }).map(t => ({
      ...t,
      // dirty 是瞬时草稿状态，不跨刷新恢复；closable 恒按可关恢复（页签本身均可关）
      dirty: false,
      closable: true,
    }));
    const active = typeof parsed.active === 'string' && tabs.some(t => t.name === parsed.active)
      ? parsed.active
      : (tabs[tabs.length - 1]?.name ?? '');
    return { tabs, active };
  } catch {
    return { tabs: [], active: '' };
  }
}

/** 落盘当前页签身份；写入失败（隐私模式/超限）静默，不影响页签功能 */
function persistTabs(): void {
  try {
    const payload = {
      tabs: openTabs.value.map(t => ({
        name: t.name, kind: t.kind, nodeId: t.nodeId, nodeName: t.nodeName,
        label: t.label, hint: t.hint, icon: t.icon, closable: t.closable,
        filterIndex: t.filterIndex, filterName: t.filterName,
        filterIdentityName: t.filterIdentityName, filterType: t.filterType,
      })),
      active: activeTab.value,
    };
    localStorage.setItem(SERVICE_TABS_KEY, JSON.stringify(payload));
  } catch { /* 持久化失败不影响本次会话 */ }
}

/** 插件类型的中文短名 / 图标（菜单与页签共用，来源仍是后端 type） */
const FILTER_META: Record<string, { label: string; icon: string }> = {
  'file-storage': { label: '文件存储', icon: 'FolderOpened' },
  firewall: { label: '防火墙', icon: 'Lock' },
  ip: { label: 'IP 名单', icon: 'Filter' },
  'service-discovery': { label: '服务发现', icon: 'Connection' },
  'url-mapping': { label: 'URL 映射', icon: 'Link' },
  'URL-MAPPING': { label: 'URL 映射', icon: 'Link' },
  'shell-url-mapping': { label: 'Shell 映射', icon: 'Link' },
  'SHELL-URL-MAPPING': { label: 'Shell 映射', icon: 'Link' },
};

/** 过滤器在菜单 / 页签里的展示名 */
function filterLabel(f: ServerFilterDescriptor, index: number): string {
  const t = normalizeFilterType(f.type || f.name);
  return f.name || FILTER_META[t]?.label || t || `过滤器 ${index + 1}`;
}

/** 过滤器分组说明（二级菜单右侧提示） */
function filterHint(f: ServerFilterDescriptor): string {
  const t = normalizeFilterType(f.type || f.name);
  const count = Object.keys(f.params || {}).length;
  const dedicated = hasDedicatedFilterPanel(t) ? '专属界面' : '通用界面';
  return `${t || 'custom'} · ${count} 参 · ${dedicated}`;
}

/**
 * 打开 / 切到「概览」Tab。
 *
 * @param node 目标服务
 */
function openOverview(node: ServerNodeView): void {
  workspaceClosed.value = false;
  selectedId.value = node.id;
  const name = overviewTabName(node.id);
  const exist = openTabs.value.find(t => t.name === name);
  if (exist) {
    activeTab.value = name;
    return;
  }
  openTabs.value = [
    ...openTabs.value,
    {
      name,
      kind: 'overview',
      nodeId: node.id,
      nodeName: node.name,
      label: node.name,
      hint: '概览',
      icon: 'Monitor',
      closable: true,
    } as ServiceTab,
  ];
  activeTab.value = name;
}

function openServiceTab(node: ServerNodeView, kind: 'orchestration' | 'plugins' | 'log' | 'live-log'): void {
  workspaceClosed.value = false;
  const meta = {
    orchestration: { label: '请求编排', icon: 'Connection' },
    plugins: { label: '插件管理', icon: 'Grid' },
    log: { label: '操作日志', icon: 'Document' },
    'live-log': { label: '实时日志', icon: 'Tickets' },
  }[kind];
  const name = `svc:${node.id}:${kind}`;
  if (!openTabs.value.some(tab => tab.name === name)) {
    openTabs.value.push({ name, kind, nodeId: node.id, nodeName: node.name,
      label: node.name, hint: meta.label, icon: meta.icon, closable: true });
  }
  selectedId.value = node.id;
  activeTab.value = name;
}

/**
 * 打开 / 切到某个 ServerFilter 的「配置」Tab。
 *
 * <p>右键「配置 ▸」的子项都落到这里；同身份（同服务 + 插件名称/类型）只开一次，
 * 重复点是切过去而不是开副本。</p>
 *
 * @param node   目标服务
 * @param index  过滤器下标
 * @param filter 过滤器描述（来自 /server/page 行数据）
 */
function openFilterTab(node: ServerNodeView, index: number, filter: ServerFilterDescriptor): void {
  workspaceClosed.value = false;
  selectedId.value = node.id;
  const name = filterTabName(node.id, filter);
  const exist = openTabs.value.find(t => t.name === name);
  if (exist) {
    activeTab.value = name;
    return;
  }
  const t = normalizeFilterType(filter.type || filter.name);
  openTabs.value = [
    ...openTabs.value,
    {
      name,
      kind: 'filter',
      nodeId: node.id,
      nodeName: node.name,
      filterIndex: index,
      filterName: filterLabel(filter, index),
      filterIdentityName: filter.name,
      filterType: filter.type || filter.name || '',
      label: node.name,
      hint: `配置 · ${filterLabel(filter, index)}`,
      icon: FILTER_META[t]?.icon || 'Setting',
      closable: true,
    } as ServiceTab,
  ];
  activeTab.value = name;
}

/** 关闭单个页签。参数页有未保存草稿时先确认，取消则保留页签。 */
async function closeTab(name: string): Promise<void> {
  const idx = openTabs.value.findIndex(t => t.name === name);
  if (idx < 0 || !openTabs.value[idx].closable) return;
  const tab = openTabs.value[idx];
  if (tab.dirty) {
    const ok = await confirmThen(
      message.confirm,
      `该页签有未保存的参数修改，关闭将丢弃这些修改。确定关闭吗？`,
      '关闭页签',
    );
    if (!ok) return;
  }
  const rest = openTabs.value.filter(t => t.name !== name);
  openTabs.value = rest;
  if (!rest.length) workspaceClosed.value = true;
  if (activeTab.value === name) {
    activeTab.value = rest[Math.max(0, idx - 1)]?.name ?? '';
  }
}

/** 清单高亮始终跟随当前工作区页签，而非最近一次右键目标。 */
watch(activeTab, name => {
  const tab = openTabs.value.find(item => item.name === name);
  selectedId.value = tab?.nodeId ?? null;
});

/** 页签集合或活动页签变化即落盘（恢复只认身份，不带草稿） */
watch([openTabs, activeTab], () => persistTabs(), { deep: true });

/** 关闭全部后回到工作区空态。 */
function closeAllTabs(): void {
  workspaceClosed.value = true;
  openTabs.value = [];
  activeTab.value = '';
}

/** 页签右键菜单 */
const tabContextMenu = computed<ReTagsContextItem[]>(() => [
  { key: 'close', label: '关闭当前页签', icon: 'Close' },
  { key: 'close-others', label: '关闭其它页签', icon: 'CircleClose', disabled: openTabs.value.length <= 1 },
  { key: 'close-all', label: '关闭全部页签', icon: 'Delete', divided: true, danger: true },
]);

function onTabCommand(payload: { key: string; tab: ReTagsItem }): void {
  const name = payload.tab.name;
  if (payload.key === 'close') void closeTab(name);
  else if (payload.key === 'close-others') {
    openTabs.value = openTabs.value.filter(t => t.name === name);
    activeTab.value = name;
  } else if (payload.key === 'close-all') closeAllTabs();
}

/** 详情参数草稿脏状态回写到对应工作区页签（filter 页签才有草稿） */
function onTabDirty(tabName: string, dirty: boolean): void {
  const tab = openTabs.value.find(t => t.name === tabName);
  if (!tab || tab.dirty === dirty) return;
  tab.dirty = dirty;
}

/** 服务被删除后，把它名下的所有页签一起摘掉，避免残留指向已删节点 */
function dropTabsOf(nodeId: number): void {
  const rest = openTabs.value.filter(t => t.nodeId !== nodeId);
  if (rest.length === openTabs.value.length) return;
  openTabs.value = rest;
  if (!rest.some(t => t.name === activeTab.value)) activeTab.value = rest[rest.length - 1]?.name ?? '';
}

/* ==================== 服务操作菜单（含「配置 ▸」二级菜单） ==================== */

/** 主操作：运行中的能停，异常的给重启，其余能启 */
type PrimaryAction = 'start' | 'stop' | 'restart';
function primaryActionOf(node: ServerNodeView): PrimaryAction {
  if (node.status === 'RUNNING') return 'stop';
  if (node.status === 'ERROR') return 'restart';
  return 'start';
}
function primaryLabelOf(node: ServerNodeView): string {
  const a = primaryActionOf(node);
  return a === 'stop' ? '停止服务' : a === 'restart' ? '重启服务' : '启动服务';
}
function runPrimary(node: ServerNodeView): void {
  const a = primaryActionOf(node);
  if (a === 'stop') void vm.stop(node);
  else if (a === 'restart') void vm.restart(node);
  else void vm.start(node);
}

async function copyCardText(text: string, ok: string): Promise<void> {
  const copied = await copyText(text);
  if (copied) message.success(ok);
  else message.warning('复制失败，请手动复制');
}

function openOperLog(node: ServerNodeView): void {
  if (!node.id) {
    message.warning('该服务还未保存，暂无可查询的操作日志');
    return;
  }
  openServiceTab(node, 'log');
}

/** P2P 房间抽屉 */
const roomVisible = ref(false);
const roomId = ref('');
const roomServerUrl = ref('');

function openRoom(node: ServerNodeView): void {
  if (node.status !== 'RUNNING') {
    message.warning(`房间节点「${node.name}」未运行，请先启动`);
    return;
  }
  if (!node.serverUrl) {
    message.warning('房间节点没有可用地址（检查监听地址与端口）');
    return;
  }
  roomId.value = '';
  roomServerUrl.value = node.serverUrl;
  roomVisible.value = true;
  auxActive.value = 'room';
}

/** FRP 映射抽屉 */
const frpVisible = ref(false);
const frpNode = ref<{ id: number; name: string } | null>(null);

function openFrpRules(node: ServerNodeView): void {
  if (node.status !== 'RUNNING') {
    message.warning(`FRP 节点「${node.name}」未运行，请先启动`);
    return;
  }
  frpNode.value = { id: node.id, name: node.name };
  frpVisible.value = true;
  auxActive.value = 'frp';
}

/**
 * 辅助面板（P2P 房间 / FRP 映射）：作为工作区右侧的第三栏，不再是 ReDrawer。
 *
 * <p>两个面板都开时用 ReTags 切换，切走只 `v-show` 隐藏（房间连接保持）；
 * 关掉页签才 `v-if` 卸载（RoomView 自己 leave 并断开 WebSocket）。</p>
 */
const auxActive = ref('');

const auxTabs = computed<ReTagsItem[]>(() => {
  const tabs: ReTagsItem[] = [];
  if (roomVisible.value) tabs.push({ name: 'room', label: 'P2P 房间' });
  if (frpVisible.value) tabs.push({ name: 'frp', label: frpNode.value ? `FRP · ${frpNode.value.name}` : 'FRP 映射' });
  return tabs;
});

const auxOpen = computed(() => auxTabs.value.length > 0);

watch(auxTabs, (tabs) => {
  if (!tabs.some((tab) => tab.name === auxActive.value)) auxActive.value = tabs[0]?.name ?? '';
});

function closeAuxTab(tab: ReTagsItem): void {
  if (tab.name === 'room') roomVisible.value = false;
  else if (tab.name === 'frp') frpVisible.value = false;
}

function closeAuxPanels(): void {
  roomVisible.value = false;
  frpVisible.value = false;
}

/** 目录工作台三栏：服务清单 | 详情工作区（吃剩余） | 辅助面板（按需出现） */
const serviceColumns = computed<ReRailColumn[]>(() => {
  const columns: ReRailColumn[] = [
    { key: 'rail', width: 320, min: 260, max: 460, label: '拖拽调整服务清单宽度' },
    { key: 'work', flex: true, min: 420 },
  ];
  if (auxOpen.value) {
    columns.push({ key: 'aux', width: 440, min: 320, max: 760, label: '拖拽调整辅助面板宽度' });
  }
  return columns;
});

/**
 * 右键菜单命令前缀，用 key 编码「目标 + 动作」：
 *   - 顶层动作：{@code act:<cmd>}
 *   - 配置子项：{@code cfg:<index>}
 * 动态生成函数拿到当次右键的行，所以「配置 ▸」里永远是<b>这台服务</b>挂的过滤器。
 */
const contextMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);
const contextNode = ref<ServerNodeView | null>(null);
const contextItems = computed(() => contextNode.value ? buildContextMenu(contextNode.value) : []);

function openServiceMenu(event: MouseEvent, node: ServerNodeView): void {
  contextNode.value = node;
  contextMenuRef.value?.open(event.clientX, event.clientY);
}

function openServiceMenuAtRow(event: KeyboardEvent, node: ServerNodeView): void {
  const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect();
  if (!rect) return;
  contextNode.value = node;
  contextMenuRef.value?.open(rect.left + Math.min(rect.width / 2, 180), rect.top + rect.height / 2);
}

function buildContextMenu(node: ServerNodeView): ReContextMenuItem[] {
  const items: ReContextMenuItem[] = [
    { command: 'act:primary', label: primaryLabelOf(node), icon: primaryActionOf(node) === 'stop' ? 'VideoPause' : 'VideoPlay' },
    { command: 'act:restart', label: '重启服务', icon: 'RefreshRight' },
    { command: 'act:edit', label: '编辑节点', icon: 'EditPen' },
    { command: 'act:orchestration', label: '请求编排', icon: 'Connection' },
    { command: 'act:plugins', label: '插件管理', icon: 'Grid' },
    { command: 'act:oper-log', label: '操作日志', icon: 'Document' },
    { command: 'act:clone', label: '克隆服务', icon: 'CopyDocument' },
  ];
  if (isRoomNode(node)) {
    items.push({ command: 'act:room', label: 'P2P 房间', icon: 'Share' });
  }
  if (isFrpNode(node)) {
    items.push({ command: 'act:frp', label: 'FRP 映射', icon: 'Share' });
  }
  items.push(
    { separator: true },
    { command: 'act:copy-info', label: '复制服务信息', icon: 'Document' },
    { command: 'act:copy-name', label: '复制名称', icon: 'DocumentCopy' },
    { command: 'act:copy-listen', label: '复制监听地址', icon: 'DocumentCopy' },
    { command: 'act:copy-url', label: '复制访问地址', icon: 'DocumentCopy', disabled: !node.serverUrl },
  );

  // 「配置 ▸」二级菜单：逐条列出该服务实际挂载的 ServerFilter
  const filters = node.filters ?? [];
  const configChildren: ReContextMenuItem[] = filters.length
    ? filters.map((f, i) => ({
        command: `cfg:${i}`,
        label: `${filterLabel(f, i)}  ·  ${filterHint(f)}`,
        icon: FILTER_META[normalizeFilterType(f.type || f.name)]?.icon || 'Setting',
      }))
    : [{ label: '该服务未挂载过滤器', disabled: true }];

  items.push({
    label: '配置',
    icon: 'Setting',
    children: configChildren,
  });
  items.push({ separator: true }, { command: 'act:delete', label: '删除服务', icon: 'Delete', danger: true });
  return items;
}

/** 右键命令分发 */
function onContextMenuSelect(key: string): void {
  const node = contextNode.value;
  if (!node) return;

  if (key.startsWith('cfg:')) {
    const index = Number(key.slice(4));
    const filter = node.filters?.[index];
    if (Number.isNaN(index) || !filter) return;
    openFilterTab(node, index, filter);
    return;
  }

  const cmd = key.startsWith('act:') ? key.slice(4) : key;
  switch (cmd) {
    case 'primary':
      runPrimary(node);
      break;
    case 'restart':
      void vm.restart(node);
      break;
    case 'edit':
      vm.openEdit(node);
      break;
    case 'oper-log':
      openOperLog(node);
      break;
    case 'plugins':
    case 'orchestration':
      openServiceTab(node, cmd);
      break;
    case 'clone':
      vm.openClone(node);
      break;
    case 'room':
      openRoom(node);
      break;
    case 'frp':
      openFrpRules(node);
      break;
    case 'copy-info':
      void copyCardText(serviceInfoText(node), '服务信息已复制');
      break;
    case 'copy-name':
      void copyCardText(node.name, '服务名称已复制');
      break;
    case 'copy-listen':
      void copyCardText(listenText(node), '监听地址已复制');
      break;
    case 'copy-url':
      if (node.serverUrl) void copyCardText(node.serverUrl, '访问地址已复制');
      else message.info('该服务没有访问地址');
      break;
    case 'delete': {
      // 只有真正删成功才摘页签：vm.remove 在取消、请求失败时返回 false。
      // 若像早年那样在点击处无条件 dropTabsOf，用户点「取消」也会丢掉正在调的配置页。
      void vm.remove(node).then(removed => {
        if (removed) {
          dropTabsOf(node.id);
          if (selectedId.value === node.id) {
            selectedId.value = null;
            refreshServiceList();
          }
        }
      });
      break;
    }
    default:
      break;
  }
}

/* ==================== 展示口径 ==================== */

const protocolKinds = computed(() => vm.protocolOptions.length);

/** 状态筛选（全量口径来自 /server/summary） */
const statusFilters = computed(() => [
  { value: '' as const, label: '全部', count: vm.statusCounts.all, tone: 'is-all' },
  { value: 'RUNNING' as const, label: '运行', count: vm.statusCounts.running, tone: 'is-run' },
  { value: 'ERROR' as const, label: '异常', count: vm.statusCounts.error, tone: 'is-err' },
  { value: 'STOPPED' as const, label: '停止', count: vm.statusCounts.stopped, tone: 'is-stop' },
  { value: 'UNKNOWN' as const, label: '未知', count: vm.statusCounts.unknown, tone: 'is-unknown' },
]);

/** ReTags 只渲页签条：状态项以标签形式展示，计数放 badge */
const statusTabs = computed<ReTagsItem[]>(() => statusFilters.value.map(item => ({
  name: item.value || 'ALL',
  label: item.label,
  badge: item.count,
})));

/** 页签名回写筛选值（'ALL' 对应空串） */
function onStatusTab(name: string): void {
  vm.status = (name === 'ALL' ? '' : name) as typeof vm.status;
}

/* ==================== P2P 深链 ==================== */

let deepLinkHandled = false;
async function openDeepLinkRoom(): Promise<void> {
  const id = String(route.query.roomId ?? '');
  if (!id || deepLinkHandled) return;
  deepLinkHandled = true;
  try {
    const nodes = await listServerNodes();
    const rooms = nodes.filter(isRoomNode);
    const running = rooms.find(node => node.status === 'RUNNING' && !!node.serverUrl);
    if (!running?.serverUrl) {
      message.warning(
        rooms.length
          ? '房间节点未运行：先启动 ROOM 节点'
          : '还没有 ROOM 房间节点：先新建一个协议为 room 的服务',
      );
      return;
    }
    roomId.value = id;
    roomServerUrl.value = running.serverUrl;
    roomVisible.value = true;
  } catch (e) {
    message.error(e instanceof Error ? e.message : '读取 ROOM 节点失败，无法直接进房间');
  }
}

/* ==================== 生命周期 ==================== */

/** 串口助手：独立全屏页（SerialBot UI 复刻），在新窗口打开。选中 com/com-proxy 节点时先签票再走真实 ComClient live。 */
async function openSerialConsole(): Promise<void> {
  const node = serviceRecords.value.find(n => n.id === selectedId.value);
  if (!node || !isComProxyNode(node)) {
    message.warning('请先选中一个串口服务（com / com-proxy）再打开串口助手');
    return;
  }
  try {
    const ticket = await issueComTicket(node.id);
    const qs = new URLSearchParams();
    qs.set('nodeId', String(node.id));
    const ws = buildComProxyWs(node, ticket.wsPath);
    if (ws) qs.set('ws', ws);
    const device = node.config?.device;
    if (typeof device === 'string' && device) qs.set('device', device);
    const query = qs.toString();
    const url = `${location.origin}${location.pathname}#/serial-console?${query}`;
    window.open(url, '_blank', 'width=1360,height=900,resizable=yes,scrollbars=yes');
  } catch (e) {
    message.error(e instanceof Error ? e.message : '签发串口票据失败，无法打开串口助手');
  }
}

/** 由 com/com-proxy 视图拼 Client WS 地址：host/port 取节点值，票据段取签发返回的 wsPath。 */
function buildComProxyWs(node: ServerNodeView, wsPath?: string): string {
  const fallbackHost = location.hostname || '127.0.0.1';
  const host = node.host && node.host !== '0.0.0.0' ? node.host : fallbackHost;
  const port = node.port ?? (String(node.protocol || '').trim().toLowerCase() === 'com' ? 19090 : 19091);
  const path = wsPath && wsPath.startsWith('/') ? wsPath : `/client?nodeId=${node.id}`;
  return `ws://${host}:${port}${path}`;
}

/**
 * 全局快捷键：Alt+N 新建、`/` 聚焦搜索、Esc 清空筛选。
 *
 * <p>输入类控件内不劫持（否则在文本框里按 `/` 会被吞）；Esc 只在确有筛选时
 * 才清空，避免误触清掉用户正在看的结果。</p>
 */
function onGlobalKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  const typing = !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
  if (event.altKey && (event.key === 'n' || event.key === 'N')) {
    event.preventDefault();
    vm.openCreate();
    return;
  }
  if (event.key === '/' && !typing) {
    const input = document.querySelector<HTMLInputElement>('.svm-rail__search input');
    if (input) {
      event.preventDefault();
      input.focus();
      input.select();
    }
    return;
  }
  if (event.key === 'Escape' && !typing && vm.filtered) {
    vm.resetFilters();
  }
}

onMounted(() => {
  vm.setRowRefresher(refreshServiceList);
  // 恢复上次打开的工作区页签（刷新不丢）；有恢复页签时不再自动选中首行，
  // 否则首行概览会覆盖恢复的活动页签。节点已删的页签由详情加载失败态呈现，
  // 不在此处预删（删节点时 dropTabsOf 已同步摘除）。
  const restored = readPersistedTabs();
  if (restored.tabs.length) {
    openTabs.value = restored.tabs;
    activeTab.value = restored.active;
    workspaceClosed.value = !restored.tabs.length;
  }
  void loadServicePage(true);
  void openDeepLinkRoom();
  window.addEventListener('keydown', onGlobalKeydown);
});

onUnmounted(() => {
  disposed = true;
  listRequest += 1;
  vm.setRowRefresher(null);
  if (keywordTimer) clearTimeout(keywordTimer);
  window.removeEventListener('keydown', onGlobalKeydown);
});

function reloadAll(): void {
  void vm.refresh();
}

/** 抽屉动作（启停 / 热更新 / 移除插件）后：刷新摘要 + 列表首批 */
function onChanged(): void {
  void vm.refresh();
}

/** 按页签名回查业务字段（ReTagsItem 回传对象不带 nodeId / filterIndex） */
function tabCtx(name: string): ServiceTab | undefined {
  return openTabs.value.find(t => t.name === name);
}

function openConfigTab(node: ServerNodeView, index: number): void {
  const filter = node.filters?.[index];
  if (filter) openFilterTab(node, index, filter);
}

function tabView(name: string): 'detail' | 'orchestration' | 'plugins' | 'filter' {
  const kind = tabCtx(name)?.kind;
  return kind === 'filter' || kind === 'plugins' || kind === 'orchestration' ? kind : 'detail';
}
</script>

<template>
  <div class="svm">
    <!-- 降级提示：协议或插件元数据失败时必须出声 -->
    <ReAlert
      v-if="vm.notice.show"
      :type="vm.notice.tone"
      :title="vm.notice.text"
      show-icon
      :closable="false"
      class="svm-notice"
    />

    <!-- 左侧服务清单 / 中间详情工作区 / 右侧辅助面板：三栏各自可拖拽，宽度独立记忆 -->
    <ReRailColumns
      class="svm-directory"
      :columns="serviceColumns"
      :width-keys="SERVICE_WIDTH_KEYS"
      stack-at="760"
      storage-key="service-manage.columns.v1"
    >
      <template #col-rail>
      <aside class="svm-rail" aria-label="服务清单">
        <header class="svm-rail__head">
          <div class="svm-rail__title">
            <div><h1>服务清单</h1><span>{{ protocolKinds }} 种协议 · {{ vm.summary.plugins }} 个过滤器</span></div>
            <div class="svm-rail__actions">
              <b>{{ vm.summary.total }}</b>
              <ReButton layout="square" icon="Connection" tip="串口助手（SerialBot UI 复刻）" aria-label="串口助手" @click="openSerialConsole" />
              <ReButton layout="square" icon="Files" tip="从模板新建（预设只回填表单）" aria-label="从模板新建" @click="openTemplates" />
              <ReButton layout="square" icon="Upload" tip="导入服务节点（建成停止态）" aria-label="导入服务节点" @click="pickImportFile" />
              <ReButton layout="square" icon="Download" tip="导出服务节点（敏感配置已掩码）" aria-label="导出服务节点" @click="onExportNodes" />
              <ReButton layout="square" type="primary" icon="Plus" tip="新增服务" aria-label="新增服务" @click="vm.openCreate()" />
            </div>
          </div>
          <div class="svm-rail__search">
            <ReInput v-model="vm.keyword" placeholder="搜索服务名称、端口或地址" clearable />
            <ReButton layout="square" icon="Refresh" tip="刷新服务" :loading="vm.loading" @click="reloadAll" />
          </div>
          <div v-if="templateNotice || vm.templates.length" class="svm-templates" aria-label="节点模板">
            <span v-if="templateNotice">{{ templateNotice }}</span>
            <button v-for="tpl in vm.templates" :key="tpl.id" type="button" class="svm-template-chip" :title="tpl.description" @click="vm.openTemplate(tpl)">{{ tpl.name }}</button>
          </div>
          <div v-if="checkedCount" class="svm-batch-bar" role="toolbar" aria-label="批量操作">
            <span>已选 {{ checkedCount }}</span>
            <ReButton layout="square" icon="VideoPlay" type="success" tip="批量启动已选服务" aria-label="批量启动" :disabled="batchBusy" :loading="batchBusy" @click="runBatch('start', '启动')" />
            <ReButton layout="square" icon="VideoPause" tip="批量停止已选服务" aria-label="批量停止" :disabled="batchBusy" @click="runBatch('stop', '停止')" />
            <ReButton layout="square" icon="Delete" type="danger" tip="批量删除已选服务（先确认）" aria-label="批量删除" :disabled="batchBusy" @click="runBatchDelete" />
            <ReButton layout="square" icon="Close" tip="取消勾选" aria-label="取消勾选" :disabled="batchBusy" @click="clearChecked" />
          </div>
          <div class="svm-import-bar">
            <span>导入同名策略</span>
            <ReSelect v-model="importConflict" :data="[{ label: '跳过同名', value: 'skip' }, { label: '自动改名导入', value: 'rename' }]" aria-label="导入同名策略" />
          </div>
          <div v-if="importResult" class="svm-import-result" role="status">
            <span>导入：建成 {{ importResult.created }} · 跳过 {{ importResult.skipped }} · 失败 {{ importResult.failed }}</span>
            <span v-for="(item, idx) in importResult.items.filter(i => i.outcome !== 'created')" :key="idx" :title="item.message">{{ item.name || '（未命名）' }}：{{ item.message }}</span>
          </div>
          <input ref="importInputRef" type="file" accept=".json,application/json" hidden aria-label="导入文件" @change="onImportFile" />
          <ReTags
            class="svm-status-filters"
            header-only
            :tabs="statusTabs"
            :model-value="vm.status || 'ALL'"
            :closable="false"
            size="small"
            layout="idea"
            aria-label="按运行状态筛选"
            @update:model-value="onStatusTab"
          />
          <div class="svm-rail__filters">
            <ReSelect v-model="vm.protocol" :data="[{ label: '全部协议', value: '' }, ...vm.protocolOptions]" aria-label="协议筛选" placeholder="全部协议" />
            <ReSelect v-model="vm.sort" :data="sortOptions" aria-label="服务排序" />
          </div>
        </header>

        <div ref="listViewport" class="svm-service-list" :aria-busy="listLoading" @scroll.passive="onListScroll">
          <ul aria-label="服务节点">
            <li v-for="node in serviceRecords" :key="node.id">
              <button
                type="button"
                class="directory-service"
                :class="{ 'is-selected': selectedId === node.id, 'is-busy': isRowBusy(node) }"
                :aria-current="selectedId === node.id ? 'true' : undefined"
                :aria-busy="isRowBusy(node) ? 'true' : undefined"
                :disabled="isRowBusy(node)"
                @click="onRowClick(node)"
                @contextmenu.prevent="openServiceMenu($event, node)"
                @keydown.shift.f10.prevent="openServiceMenuAtRow($event, node)"
              >
                <span class="directory-service__check" @click.stop @contextmenu.stop>
                  <input type="checkbox" :checked="checkedIds.has(node.id)" :aria-label="`勾选 ${node.name} 批量操作`" @change="toggleChecked(node, ($event.target as HTMLInputElement).checked)" />
                </span>
                <i class="svm-kpi__dot" :class="statusDotClass(node)" aria-hidden="true" />
                <span class="directory-service__text">
                  <b :title="node.name">{{ node.name }}</b>
                  <span class="directory-service__meta"><span>{{ node.protocolDesc || node.protocol || '—' }}</span><span class="svm-mono">{{ listenText(node) }}</span><span v-if="filterBrief(node)">{{ filterBrief(node) }}</span></span>
                  <span v-if="isRowBusy(node)" class="directory-service__busy">操作中…</span>
                  <span v-if="metricsBrief(node)" class="directory-service__metrics" :class="metricsTone(node)" :title="metricsBrief(node)" :aria-label="`运行指标：${metricsBrief(node)}`">{{ metricsBrief(node) }}</span>
                  <span v-if="errorBrief(node)" class="directory-service__error" :title="node.error">{{ errorBrief(node) }}</span>
                </span>
                <ReTag :type="deriveStatusMeta(node).tone === 'success' ? 'success' : deriveStatusMeta(node).tone === 'danger' ? 'danger' : 'info'">{{ deriveStatusMeta(node).text }}</ReTag>
              </button>
              <!-- hover 快捷主操作：只做「启停/重启」这一件事，详情与插件仍走进右侧工作区。
                   外面套一层普通 span：ReButton 是多根组件，scoped 的 .svm-row-quick
                   规则挂不到它的根节点上，透明/显形需要这层容器承载。 -->
              <span v-if="!isRowBusy(node)" class="svm-row-quick">
                <ReButton
                  layout="square"
                  :icon="primaryActionOf(node) === 'stop' ? 'VideoPause' : primaryActionOf(node) === 'restart' ? 'RefreshRight' : 'VideoPlay'"
                  :type="primaryActionOf(node) === 'start' ? 'success' : 'warning'"
                  :tip="primaryLabelOf(node)"
                  :aria-label="`${primaryLabelOf(node)}：${node.name}`"
                  @click.stop="runPrimary(node)"
                />
              </span>
            </li>
          </ul>
          <div v-if="listError" class="svm-list-feedback" role="alert">
            <span>{{ listError }}</span>
            <ReButton layout="square" icon="Refresh" tip="重试加载服务" aria-label="重试加载服务" @click="loadServicePage(failedReset)" />
          </div>
          <div v-else-if="listLoading" class="svm-list-feedback" role="status">正在加载服务…</div>
          <ReEmpty v-else-if="!serviceRecords.length" :description="vm.summary.total === 0 ? '还没有服务，先新建一个' : '没有符合条件的服务'">
            <ReButton v-if="vm.summary.total === 0" layout="square" type="primary" icon="Plus" tip="新增服务" aria-label="新增服务" @click="vm.openCreate()" />
            <ReButton v-else layout="square" icon="RefreshLeft" tip="清空筛选" aria-label="清空筛选" @click="vm.resetFilters()" />
          </ReEmpty>
          <div v-else-if="listHasMore" class="svm-list-feedback">
            <span>已加载 {{ serviceRecords.length }} / {{ listTotal }}</span>
            <ReButton layout="square" icon="ArrowDown" tip="加载更多服务" aria-label="加载更多服务" @click="loadServicePage()" />
          </div>
          <div v-else class="svm-list-feedback">共 {{ listTotal }} 个服务</div>
        </div>
      </aside>
      </template>

      <template #col-work>
      <section class="svm-work" aria-label="服务详情工作区">
        <ReTags
          v-model="activeTab"
          :tabs="openTabs"
          closable
          show-close-all
          size="small"
          layout="idea"
          :context-menu="tabContextMenu"
          empty-text="点击左侧服务，在此查看详情；也可右键服务打开过滤器配置"
          @close="closeTab"
          @close-all="closeAllTabs"
          @context-command="onTabCommand"
        >
          <template #default="{ tab }">
            <div class="svm-panel">
              <ScServerDetailDrawer
                v-if="!['log', 'live-log'].includes(String(tabCtx(tab.name)?.kind))"
                :key="tab.name"
                embedded
                :node-id="tabCtx(tab.name)?.nodeId ?? null"
                :filter-types="vm.filterTypes"
                :initial-view="tabView(tab.name)"
                :initial-index="tabCtx(tab.name)?.filterIndex ?? 0"
                :filter-name="tabCtx(tab.name)?.filterIdentityName"
                :filter-type="tabCtx(tab.name)?.filterType"
                :revision="vm.revision"
                @changed="onChanged"
                @dirty-change="(dirty: boolean) => onTabDirty(tab.name, dirty)"
                @open-detail-page="vm.openDetailPage"
                @open-config="openConfigTab"
                @open-overview="openOverview"
                @open-workspace="openServiceTab"
              />
              <ScServerLiveLogPanel
                v-else-if="tabCtx(tab.name)?.kind === 'live-log'"
                :node-id="tabCtx(tab.name)?.nodeId ?? null"
                :node-name="tabCtx(tab.name)?.nodeName"
              />
              <ScServerOperLogPanel v-else :node-id="tabCtx(tab.name)?.nodeId ?? null" :node-name="tabCtx(tab.name)?.nodeName" />
            </div>
          </template>
          <template #empty>
            <ReEmpty description="点左侧服务查看详情，右键可打开过滤器配置；没有服务时可直接新建">
              <ReButton v-if="vm.summary.total === 0" layout="square" type="primary" icon="Plus" tip="新增服务" aria-label="新增服务" @click="vm.openCreate()" />
            </ReEmpty>
          </template>
        </ReTags>
      </section>
      </template>

      <!-- 第三栏：辅助面板（P2P 房间 / FRP 映射）——原 ReDrawer 内容内联，面板可切页签 -->
      <template #col-aux>
        <section class="svm-aux" aria-label="辅助面板">
          <ReTags
            v-model="auxActive"
            class="svm-aux__tabs"
            :tabs="auxTabs"
            closable
            show-close-all
            size="small"
            layout="idea"
            empty-text=""
            aria-label="辅助面板页签"
            @close="closeAuxTab"
            @close-all="closeAuxPanels"
          />
          <div class="svm-aux__body">
            <RoomView
              v-if="roomVisible"
              v-show="auxActive === 'room'"
              :room-id="roomId"
              :server-url="roomServerUrl"
              @leave="roomVisible = false"
            />
            <ScFrpPanel
              v-if="frpVisible"
              v-show="auxActive === 'frp'"
              :node-id="frpNode?.id ?? null"
              :node-name="frpNode?.name"
            />
          </div>
        </section>
      </template>
    </ReRailColumns>

    <!-- 新增 / 编辑 / 克隆：表单抽屉 -->
    <ScServerFormDrawer
      v-model="vm.formVisible"
      :node="vm.editingNode?.id === 0 ? null : vm.editingNode"
      :protocols="vm.protocols"
      :existing-names="vm.existingNames"
      :clone-source="vm.editingNode?.id === 0 ? vm.editingNode : null"
      :template-source="vm.templateSource"
      @saved="vm.refresh()"
    />

    <ReContextMenu ref="contextMenuRef" :items="contextItems" :title="contextNode?.name" @select="onContextMenuSelect" />
  </div>
</template>

<style scoped lang="scss">
/* 目录工作台：左侧筛选、主区清单；页边距交给宿主，不额外叠加组件内边距。 */
.svm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 0;
  overflow: hidden;
  background: var(--bg-page);
}

.svm-notice {
  margin: 0;
}

.svm-directory {
  flex: 1;
  min-height: 0;
  min-width: 0;
  gap: 0;
}

/* ===== 服务清单 ===== */

.directory-service__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;

  b {
    overflow: hidden;
    color: var(--text-primary);
    font-size: 12px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.directory-service__error {
  overflow: hidden;
  color: var(--el-color-danger);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.directory-service__metrics {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 10px;
  font-family: ui-monospace, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 错误率 / 拒绝率越线才染告警色；普通样本保持弱化色 */
.directory-service__metrics.is-warn {
  color: var(--el-color-danger);
  font-weight: 600;
}

.svm-mono {
  font-family: ui-monospace, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

/* 状态点使用 Koi 状态令牌。 */
.svm-kpi__dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--pulse-offline);
  &.is-run { background: var(--pulse-online); animation: svm-breathe 1.6s ease-in-out infinite; }
  &.is-err { background: var(--pulse-alarm); animation: svm-blink 0.8s step-start infinite; }
}

@keyframes svm-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.58; }
}
@keyframes svm-blink { 50% { opacity: 0.35; } }

/* 每个 Tab 的面板沿用详情组件自身的留白与滚动。 */
.svm-panel {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.svm-rail,
.svm-work,
.svm-aux {
  display: flex;
  flex-direction: column;
  /* 列容器是 flex 列且高度已确定：卡片必须 flex:1 才能吃满列高，
     否则按内容高度排，页面下半截留空（2026-12-17 实证：列 785px、卡片仅 ~400px）。 */
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

/* 第三栏：辅助面板（P2P 房间 / FRP 映射），页签在顶部、内容吃满剩余高度 */
.svm-aux__tabs {
  flex: none;
}

.svm-aux__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.svm-aux__body > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.svm-rail__head {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-bottom: 1px solid var(--border-subtle);
}

.svm-rail__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  h1 { margin: 0; color: var(--text-primary); font-size: 14px; font-weight: 650; }
  > div > span { display: block; margin-top: 3px; color: var(--text-tertiary); font-size: 10px; }
  b {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    height: 24px;
    padding: 0 7px;
    border-radius: var(--radius-sm);
    background: var(--bg-fill);
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
}

.svm-rail__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.svm-rail__search {
  display: flex;
  align-items: center;
  gap: 6px;
  > :first-child { flex: 1; min-width: 0; }
}

.svm-templates {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 11px;
}
.svm-template-chip {
  padding: 2px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-hover);
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}
.svm-template-chip:hover { background: var(--brand-50); color: var(--brand-600); }

.svm-batch-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-hover);
  color: var(--text-secondary);
  font-size: 12px;
}
.svm-batch-bar > span { margin-right: auto; }
.svm-import-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 11px;
}
.svm-import-bar > :deep(*) { flex: 1; min-width: 0; }
.svm-import-result {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-md);
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.directory-service__check { display: inline-flex; align-items: center; flex: none; }

/* 状态筛选改用 ReTags（headerOnly）：透明标签条，铺满侧栏宽度 */
.svm-status-filters {
  min-width: 0;

  :deep(.re-tabs__bar) {
    background: transparent;
    border-bottom: 0;
  }

  :deep(.re-tabs__list) {
    width: 100%;
    min-width: 0;
    gap: 4px;
  }

  :deep(.re-tabs__tab) {
    flex: 1 1 auto;
    justify-content: center;
    min-width: 0;
  }

  :deep(.re-tabs__hint) {
    display: none;
  }

  /* 未知态分桶用告警弱色，与运行/异常/停止区分；计数为 0 时仍渲染，页签不消失 */
  :deep(.re-tabs__tab[data-tab="UNKNOWN"] .re-tabs__badge) {
    color: var(--el-color-warning-dark-2, var(--text-secondary));
    background: var(--el-color-warning-light-9, var(--bg-fill));
  }
}

.svm-rail__filters {
  display: flex;
  gap: 6px;
  > :deep(*) { flex: 1; min-width: 0; }
}

.svm-work > :deep(.re-tabs) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.svm-work :deep(.re-tabs__panels),
.svm-work :deep(.re-tabs__panel) {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.directory-service {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  min-height: 58px;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  transition: background-color 0.15s var(--ease-out);
  > .directory-service__text { flex: 1; }
  &.is-selected { background: var(--brand-50); }
  &.is-selected b { color: var(--brand-600); }
  &.is-busy { cursor: progress; opacity: 0.72; }
  &:hover { background: var(--bg-fill); }
  &:focus-visible { outline: none; box-shadow: var(--focus-ring); }
}

.svm-service-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  ul { margin: 0; padding: 0; list-style: none; }
  li { position: relative; }
  li + li { border-top: 1px solid var(--border-subtle); }
}

/*
 * hover 快捷主操作：叠在原状态标签位置，悬停/聚焦时显形，标签淡出。
 * 用 absolute 而不是新增栅格列，避免常态挤占行宽导致文字截断。
 */
.svm-row-quick {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s var(--ease-out);
}

.svm-service-list li:hover .svm-row-quick,
.svm-service-list li:focus-within .svm-row-quick {
  opacity: 1;
  pointer-events: auto;
}

.svm-service-list li:hover .directory-service .el-tag,
.svm-service-list li:focus-within .directory-service .el-tag {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .svm-row-quick { transition: none; }
}
.svm-list-feedback {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  color: var(--text-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.directory-service__meta {
  display: flex;
  gap: 8px;
  min-width: 0;
  color: var(--text-tertiary);
  font-size: 10px;
  > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.directory-service__busy {
  color: var(--el-color-warning-dark-2, var(--text-secondary));
  font-size: 10px;
}

@media (max-width: 760px) {
  /* 上下堆叠由 ReRailColumns 的 stack-at 处理，这里只收敛密度 */
  .svm-rail__head { gap: 7px; padding: 9px; }
  .svm-rail,
  .svm-work,
  .svm-aux { border-radius: var(--radius-md); }
  .directory-service { min-height: 52px; padding: 7px 8px; }
}

@media (max-width: 720px) {
  .svm-rail__search { flex-wrap: nowrap; }
  .svm-status-filters :deep(.re-tabs__tab) { flex: 1 1 0; min-width: 0; }
  .directory-service__metrics { font-size: 10px; }
}

@media (prefers-reduced-motion: reduce) {
  .svm-kpi__dot.is-run,
  .svm-kpi__dot.is-err { animation: none; }
}
</style>
