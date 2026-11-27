<script setup lang="ts">
/**
 * 服务管理 —— 协议服务器节点（Server 接口 + ServerFilter 插件）
 *
 * <p>版式：<b>服务工作台</b>。左侧服务清单与新增入口，右侧常驻显示所选服务详情或过滤器配置。</p>
 * <ul>
 *   <li><b>左栏</b>：新增入口、搜索、状态/协议筛选和独立滚动分页服务清单。</li>
 *   <li><b>右侧</b>：点击服务后默认显示详情；右键仍弹出原动作菜单。</li>
 *   <li><b>右键「配置 ▸」二级菜单</b>：列出<b>该服务实际挂载</b>的 ServerFilter
 *       （来自行数据 {@code filters[]}），点一个就在右侧开一个该过滤器的配置 Tab。</li>
 *   <li><b>工作区</b>：ReTabs 多标签工作区，复用详情与过滤器配置视图。</li>
 * </ul>
 *
 * <p><b>每个 ServerFilter 的 UI 不是换色</b>：{@link ScFilterConfigPanel} 按
 * {@code components/filters} 注册表分派 —— file-storage 分区开关墙 / service-discovery
 * 路由表 / firewall·ip 名单与限流 / 映射表 / 通用 schema 表单，字段全部来自
 * {@code /server/filters} 下发的 params schema。参数热更新走
 * {@code POST /filters/{i}/params}，由抽屉动作层统一发起，服务不中断。</p>
 *
 * <p><b>真实链路保持不变</b>：取数与启停删改仍只走 {@link useServiceNodes} 门面；
 * 详情 / 配置的所有动作（启停重启、插件热启停、参数热更新、移除插件、复制地址、
 * 深度查看）仍由 {@link ScServerDetailDrawer} 的 embedded 模式承担，本页面只做
 * 「目录 → 详情」的编排，不重造动作层。保留 `/server/page`、`/server/summary`、
 * 全局 POST SSE 状态推送与降级提示、P2P 房间深链、操作日志。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import { useRoute } from 'vue-router';
import ReButton from '@repo/ui/re-button';
import ReInput from '@repo/ui/re-input';
import ReSelect from '@repo/ui/re-select';
import ReDrawer from '@repo/ui/re-drawer';
import ReRailSplit, { readRailWidth } from '@repo/ui/re-rail-split';
import ReContextMenu from '@repo/ui/re-context-menu';
import type { ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReTags from '@repo/ui/re-tags';
import type { ReTagsContextItem, ReTagsItem } from '@repo/ui/re-tags';
import ReEmpty from '@repo/ui/re-empty';
import { RoomView } from '@pages/room';
import ScServerFormDrawer from '../components/ScServerFormDrawer.vue';
import ScServerDetailDrawer from '../components/ScServerDetailDrawer.vue';
import ScServerOperLogPanel from '../components/ScServerOperLogPanel.vue';
import ScFrpPanel from '../components/ScFrpPanel.vue';
import { normalizeFilterType, hasDedicatedFilterPanel } from '../components/filters';
import { copyText } from '../utils/clipboard';
import { deriveStatusMeta } from '../utils/nodeList';
import { listServerNodes, type ServerNodeView, type ServerFilterDescriptor } from '../api';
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
 * 异常节点的错误首行：直接挂在服务卡上，排障不必先开详情再翻。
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

function isRoomNode(node: ServerNodeView): boolean {
  return String(node.protocol || '').trim().toLowerCase() === 'room';
}

function isFrpNode(node: ServerNodeView): boolean {
  return String(node.protocol || '').trim().toLowerCase() === 'frp';
}

let listRequest = 0;
let refreshPending = false;
let disposed = false;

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
    if (selectedId.value == null && result.records.length) {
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

/** 左侧服务栏宽度，沿用主机工作台的可拖拽分栏交互。 */
const SERVICE_RAIL_WIDTH_KEY = 'service-manage.rail.width.v1';
const serviceRailWidth = ref(readRailWidth(SERVICE_RAIL_WIDTH_KEY, 320));

/** 点服务行：切到 / 打开该服务的详情 Tab */
function onRowClick(node: ServerNodeView): void {
  selectedId.value = node.id;
  openOverview(node);
}

