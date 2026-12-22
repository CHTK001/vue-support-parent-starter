<script setup lang="ts">
/**
 * 主机防火墙页 —— 参考进程页（ArgusProcesses）版式：顶栏 + 搜索/筛选工具条 + 静态统计带 +
 * 规则表 + 右侧详情栏 + 底栏。
 *
 * <p>与进程 / 服务 / 设备页不同，防火墙**不接实时推送**：不订阅 hostAssetsSse、不建定时器，
 * 只在进入页面、点击「刷新」、新增 / 删除规则后调用 {@code /ms/system/firewall/rules} 重新取数。</p>
 *
 * <p>跨平台：后端 SPI 按主机平台返回不同字段——
 * Windows（Get-NetFirewallRule：规则名 / 方向 / 动作 / 启用 / 作用域）、
 * Linux（iptables -L -n：链 / 序号 / 目标 / 协议 / 来源 / 目的 / 附加条件）、
 * macOS（pfctl 锚点：方向 / 动作 / 协议 / 端口 / 来源 / 目的 / 规则原文）。
 * 表格列按「数据里真实出现过的字段」自适应：Linux 的方向与动作由链、目标推导；
 * 通道没返回的字段不占列、详情里显示「—」，不编造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { confirmThen, message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReTable, { type ReTableColumn } from '@repo/ui/re-table';
import ReDialog from '@repo/ui/re-dialog';
import ReInput from '@repo/ui/re-input';
import ReErrorState from '@repo/ui/re-error-state';
import { ReOption } from '@repo/ui/re-kit';
import {
  addHostFirewallRule,
  deleteHostFirewallRule,
  fetchFirewallRules,
  updateHostFirewallRule,
  type FirewallRuleInfo,
  type FirewallRuleInput,
  type FirewallRuleUpdate,
} from '../../api/hostRuntime';
import { copyText } from './useRowContextMenu';
import ArgusHoverPop from './ArgusHoverPop.vue';

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  /** 主机台账里的平台标识：WINDOWS / LINUX / MACOS…（取不到时由规则数据推断） */
  platform?: string;
}>(), { hostId: null, hostName: '', platform: '' });

/* ---------------- 通用小工具 ---------------- */

const DASH = '—';
const text = (v: unknown): string => (v == null ? '' : String(v).trim());
const dash = (v: unknown): string => text(v) || DASH;
function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/* ---------------- 平台 ---------------- */

type PlatformKind = 'windows' | 'linux' | 'macos' | 'other';

interface PlatformInfo {
  label: string;
  source: string;
  add: string;
  edit: string;
  remove: string;
  missing: string;
}

const PLATFORM_INFO: Record<PlatformKind, PlatformInfo> = {
  windows: {
    label: 'Windows',
    source: 'Get-NetFirewallRule + Get-NetFirewallPortFilter（PowerShell），经 netsh advfirewall 写入',
    add: 'netsh advfirewall firewall add rule（立即生效，重启后仍保留）',
    edit: 'netsh advfirewall firewall set rule ... new ...（按原名定位，可改名 / 方向 / 动作 / 协议端口 / 程序 / 启用状态）',
    remove: '按规则名删除（同名规则会一并移除）',
    missing: '协议 / 端口取自关联的端口筛选器；来源 / 目的地址等其余五元组当前通道未采集',
  },
  linux: {
    label: 'Linux',
    source: 'iptables -L -n --line-numbers（需要 root 或免密 sudo）',
    add: 'iptables -I <链> 1（运行时生效，重启后不保留）',
    edit: 'iptables -R <链> <序号> 原地替换；改方向时先插目标链再删原链（删失败自动回滚）',
    remove: '按「链 + 序号」删除',
    missing: '启用状态无此维度；方向与动作由链、目标推导',
  },
  macos: {
    label: 'macOS',
    source: 'pfctl -a ms-monitor -sr（需要 root 权限）',
    add: '写入 pf 锚点 ms-monitor 后执行 pfctl -f / -E 重载',
    edit: '按锚点内序号重写规则行后执行 pfctl -f / -E 重载',
    remove: '按锚点内规则序号删除',
    missing: '仅列出 ms-monitor 锚点下的规则',
  },
  other: {
    label: '通用',
    source: '目标机防火墙通道（Windows netsh / Linux iptables / macOS pf）',
    add: '按目标机平台经 SPI 下发',
    edit: '按目标机平台经 SPI 下发修改',
    remove: '按平台字段（规则名 或 链 + 序号）删除',
    missing: '未识别的平台只展示接口实际返回的字段',
  },
};

function platformOf(osType?: string | null): PlatformKind {
  const s = String(osType ?? '').trim().toUpperCase();
  if (!s) return 'other';
  if (s.includes('WIN')) return 'windows';
  if (s.includes('MAC') || s.includes('DARWIN') || s.includes('OSX') || s === 'OS X') return 'macos';
  if (s.includes('LINUX') || s.includes('UNIX') || s.includes('BSD') || s.includes('AIX') || s.includes('SOLARIS') || s.includes('SUNOS')) return 'linux';
  return 'other';
}

/** 主机台账没给平台时，按规则行形态推断（Windows 有 Enabled/Inbound；macOS 有 pf/ms-monitor；Linux 有 target + chain） */
function inferPlatform(list: FirewallRuleInfo[]): PlatformKind {
  if (!list.length) return 'other';
  if (list.some(r => text(r.profile).toLowerCase() === 'pf' || text(r.chain) === 'ms-monitor')) return 'macos';
  if (list.some(r => text(r.target) && !text(r.action) && text(r.chain))) return 'linux';
  if (list.some(r => /^(inbound|outbound)$/i.test(text(r.direction)) || /^(true|false)$/i.test(text(r.enabled)))) return 'windows';
  return 'other';
}

/* ---------------- 行归一化（跨平台统一口径） ---------------- */

type DirKind = 'in' | 'out' | 'forward' | 'unknown';
type ActKind = 'allow' | 'deny' | 'other' | 'unknown';
type EnableKind = 'on' | 'off' | 'unknown';

const DIR_LABEL: Record<DirKind, string> = { in: '入站', out: '出站', forward: '转发', unknown: '未识别' };

/** 方向：Windows / macOS 直接给，Linux 由链推导（INPUT→入站、OUTPUT→出站、FORWARD→转发） */
function dirKindOf(raw: FirewallRuleInfo): DirKind {
  const d = text(raw.direction).toLowerCase();
  if (/^(in|inbound|input|ingress)$/.test(d) || /入站|入方向/.test(d)) return 'in';
  if (/^(out|outbound|output|egress)$/.test(d) || /出站|出方向/.test(d)) return 'out';
  if (/forward|转发/.test(d)) return 'forward';
  const chain = text(raw.chain).toUpperCase();
  if (chain === 'INPUT' || chain === 'PREROUTING') return 'in';
  if (chain === 'OUTPUT' || chain === 'POSTROUTING') return 'out';
  if (chain === 'FORWARD') return 'forward';
  return 'unknown';
}

/** 动作：Windows 取 action，macOS 取 action（允许 / 阻止），Linux 取 target（ACCEPT / DROP / REJECT …） */
function actKindOf(raw: FirewallRuleInfo): ActKind {
  const pick = (text(raw.action) || text(raw.target)).toLowerCase();
  if (!pick) return 'unknown';
  if (/^(allow|permit|accept|pass|allowin|allowout)$/.test(pick) || /允许|放行/.test(pick)) return 'allow';
  if (/^(deny|block|drop|reject)$/.test(pick) || /拒绝|阻止|丢弃/.test(pick)) return 'deny';
  return 'other';
}

function actTextOf(raw: FirewallRuleInfo, kind: ActKind): string {
  if (kind === 'allow') return '放行';
  if (kind === 'deny') return '阻止';
  if (kind === 'other') return text(raw.action) || text(raw.target) || '其他';
  return '未识别';
}

function enableKindOf(raw: FirewallRuleInfo): EnableKind {
  const e = text(raw.enabled).toLowerCase();
  if (!e) return 'unknown';
  if (/^(true|1|yes|on|是|启用|已启用)$/.test(e)) return 'on';
  if (/^(false|0|no|off|否|停用|已停用)$/.test(e)) return 'off';
  return 'unknown';
}

function protocolText(raw: FirewallRuleInfo): string {
  const p = text(raw.protocol);
  if (!p) return '';
  const low = p.toLowerCase();
  if (low === 'all' || low === '0' || low === '-' || low === 'any') return '全部';
  return p.toUpperCase();
}

/** Linux iptables 的端口在附加条件列（如 `tcp dpt:22`、`udp dpts:137:139`），仅做展示提取 */
function infoPortText(raw: FirewallRuleInfo): string {
  const m = text(raw.info).match(/\bdpts?:([^\s,]+)/i);
  return m ? m[1] : '';
}

function portText(raw: FirewallRuleInfo): string {
  const direct = text(raw.localPort);
  if (direct) return direct;
  // 只限制了远端端口的规则（如 Windows 出站规则）：端口列标成「远端 x」，和本地端口区分开
  const remote = text(raw.remotePort);
  if (remote) return `远端 ${remote}`;
  return infoPortText(raw);
}

function profileText(raw: FirewallRuleInfo): string {
  const p = text(raw.profile);
  if (!p) return '';
  const map: Record<string, string> = { any: '全部', domain: '域', private: '专用', public: '公用' };
  return p.split(',').map(s => map[s.trim().toLowerCase()] ?? s.trim()).filter(Boolean).join(' / ');
}

interface FwRow {
  id: string;
  index: number;
  raw: FirewallRuleInfo;
  rule: string;
  ruleSub: string;
  chain: string;
  dirKind: DirKind;
  dirText: string;
  actKind: ActKind;
  actText: string;
  enableKind: EnableKind;
  enableText: string;
  protocol: string;
  port: string;
  profile: string;
  source: string;
  destination: string;
  info: string;
  searchText: string;
}

/* ---------------- 状态 ---------------- */