/* ==================== 右侧 ReTabs 工作区 ==================== */

/** 页签业务类型（比 ReTabsItem 多带服务 / 过滤器上下文） */
type TabKind = 'overview' | 'orchestration' | 'plugins' | 'log' | 'filter';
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

/** 页签名：概览按服务、配置按「服务 + 过滤器下标」去重 */
function overviewTabName(nodeId: number): string {
  return `svc:${nodeId}:overview`;
}
function filterTabName(nodeId: number, filter: ServerFilterDescriptor): string {
  return `svc:${nodeId}:filter:${encodeURIComponent(JSON.stringify([filter.name, filter.type || filter.name]))}`;
}

const openTabs = ref<ServiceTab[]>([]);
const activeTab = ref('');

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

function openServiceTab(node: ServerNodeView, kind: 'orchestration' | 'plugins' | 'log'): void {
  const meta = {
    orchestration: { label: '请求编排', icon: 'Connection' },
    plugins: { label: '插件管理', icon: 'Grid' },
    log: { label: '操作日志', icon: 'Document' },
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
 * <p>右键「配置 ▸」的子项都落到这里；同名（同服务 + 同过滤器下标）只开一次，
 * 重复点是切过去而不是开副本。</p>
 *
 * @param node   目标服务
 * @param index  过滤器下标
 * @param filter 过滤器描述（来自 /server/page 行数据）
 */
function openFilterTab(node: ServerNodeView, index: number, filter: ServerFilterDescriptor): void {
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

/** 关闭单个页签（概览不可关） */
function closeTab(name: string): void {
  const idx = openTabs.value.findIndex(t => t.name === name);
  if (idx < 0 || !openTabs.value[idx].closable) return;
  const rest = openTabs.value.filter(t => t.name !== name);
  openTabs.value = rest;
  if (activeTab.value === name) {
    activeTab.value = rest[Math.max(0, idx - 1)]?.name ?? '';
  }
}

/** 清单高亮始终跟随当前工作区页签，而非最近一次右键目标。 */
watch(activeTab, name => {
  const tab = openTabs.value.find(item => item.name === name);
  selectedId.value = tab?.nodeId ?? null;
});

/** 关闭全部：保留每个服务的概览底页？——按「清空」处理，回到空态引导 */
function closeAllTabs(): void {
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
  if (payload.key === 'close') closeTab(name);
  else if (payload.key === 'close-others') {
    openTabs.value = openTabs.value.filter(t => t.name === name);
    activeTab.value = name;
  } else if (payload.key === 'close-all') closeAllTabs();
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
}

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
]);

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

onMounted(() => {
  vm.setRowRefresher(refreshServiceList);
  void loadServicePage(true);
  void openDeepLinkRoom();
});

onUnmounted(() => {
  disposed = true;
  listRequest += 1;
  vm.setRowRefresher(null);
  if (keywordTimer) clearTimeout(keywordTimer);
});

function reloadAll(): void {
  void vm.refresh();
}

/** 抽屉动作（启停 / 热更新 / 移除插件）后：刷新摘要 + 列表首批 */
function onChanged(): void {
  void vm.refresh();
}

/** 按页签名回查业务字段（ReTabsItem 回传的对象不带 nodeId / filterIndex） */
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

    <!-- 左侧服务清单 / 右侧详情工作区：点击默认进入详情，行右键保留全部服务操作。 -->
    <div class="svm-directory" :style="{ '--svm-rail-width': `${serviceRailWidth}px` }">
      <aside class="svm-rail" aria-label="服务清单">
        <header class="svm-rail__head">
          <div class="svm-rail__title">
            <div><h1>服务清单</h1><span>{{ protocolKinds }} 种协议 · {{ vm.summary.plugins }} 个过滤器</span></div>
            <b>{{ vm.summary.total }}</b>
            <ReButton layout="square" type="primary" icon="Plus" tip="新增服务" aria-label="新增服务" @click="vm.openCreate()" />
          </div>
          <div class="svm-rail__search">
            <ReInput v-model="vm.keyword" placeholder="搜索服务名称、端口或地址" clearable />
            <ReButton layout="square" icon="Refresh" tip="刷新服务" :loading="vm.loading" @click="reloadAll" />
          </div>
          <div class="svm-status-filters" aria-label="按运行状态筛选">
            <ReButton
              v-for="item in statusFilters"
              :key="item.value || 'all'"
              layout="square"
              :icon="item.value === 'RUNNING' ? 'VideoPlay' : item.value === 'ERROR' ? 'Warning' : item.value === 'STOPPED' ? 'VideoPause' : 'Grid'"
              :tip="`${item.label}服务：${item.count}`"
              :aria-label="`${item.label}服务 ${item.count} 个`"
              text
              :type="vm.status === item.value ? 'primary' : 'default'"
              :bg="vm.status === item.value"
              native-type="button"
              :class="{ on: vm.status === item.value }"
              :aria-pressed="vm.status === item.value"
              @click="vm.status = item.value"
            />
          </div>
          <div class="svm-rail__filters">
            <ReSelect v-model="vm.protocol" :data="[{ label: '全部协议', value: '' }, ...vm.protocolOptions]" aria-label="协议筛选" />
            <ReSelect v-model="vm.sort" :data="sortOptions" aria-label="服务排序" />
          </div>
        </header>

        <div ref="listViewport" class="svm-service-list" :aria-busy="listLoading" @scroll.passive="onListScroll">
          <ul aria-label="服务节点">
            <li v-for="node in serviceRecords" :key="node.id">
              <button
                type="button"
                class="directory-service"
                :class="{ 'is-selected': selectedId === node.id }"
                :aria-current="selectedId === node.id ? 'true' : undefined"
                @click="onRowClick(node)"
                @contextmenu.prevent="openServiceMenu($event, node)"
                @keydown.shift.f10.prevent="openServiceMenuAtRow($event, node)"
              >
                <i class="svm-kpi__dot" :class="statusDotClass(node)" aria-hidden="true" />
                <span class="directory-service__text">
                  <b :title="node.name">{{ node.name }}</b>
                  <span class="directory-service__meta"><span>{{ node.protocolDesc || node.protocol || '—' }}</span><span class="svm-mono">{{ listenText(node) }}</span></span>
                  <span v-if="errorBrief(node)" class="directory-service__error" :title="node.error">{{ errorBrief(node) }}</span>
                </span>
                <ReTag :type="deriveStatusMeta(node).tone === 'success' ? 'success' : deriveStatusMeta(node).tone === 'danger' ? 'danger' : 'info'">{{ deriveStatusMeta(node).text }}</ReTag>
              </button>
            </li>
          </ul>
          <div v-if="listError" class="svm-list-feedback" role="alert">
            <span>{{ listError }}</span>
            <ReButton layout="square" icon="Refresh" tip="重试加载服务" aria-label="重试加载服务" @click="loadServicePage(failedReset)" />
          </div>
          <div v-else-if="listLoading" class="svm-list-feedback" role="status">正在加载服务…</div>
          <ReEmpty v-else-if="!serviceRecords.length" layout="modern" :description="vm.summary.total === 0 ? '还没有服务，先新建一个' : '没有符合条件的服务'">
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

      <ReRailSplit v-model:width="serviceRailWidth" class="svm-split" :min="260" :max="460" :default-width="320" :right-min="420" :storage-key="SERVICE_RAIL_WIDTH_KEY" label="拖拽调整服务清单宽度" />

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
                v-if="tabCtx(tab.name)?.kind !== 'log'"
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
                @open-detail-page="vm.openDetailPage"
                @open-config="openConfigTab"
                @open-overview="openOverview"
                @open-workspace="openServiceTab"
              />
              <ScServerOperLogPanel v-else :node-id="tabCtx(tab.name)?.nodeId ?? null" :node-name="tabCtx(tab.name)?.nodeName" />
            </div>
          </template>
          <template #empty>
            <ReEmpty layout="modern" description="选择服务后，详情和过滤器配置会显示在这里">
              <ReButton v-if="vm.summary.total === 0" layout="square" type="primary" icon="Plus" tip="新增服务" aria-label="新增服务" @click="vm.openCreate()" />
            </ReEmpty>
          </template>
        </ReTags>
      </section>
    </div>

    <!-- 新增 / 编辑 / 克隆：表单抽屉 -->
    <ScServerFormDrawer
      v-model="vm.formVisible"
      :node="vm.editingNode?.id === 0 ? null : vm.editingNode"
      :protocols="vm.protocols"
      :filter-types="vm.filterTypes"
      :existing-names="vm.existingNames"
      :clone-source="vm.editingNode?.id === 0 ? vm.editingNode : null"
      @saved="vm.refresh()"
    />

    <!-- P2P 房间：关闭抽屉即卸载，RoomView 自己 leave 并断开 WebSocket -->
    <ReDrawer v-model="roomVisible" title="P2P 房间" :size="'88%'" :footer-hidden="true" close-only>
      <RoomView :room-id="roomId" :server-url="roomServerUrl" @leave="roomVisible = false" />
    </ReDrawer>

    <!-- FRP 内网穿透：规则管理（服务端统管，下推 / 撤销全走 monitor API） -->
    <ReDrawer v-model="frpVisible" title="FRP 映射" :size="'76%'" :footer-hidden="true" close-only>
      <ScFrpPanel :node-id="frpNode?.id ?? null" :node-name="frpNode?.name" />
    </ReDrawer>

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
  display: grid;
  grid-template-columns: minmax(208px, 232px) minmax(0, 1fr);
  gap: 12px;
}