const rows = ref<FirewallRuleInfo[]>([]);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const updatedAt = ref<Date | null>(null);
/** 请求代次：切主机 / 重复刷新时丢弃迟到的旧响应 */
let reqSeq = 0;

const platformKind = computed<PlatformKind>(() => {
  const explicit = platformOf(props.platform);
  return explicit !== 'other' ? explicit : inferPlatform(rows.value);
});
const platformInfo = computed<PlatformInfo>(() => PLATFORM_INFO[platformKind.value]);

const view = computed<FwRow[]>(() => rows.value.map((raw, index) => {
  const kind = platformKind.value;
  const name = text(raw.name);
  const chain = text(raw.chain);
  const num = raw.num == null ? '' : String(raw.num);
  const dirKind = dirKindOf(raw);
  const actKind = actKindOf(raw);
  const enableKind = enableKindOf(raw);
  const enableText = enableKind === 'on' ? '已启用' : enableKind === 'off' ? '已停用' : '';
  const rule = name || (num ? `#${num}` : '') || chain || '未命名规则';
  // Linux 的链在「链」列单独展示；macOS 的锚点列隐藏时用副标题带出；Windows 的 chain 等于规则名不重复
  const ruleSub = kind === 'linux' ? '' : kind === 'macos' ? chain : (chain && chain !== rule ? chain : '');
  const profile = kind === 'windows' ? profileText(raw) : text(raw.profile);
  const protocol = protocolText(raw);
  const port = portText(raw);
  const source = text(raw.source);
  const destination = text(raw.destination);
  const info = text(raw.info);
  const searchText = [
    name, chain, num, text(raw.direction), text(raw.action), text(raw.target), text(raw.enabled),
    text(raw.profile), text(raw.protocol), text(raw.localPort), port, text(raw.remotePort),
    source, destination, info,
  ].join(' ').toLowerCase();
  return {
    // 行标识只用序号：vxe 会把 rowid 属性做 URL 编码，带引号 / 冒号的签名在回查时会失配
    id: `fw-${index}`,
    index, raw, rule, ruleSub, chain, dirKind, dirText: DIR_LABEL[dirKind], actKind,
    actText: actTextOf(raw, actKind), enableKind, enableText, protocol, port, profile,
    source, destination, info, searchText,
  };
}));
const rowById = computed(() => new Map(view.value.map(r => [r.id, r] as const)));

/** 选中态恢复用的签名（刷新前后同一条规则保持选中；JSON 数组避免分隔符与规则名冲突） */
function rowSig(raw: FirewallRuleInfo): string {
  return JSON.stringify([text(raw.name), text(raw.chain), raw.num ?? '', text(raw.direction), text(raw.action), text(raw.profile), text(raw.localPort), text(raw.info)]);
}

/* ---------------- 列定义（按数据自适应） ---------------- */

type ColKey = 'rule' | 'chain' | 'dir' | 'act' | 'enabled' | 'protocol' | 'port' | 'profile' | 'source' | 'destination' | 'info';

interface ColDef { key: ColKey; label: string; w: number }

const COL_LABEL: Record<ColKey, string> = {
  rule: '规则', chain: '链', dir: '方向', act: '动作', enabled: '状态', protocol: '协议',
  port: '端口', profile: '作用域', source: '来源', destination: '目的', info: '附加条件',
};
const COL_W: Record<ColKey, number> = {
  rule: 180, chain: 84, dir: 72, act: 84, enabled: 84, protocol: 68, port: 90,
  profile: 120, source: 128, destination: 128, info: 200,
};
const COL_ORDER: ColKey[] = ['rule', 'chain', 'dir', 'act', 'enabled', 'protocol', 'port', 'profile', 'source', 'destination', 'info'];

function cellOf(row: FwRow, key: ColKey): string {
  switch (key) {
    case 'rule': return row.rule;
    case 'chain': return dash(row.chain);
    case 'dir': return row.dirText;
    case 'act': return row.actText;
    case 'enabled': return row.enableText || DASH;
    case 'protocol': return dash(row.protocol);
    case 'port': return dash(row.port);
    case 'profile': return dash(row.profile);
    case 'source': return dash(row.source);
    case 'destination': return dash(row.destination);
    case 'info': return dash(row.info);
    default: return '';
  }
}

/** 某列是否有真实数据：没有数据的列不占地方（例如某平台/历史数据没采集到协议、端口时） */
function colHasData(key: ColKey, list: FwRow[]): boolean {
  if (key === 'rule' || key === 'dir' || key === 'act') return true;
  if (key === 'chain') {
    // Windows 的 chain 就是规则名本身（后端回填），不重复占一列
    if (platformKind.value === 'windows') return false;
    // macOS 全部同属 ms-monitor 锚点，只有一个取值时不占列（详情里可见）
    if (platformKind.value === 'macos' && new Set(list.map(r => r.chain).filter(Boolean)).size <= 1) return false;
    return list.some(r => r.chain !== '');
  }
  // macOS 的 profile 恒为 pf，不占列
  if (key === 'profile' && platformKind.value === 'macos') return false;
  return list.some(r => cellOf(r, key) !== DASH);
}

const cols = computed<ColDef[]>(() => {
  const list = view.value;
  return COL_ORDER.filter(k => colHasData(k, list)).map(k => ({ key: k, label: COL_LABEL[k], w: COL_W[k] }));
});
const reColumns = computed<ReTableColumn[]>(() => cols.value.map(c => ({
  prop: c.key,
  label: c.label,
  width: c.key === 'rule' ? undefined : c.w,
  minWidth: c.key === 'rule' ? 150 : c.w,
  align: 'left',
  slot: `col-${c.key}`,
  headerSlot: `hdr-${c.key}`,
  showOverflowTooltip: false,
  resizable: true,
})) as ReTableColumn[]);

/* ---------------- 搜索 / 筛选 / 排序 ---------------- */

const keyword = ref('');
const searchFocus = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);
const dirFilter = ref<'all' | DirKind>('all');
const actFilter = ref<'all' | ActKind>('all');
const enabledFilter = ref<'all' | 'on' | 'off'>('all');
const sortKey = ref<ColKey | ''>('');
const sortDir = ref<'asc' | 'desc'>('asc');
const railVisible = ref(true);
/** 组件根节点（量容器宽度用：主机资产工作区页签宽度有限，窄容器下默认收起右侧详情栏给规则表让位） */
const rootEl = ref<HTMLElement | null>(null);
/** 容器宽度 < 1000px 视为窄容器：默认不展开右栏；点选规则时自动展开、关闭详情时自动收起 */
const narrow = ref(false);
let resizeObserver: ResizeObserver | null = null;

interface FilterOpt<T extends string> { value: T; label: string; n: number }

const dirOptions = computed<FilterOpt<'all' | DirKind>[]>(() => {
  const list = view.value;
  const opts: FilterOpt<'all' | DirKind>[] = [{ value: 'all', label: '全部', n: list.length }];
  (['in', 'out', 'forward', 'unknown'] as DirKind[]).forEach(k => {
    const n = list.filter(r => r.dirKind === k).length;
    if (n > 0) opts.push({ value: k, label: DIR_LABEL[k], n });
  });
  return opts;
});

const actOptions = computed<FilterOpt<'all' | ActKind>[]>(() => {
  const list = view.value;
  const opts: FilterOpt<'all' | ActKind>[] = [{ value: 'all', label: '全部', n: list.length }];
  const defs: Array<{ value: ActKind; label: string }> = [
    { value: 'allow', label: '放行' }, { value: 'deny', label: '阻止' },
    { value: 'other', label: '其他' }, { value: 'unknown', label: '未识别' },
  ];
  defs.forEach(d => {
    const n = list.filter(r => r.actKind === d.value).length;
    if (n > 0) opts.push({ value: d.value, label: d.label, n });
  });
  return opts;
});

const enOptions = computed<FilterOpt<'all' | 'on' | 'off'>[]>(() => {
  const list = view.value;
  const hasEnabled = list.some(r => r.enableKind !== 'unknown');
  if (!hasEnabled) return [];
  const on = list.filter(r => r.enableKind === 'on').length;
  const off = list.filter(r => r.enableKind === 'off').length;
  return [
    { value: 'all', label: '全部', n: list.length },
    { value: 'on', label: '已启用', n: on },
    { value: 'off', label: '已停用', n: off },
  ];
});

const hasFilter = computed(() =>
  keyword.value.trim() !== '' || dirFilter.value !== 'all' || actFilter.value !== 'all' || enabledFilter.value !== 'all');

function toggleSort(key: ColKey): void {
  if (sortKey.value !== key) {
    sortKey.value = key;
    sortDir.value = 'asc';
    return;
  }
  if (sortDir.value === 'asc') {
    sortDir.value = 'desc';
    return;
  }
  sortKey.value = '';
  sortDir.value = 'asc';
}

function sortRows(list: FwRow[]): FwRow[] {
  const key = sortKey.value;
  if (!key) return list;
  const dir = sortDir.value === 'asc' ? 1 : -1;
  const val = (r: FwRow): string => {
    switch (key) {
      case 'dir': return String(['in', 'out', 'forward', 'unknown'].indexOf(r.dirKind));
      case 'act': return String(['deny', 'allow', 'other', 'unknown'].indexOf(r.actKind));
      case 'enabled': return String(['on', 'off', 'unknown'].indexOf(r.enableKind));
      default: return cellOf(r, key);
    }
  };
  return [...list].sort((a, b) => {
    const av = val(a);
    const bv = val(b);
    const n = av.localeCompare(bv, 'zh-CN', { numeric: true, sensitivity: 'base' });
    return n === 0 ? a.index - b.index : n * dir;
  });
}

const filtered = computed<FwRow[]>(() => {
  const terms = keyword.value.split('|').map(s => s.trim().toLowerCase()).filter(Boolean);
  const list = view.value.filter(r =>
    (dirFilter.value === 'all' || r.dirKind === dirFilter.value)
    && (actFilter.value === 'all' || r.actKind === actFilter.value)
    && (enabledFilter.value === 'all' || r.enableKind === enabledFilter.value)
    && (terms.length === 0 || terms.every(t => r.searchText.includes(t))));
  return sortRows(list);
});