/* ===== 左侧筛选导航 ===== */
.svm-facets {
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.svm-facets__head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 48px;
  padding: 0 14px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 650;
  color: var(--text-primary);
}

.svm-facet-group {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 10px 10px;
}

.svm-facet-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 4px 5px;
  font-size: 11px;
  line-height: 1.4;
  font-weight: 650;
  letter-spacing: 0.02em;
  color: var(--text-tertiary);
  text-transform: uppercase;

  span {
    min-width: 18px;
    text-align: center;
    font-size: 10px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
  }
}

.svm-facet-option {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 36px;
  justify-content: flex-start;
  padding: 0 9px;
  border-radius: var(--radius-md);
  font: inherit;
  font-size: 12px;
  text-align: left;

  .svm-facet-option__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  b {
    flex: none;
    min-width: 22px;
    text-align: right;
    font-size: 11px;
    font-weight: 550;
    font-variant-numeric: tabular-nums;
  }
}

.svm-facet-option .svm-kpi__dot {
  margin-top: 0;
}

.svm-protocol-group {
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--border-subtle);
}

.svm-protocol-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
  overflow-y: auto;
}

.svm-protocol-mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 23px;
  height: 23px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 10px;
  font-weight: 650;
  line-height: 1;
  text-transform: uppercase;
}