const tableData = computed<Array<Record<string, unknown>>>(() => filtered.value as unknown as Array<Record<string, unknown>>);

const emptyText = computed(() => {
  if (!rows.value.length) return '当前主机没有返回防火墙规则';
  return '没有匹配的规则，可调整关键字或筛选条件';
});

/* ---------------- 汇总（静态，随最近一次刷新结果） ---------------- */

const stats = computed(() => {
  const list = view.value;
  const allow = list.filter(r => r.actKind === 'allow').length;
  const deny = list.filter(r => r.actKind === 'deny').length;
  const other = list.length - allow - deny;
  const on = list.filter(r => r.enableKind === 'on').length;
  const off = list.filter(r => r.enableKind === 'off').length;
  const hasEnabled = list.some(r => r.enableKind !== 'unknown');
  const pct = (n: number): number => (list.length ? Math.round((n / list.length) * 100) : 0);
  return { total: list.length, allow, deny, other, on, off, hasEnabled, allowPct: pct(allow), denyPct: pct(deny), otherPct: pct(other) };
});

/* ---------------- 取数（只有手动刷新，无 SSE / 无定时器） ---------------- */

function restoreSelection(): void {
  const sig = selectedSig.value;
  if (!sig) return;
  const hit = view.value.find(r => rowSig(r.raw) === sig);
  selectedId.value = hit ? hit.id : null;
  if (!hit) selectedSig.value = '';
}

async function load(silent = false): Promise<void> {
  const id = props.hostId;
  const seq = ++reqSeq;
  if (!id) {
    rows.value = [];
    booted.value = true;
    error.value = '缺少主机标识，无法读取防火墙规则';
    loading.value = false;
    return;
  }
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const list = await fetchFirewallRules(id);
    if (seq !== reqSeq) return;
    rows.value = Array.isArray(list) ? list : [];
    updatedAt.value = new Date();
    booted.value = true;
    restoreSelection();
  } catch (e) {
    if (seq !== reqSeq) return;
    error.value = errText(e, '防火墙规则读取失败，请稍后重试');
    booted.value = true;
  } finally {
    if (seq === reqSeq) loading.value = false;
  }
}

function reload(): void {
  void load(false);
}