.svm-facet-option.on .svm-protocol-mark {
  border-color: var(--brand-100);
  background: var(--bg-container);
  color: var(--el-color-primary);
}

.svm-protocol-empty {
  margin: 8px 4px;
  color: var(--text-tertiary);
  font-size: 11px;
}

.svm-facets__foot {
  flex: none;
  padding: 10px 14px;
  border-top: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--text-tertiary);
}

/* ===== 主区清单 ===== */
.svm-listing {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.svm-listing__head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 66px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border-subtle);
}

.svm-listing__title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;

  h1 {
    margin: 0;
    color: var(--text-primary);
    font-size: 15px;
    font-weight: 650;
    line-height: 1.3;
    white-space: nowrap;
  }
}

.svm-total {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 23px;
  height: 22px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.svm-listing__meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-tertiary);
  font-size: 11px;
}

.svm-listing__tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}

.svm-listing__search {
  width: clamp(180px, 24vw, 290px);
  min-width: 0;
}

.svm-sort {
  width: 130px;
  flex: none;
}

.svm-table-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.directory-service {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  min-height: 42px;

  > .svm-kpi__dot { margin-top: 0; }

  &.is-selected b { color: var(--brand-600); }
}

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

.directory-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-secondary);
  .svm-kpi__dot { margin-top: 0; }

  &.is-success { color: var(--status-success); }
  &.is-danger { color: var(--status-error-text); }
  &.is-info { color: var(--text-secondary); }
}

.directory-protocol {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.directory-address {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.directory-filter-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.directory-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
}

/* 空态：图形 + 一颗行动按钮（无服务 → 新建；有条件没命中 → 清空筛选） */
.svm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px 10px;
}