const updatedText = computed(() => {
  if (loading.value) return '刷新中…';
  if (!updatedAt.value) return '尚未刷新';
  const d = updatedAt.value;
  return `更新于 ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
});
const updatedFull = computed(() => (updatedAt.value ? `最近一次手动刷新：${updatedAt.value.toLocaleString()}` : '尚未成功读取'));

/* ---------------- 选中 / 详情 ---------------- */

const selectedId = ref<string | null>(null);
const selectedSig = ref('');
const selectedRow = computed<FwRow | null>(() => (selectedId.value ? rowById.value.get(selectedId.value) ?? null : null));

function selectRow(row: FwRow, exclusive = false): void {
  if (!exclusive && selectedId.value === row.id) {
    clearSelection();
    return;
  }
  selectedId.value = row.id;
  selectedSig.value = rowSig(row.raw);
  // 窄容器右栏默认收起：选中规则要把详情栏展开出来
  if (!railVisible.value) railVisible.value = true;
}
function clearSelection(): void {
  selectedId.value = null;
  selectedSig.value = '';
  // 窄容器关闭详情后顺手收起右栏，把宽度还给规则表（宽容器保持打开）
  if (narrow.value) railVisible.value = false;
}

function detailFields(row: FwRow): Array<{ k: string; v: string; core?: boolean }> {
  const raw = row.raw;
  const rawDir = text(raw.direction);
  const rawAct = text(raw.action);
  const rawTarget = text(raw.target);
  const enable = row.enableKind === 'unknown'
    ? text(raw.enabled)
    : (text(raw.enabled) && text(raw.enabled) !== row.enableText ? `${row.enableText}（${text(raw.enabled)}）` : row.enableText);
  const dir = rawDir
    ? (row.dirText !== rawDir ? `${row.dirText}（${rawDir}）` : rawDir)
    : (row.dirKind !== 'unknown' ? row.dirText : DASH);
  let act = DASH;
  if (rawAct) act = row.actText !== rawAct ? `${row.actText}（${rawAct}）` : rawAct;
  else if (rawTarget) act = row.actText !== rawTarget ? `${row.actText}（${rawTarget}）` : rawTarget;
  else if (row.actKind !== 'unknown') act = row.actText;
  const all: Array<{ k: string; v: string; core?: boolean }> = [
    { k: '规则名', v: text(raw.name) || DASH },
    { k: '规则链', v: text(raw.chain) || DASH },
    { k: '序号', v: raw.num != null && String(raw.num).trim() ? String(raw.num) : DASH },
    { k: '方向', v: dir, core: true },
    { k: '动作', v: act, core: true },
    { k: '目标', v: rawTarget || DASH },
    { k: '启用状态', v: enable || DASH },
    { k: '作用域', v: text(raw.profile) || DASH },
    { k: '协议', v: text(raw.protocol) || DASH },
    { k: '本地端口', v: text(raw.localPort) || (infoPortText(raw) ? `${infoPortText(raw)}（自附加条件）` : DASH) },
    { k: '远端端口', v: text(raw.remotePort) || DASH },
    { k: '来源', v: text(raw.source) || DASH },
    { k: '目的', v: text(raw.destination) || DASH },
  ];
  return all.filter(f => f.core || f.v !== DASH);
}

/* ---------------- 表内点击 / 右键 ---------------- */

function reRowStyle(row: Record<string, unknown>): Record<string, string> {
  const r = row as unknown as FwRow;
  if (r && r.id === selectedId.value) return { backgroundColor: 'var(--brand-50)' };
  return {};
}

function onTableClick(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  hideHoverPop();
  const th = t.closest('.vxe-header--column') as HTMLElement | null;
  if (th) {
    const wrap = ev.currentTarget as HTMLElement | null;
    const ths = wrap ? Array.from(wrap.querySelectorAll('.vxe-header--column')) : [];
    const col = cols.value[ths.indexOf(th)];
    if (col) toggleSort(col.key);
    return;
  }
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(tr.getAttribute('rowid') || '');
  if (row) selectRow(row);
}

const menu = ref<{ visible: boolean; x: number; y: number; row: FwRow | null }>({ visible: false, x: 0, y: 0, row: null });

function onTableCtx(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  if (t.closest('.vxe-header--column')) return;
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(tr.getAttribute('rowid') || '');
  if (!row) return;
  ev.preventDefault();
  hideHoverPop();
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, row };
}

/* ---------------- 行悬停详情浮层 ---------------- */

const hoverPop = ref<{ row: FwRow; x: number; y: number } | null>(null);
let hoverTimer: number | null = null;
let hoverRowEl: HTMLElement | null = null;
function hideHoverPop(): void {
  if (hoverTimer != null) {
    window.clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverRowEl = null;
  hoverPop.value = null;
}
/** ReTable（vxe）行无自定义 DOM 事件：在 .fw-tablewrap 上做 mouseover/mouseout 事件委托 */
function onTableHover(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  if (tr === hoverRowEl) return;
  if (hoverTimer != null) {
    window.clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverRowEl = tr;
  hoverPop.value = null;
  const row = rowById.value.get(tr.getAttribute('rowid') || '');
  if (!row) return;
  const x = ev.clientX;
  const y = ev.clientY;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = null;
    if (hoverRowEl === tr) hoverPop.value = { row, x, y };
  }, 280);
}
function onTableHoverOut(ev: MouseEvent): void {
  const related = ev.relatedTarget as Node | null;
  if (related && hoverRowEl && hoverRowEl.contains(related)) return;
  hideHoverPop();
}
const hoverTitle = computed(() => hoverPop.value?.row.rule ?? '');
const hoverFields = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return [];
  return [
    { label: '方向', value: r.dirText },
    { label: '动作', value: r.actText },
    { label: '启用', value: r.enableText },
    { label: '协议', value: r.protocol, muted: r.protocol === DASH },
    { label: '端口', value: r.port, mono: true, muted: r.port === DASH },
    { label: '配置', value: r.profile, muted: r.profile === DASH },
    { label: '来源', value: r.source, muted: r.source === DASH },
    { label: '目的', value: r.destination, muted: r.destination === DASH },
  ];
});
const hoverMessage = computed(() => {
  const i = hoverPop.value?.row.info ?? '';
  return i && i !== DASH ? i : '';
});

const menuItems = computed<ReContextMenuItem[]>(() => {
  const r = menu.value.row;
  if (!r) return [];
  const canDel = !!deleteArgs(r);
  const canEdit = !!editTarget(r);
  return [
    { label: '查看详情', icon: 'View', command: 'detail' },
    {
      label: '编辑规则', icon: 'EditPen', command: 'edit', disabled: !canEdit,
      title: canEdit ? editHint(r) : editMissing(r),
    },
    { label: '复制规则名', icon: 'CopyDocument', command: 'copy-rule', disabled: !text(r.raw.name) && r.rule === DASH },
    { label: '复制规则 JSON', icon: 'DocumentCopy', command: 'copy-json' },
    { separator: true },
    {
      label: '删除规则', icon: 'Delete', command: 'delete', danger: true, disabled: !canDel,
      title: canDel ? deleteHint(r) : `缺少删除所需的定位字段：${deleteMissing(r)}`,
    },
  ];
});

async function onMenuSelect(command: string): Promise<void> {
  const r = menu.value.row;
  if (!r) return;
  if (command === 'detail') { selectRow(r, true); return; }
  if (command === 'edit') { openEdit(r); return; }
  if (command === 'copy-rule') { await copyRuleName(r); return; }
  if (command === 'copy-json') { await copyRaw(r); return; }
  if (command === 'delete') { await deleteRow(r); }
}

/* ---------------- 复制 ---------------- */

async function copyTo(textValue: string, okMsg: string): Promise<void> {
  if (!textValue) return;
  const ok = await copyText(textValue);
  if (ok) message.success(okMsg);
  else message.warning('复制失败');
}
function copyRuleName(row: FwRow): Promise<void> {
  return copyTo(row.rule, '已复制规则名');
}
function copyRaw(row: FwRow): Promise<void> {
  return copyTo(JSON.stringify(row.raw, null, 2), '已复制规则 JSON');
}
function copyPlatformNote(): Promise<void> {
  const p = platformInfo.value;
  return copyTo(
    [`平台：${p.label}`, `数据来源：${p.source}`, `新增方式：${p.add}`, `修改方式：${p.edit}`, `删除方式：${p.remove}`, `通道说明：${p.missing}`].join('\n'),
    '已复制平台说明',
  );
}

/* ---------------- 删除规则（跨平台） ---------------- */

interface DeleteArgs { name: string; chain?: string; num?: number }

function deleteArgs(row: FwRow): DeleteArgs | null {
  const raw = row.raw;
  const name = text(raw.name);
  const chain = text(raw.chain);
  const n = Number(raw.num);
  const num = raw.num != null && Number.isFinite(n) && n > 0 ? n : 0;
  const kind = platformKind.value;
  if (kind === 'windows') return name ? { name } : null;
  if (kind === 'macos') return num ? { name, chain: chain || 'ms-monitor', num } : null;
  if (kind === 'linux') return chain && num ? { name, chain, num } : null;
  if (num && chain) return { name, chain, num };
  if (name) return { name };
  return null;
}

function deleteMissing(row: FwRow): string {
  const kind = platformKind.value;
  if (kind === 'linux') return '链（chain）或序号（num）';
  if (kind === 'macos') return '规则序号（num）';
  if (kind === 'windows') return '规则名（name）';
  return '规则名（name）或 链 + 序号';
}

function duplicateNameCount(row: FwRow): number {
  const nm = text(row.raw.name);
  if (!nm) return 1;
  return rows.value.filter(r => text(r.name) === nm).length;
}

function deleteHint(row: FwRow): string {
  const kind = platformKind.value;
  if (kind === 'windows') {
    const dup = duplicateNameCount(row);
    return dup > 1
      ? `将按规则名「${row.rule}」删除，目标机共有 ${dup} 条同名规则，会被一并移除。`
      : `将按规则名「${row.rule}」删除（netsh advfirewall，立即生效）。`;
  }
  if (kind === 'linux') return `将删除 ${text(row.raw.chain)} 链第 ${row.raw.num} 条（iptables -D ${text(row.raw.chain)} ${row.raw.num}，立即生效、重启后不保留）。`;
  if (kind === 'macos') return `将删除锚点 ${text(row.raw.chain) || 'ms-monitor'} 第 ${row.raw.num} 条并重载 pf。`;
  return '将按当前平台通道删除该规则。';
}

function deleteConfirmText(row: FwRow): string {
  const kind = platformKind.value;
  if (kind === 'windows') {
    const dup = duplicateNameCount(row);
    return dup > 1
      ? `删除防火墙规则「${row.rule}」？目标机共有 ${dup} 条同名规则（不同作用域或方向），Windows 按规则名删除会一并移除。`
      : `删除防火墙规则「${row.rule}」？该操作在目标机立即生效。`;
  }
  if (kind === 'linux') return `删除 iptables 规则 ${row.rule}（链 ${text(row.raw.chain)} 第 ${row.raw.num} 条）？立即生效，重启后不保留。`;
  if (kind === 'macos') return `删除 pf 规则 ${row.rule}（锚点 ${text(row.raw.chain) || 'ms-monitor'} 第 ${row.raw.num} 条）？将重写锚点文件并重载 pf。`;
  return `删除防火墙规则「${row.rule}」？该操作在目标机立即生效。`;
}

const deleting = ref(false);

async function deleteRow(row: FwRow): Promise<void> {
  const args = deleteArgs(row);
  if (!args) {
    message.warning(`缺少删除所需的定位字段：${deleteMissing(row)}`);
    return;
  }
  const id = props.hostId;
  if (!id) return;
  const ok = await confirmThen(
    message.confirm,
    deleteConfirmText(row),
    '删除防火墙规则', '删除', '取消', 'warning',
  );
  if (!ok) return;
  deleting.value = true;
  try {
    await deleteHostFirewallRule(id, args.name, args.chain, args.num);
    message.success('防火墙规则已删除');
    if (selectedId.value === row.id) clearSelection();
    await load(true);
  } catch (e) {
    message.error(errText(e, '防火墙规则删除失败'));
  } finally {
    deleting.value = false;
  }
}

/* ---------------- 编辑规则（跨平台：定位字段与删除同源，改值走 /firewall/update） ---------------- */

type EditLoc = { name?: string; chain?: string; num?: number };

/** 可编辑的前提：动作是标准放行 / 阻止（其他目标如 LOG / MASQUERADE 不能安全改写）且能定位原规则 */
function editTarget(row: FwRow): EditLoc | null {
  if (row.actKind !== 'allow' && row.actKind !== 'deny') return null;
  const raw = row.raw;
  const name = text(raw.name);
  const chain = text(raw.chain);
  const n = Number(raw.num);
  const num = raw.num != null && Number.isFinite(n) && n > 0 ? n : 0;
  const kind = platformKind.value;
  if (kind === 'windows') return name ? { name } : null;
  if (kind === 'macos') return num ? { chain: chain || 'ms-monitor', num } : null;
  if (kind === 'linux') return chain && num ? { chain, num } : null;
  if (num && chain) return { chain, num };
  return name ? { name } : null;
}

function editMissing(row: FwRow): string {
  if (row.actKind !== 'allow' && row.actKind !== 'deny') return '该规则的动作不是标准的放行 / 阻止，表单无法安全改写，请查看规则原文';
  return `缺少编辑所需的定位字段：${deleteMissing(row)}`;
}

function editHint(row: FwRow): string {
  const kind = platformKind.value;
  if (kind === 'windows') {
    const dup = duplicateNameCount(row);
    return dup > 1
      ? `打开编辑弹窗；目标机共有 ${dup} 条同名规则，保存会一并修改`
      : '打开编辑弹窗，可改规则名 / 方向 / 动作 / 协议端口 / 启用状态';
  }
  if (kind === 'linux') return `打开编辑弹窗（iptables -R ${text(row.raw.chain)} ${row.raw.num} 原地替换）`;
  if (kind === 'macos') return `打开编辑弹窗（重写锚点第 ${row.raw.num} 条并重载 pf）`;
  return '打开编辑弹窗';
}

/* ---------------- 新增 / 编辑规则（跨平台表单） ---------------- */

type DialogMode = 'add' | 'edit';

interface AddForm {
  name: string;
  direction: 'in' | 'out';
  action: 'allow' | 'block';
  /** 'any' = 任意协议（提交时转空串）；用哨兵值避免 Element Plus 把空串当「未选择」显示占位符 */
  protocol: 'any' | 'tcp' | 'udp';
  localPort: string;
  program: string;
  /** 'keep' = 不修改（提交时转空串）；仅 Windows 编辑时展示 */
  enabled: 'keep' | 'true' | 'false';
}

const addOpen = ref(false);
const dialogMode = ref<DialogMode>('add');
/** 编辑时原规则的定位信息（提交修改接口时回传，不含可改字段） */
const editingLoc = ref<EditLoc | null>(null);
const saving = ref(false);
const form = ref<AddForm>({ name: '', direction: 'in', action: 'allow', protocol: 'any', localPort: '', program: '', enabled: 'keep' });
/** 协议下拉首项文案：Windows 编辑时留空（任意）表示不修改原协议与端口 */
const protocolAnyLabel = computed(() => (isEdit.value && platformKind.value === 'windows' ? '不修改（保留原协议）' : '任意协议'));

const isEdit = computed(() => dialogMode.value === 'edit');
const dialogTitle = computed(() => (isEdit.value ? '编辑防火墙规则' : '新增防火墙规则'));
const submitLabel = computed(() => (isEdit.value ? '保存修改' : '下发规则'));
const showProgram = computed(() => platformKind.value === 'windows' || platformKind.value === 'other');
/** 编辑时 Linux / macOS 不保存规则名，没有可改的名称，用只读定位信息代替名称输入框 */
const showNameField = computed(() => !isEdit.value || platformKind.value === 'windows');
/** 启用状态只有 Windows 有该维度 */
const showEnabledField = computed(() => isEdit.value && platformKind.value === 'windows');
const editLocatorText = computed(() => {
  const loc = editingLoc.value;
  if (!loc) return DASH;
  const kind = platformKind.value;
  if (kind === 'macos') return `锚点 ${loc.chain || 'ms-monitor'} · 第 ${loc.num} 条`;
  if (kind === 'linux') return `链 ${loc.chain} · 第 ${loc.num} 条`;
  return loc.name || DASH;
});
const portPlaceholder = computed(() => {
  if (isEdit.value) return platformKind.value === 'windows' ? '留空不修改端口（需选协议）' : '留空表示不限端口（需选协议）';
  return '留空不限；如 80 或 8000-8010';
});
const programPlaceholder = computed(() => (isEdit.value
  ? '留空不修改（仅 Windows 生效）'
  : '可选（仅 Windows 生效）'));

const addNote = computed(() => {
  if (isEdit.value) {
    switch (platformKind.value) {
      case 'windows':
        return '经 netsh advfirewall set rule 修改并立即生效；协议 / 端口 / 程序路径留空表示保持原值不改写；同名规则会一并修改；启用状态可选保持 / 启用 / 停用。';
      case 'linux':
        return '经 iptables -R 原地替换（需要 root 或免密 sudo）；改了方向时先插入目标链再删除原链规则（删除失败自动回滚）；运行时生效、重启后不保留。';
      case 'macos':
        return '按锚点内序号原地替换规则行并执行 pfctl -f / -E 重载（需要 root 权限）；pf 不保存规则名与程序路径。';
      default:
        return '按目标机平台经 SPI 下发修改。';
    }
  }
  switch (platformKind.value) {
    case 'windows':
      return '经 netsh advfirewall 写入并立即生效，重启后仍保留；程序路径仅 Windows 通道使用；删除按规则名匹配，同名规则会一并删除。';
    case 'linux':
      return '经 iptables -I 插入到链首，运行时生效、重启后不保留；需要 root 或免密 sudo。iptables 不保存规则名与程序路径；端口仅在协议为 TCP / UDP 时追加 --dport。';
    case 'macos':
      return '写入 pf 锚点 ms-monitor 并重载 pf（需要 root 权限）；pf 不保存规则名与程序路径；端口在填写时生效。';
    default:
      return '按目标机平台经 SPI 下发；Linux / macOS 不保存规则名与程序路径。';
  }
});

function openAdd(): void {
  dialogMode.value = 'add';
  editingLoc.value = null;
  form.value = { name: '', direction: 'in', action: 'allow', protocol: 'any', localPort: '', program: '', enabled: 'keep' };
  addOpen.value = true;
}

function openEdit(row: FwRow): void {
  const loc = editTarget(row);
  if (!loc) {
    message.warning(editMissing(row));
    return;
  }
  const rawProto = text(row.raw.protocol).toLowerCase();
  dialogMode.value = 'edit';
  editingLoc.value = loc;
  form.value = {
    name: loc.name ?? '',
    direction: row.dirKind === 'out' ? 'out' : 'in',
    action: row.actKind === 'deny' ? 'block' : 'allow',
    protocol: rawProto === 'tcp' || rawProto === 'udp' ? rawProto : 'any',
    // Windows 编辑时端口留空 = 不修改原协议与端口（规则可能是多端口/动态端口）；Linux / macOS 预填已识别出的端口
    localPort: platformKind.value === 'windows' ? '' : row.port,
    program: '',
    enabled: 'keep',
  };
  addOpen.value = true;
}

function validateForm(): string {
  const f = form.value;
  if (showNameField.value && !f.name.trim()) return '请填写规则名';
  const port = f.localPort.trim();
  if (port) {
    if (f.protocol !== 'tcp' && f.protocol !== 'udp') return '填写端口时需选择 TCP 或 UDP 协议';
    if (!/^\d+([,:\-]\d+)*$/.test(port)) return '端口格式应为数字，可用英文逗号、冒号或连字符分隔（如 80 或 8000-8010）';
  }
  return '';
}

async function submitForm(): Promise<void> {
  const f = form.value;
  const warn = validateForm();
  if (warn) {
    message.warning(warn);
    return;
  }
  const id = props.hostId;
  if (!id) return;
  saving.value = true;
  try {
    if (isEdit.value) {
      const loc = editingLoc.value;
      if (!loc) return;
      const payload: FirewallRuleUpdate = {
        name: loc.name ?? '',
        chain: loc.chain,
        num: loc.num,
        newName: platformKind.value === 'windows' ? f.name.trim() : '',
        direction: f.direction,
        action: f.action,
        protocol: f.protocol === 'any' ? '' : f.protocol,
        localPort: f.localPort.trim(),
        program: showProgram.value ? f.program.trim() : '',
        enabled: showEnabledField.value && f.enabled !== 'keep' ? f.enabled : '',
      };
      await updateHostFirewallRule(id, payload);
      message.success('防火墙规则已更新');
      addOpen.value = false;
      // 改名后旧签名不再匹配，主动清掉选中避免详情停在旧规则上
      if (payload.newName && payload.newName !== (loc.name ?? '')) clearSelection();
      await load(true);
      return;
    }
    const payload: FirewallRuleInput = {
      name: f.name.trim(),
      direction: f.direction,
      action: f.action,
      protocol: f.protocol === 'any' ? '' : f.protocol,
      localPort: f.localPort.trim(),
      program: f.program.trim(),
    };
    await addHostFirewallRule(id, payload);
    message.success('防火墙规则已下发');
    addOpen.value = false;
    await load(true);
  } catch (e) {
    message.error(errText(e, isEdit.value ? '防火墙规则修改失败' : '防火墙规则下发失败'));
  } finally {
    saving.value = false;
  }
}

/* ---------------- 键盘与生命周期 ---------------- */

function onKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchEl.value?.focus();
    searchEl.value?.select();
    return;
  }
  const editing = e.target instanceof HTMLElement
    && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
  if (editing) return;
  if (e.key === 'Escape') {
    if (menu.value.visible) { menu.value.visible = false; return; }
    if (addOpen.value) { addOpen.value = false; return; }
    if (keyword.value) { keyword.value = ''; return; }
    if (selectedId.value) clearSelection();
  }
}

watch(() => props.hostId, () => {
  rows.value = [];
  booted.value = false;
  error.value = '';
  updatedAt.value = null;
  selectedId.value = null;
  selectedSig.value = '';
  keyword.value = '';
  dirFilter.value = 'all';
  actFilter.value = 'all';
  enabledFilter.value = 'all';
  sortKey.value = '';
  sortDir.value = 'asc';
  menu.value.visible = false;
  addOpen.value = false;
  dialogMode.value = 'add';
  editingLoc.value = null;
  railVisible.value = !narrow.value;
  void load(false);
}, { immediate: true });

function applyWidth(width: number): void {
  const next = width > 0 && width < 1000;
  if (next === narrow.value) return;
  narrow.value = next;
  // 进入窄容器时自动收起右栏，让规则表占满宽度；变宽后保持用户当前选择
  if (next) railVisible.value = false;
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  const el = rootEl.value;
  if (el) {
    applyWidth(el.clientWidth);
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect?.width ?? el.clientWidth;
        applyWidth(w);
      });
      resizeObserver.observe(el);
    }
  }
});
onBeforeUnmount(() => {
  reqSeq += 1;
  hideHoverPop();
  window.removeEventListener('keydown', onKeydown);
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <div ref="rootEl" class="fw">
    <!-- 顶栏：主机身份 + 平台徽标 + 手动刷新 / 新增规则 -->
    <header class="fw-head">
      <div class="fw-head__id">
        <h1 class="fw-head__title" :title="hostName || `主机 #${hostId}`">{{ hostName || `主机 #${hostId}` }}</h1>
        <span class="fw-head__meta">防火墙</span>
        <span class="fw-chip" :class="`is-${platformKind}`" :title="`目标机平台：${platformInfo.label}`">
          <i aria-hidden="true"></i>{{ platformInfo.label }}
        </span>
      </div>
      <div class="fw-head__acts">
        <span class="fw-updated" :title="updatedFull">{{ updatedText }}</span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新读取防火墙规则（本页不自动刷新）"
          aria-label="刷新防火墙规则"
          :loading="loading"
          @click="reload"
        />
        <ReButton type="primary" icon="Plus" :show-text="true" :disabled="!hostId" @click="openAdd">新增规则</ReButton>
      </div>
    </header>

    <!-- 工具条：搜索框（Ctrl+F、多关键字 | 分隔） + 方向 / 动作 / 状态筛选 + 详情栏开关 -->
    <div class="fw-toolbar">
      <label class="fw-search" :class="{ 'is-focus': searchFocus }">
        <ReIcon name="Search" :size="15" class="fw-search__ico" />
        <input
          ref="searchEl"
          v-model="keyword"
          class="fw-search__input"
          type="text"
          placeholder="规则名、链、动作、协议、端口或地址，多个用 | 分隔"
          aria-label="搜索防火墙规则"
          @focus="searchFocus = true"
          @blur="searchFocus = false"
          @keydown.esc="keyword = ''"
        />
        <kbd v-if="!keyword" class="fw-search__kbd">Ctrl+F</kbd>
        <button v-else type="button" class="fw-search__clear" aria-label="清空搜索" @click="keyword = ''">
          <ReIcon name="Close" :size="13" />
        </button>
      </label>

      <div class="fw-filters">
        <div class="fw-fgrp">
          <span class="fw-fgrp__label">方向</span>
          <div class="fw-seg" role="group" aria-label="按方向筛选">
            <button
              v-for="o in dirOptions"
              :key="`dir-${o.value}`"
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': dirFilter === o.value }"
              :aria-pressed="dirFilter === o.value"
              @click="dirFilter = o.value"
            >{{ o.label }}<span class="fw-seg__n">{{ o.n }}</span></button>
          </div>
        </div>
        <div class="fw-fgrp">
          <span class="fw-fgrp__label">动作</span>
          <div class="fw-seg" role="group" aria-label="按动作筛选">
            <button
              v-for="o in actOptions"
              :key="`act-${o.value}`"
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': actFilter === o.value }"
              :aria-pressed="actFilter === o.value"
              @click="actFilter = o.value"
            >{{ o.label }}<span class="fw-seg__n">{{ o.n }}</span></button>
          </div>
        </div>
        <div v-if="enOptions.length" class="fw-fgrp">
          <span class="fw-fgrp__label">状态</span>
          <div class="fw-seg" role="group" aria-label="按启用状态筛选">
            <button
              v-for="o in enOptions"
              :key="`en-${o.value}`"
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': enabledFilter === o.value }"
              :aria-pressed="enabledFilter === o.value"
              @click="enabledFilter = o.value"
            >{{ o.label }}<span class="fw-seg__n">{{ o.n }}</span></button>
          </div>
        </div>
        <button
          type="button"
          class="fw-square"
          :class="{ 'is-on': railVisible }"
          aria-label="详情面板"
          :aria-pressed="railVisible"
          title="显示 / 隐藏右侧详情栏"
          @click="railVisible = !railVisible"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
            <path d="M11.4 4.6v11" :fill="railVisible ? 'currentColor' : 'none'" class="fw-square__fill" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 统计带：静态汇总（取最近一次手动刷新的结果，不随时间变化） -->
    <div class="fw-stats" aria-label="防火墙规则统计">
      <div class="fw-stat is-accent">
        <i class="fw-stat__ico"><ReIcon name="Lock" :size="17" /></i>
        <div class="fw-stat__body">
          <span class="fw-stat__label">规则总数</span>
          <b class="fw-stat__value">{{ stats.total }}</b>
          <span class="fw-stat__sub">{{ hasFilter ? `筛选命中 ${filtered.length} 条` : '全部规则已载入' }}</span>
          <div class="fw-bar" aria-hidden="true">
            <i class="is-allow" :style="{ width: `${stats.allowPct}%` }"></i>
            <i class="is-deny" :style="{ width: `${stats.denyPct}%` }"></i>
            <i class="is-other" :style="{ width: `${stats.otherPct}%` }"></i>
          </div>
        </div>
      </div>
      <div class="fw-stat is-allow">
        <i class="fw-stat__ico"><ReIcon name="CircleCheck" :size="17" /></i>
        <div class="fw-stat__body">
          <span class="fw-stat__label">放行</span>
          <b class="fw-stat__value">{{ stats.allow }}</b>
          <span class="fw-stat__sub">占全部规则的 {{ stats.allowPct }}%</span>
        </div>
      </div>
      <div class="fw-stat is-deny">
        <i class="fw-stat__ico"><ReIcon name="CircleClose" :size="17" /></i>
        <div class="fw-stat__body">
          <span class="fw-stat__label">阻止</span>
          <b class="fw-stat__value">{{ stats.deny }}</b>
          <span class="fw-stat__sub">占全部规则的 {{ stats.denyPct }}%</span>
        </div>
      </div>
      <div class="fw-stat is-io">
        <i class="fw-stat__ico"><ReIcon :name="stats.hasEnabled ? 'SwitchButton' : 'QuestionFilled'" :size="17" /></i>
        <div class="fw-stat__body">
          <span class="fw-stat__label">{{ stats.hasEnabled ? '已停用' : '其他动作' }}</span>
          <b class="fw-stat__value">{{ stats.hasEnabled ? stats.off : stats.other }}</b>
          <span class="fw-stat__sub">{{ stats.hasEnabled ? `已启用 ${stats.on} 条` : (stats.other ? '未归入放行 / 阻止' : '全部归入放行 / 阻止') }}</span>
        </div>
      </div>
    </div>

    <div class="fw-body" :class="{ 'is-rail-hidden': !railVisible }">
      <div class="fw-tblarea">
        <div v-if="error && rows.length" class="fw-banner" role="alert">
          <ReIcon name="Warning" :size="14" />
          <span class="fw-banner__text" :title="error">刷新失败：{{ error }}</span>
          <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
        </div>
        <div v-if="error && !rows.length" class="fw-state">
          <ReErrorState
            type="error"
            title="防火墙规则读取失败"
            :description="error"
            retry-text="重试"
            :loading="loading"
            @retry="reload"
          />
        </div>
        <div v-else-if="!booted" class="fw-state">
          <ReErrorState type="loading" description="正在读取防火墙规则…" />
        </div>
        <div
          v-else
          class="fw-tablewrap"
          role="table"
          aria-label="防火墙规则列表"
          @click="onTableClick"
          @contextmenu="onTableCtx"
          @mouseover="onTableHover"
          @mouseout="onTableHoverOut"
          @scroll.passive="hideHoverPop"
        >
          <ReTable
            :data="tableData"
            :columns="reColumns"
            row-key="id"
            table-id="argus-firewall"
            border="none"
            :pagination="false"
            :toolbar="false"
            :row-height="28"
            :row-style="reRowStyle"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            :empty-text="emptyText"
          >
            <template v-for="c in cols" :key="`fcol-${c.key}`" #[`col-${c.key}`]="{ row }">
              <span v-if="c.key === 'rule'" class="fw-cell fw-cell--rule">
                <i class="fw-dot" :class="`is-${row.actKind}`" aria-hidden="true"></i>
                <b class="fw-rule-name" :title="row.rule">{{ row.rule }}</b>
                <span v-if="row.ruleSub" class="fw-rule-sub">{{ row.ruleSub }}</span>
              </span>
              <span v-else-if="c.key === 'dir'" class="fw-cell">
                <span class="fw-pill" :class="`is-${row.dirKind}`">{{ row.dirText }}</span>
              </span>
              <span v-else-if="c.key === 'act'" class="fw-cell">
                <span class="fw-act" :class="`is-${row.actKind}`">{{ row.actText }}</span>
              </span>
              <span v-else-if="c.key === 'enabled'" class="fw-cell">
                <span v-if="row.enableKind !== 'unknown'" class="fw-en" :class="`is-${row.enableKind}`"><i aria-hidden="true"></i>{{ row.enableText }}</span>
                <span v-else class="fw-muted">—</span>
              </span>
              <span
                v-else
                class="fw-cell"
                :class="{ 'is-muted': cellOf(row, c.key) === '—' }"
                :title="cellOf(row, c.key)"
              >{{ cellOf(row, c.key) }}</span>
            </template>
            <template v-for="c in cols" :key="`fhdr-${c.key}`" #[`hdr-${c.key}`]>
              <span class="fw-hd" :class="{ 'is-sort': sortKey === c.key }" :title="`点击按「${c.label}」排序`">
                {{ c.label }}<em v-if="sortKey === c.key" class="fw-sort">{{ sortDir === 'asc' ? '▲' : '▼' }}</em>
              </span>
            </template>
          </ReTable>
        </div>
      </div>

      <aside v-show="railVisible" class="fw-rail">
        <!-- 详情态：选中规则的完整字段 + 删除 / 复制 -->
        <template v-if="selectedRow">
          <header class="fw-detail__head">
            <i class="fw-detail__ico" :class="`is-${selectedRow.actKind}`">
              <ReIcon :name="selectedRow.actKind === 'deny' ? 'Lock' : 'Key'" :size="17" />
            </i>
            <div class="fw-detail__id">
              <b :title="selectedRow.rule">{{ selectedRow.rule }}</b>
              <span :title="selectedRow.chain || platformInfo.label">{{ platformInfo.label }}<template v-if="selectedRow.chain && selectedRow.chain !== selectedRow.rule"> · {{ selectedRow.chain }}</template></span>
            </div>
            <button type="button" class="fw-iconbtn" aria-label="关闭详情" title="关闭详情" @click="clearSelection">
              <ReIcon name="Close" :size="15" />
            </button>
          </header>
          <div class="fw-detail__badges">
            <span class="fw-pill" :class="`is-${selectedRow.dirKind}`">{{ selectedRow.dirText }}</span>
            <span class="fw-act" :class="`is-${selectedRow.actKind}`">{{ selectedRow.actText }}</span>
            <span v-if="selectedRow.enableKind !== 'unknown'" class="fw-en" :class="`is-${selectedRow.enableKind}`"><i aria-hidden="true"></i>{{ selectedRow.enableText }}</span>
            <span v-if="selectedRow.protocol" class="fw-tag">{{ selectedRow.protocol }}</span>
            <span v-if="selectedRow.port" class="fw-tag">端口 {{ selectedRow.port }}</span>
          </div>
          <p class="fw-tip">
            <b>规则说明</b>
            {{ selectedRow.actKind === 'deny' ? '匹配该规则的流量会被阻止 / 拒绝。' : selectedRow.actKind === 'allow' ? '匹配该规则的流量会被放行。' : '该规则的动作不是标准的放行 / 阻止，请结合原始字段核对。' }}
            实际生效顺序以目标机防火墙为准。
          </p>
          <section class="fw-sec">
            <h4>规则字段</h4>
            <dl class="fw-kv">
              <div v-for="f in detailFields(selectedRow)" :key="f.k">
                <dt>{{ f.k }}</dt>
                <dd :title="f.v">{{ f.v }}</dd>
              </div>
            </dl>
          </section>
          <section v-if="selectedRow.info" class="fw-sec">
            <h4>规则原文 / 附加条件</h4>
            <div class="fw-pre">{{ selectedRow.info }}</div>
          </section>
          <div class="fw-detail__acts">
            <ReButton
              icon="EditPen"
              :show-text="true"
              :disabled="!editTarget(selectedRow)"
              @click="openEdit(selectedRow)"
            >编辑规则</ReButton>
            <ReButton
              type="danger"
              icon="Delete"
              :show-text="true"
              :disabled="!deleteArgs(selectedRow)"
              :loading="deleting"
              @click="deleteRow(selectedRow)"
            >删除规则</ReButton>
            <ReButton class="fw-act-copy" icon="CopyDocument" :show-text="true" @click="copyRaw(selectedRow)">复制 JSON</ReButton>
          </div>
          <p v-if="!editTarget(selectedRow)" class="fw-hint">{{ editMissing(selectedRow) }}</p>
          <p v-if="!deleteArgs(selectedRow)" class="fw-hint">缺少删除所需的定位字段（{{ deleteMissing(selectedRow) }}），无法删除该规则。</p>
          <p v-else class="fw-hint">{{ deleteHint(selectedRow) }}</p>
        </template>

        <!-- 说明态：平台口径 + 操作提示 + 图例 -->
        <template v-else>
          <header class="fw-rail__head">
            <span class="fw-rail__title">平台说明</span>
            <button type="button" class="fw-iconbtn" aria-label="复制平台说明" title="复制平台说明" @click="copyPlatformNote">
              <ReIcon name="CopyDocument" :size="15" />
            </button>
          </header>
          <p class="fw-tip">
            <b>操作提示</b>
            单击规则查看详情，再次单击取消选中；右键打开操作菜单。本页不自动刷新，点右上角刷新按钮重新读取接口。
          </p>
          <div class="fw-plat">
            <div class="fw-plat__row"><span>当前平台</span><b>{{ platformInfo.label }}</b></div>
            <div class="fw-plat__row"><span>数据来源</span><b>{{ platformInfo.source }}</b></div>
            <div class="fw-plat__row"><span>新增方式</span><b>{{ platformInfo.add }}</b></div>
            <div class="fw-plat__row"><span>修改方式</span><b>{{ platformInfo.edit }}</b></div>
            <div class="fw-plat__row"><span>删除方式</span><b>{{ platformInfo.remove }}</b></div>
            <div class="fw-plat__row"><span>通道说明</span><b>{{ platformInfo.missing }}</b></div>
          </div>
          <section class="fw-sec">
            <h4>图例</h4>
            <div class="fw-legend">
              <span><i class="fw-pill is-in">入站</i>进入本机的规则</span>
              <span><i class="fw-pill is-out">出站</i>离开本机的规则</span>
              <span><i class="fw-act is-allow">放行</i>允许通过</span>
              <span><i class="fw-act is-deny">阻止</i>阻止 / 拒绝</span>
              <span><i class="fw-en is-on"><em aria-hidden="true"></em>已启用</i>状态列仅部分平台提供</span>
            </div>
          </section>
        </template>
      </aside>
    </div>

    <footer class="fw-foot">
      <span class="fw-foot__ver">规则 {{ stats.total }}</span>
      <span>放行 {{ stats.allow }}</span>
      <span>阻止 {{ stats.deny }}</span>
      <span v-if="stats.hasEnabled">已启用 {{ stats.on }} · 已停用 {{ stats.off }}</span>
      <span>平台 {{ platformInfo.label }}</span>
      <span class="fw-foot__right">
        <span class="fw-foot__updated" :title="updatedFull">{{ updatedText }}</span>
        <span class="fw-foot__live"><i aria-hidden="true"></i>手动刷新</span>
      </span>
    </footer>

    <ArgusHoverPop
      :show="!!hoverPop"
      :x="hoverPop?.x ?? 0"
      :y="hoverPop?.y ?? 0"
      :title="hoverTitle"
      :tag="hoverPop?.row.chain && hoverPop.row.chain !== DASH ? hoverPop.row.chain : ''"
      :fields="hoverFields"
      :message="hoverMessage"
    />

    <!-- 行右键菜单 -->
    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="236"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />

    <!-- 新增 / 编辑规则弹窗 -->
    <ReDialog
      v-model="addOpen"
      :title="dialogTitle"
      width="600px"
      append-to-body
      destroy-on-close
      class="fw-add-dialog"
    >
      <div class="fw-form">
        <template v-if="showNameField">
          <span class="fw-form__label">规则名</span>
          <div class="fw-form__ctl">
            <ReInput
              v-model="form.name"
              :placeholder="isEdit ? '规则显示名（可改名）' : '如 允许 Web 入站（Windows 下为规则显示名）'"
              clearable
              aria-label="规则名"
            />
          </div>
        </template>
        <template v-else>
          <span class="fw-form__label">定位</span>
          <div class="fw-form__ctl fw-form__locator" :title="editLocatorText">{{ editLocatorText }}</div>
        </template>

        <span class="fw-form__label">方向</span>
        <div class="fw-form__ctl">
          <div class="fw-seg" role="group" aria-label="规则方向">
            <button
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': form.direction === 'in' }"
              :aria-pressed="form.direction === 'in'"
              @click="form.direction = 'in'"
            >入站</button>
            <button
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': form.direction === 'out' }"
              :aria-pressed="form.direction === 'out'"
              @click="form.direction = 'out'"
            >出站</button>
          </div>
        </div>

        <span class="fw-form__label">动作</span>
        <div class="fw-form__ctl">
          <div class="fw-seg" role="group" aria-label="规则动作">
            <button
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': form.action === 'allow' }"
              :aria-pressed="form.action === 'allow'"
              @click="form.action = 'allow'"
            >放行</button>
            <button
              type="button"
              class="fw-seg__btn"
              :class="{ 'is-on': form.action === 'block' }"
              :aria-pressed="form.action === 'block'"
              @click="form.action = 'block'"
            >阻止</button>
          </div>
        </div>

        <span class="fw-form__label">协议</span>
        <div class="fw-form__ctl">
          <el-select v-model="form.protocol" aria-label="协议" class="fw-form__select">
            <ReOption :label="protocolAnyLabel" value="any" />
            <ReOption label="TCP" value="tcp" />
            <ReOption label="UDP" value="udp" />
          </el-select>
        </div>

        <span class="fw-form__label">本地端口</span>
        <div class="fw-form__ctl">
          <ReInput
            v-model="form.localPort"
            :placeholder="portPlaceholder"
            clearable
            aria-label="本地端口"
          />
        </div>

        <template v-if="showProgram">
          <span class="fw-form__label">程序路径</span>
          <div class="fw-form__ctl">
            <ReInput
              v-model="form.program"
              :placeholder="programPlaceholder"
              clearable
              aria-label="程序路径"
            />
          </div>
        </template>

        <template v-if="showEnabledField">
          <span class="fw-form__label">启用状态</span>
          <div class="fw-form__ctl">
            <el-select v-model="form.enabled" aria-label="启用状态" class="fw-form__select">
              <ReOption label="不修改" value="keep" />
              <ReOption label="启用" value="true" />
              <ReOption label="停用" value="false" />
            </el-select>
          </div>
        </template>
      </div>
      <p class="fw-form__note">
        <ReIcon name="InfoFilled" :size="13" />
        <span>{{ addNote }}</span>
      </p>
      <template #footer>
        <ReButton @click="addOpen = false">取消</ReButton>
        <ReButton type="primary" :loading="saving" @click="submitForm">{{ submitLabel }}</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped lang="scss">
.fw {
  /* 组件只嵌在主机资产右侧工作区页签里，宽度随左栏/底栏变化：用容器查询按自身宽度自适应 */
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.35;
}

/* ---------------- 顶栏 ---------------- */
.fw-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 46px;
  padding: 6px 12px 0;
  background: var(--bg-container);
}
.fw-head__id { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1 1 auto; }
.fw-head__title {
  margin: 0;
  max-width: 46%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--text-primary);
}
.fw-head__meta { flex: 0 0 auto; font-size: 13px; color: var(--text-tertiary); }
.fw-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: center;
  height: 22px;
  padding: 0 9px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
}
.fw-chip i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-accent); }
.fw-chip.is-linux i { background: var(--argus-io); }
.fw-chip.is-macos i { background: var(--argus-mem); }
.fw-chip.is-other i { background: var(--text-tertiary); }
.fw-head__acts { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.fw-updated { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }

/* ---------------- 工具条 ---------------- */
.fw-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 42px;
  padding: 4px 12px 6px;
  background: var(--bg-container);
}
.fw-search {
  position: relative;
  flex: 0 1 460px;
  min-width: 220px;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: var(--bg-container);
  color: var(--text-tertiary);
}
.fw-search.is-focus {
  border-color: var(--brand-500);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-500) 24%, transparent);
}
.fw-search__ico { flex: 0 0 auto; }
.fw-search__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: 12.5px;
}
.fw-search__input::placeholder { color: var(--text-tertiary); }
.fw-search__kbd {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--border-default);
  border-radius: 4px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font: 11px/1.4 inherit;
}
.fw-search__clear {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}
.fw-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }

.fw-filters {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 12px;
  min-width: 0;
}
.fw-fgrp { display: inline-flex; align-items: center; gap: 6px; }
.fw-fgrp__label { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.fw-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.fw-seg__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.fw-seg__btn:hover { color: var(--text-primary); }
.fw-seg__btn.is-on {
  background: var(--bg-container);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
}
.fw-seg__n { font-size: 10px; font-weight: 400; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.fw-square {
  display: grid;
  place-items: center;
  width: 34px;
  height: 30px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-container);
  color: var(--text-secondary);
  cursor: pointer;
}
.fw-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.fw-square:hover { color: var(--text-primary); }
.fw-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.fw-square.is-on .fw-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }

/* ---------------- 静态统计带 ---------------- */
.fw-stats {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.fw-stat {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 78px;
  padding: 10px 14px 8px;
  border-right: 1px solid var(--border-subtle);
  color: var(--argus-accent);
  overflow: hidden;
}
.fw-stat:last-child { border-right: 0; }
.fw-stat.is-allow { color: var(--argus-net); }
.fw-stat.is-deny { color: var(--argus-danger); }
.fw-stat.is-io { color: var(--argus-io); }
.fw-stat__ico {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  margin-top: 2px;
  border-radius: 9px;
  background: color-mix(in srgb, currentColor 13%, transparent);
  font-style: normal;
}
.fw-stat__body { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.fw-stat__label { font-size: 11px; color: var(--text-secondary); }
.fw-stat__value {
  margin-top: 1px;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.fw-stat__sub {
  margin-top: 1px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-tertiary);
}
.fw-bar {
  display: flex;
  height: 5px;
  margin-top: 6px;
  border-radius: 999px;
  background: var(--border-subtle);
  overflow: hidden;
}
.fw-bar i { display: block; height: 100%; }
.fw-bar .is-allow { background: var(--argus-net); }
.fw-bar .is-deny { background: var(--argus-danger); }
.fw-bar .is-other { background: var(--argus-io); }

/* ---------------- 主体：左表 + 右栏 ---------------- */
.fw-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
}
.fw-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.fw-body.is-rail-hidden > .fw-rail { display: none; }

.fw-tblarea {
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--bg-container);
}
.fw-banner {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 10px 0;
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle));
  border-radius: 8px;
  background: color-mix(in srgb, var(--argus-danger) 8%, var(--bg-container));
  color: var(--argus-danger);
  font-size: 12px;
}
.fw-banner__text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fw-state {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  overflow: auto;
}
.fw-state > * { width: 100%; max-width: 560px; }