.svm :deep(.el-button--primary:not(.is-text):not(.is-plain):not(.is-link)) {
  background: var(--brand-600);
  color: var(--text-inverse);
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
  &.is-all { background: var(--brand-500); }
  &.is-run { background: var(--pulse-online); animation: svm-breathe 1.6s ease-in-out infinite; }
  &.is-err { background: var(--pulse-alarm); animation: svm-blink 0.8s step-start infinite; }
}

@keyframes svm-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.58; }
}
@keyframes svm-blink { 50% { opacity: 0.35; } }

.svm-drawer-work {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

/* ReDrawer 自带内容区留白；工作区本身只占满空间，不再增加第二层 padding。 */
.svm-drawer-work :deep(.re-tabs),
.svm-drawer-work :deep(.re-tabs__panels),
.svm-drawer-work :deep(.re-tabs__panel) {
  min-width: 0;
  min-height: 0;
}

.svm-drawer-work :deep(.re-tabs) {
  display: flex;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
}

.svm-drawer-work :deep(.re-tabs__panels),
.svm-drawer-work :deep(.re-tabs__panel) {
  flex: 1;
  overflow: hidden;
}

/* 每个 Tab 的面板沿用详情组件自身的留白与滚动。 */
.svm-panel {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.svm-operlog {
  display: flex;
  flex-direction: column;
  height: 520px;
  min-height: 0;
}

/* ===== 窄屏 ===== */
@media (max-width: 1100px) {
  .svm-directory { grid-template-columns: minmax(184px, 210px) minmax(0, 1fr); gap: 8px; }
  .svm-listing__head { align-items: flex-start; flex-direction: column; }
  .svm-listing__tools { width: 100%; }
  .svm-listing__search { flex: 1; width: auto; }
}

@media (max-width: 760px) {
  .svm-directory { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .svm-facets { max-height: 220px; }
  .svm-facet-group { padding: 8px 10px; }
  .svm-protocol-group { flex: 1; }
  .svm-protocol-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); }
  .svm-facets__foot { display: none; }
  .svm-listing__head { padding: 10px 12px; }
  .svm-listing__tools { flex-wrap: wrap; gap: 6px; }
  .svm-sort { width: 118px; }
  .svm-listing__meta { display: none; }
  .svm-table-wrap { overflow: auto; }
  .svm-table-wrap :deep(.vxe-table) { min-width: 820px; }
}

/* 左侧服务清单 + 右侧常驻详情工作区。 */
.svm-directory {
  grid-template-columns: minmax(260px, var(--svm-rail-width, 320px)) 11px minmax(0, 1fr);
  gap: 0;
}

.svm-rail,
.svm-work {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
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

.svm-rail__create { width: 100%; }

.svm-rail__search {
  display: flex;
  align-items: center;
  gap: 6px;
  > :first-child { flex: 1; min-width: 0; }
}

.svm-status-filters {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  justify-items: center;
  gap: 6px;
}

.svm-rail__filters {
  display: flex;
  gap: 6px;
  > :deep(*) { flex: 1; min-width: 0; }
}

.svm-work__head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 58px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  span { color: var(--text-tertiary); font-size: 10px; }
  strong { overflow: hidden; color: var(--text-primary); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--text-tertiary); font-size: 10px; text-align: right; }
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
  gap: 8px;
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
  &:hover { background: var(--bg-fill); }
  &:focus-visible { outline: none; box-shadow: var(--focus-ring); }
}

.svm-service-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  ul { margin: 0; padding: 0; list-style: none; }
  li + li { border-top: 1px solid var(--border-subtle); }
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

@media (max-width: 1100px) {
  .svm-work__head small { display: none; }
}

@media (max-width: 760px) {
  .svm-directory { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(190px, 36%) minmax(0, 1fr); gap: 8px; }
  .svm-split { display: none; }
  .svm-rail__head { gap: 7px; padding: 9px; }
  .svm-work__head { min-height: 48px; padding: 8px 10px; }
  .svm-table-wrap :deep(.vxe-table) { min-width: 0; }
  .svm-rail,
  .svm-work { border-radius: var(--radius-md); }
}

@media (prefers-reduced-motion: reduce) {
  .svm-facet-option { transition: none; }
  .svm-kpi__dot.is-run,
  .svm-kpi__dot.is-err { animation: none; }
}
</style>