.fw-tablewrap {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 10px;
  background: var(--bg-container);
  /* vxe 主题变量：表头与背景同色、行悬停色走 koi 令牌 */
  --vxe-table-header-background-color: var(--bg-container);
  --vxe-table-header-font-color: var(--text-secondary);
  --vxe-table-body-background-color: var(--bg-container);
  --vxe-table-row-hover-background-color: var(--bg-hover);
  --vxe-table-row-strip-background-color: var(--bg-container);
  --vxe-table-border-color: var(--border-subtle);
  --vxe-table-font-size: 12px;
  font-size: 12px;
  color: var(--text-primary);
}
.fw-tablewrap :deep(.re-table) { flex: 1 1 auto; min-height: 0; background: var(--bg-container); }
.fw-tablewrap :deep(.vxe-table) { font-size: 12px; color: var(--text-primary); background: var(--bg-container); }
.fw-tablewrap :deep(.vxe-table--header-wrapper),
.fw-tablewrap :deep(.vxe-table--header) { background: var(--bg-container); }
.fw-tablewrap :deep(.vxe-header--column) {
  height: 36px;
  padding: 0;
  background-color: var(--bg-container);
  border-right-color: var(--bg-container);
  border-left-color: var(--bg-container);
  border-bottom: 0;
  cursor: pointer;
  user-select: none;
}
.fw-tablewrap :deep(.vxe-header--column .vxe-cell) {
  height: 36px;
  padding: 0 8px;
  display: flex;
  align-items: center;
}
/* 列宽拖拽手柄（vxe 原生）：拖拽热区保留，压线（分隔竖线）透明 */
.fw-tablewrap :deep(.vxe-cell--col-resizable) { border-color: transparent; background: transparent; }
.fw-tablewrap :deep(.re-table .vxe-table .vxe-cell--col-resizable::before),
.fw-tablewrap :deep(.re-table .vxe-table .vxe-cell--col-resizable::after) { background-color: transparent; }
.fw-tablewrap :deep(.vxe-cell--col-resizable:hover),
.fw-tablewrap :deep(.vxe-cell--col-resizable.active) { background: color-mix(in srgb, var(--brand-500) 26%, transparent); }

.fw-tablewrap :deep(.vxe-body--row) { height: 28px; background-color: var(--bg-container); cursor: default; }
.fw-tablewrap :deep(.vxe-body--row:hover),
.fw-tablewrap :deep(.vxe-table--render-default .vxe-body--row.row--hover) { background-color: var(--bg-hover); }
.fw-tablewrap :deep(.vxe-body--column) { padding: 0; height: 28px; background-color: transparent; }
.fw-tablewrap :deep(.vxe-body--column .vxe-cell) { height: 28px; padding: 0 8px; line-height: 28px; }
.fw-tablewrap :deep(.vxe-body--column .vxe-cell--wrapper) { display: block; width: 100%; overflow: hidden; }

.fw-hd {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}
.fw-hd.is-sort { color: var(--text-primary); }
.fw-sort { margin-left: 3px; font-size: 9px; font-style: normal; color: var(--brand-500); }

.fw-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  margin: 0 -8px;
  padding: 0 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 12px;
  color: var(--text-primary);
  box-sizing: border-box;
}
.fw-cell > :only-child { min-width: 0; }
.fw-cell.is-muted { color: var(--text-tertiary); }
.fw-cell--rule { gap: 6px; }
.fw-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary); }
.fw-dot.is-allow { background: var(--argus-net); }
.fw-dot.is-deny { background: var(--argus-danger); }
.fw-dot.is-other { background: var(--argus-io); }
.fw-rule-name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.fw-rule-sub { flex: 0 0 auto; font-size: 11px; color: var(--text-tertiary); }

.fw-pill {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  font-style: normal;
}
.fw-pill.is-in { color: var(--argus-cpu); border-color: color-mix(in srgb, var(--argus-cpu) 30%, transparent); background: color-mix(in srgb, var(--argus-cpu) 10%, transparent); }
.fw-pill.is-out { color: var(--argus-net); border-color: color-mix(in srgb, var(--argus-net) 30%, transparent); background: color-mix(in srgb, var(--argus-net) 10%, transparent); }
.fw-pill.is-forward { color: var(--argus-mem); border-color: color-mix(in srgb, var(--argus-mem) 30%, transparent); background: color-mix(in srgb, var(--argus-mem) 10%, transparent); }
.fw-pill.is-unknown { color: var(--text-tertiary); }

.fw-act { font-size: 12px; font-weight: 500; white-space: nowrap; color: var(--text-secondary); font-style: normal; }
.fw-act.is-allow { color: var(--argus-net); }
.fw-act.is-deny { color: var(--argus-danger); }
.fw-act.is-other { color: var(--argus-io); }
.fw-act.is-unknown { color: var(--text-tertiary); }

.fw-en { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; white-space: nowrap; color: var(--text-secondary); font-style: normal; }
.fw-en > i, .fw-en > em { width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary); flex: 0 0 auto; }
.fw-en.is-on { color: var(--text-primary); }
.fw-en.is-on > i, .fw-en.is-on > em { background: var(--argus-net); }
.fw-en.is-off { color: var(--text-secondary); }
.fw-muted { color: var(--text-tertiary); }

.fw-tag {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}

/* ---------------- 右栏 ---------------- */
.fw-rail {
  align-self: stretch;
  min-height: 0;
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 12px 0;
  border-left: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.fw-rail__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex: 0 0 auto; }
.fw-rail__title { font-size: 14px; font-weight: 600; }
.fw-iconbtn {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.fw-iconbtn:hover { background: var(--bg-hover); color: var(--text-primary); }

.fw-detail__head { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.fw-detail__ico {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  color: var(--argus-net);
  background: color-mix(in srgb, currentColor 13%, transparent);
  font-style: normal;
}
.fw-detail__ico.is-deny { color: var(--argus-danger); }
.fw-detail__ico.is-other { color: var(--argus-io); }
.fw-detail__ico.is-unknown { color: var(--text-tertiary); }
.fw-detail__id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.fw-detail__id b {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-detail__id span {
  font-size: 11px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-detail__badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; }

.fw-tip {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.55;
}
.fw-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }

.fw-plat { display: flex; flex-direction: column; gap: 2px; flex: 0 0 auto; }
.fw-plat__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  border-bottom: 1px dashed var(--border-subtle);
}
.fw-plat__row:last-child { border-bottom: 0; }
.fw-plat__row span { flex: 0 0 auto; font-size: 11px; color: var(--text-tertiary); }
.fw-plat__row b { font-size: 11px; font-weight: 500; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }

.fw-sec { flex: 0 0 auto; }
.fw-sec h4 { margin: 0 0 4px; font-size: 12px; font-weight: 600; color: var(--text-primary); }
.fw-kv { margin: 0; display: flex; flex-direction: column; gap: 3px; }
.fw-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 1px 0; }
.fw-kv dt { flex: 0 0 auto; color: var(--text-tertiary); font-size: 12px; }
.fw-kv dd {
  margin: 0;
  font-size: 12px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}
.fw-pre {
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-family: var(--font-family-mono, monospace);
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  max-height: 110px;
  overflow: auto;
  white-space: pre-wrap;
}
.fw-legend { display: flex; flex-direction: column; gap: 5px; }
.fw-legend > span { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-secondary); }
.fw-legend i { flex: 0 0 auto; }

.fw-detail__acts {
  position: sticky;
  bottom: 0;
  z-index: 2;
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: auto -12px 0;
  padding: 10px 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.fw-detail__acts > * { min-width: 0; }
.fw-detail__acts :deep(.fw-act-copy) { grid-column: 1 / -1; }
.fw-hint {
  flex: 0 0 auto;
  margin: -4px 0 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.fw-hint:last-child { padding-bottom: 10px; }

/* ---------------- 底栏 ---------------- */
.fw-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 16px;
  height: 34px;
  padding: 0 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
}
.fw-foot__ver { color: var(--text-tertiary); }
.fw-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.fw-foot__updated { color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.fw-foot__live { display: inline-flex; align-items: center; gap: 5px; color: var(--text-secondary); }
.fw-foot__live i { width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary); }

/* ---------------- 新增规则弹窗 ---------------- */
.fw-form {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  align-items: center;
  gap: 12px 14px;
}
.fw-form__label { font-size: 12.5px; color: var(--text-tertiary); white-space: nowrap; }
.fw-form__ctl { min-width: 0; display: flex; align-items: center; gap: 8px; }
.fw-form__locator {
  flex: 1 1 auto;
  min-height: 32px;
  padding: 0 10px;
  border: 1px dashed var(--border-default);
  border-radius: 6px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-form__ctl > :deep(.el-select),
.fw-form__select { flex: 1 1 auto; width: 100%; }
/* ReInput(el 布局) 根节点是 display:contents，真正的 flex 子项是内层 span.re-input__history-anchor：
   不把它撑满时 el-input 只按默认宽度渲染，在 600px 弹窗里右侧空出一大截且占位符被截断 */
.fw-form__ctl :deep(.re-input__history-anchor) { flex: 1 1 auto; width: 100%; min-width: 0; }
.fw-form__ctl :deep(.el-input),
.fw-form__ctl :deep(.el-textarea) { width: 100%; }
.fw-form__note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 14px 0 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11.5px;
  line-height: 1.55;
}
.fw-form__note :deep(svg),
.fw-form__note :deep(.re-icon) { flex: 0 0 auto; margin-top: 2px; color: var(--text-tertiary); }

/* ---------------- 响应式（按组件自身宽度，不按视口：主机资产工作区页签在 1440 视口下也只有约 920px 宽） ---------------- */
@container (max-width: 1020px) {
  /* 窄容器：搜索框独占一行，筛选与详情栏开关落到第二行，避免筛选组被挤成两行悬在搜索框右侧 */
  .fw-toolbar { flex-wrap: wrap; row-gap: 6px; padding-bottom: 8px; }
  .fw-search { flex: 1 1 100%; }
  .fw-filters { margin-left: 0; flex: 1 1 100%; justify-content: flex-start; }
}
@container (max-width: 840px) {
  .fw-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fw-stat:nth-child(2) { border-right: 0; }
  .fw-stat:nth-child(-n + 2) { border-bottom: 1px solid var(--border-subtle); }
  .fw-head { flex-wrap: wrap; }
  .fw-head__title { max-width: 60%; }
}
@container (max-width: 620px) {
  .fw-stats { grid-template-columns: minmax(0, 1fr); }
  .fw-stat { border-right: 0; border-bottom: 1px solid var(--border-subtle); }
  .fw-stat:last-child { border-bottom: 0; }
  .fw-form { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .fw-foot { gap: 10px; }
}
@media (max-width: 900px) {
  /* 视口本身很窄时主从左右分栏放不下：详情栏改为堆到表格下方，不再挤压表格宽度 */
  .fw-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .fw-body.is-rail-hidden { grid-template-rows: minmax(0, 1fr); }
  .fw-rail { height: auto; max-height: 46%; border-left: 0; border-top: 1px solid var(--border-subtle); padding-bottom: 0; }
}
</style>
