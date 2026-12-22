<script setup lang="ts">
/**
 * 主机进程页 —— 按 Argus 进程页截图复刻（整页只有这一块：没有页签、没有读数带）。
 *
 * <p>版式对照参考图：搜索框（Ctrl+F、多关键字 `|` 分隔）、右上「按应用 / 进程树 / 列表」三态布局、
 * 关注（★）、隐藏系统组件（眼）、详细信息面板（分栏）三个开关；五张带面积阴影的平滑实时图卡片；
 * 表头每列带全机合计、可拖拽列宽、右键排序 / 隐藏列 / 选择列 / 自动宽度 / 全宽 / 恢复默认列；
 * 行高 28 / 表头 48 / 右侧 336px「本机配置 / 进程详情」栏 / 底栏 34。</p>
 *
 * <p>颜色阈值：CPU / 内存单元格的背景色与阈值可在表头右键「颜色阈值…」里配置（存 localStorage）。
 * 数据口径：列表 `/ms/system/processes`；全机合计来自 `/ms/server/host/profile/{id}`（HostProfile.info）；
 * 磁盘读写 KB/s 由两次采样之差算出（后端只给累计字节）。后端没有的通道一律「—」并置灰说明，不拿 0 冒充。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { confirmThen, message } from '@repo/core';
import { getUserInfo } from '@repo/utils';
import { Cpu, Coin, Files, Connection, Monitor } from '@element-plus/icons-vue';
import ReButton from '@repo/ui/re-button';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReTable, { type ReTableColumn, type ReTableContextMenuProvider } from '@repo/ui/re-table';
import ArgusHoverPop from './ArgusHoverPop.vue';
import {
  fetchProcessChildren,
  fetchProcessDetail,
  fetchProcessHandles,
  fetchProcessModules,
  fetchProcessThreads,
  fetchProcesses,
  killProcess,
  controlProcess,
  setProcessPriority,
  type ProcessDetailInfo,
  type ProcessHandleInfo,
  type ProcessInfo,
  type ProcessModuleInfo,
  type ProcessPriority,
  type ThreadInfo,
} from '../../api/hostRuntime';
import { fetchHostProfileSection, sectionRows } from '../../api/hostProfile';
import { fmtMb, fmtRate, fmtUptime } from './perf-detail/model';
import type { HostSpec } from './ProcessHostSpec.vue';

/** 全机口径（详情接口 `/ms/server/host/profile/{id}` 的 info 精选字段） */
export interface WholeMachine {
  cpuPercent: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  /** 整机内存占用百分比（后端 `info.memoryUsage` 直接给，缺省时按 used/total 算） */
  memPercent: number | null;
  cachedBytes: number | null;
  pagefileUsedMb: number | null;
  pagefileTotalMb: number | null;
  uptimeSec: number | null;
  threadCount: number | null;
  handleCount: number | null;
  processCount: number | null;
  gpuPercent: number | null;
  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  netRxKb: number | null;
  netTxKb: number | null;
  /** 以下来自 HostInfoVO（整机实时指标卡第三行的小字数据；通道没取到时为 null） */
  cpuFreqMhz?: number | null;
  cpuTempC?: number | null;
  cpuPowerW?: number | null;
  gpuTempC?: number | null;
  gpuPowerW?: number | null;
  networkPercent?: number | null;
}

/** 历史样本（一次性取，用于给顶部图表补足时间轴；之后由推送追加） */
export interface HistoryPointLite {
  cpuPercent: number | null;
  memPercent: number | null;
  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  netRxKb: number | null;
  netTxKb: number | null;
  gpuPercent?: number | null;
}

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  spec?: HostSpec | null;
  whole?: WholeMachine | null;
  /** 后端推送计数：进程/全机分区到达一次加一，页面据此重取（前端不再自建定时器） */
  pushTick?: number;
  /** 历史样本：进页面时给顶部图表铺底 */
  history?: HistoryPointLite[] | null;
}>(), { hostId: null, hostName: '', spec: null, whole: null, pushTick: 0, history: null });

/* ---------------- 状态 ---------------- */

const rows = ref<ProcessInfo[]>([]);
const total = ref(0);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const keyword = ref('');
const searchFocus = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);
/** 布局：按应用 / 进程树 / 列表（参考图右上三个布局按钮）+ 磁盘（按进程的磁盘 I/O 视图，复用进程页 UI） */
const viewMode = ref<'app' | 'tree' | 'list' | 'disk'>('app');
const collapsed = ref<Set<string>>(new Set());
const selectedPid = ref<number | null>(null);
/** 多选（Ctrl+单击增删，Shift+单击连选；右键菜单据此显示「结束所选的 N 个进程」） */
const selectedPids = ref<Set<number>>(new Set());
/** 隐藏 Windows 系统组件（参考图「眼」按钮） */
const hideSystem = ref(false);
/** 仅显示关注的进程（参考图 ★ 按钮） */
const onlyWatched = ref(false);
/** 详细信息面板：始终显示 / 选中进程时显示 / 隐藏（参考图分栏按钮） */
const panelMode = ref<'always' | 'selected' | 'hidden'>('always');
/** 关注的进程：按 exe 小写名存 localStorage（每台主机一份） */
const watched = ref<Set<string>>(new Set());
/** 本地记下的已暂停 PID（后端进程行不含暂停态，仅用来切换「暂停 / 恢复」文案） */
const suspendedPids = ref<Set<number>>(new Set());

/** 表头排序：点一次切换升降序 */
type SortKey = 'name' | 'pid' | 'cpu' | 'mem' | 'read' | 'write' | 'io' | 'gpu' | 'net' | 'threads' | 'handles';
const sortKey = ref<SortKey>('mem');
const sortDir = ref<'asc' | 'desc'>('desc');

/** Windows 系统进程名单（隐藏系统组件时排除；统一去掉 .exe 小写比对） */
const SYSTEM_PROCS = new Set([
  'system', 'idle', 'registry', 'memory compression', 'smss', 'csrss', 'wininit',
  'services', 'lsass', 'winlogon', 'fontdrvhost', 'dwm', 'svchost',
  'spoolsv', 'sihost', 'taskhostw', 'runtimebroker', 'dllhost',
  'conhost', 'msmpeng', 'msmpengnissrv', 'searchindexer', 'wmiprvse',
  'securityhealthservice', 'securityhealthsystray', 'ctfmon', 'explorer',
]);

const route = useRoute();
const emit = defineEmits<{
  /** 请求宿主导航到同一主机的「历史」工作区页签（不跳独立路由） */
  (e: 'open-history'): void;
}>();

/** 打开同一主机的历史页：交给宿主（主机资产打开历史页签 / 独立页跳资产深链） */
function openHistory(): void {
  const id = Number(route.params.id) || Number(route.query.hostId) || props.hostId || 0;
  if (!id) {
    message.warning('缺少主机标识，无法打开历史记录');
    return;
  }
  emit('open-history');
}

/** 每行的派生速率（KB/s）：后端只给累计字节，用两次采样差值算 */
interface RowRate { readKb: number; writeKb: number; netKb: number; measured: boolean }
const rates = ref<Map<number, RowRate>>(new Map());
let prevSample = new Map<number, { read: number; write: number; at: number }>();
/** 每个进程自进入页面以来的读写速率样本累计（磁盘视图「平均读取/写入/总速率」的来源） */
interface IoAvg { readKb: number; writeKb: number; n: number }
let ioAccum = new Map<number, IoAvg>();
/** 累计样本落在普通 Map 上，靠这个计数触发磁盘视图重算 */
const ioAvgTick = ref(0);

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function memMb(r: ProcessInfo): number {
  const bytes = toNum(r.memoryBytes);
  return bytes > 0 ? bytes / 1048576 : toNum(r.memory);
}
function exeName(r: ProcessInfo): string {
  const name = String(r.name ?? '').trim();
  if (name) return name;
  const m = String(r.command ?? '').match(/([^\\/]+\.exe)/i);
  return m ? m[1] : '';
}
function appOf(r: ProcessInfo): string {
  const exe = exeName(r);
  return exe.replace(/\.exe$/i, '') || exe || '未知进程';
}
function threadOf(r: ProcessInfo): number | null {
  const v = r.threads ?? r.threadCount;
  if (v == null) return null;
  const n = toNum(v);
  return n < 0 ? null : n;
}
function gpuOf(r: ProcessInfo): number | null {
  const v = r.gpuPercent;
  return typeof v === 'number' && v >= 0 ? v : null;
}
function handleOf(r: ProcessInfo): number | null {
  const v = (r as Record<string, unknown>).handleCount;
  return typeof v === 'number' && v >= 0 ? v : null;
}
function rateOf(r: ProcessInfo): RowRate {
  return rates.value.get(r.pid) ?? { readKb: 0, writeKb: 0, netKb: 0, measured: false };
}
function pctText(value: number | null | undefined): string {
  return value == null ? '—' : `${Math.round(value)}%`;
}
function countText(value: number | null | undefined): string {
  return value == null ? '—' : Number(value).toLocaleString();
}
function rateText(kb: number, measured = false): string {
  return kb > 0 || measured ? fmtRate(kb) : '—';
}
function memText(mb: number): string {
  return fmtMb(mb);
}
function bytesText(bytes: unknown): string {
  const v = Number(bytes);
  return bytes == null || !Number.isFinite(v) || v < 0 ? '—' : fmtMb(v / 1048576);
}

/* ---------------- 取数 ---------------- */

async function load(silent = false): Promise<void> {
  const hid = props.hostId;
  if (!hid) {
    rows.value = [];
    total.value = 0;
    booted.value = true;
    error.value = '';
    return;
  }
  if (!silent) loading.value = true;
  error.value = '';
  try {
    // 快接口先出表（/ms/system/processes 约 1s）；慢的分区接口随后把 IO/线程/句柄/GPU 补上
    const quick = await fetchProcesses({ hostId: hid, page: 1, pageSize: 200, sortBy: 'memory', sortOrder: 'desc' });
    const quickList = Array.isArray(quick?.list) ? quick.list : [];
    if (quickList.length) {
      rows.value = quickList;
      total.value = toNum(quick?.total) || quickList.length;
      booted.value = true;
      loading.value = false;
    }

    try {
      const res = await fetchHostProfileSection(hid, 'processes', 1, 200);
      const rich: ProcessInfo[] = sectionRows(res) as ProcessInfo[];
      const list: ProcessInfo[] = rich.length ? rich : quickList;
      const resTotal = (res as { total?: number } | null)?.total;
      const at = Date.now();
      const next = new Map<number, RowRate>();
      for (const r of list) {
        const prev = prevSample.get(r.pid);
        const readBytes = toNum(r.ioReadBytes);
        const writeBytes = toNum(r.ioWriteBytes);
        let readKb = 0;
        let writeKb = 0;
        const measured = !!prev && at - prev.at >= 200;
        if (measured) {
          const dt = (at - prev.at) / 1000;
          readKb = Math.max(0, (readBytes - prev.read) / 1024 / dt);
          writeKb = Math.max(0, (writeBytes - prev.write) / 1024 / dt);
        }
        next.set(r.pid, { readKb, writeKb, netKb: toNum(r.networkRxKb) + toNum(r.networkTxKb), measured });
        // 磁盘视图的平均速率：每个有效采样周期（有上一次累计值）累加一次差值速率
        const acc = ioAccum.get(r.pid) ?? { readKb: 0, writeKb: 0, n: 0 };
        if (prev) {
          acc.readKb += readKb;
          acc.writeKb += writeKb;
          acc.n += 1;
        }
        ioAccum.set(r.pid, acc);
      }
      prevSample = new Map(list.map(r => [r.pid, { read: toNum(r.ioReadBytes), write: toNum(r.ioWriteBytes), at }]));
      rates.value = next;
      ioAvgTick.value += 1;
      rows.value = list;
      total.value = toNum(resTotal) || list.length;
    } catch {
      // 富字段分区失败或超时：保留快接口的进程行，不把整表打成错误
    }
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : '网络异常或服务暂不可用';
  } finally {
    loading.value = false;
    booted.value = true;
  }
}

/** 推送到达：静默重取进程列表（不闪骨架、不打扰选中态） */
watch(() => props.pushTick, () => {
  void load(true);
  if (selectedPid.value != null) void loadDetail(selectedPid.value);
});

watch(() => props.hostId, () => {
  prevSample = new Map();
  rates.value = new Map();
  ioAccum = new Map();
  ioAvgTick.value = 0;
  booted.value = false;
  selectedPid.value = null;
  selectedPids.value = new Set();
  suspendedPids.value = new Set();
  loadWatch();
  loadCols();
  void load();
});

/* ---------------- 关注名单（localStorage） ---------------- */

const watchStorageKey = computed(() => `argus:process-watch:${props.hostId ?? 0}`);

function loadWatch(): void {
  try {
    const raw = localStorage.getItem(watchStorageKey.value);
    const arr = raw ? JSON.parse(raw) : [];
    watched.value = new Set(Array.isArray(arr) ? arr.map((x: unknown) => String(x).toLowerCase()) : []);
  } catch {
    watched.value = new Set();
  }
}
function saveWatch(): void {
  try {
    localStorage.setItem(watchStorageKey.value, JSON.stringify([...watched.value]));
  } catch { /* 存不了只是不持久化，不影响本次会话 */ }
}
function watchKeyOf(r: ViewRow): string {
  return (r.exe || r.label).toLowerCase();
}
function isWatched(r: ViewRow): boolean {
  return watched.value.has(watchKeyOf(r));
}
function toggleWatch(list: ViewRow[]): void {
  if (!list.length) return;
  const next = new Set(watched.value);
  const allWatched = list.every(r => next.has(watchKeyOf(r)));
  for (const r of list) {
    const k = watchKeyOf(r);
    if (allWatched) next.delete(k);
    else next.add(k);
  }
  watched.value = next;
  saveWatch();
  message.success(allWatched ? '已从关注移除' : '已添加到关注');
}

/* ---------------- 视图模型 ---------------- */

interface ViewRow {
  pid: number;
  ppid: number;
  label: string;
  exe: string;
  cpu: number;
  memMb: number;
  readKb: number;
  writeKb: number;
  netKb: number;
  measured: boolean;
  gpu: number | null;
  threads: number | null;
  handles: number | null;
  raw: ProcessInfo;
}
interface Totals {
  cpu: number;
  memMb: number;
  readKb: number;
  writeKb: number;
  netKb: number;
  measured: boolean;
  gpu: number | null;
  threads: number | null;
  handles: number | null;
}
interface ViewGroup { key: string; title: string; exe: string; rows: ViewRow[]; totals: Totals }

function viewRowOf(r: ProcessInfo): ViewRow {
  const rate = rateOf(r);
  const raw = r as Record<string, unknown>;
  const exe = exeName(r);
  return {
    pid: r.pid,
    ppid: toNum(raw.ppid ?? raw.parentPid),
    label: String(r.description || exe || appOf(r)),
    exe,
    cpu: toNum(r.cpu),
    memMb: memMb(r),
    readKb: rate.readKb,
    writeKb: rate.writeKb,
    netKb: rate.netKb,
    measured: rate.measured,
    gpu: gpuOf(r),
    threads: threadOf(r),
    handles: handleOf(r),
    raw: r,
  };
}
function sumOf(list: ViewRow[], fn: (r: ViewRow) => number): number {
  return list.reduce((acc, r) => acc + fn(r), 0);
}
function totalsOf(list: ViewRow[]): Totals {
  const anyGpu = list.some(r => r.gpu != null);
  const anyThread = list.some(r => r.threads != null);
  const anyHandle = list.some(r => r.handles != null);
  return {
    cpu: sumOf(list, r => r.cpu),
    memMb: sumOf(list, r => r.memMb),
    readKb: sumOf(list, r => r.readKb),
    writeKb: sumOf(list, r => r.writeKb),
    netKb: sumOf(list, r => r.netKb),
    measured: list.some(r => r.measured),
    gpu: anyGpu ? sumOf(list, r => r.gpu ?? 0) : null,
    threads: anyThread ? sumOf(list, r => r.threads ?? 0) : null,
    handles: anyHandle ? sumOf(list, r => r.handles ?? 0) : null,
  };
}

function isSystemRow(r: ViewRow): boolean {
  const bare = (s: string): string => s.toLowerCase().replace(/\.exe$/i, '').trim();
  const exe = bare(r.exe || appOf(r.raw));
  const app = bare(appOf(r.raw));
  for (const name of SYSTEM_PROCS) {
    if (exe === name || app === name) return true;
  }
  return false;
}
function sortValueOf(r: ViewRow, key: SortKey): number | string {
  switch (key) {
    case 'name': return r.label.toLowerCase();
    case 'pid': return r.pid;
    case 'cpu': return r.cpu;
    case 'mem': return r.memMb;
    case 'read': return r.readKb;
    case 'write': return r.writeKb;
    case 'io': return r.readKb + r.writeKb;
    case 'gpu': return r.gpu ?? -1;
    case 'net': return r.netKb;
    case 'threads': return r.threads ?? -1;
    default: return r.handles ?? -1;
  }
}
function compareRows(a: ViewRow, b: ViewRow): number {
  const av = sortValueOf(a, sortKey.value);
  const bv = sortValueOf(b, sortKey.value);
  const base = typeof av === 'string' && typeof bv === 'string'
    ? av.localeCompare(bv)
    : Number(av) - Number(bv);
  return sortDir.value === 'asc' ? base : -base;
}
/** 表头点击：同列切升降序，换列按该列降序起 */
function toggleSort(key: SortKey): void {
  if (sortKey.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
  else {
    sortKey.value = key;
    sortDir.value = 'desc';
  }
}

/** 搜索词：多关键字用 `|` 分隔，任一命中即可（对应参考图里 node.exe|java.exe|chrome.exe|powershell.exe） */
const searchTerms = computed<string[]>(() => keyword.value
  .split('|')
  .map(s => s.trim().toLowerCase())
  .filter(Boolean));

const viewRows = computed<ViewRow[]>(() => {
  const terms = searchTerms.value;
  const list = rows.value.map(viewRowOf).filter(r => {
    if (hideSystem.value && isSystemRow(r)) return false;
    if (onlyWatched.value && !watched.value.has(watchKeyOf(r))) return false;
    if (terms.length) {
      const hay = `${r.label} ${r.exe} ${r.pid} ${String(r.raw.command ?? '')}`.toLowerCase();
      if (!terms.some(k => hay.includes(k))) return false;
    }
    return true;
  });
  return list.sort(compareRows);
});

/** 全部进程（未过滤）按 pid 建索引：取根进程（主进程）用，子进程图标随主进程 */
const allByPid = computed<Map<number, ViewRow>>(() => {
  const m = new Map<number, ViewRow>();
  for (const r of rows.value) {
    const v = viewRowOf(r);
    m.set(v.pid, v);
  }
  return m;
});
/** 根进程的 exe：沿 ppid 向上找到应用主进程（子进程和主进程图标一致）；不越过 System/Idle 与系统组件 */
function rootExeOf(r: ViewRow): string {
  let cur: ViewRow | undefined = r;
  const seen = new Set<number>();
  while (cur && cur.ppid && cur.ppid !== cur.pid && !seen.has(cur.pid)) {
    seen.add(cur.pid);
    const parent = allByPid.value.get(cur.ppid);
    if (!parent) break;
    if (parent.pid <= 4 || isSystemRow(parent)) break;
    cur = parent;
  }
  return (cur ?? r).exe || (cur ?? r).label;
}

/** 按应用：按 exe 归组；标题取进程描述（读不到时退回 exe 名） */
const viewGroups = computed<ViewGroup[]>(() => {
  const map = new Map<string, ViewRow[]>();
  for (const r of viewRows.value) {
    const key = (r.exe || r.label).toLowerCase();
    const bucket = map.get(key);
    if (bucket) bucket.push(r);
    else map.set(key, [r]);
  }
  const groups: ViewGroup[] = [...map.entries()].map(([key, list]) => ({
    key,
    title: list[0]?.label ?? key,
    exe: list[0]?.exe ?? key,
    rows: list,
    totals: totalsOf(list),
  }));
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return groups.sort((a, b) => {
    switch (sortKey.value) {
      case 'name': return a.title.localeCompare(b.title) * dir;
      case 'cpu': return (a.totals.cpu - b.totals.cpu) * dir;
      case 'mem': return (a.totals.memMb - b.totals.memMb) * dir;
      case 'threads': return ((a.totals.threads ?? -1) - (b.totals.threads ?? -1)) * dir;
      default: return (a.totals.memMb - b.totals.memMb) * dir;
    }
  });
});

/** 进程树：按 ppid 建树，父进程不在当前集合的当根（对应参考图「进程树」布局） */
interface TreeRow { row: ViewRow; depth: number; hasChildren: boolean }
const treeRows = computed<TreeRow[]>(() => {
  const byPid = new Map<number, ViewRow>();
  for (const r of viewRows.value) byPid.set(r.pid, r);
  const kids = new Map<number, ViewRow[]>();
  const roots: ViewRow[] = [];
  for (const r of viewRows.value) {
    const parent = r.ppid && r.ppid !== r.pid ? byPid.get(r.ppid) : undefined;
    if (parent) {
      const arr = kids.get(parent.pid);
      if (arr) arr.push(r);
      else kids.set(parent.pid, [r]);
    } else {
      roots.push(r);
    }
  }
  const out: TreeRow[] = [];
  const walk = (r: ViewRow, depth: number): void => {
    const children = kids.get(r.pid) ?? [];
    out.push({ row: r, depth, hasChildren: children.length > 0 });
    if (children.length && !collapsed.value.has(`t-${r.pid}`)) {
      for (const c of children) walk(c, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return out;
});

/* ---------------- 列定义 / 列宽拖拽 / 表头菜单 ---------------- */

type ColKey = 'name' | 'pid' | 'cpu' | 'mem' | 'dr' | 'dw' | 'io' | 'gpu' | 'net' | 'thr' | 'hnd';
interface ColDef { key: ColKey; label: string; w: number }
/** 列顺序与默认宽度（像素，名称列自适应 1fr） */
const COLS: ColDef[] = [
  { key: 'name', label: '名称', w: 260 },
  { key: 'pid', label: 'PID', w: 76 },
  { key: 'cpu', label: 'CPU', w: 78 },
  { key: 'mem', label: '内存', w: 100 },
  { key: 'dr', label: '磁盘读取', w: 104 },
  { key: 'dw', label: '磁盘写入', w: 104 },
  { key: 'io', label: 'I/O', w: 96 },
  { key: 'gpu', label: 'GPU', w: 66 },
  { key: 'net', label: '网络', w: 92 },
  { key: 'thr', label: '线程', w: 72 },
  { key: 'hnd', label: '句柄', w: 84 },
];
const COLS_STORAGE = 'argus:process-cols';
const hiddenCols = ref<Set<string>>(new Set());
const visibleCols = computed<ColDef[]>(() => COLS.filter(c => !hiddenCols.value.has(c.key)));

/** 列表列 → 排序键 */
function columnSortKey(col: ColKey): SortKey {
  switch (col) {
    case 'name': return 'name';
    case 'pid': return 'pid';
    case 'cpu': return 'cpu';
    case 'mem': return 'mem';
    case 'dr': return 'read';
    case 'dw': return 'write';
    case 'io': return 'io';
    case 'gpu': return 'gpu';
    case 'net': return 'net';
    case 'thr': return 'threads';
    default: return 'handles';
  }
}
/** 隐藏列集合持久化（列宽由 ReTable 自带的列宽存档负责：拖拽表头右缘即可调宽） */
function saveCols(): void {
  try {
    localStorage.setItem(COLS_STORAGE, JSON.stringify({ hidden: [...hiddenCols.value] }));
  } catch { /* 忽略 */ }
}
function loadCols(): void {
  try {
    const raw = localStorage.getItem(COLS_STORAGE);
    const j = raw ? JSON.parse(raw) : null;
    hiddenCols.value = new Set(Array.isArray(j?.hidden) ? j.hidden.filter((k: unknown) => typeof k === 'string') : []);
  } catch {
    hiddenCols.value = new Set();
  }
}
function resetCols(): void {
  hiddenCols.value = new Set();
  saveCols();
  tableRef.value?.resetColumns?.();
  tableRef.value?.resetColumnWidths?.();
}

/* ---------------- ReTable：进程表 / 磁盘表（官方表格组件，vxe 引擎） ---------------- */

interface ReTableApi {
  autoFitColumns?: (props?: string[]) => void;
  resetColumnWidths?: () => void;
  resetColumns?: () => void;
  setColumnWidth?: (prop: string, width: number) => void;
  recalculate?: () => void;
}
const tableRef = ref<ReTableApi | null>(null);
const diskTableRef = ref<ReTableApi | null>(null);
/** 空的行菜单：只为打开 vxe 的 menu-config 开关，让表头右键 header-cell-menu 能派发到 ReTable → header-contextmenu 事件；行菜单仍由本组件自己的 ReContextMenu 出（带快捷键 / radio 勾选） */
const emptyCtxMenu: ReTableContextMenuProvider = () => [];

/** 行模型（tableItems）+ row-key=id + 预格式化文本：ReTable 的 slot 里直接取 */
interface ReRow extends TableItem {
  id: string;
  pidText: string;
  cpuText: string;
  memText: string;
  drText: string;
  dwText: string;
  ioText: string;
  gpuText: string;
  netText: string;
  thrText: string;
  hndText: string;
  heat: Record<string, Record<string, string> | undefined>;
}
const reRows = computed<ReRow[]>(() => tableItems.value.map((it) => ({
  ...it,
  id: it.key,
  pidText: cellValue(it, 'pid'),
  cpuText: cellValue(it, 'cpu'),
  memText: cellValue(it, 'mem'),
  drText: cellValue(it, 'dr'),
  dwText: cellValue(it, 'dw'),
  ioText: cellValue(it, 'io'),
  gpuText: cellValue(it, 'gpu'),
  netText: cellValue(it, 'net'),
  thrText: cellValue(it, 'thr'),
  hndText: cellValue(it, 'hnd'),
  heat: {
    cpu: it.kind === 'proc' ? heatStyleOf(it.row, 'cpu') : undefined,
    mem: it.kind === 'proc' ? heatStyleOf(it.row, 'mem') : undefined,
  },
})));
/** 传给 ReTable 的数据（props 收 Record<string, unknown>[]，这里做一次宽化断言） */
const reData = computed<Array<Record<string, unknown>>>(() => reRows.value as unknown as Array<Record<string, unknown>>);
/** ReTable 数值列插槽取文本 */
function rowText(row: ReRow, key: ColKey): string {
  switch (key) {
    case 'pid': return row.pidText;
    case 'cpu': return row.cpuText;
    case 'mem': return row.memText;
    case 'dr': return row.drText;
    case 'dw': return row.dwText;
    case 'io': return row.ioText;
    case 'gpu': return row.gpuText;
    case 'net': return row.netText;
    case 'thr': return row.thrText;
    case 'hnd': return row.hndText;
    default: return '';
  }
}

/** ReTable 列 schema：数值列走 #col-<key> 插槽（整格热度）；名称列复杂插槽；两行表头（合计 + 列名）走 headerSlot */
const reColumns = computed<ReTableColumn[]>(() => visibleCols.value.map(c => ({
  prop: c.key,
  label: c.label,
  width: c.key === 'name' ? undefined : c.w,
  minWidth: c.key === 'name' ? 240 : c.w,
  align: c.key === 'name' ? 'left' : 'right',
  slot: `col-${c.key}`,
  headerSlot: `hdr-${c.key}`,
  showOverflowTooltip: false,
  resizable: true,
})) as ReTableColumn[]);

/** 行内联样式：分组行加粗；选中行淡绿底（ReTable 的 row-style 双引擎一致，vxe 下行内联样式优先级也够） */
function reRowStyle(row: Record<string, unknown>): Record<string, string> {
  const it = row as unknown as ReRow;
  if (it.kind === 'group') return { fontWeight: '600' };
  if (it.row && isRowSelected(it.row.pid)) return { backgroundColor: '#d9ebe1' };
  return {};
}

const tableItemByKey = computed(() => new Map(reRows.value.map(it => [it.id, it] as const)));
const diskRowByKey = computed(() => new Map(diskView.value.map(d => [d.id, d] as const)));

/** 表内左键（事件委托）：表头 → 排序；数据行 → 选中 / 多选 / 折叠分组 */
function onTableClick(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  hideHoverPop();
  const th = t.closest('.vxe-header--column') as HTMLElement | null;
  if (th) {
    if (viewMode.value === 'disk') {
      const idx = Array.from(document.querySelectorAll('.ap-dtable .vxe-header--column')).indexOf(th);
      const col = DISK_COLS[idx];
      if (col) toggleDiskSort(col.key);
      return;
    }
    const idx = Array.from(document.querySelectorAll('.ap-ptable .vxe-header--column')).indexOf(th);
    const col = visibleCols.value[idx];
    if (col) toggleSort(columnSortKey(col.key));
    return;
  }
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  if (t.closest('.ap-caret')) return; // 折叠箭头自己处理
  const key = tr.getAttribute('rowid') || '';
  if (viewMode.value === 'disk') {
    const d = diskRowByKey.value.get(key);
    if (d) onRowClick(ev, d.row);
    return;
  }
  const it = tableItemByKey.value.get(key);
  if (!it) return;
  if (it.kind === 'group' && it.group) toggleGroup(it.group.key);
  else if (it.row) onRowClick(ev, it.row);
}

/** 表内右键（事件委托）：表头交给 ReTable 的 header-contextmenu 事件；行右键按 rowid 反查，打开本组件自己的 ReContextMenu */
function onTableCtx(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  hideHoverPop();
  if (t.closest('.vxe-header--column')) return;
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  const key = tr.getAttribute('rowid') || '';
  if (viewMode.value === 'disk') {
    const d = diskRowByKey.value.get(key);
    if (!d) return;
    ev.preventDefault();
    openMenuForRow(ev, d.row);
    return;
  }
  const it = tableItemByKey.value.get(key);
  if (!it) return;
  ev.preventDefault();
  if (it.kind === 'group' && it.group) openMenuForGroup(ev, it.group);
  else if (it.row) openMenuForRow(ev, it.row);
}

/* ---------------- 行悬停详情浮层 ---------------- */

const hoverPop = ref<{ row: ViewRow; x: number; y: number } | null>(null);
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
/** ReTable（vxe）行：在 .ap-tablewrap 上做 mouseover / mouseout 委托（进程列表与磁盘列表共用） */
function onTableHover(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  if (t.closest('.vxe-header--column')) return;
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  if (tr === hoverRowEl) return;
  if (hoverTimer != null) {
    window.clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverRowEl = tr;
  hoverPop.value = null;
  const key = tr.getAttribute('rowid') || '';
  let row: ViewRow | null = null;
  if (viewMode.value === 'disk') {
    row = diskRowByKey.value.get(key)?.row ?? null;
  } else {
    row = tableItemByKey.value.get(key)?.row ?? null;
  }
  if (!row) return;
  const x = ev.clientX;
  const y = ev.clientY;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = null;
    if (hoverRowEl === tr) hoverPop.value = { row: row as ViewRow, x, y };
  }, 280);
}
function onTableHoverOut(ev: MouseEvent): void {
  const related = ev.relatedTarget as Node | null;
  if (related && hoverRowEl && hoverRowEl.contains(related)) return;
  hideHoverPop();
}
const hoverTitle = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return '';
  return r.label || r.exe || `PID ${r.pid}`;
});
const hoverFields = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return [];
  return [
    { label: '映像', value: r.exe || '—', mono: true, muted: !r.exe },
    { label: '父 PID', value: r.ppid ? String(r.ppid) : '—', mono: true, muted: !r.ppid },
    { label: 'CPU', value: pctText(r.cpu) },
    { label: '内存', value: memText(r.memMb) },
    { label: '磁盘读', value: rateText(r.readKb, r.measured) },
    { label: '磁盘写', value: rateText(r.writeKb, r.measured) },
    { label: '网络', value: rateText(r.netKb) },
    { label: 'GPU', value: pctText(r.gpu) },
    { label: '线程', value: countText(r.threads) },
    { label: '句柄', value: countText(r.handles) },
  ];
});
const hoverMessage = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return '';
  return String((r.raw as Record<string, unknown> | undefined)?.command ?? '').trim();
});

/** ReTable 表头右键事件（vxe header-cell-menu / element header-contextmenu）→ 打开表头菜单 */
function onReHeaderCtx(p: { columnProp?: string; event: PointerEvent }): void {
  const prop = String(p.columnProp ?? '');
  if (viewMode.value === 'disk' || !prop) return;
  p.event?.preventDefault?.();
  openHeaderMenu(p.event as unknown as MouseEvent, prop as ColKey);
}

/** 表头右键菜单（参考图 7）：升序/降序排序、隐藏此列、自动调整此列宽度、选择列…、自动宽度、全宽、恢复默认列 */
const hmenu = ref<{ visible: boolean; x: number; y: number; col: ColKey | '' }>({ visible: false, x: 0, y: 0, col: '' });
const colsDialogOpen = ref(false);

const headerMenuItems = computed<ReContextMenuItem[]>(() => {
  const key = hmenu.value.col;
  const col = COLS.find(c => c.key === key);
  if (!col) return [];
  return [
    { label: '升序排序', icon: 'SortUp', command: 'h-asc' },
    { label: '降序排序', icon: 'SortDown', command: 'h-desc' },
    { label: `隐藏“${col.label}”列`, icon: 'Hide', command: 'h-hide', disabled: key === 'name' },
    { label: '自动调整此列宽度', icon: 'Right', command: 'h-autofit', disabled: true, title: '拖动表头列边缘即可调整宽度' },
    { separator: true },
    { label: '选择列...', icon: 'Operation', command: 'h-choose' },
    { label: '自动宽度', icon: 'Sort', command: 'h-auto' },
    { label: '全宽', icon: 'FullScreen', command: 'h-full' },
    { separator: true },
    { label: '恢复默认列', icon: 'RefreshLeft', command: 'h-reset' },
    { separator: true },
    { label: '颜色阈值…', icon: 'Setting', command: 'h-heat' },
  ];
});
function openHeaderMenu(ev: MouseEvent, key: ColKey): void {
  hmenu.value = { visible: true, x: ev.clientX, y: ev.clientY, col: key };
}
function onHeaderMenuSelect(cmd: string): void {
  const key = hmenu.value.col;
  hmenu.value.visible = false;
  if (!key) return;
  if (cmd === 'h-asc' || cmd === 'h-desc') {
    sortKey.value = columnSortKey(key);
    sortDir.value = cmd === 'h-asc' ? 'asc' : 'desc';
    return;
  }
  if (cmd === 'h-hide') {
    if (key !== 'name') {
      const next = new Set(hiddenCols.value);
      next.add(key);
      hiddenCols.value = next;
      saveCols();
    }
    return;
  }
  if (cmd === 'h-choose') {
    colsDialogOpen.value = true;
    return;
  }
  if (cmd === 'h-auto') {
    tableRef.value?.autoFitColumns?.();
    return;
  }
  if (cmd === 'h-full') {
    tableRef.value?.resetColumnWidths?.();
    return;
  }
  if (cmd === 'h-reset') resetCols();
  if (cmd === 'h-heat') openHeatDialog();
}
function toggleColVisible(key: ColKey): void {
  if (key === 'name') return;
  const next = new Set(hiddenCols.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  hiddenCols.value = next;
  saveCols();
}

/* ---------------- 热度颜色（阈值 / 颜色可配置） ---------------- */

interface HeatConfig {
  cpuLow: number;
  cpuHigh: number;
  cpuColor: string;
  cpuLowPct: number;
  cpuHighPct: number;
  memGb: number;
  memColor: string;
  memPct: number;
}
const HEAT_STORAGE = 'argus:process-heat';
const DEFAULT_HEAT: HeatConfig = {
  cpuLow: 1, cpuHigh: 20, cpuColor: '#f0a020', cpuLowPct: 14, cpuHighPct: 30,
  memGb: 1, memColor: '#e6c84a', memPct: 20,
};
const heat = ref<HeatConfig>({ ...DEFAULT_HEAT });
const heatDialogOpen = ref(false);
const heatDraft = ref<HeatConfig>({ ...DEFAULT_HEAT });

function loadHeat(): void {
  try {
    const raw = localStorage.getItem(HEAT_STORAGE);
    const j = raw ? JSON.parse(raw) : null;
    heat.value = j ? { ...DEFAULT_HEAT, ...j } : { ...DEFAULT_HEAT };
  } catch {
    heat.value = { ...DEFAULT_HEAT };
  }
}
function saveHeat(): void {
  try { localStorage.setItem(HEAT_STORAGE, JSON.stringify(heat.value)); } catch { /* 忽略 */ }
}
function openHeatDialog(): void {
  heatDraft.value = { ...heat.value };
  heatDialogOpen.value = true;
}
function applyHeatDialog(): void {
  const d = heatDraft.value;
  heat.value = {
    cpuLow: Math.max(0, Number(d.cpuLow) || 0),
    cpuHigh: Math.max(0, Number(d.cpuHigh) || 0),
    cpuColor: String(d.cpuColor || DEFAULT_HEAT.cpuColor),
    cpuLowPct: Math.min(100, Math.max(0, Number(d.cpuLowPct) || 0)),
    cpuHighPct: Math.min(100, Math.max(0, Number(d.cpuHighPct) || 0)),
    memGb: Math.max(0, Number(d.memGb) || 0),
    memColor: String(d.memColor || DEFAULT_HEAT.memColor),
    memPct: Math.min(100, Math.max(0, Number(d.memPct) || 0)),
  };
  saveHeat();
  heatDialogOpen.value = false;
}
function resetHeatDialog(): void {
  heatDraft.value = { ...DEFAULT_HEAT };
}

function colMix(color: string, pct: number): string {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}
/** 单元格背景（整格填充）：proc 行按阈值着色；group 行不着色 */
function heatStyleOf(row: ViewRow | undefined, col: ColKey): Record<string, string> | undefined {
  if (!row) return undefined;
  const c = heat.value;
  if (col === 'cpu') {
    if (row.cpu >= c.cpuHigh) return { background: colMix(c.cpuColor, c.cpuHighPct) };
    if (row.cpu >= c.cpuLow) return { background: colMix(c.cpuColor, c.cpuLowPct) };
    return undefined;
  }
  if (col === 'mem') {
    return row.memMb >= c.memGb * 1024 ? { background: colMix(c.memColor, c.memPct) } : undefined;
  }
  return undefined;
}

/* ---------------- 表头合计 ---------------- */

const headTotals = computed(() => {
  const w = props.whole;
  const base = totalsOf(viewRows.value);
  const memTotal = w?.memTotalMb ?? props.spec?.memTotalMb ?? null;
  const memUsed = w?.memUsedMb ?? base.memMb;
  const memPercent = w?.memPercent != null
    ? Math.round(w.memPercent)
    : (memTotal && memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null);
  return {
    processes: (w?.processCount && w.processCount > 0) ? w.processCount : (total.value || viewRows.value.length),
    cpu: w?.cpuPercent ?? base.cpu,
    mem: memPercent,
    memFallback: memUsed,
    readKb: base.readKb,
    writeKb: base.writeKb,
    netKb: base.netKb,
    measured: base.measured,
    gpu: w?.gpuPercent ?? base.gpu,
    threads: (w?.threadCount && w.threadCount > 0) ? w.threadCount : base.threads,
    handles: (w?.handleCount && w.handleCount > 0) ? w.handleCount : base.handles,
  };
});

function headTotalText(col: ColKey): string {
  const h = headTotals.value;
  switch (col) {
    case 'name': return `${h.processes} 个进程`;
    case 'pid': return '';
    case 'cpu': return pctText(h.cpu);
    case 'mem': return h.mem != null ? `${h.mem}%` : memText(h.memFallback);
    case 'dr': return rateText(h.readKb, h.measured);
    case 'dw': return rateText(h.writeKb, h.measured);
    case 'io': return rateText(h.readKb + h.writeKb, h.measured);
    case 'gpu': return pctText(h.gpu);
    case 'net': return rateText(h.netKb);
    case 'thr': return countText(h.threads);
    default: return countText(h.handles);
  }
}

/* ---------------- 统一行模型（三种布局共用一份渲染） ---------------- */

interface TableItem {
  key: string;
  kind: 'group' | 'proc';
  group?: ViewGroup;
  row?: ViewRow;
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
}
const tableItems = computed<TableItem[]>(() => {
  if (viewMode.value === 'app') {
    const out: TableItem[] = [];
    for (const g of viewGroups.value) {
      const col = collapsed.value.has(g.key);
      out.push({ key: `g-${g.key}`, kind: 'group', group: g, depth: 0, hasChildren: true, collapsed: col });
      if (!col) {
        for (const r of g.rows) {
          out.push({ key: `p-${r.pid}`, kind: 'proc', row: r, depth: 1, hasChildren: false, collapsed: false });
        }
      }
    }
    return out;
  }
  if (viewMode.value === 'tree') {
    return treeRows.value.map(t => ({
      key: `t-${t.row.pid}`, kind: 'proc' as const, row: t.row, depth: t.depth,
      hasChildren: t.hasChildren, collapsed: collapsed.value.has(`t-${t.row.pid}`),
    }));
  }
  return viewRows.value.map(r => ({
    key: `l-${r.pid}`, kind: 'proc' as const, row: r, depth: 0, hasChildren: false, collapsed: false,
  }));
});

/** 某行某列的显示文本（组行取合计） */
function cellValue(item: TableItem, col: ColKey): string {
  if (col === 'name') return '';
  if (item.kind === 'group') {
    const t = item.group?.totals;
    if (!t) return '';
    switch (col) {
      case 'pid': return '';
      case 'cpu': return pctText(t.cpu);
      case 'mem': return memText(t.memMb);
      case 'dr': return rateText(t.readKb, t.measured);
      case 'dw': return rateText(t.writeKb, t.measured);
      case 'io': return rateText(t.readKb + t.writeKb, t.measured);
      case 'gpu': return pctText(t.gpu);
      case 'net': return rateText(t.netKb);
      case 'thr': return countText(t.threads);
      default: return countText(t.handles);
    }
  }
  const r = item.row;
  if (!r) return '';
  switch (col) {
    case 'pid': return String(r.pid);
    case 'cpu': return pctText(r.cpu);
    case 'mem': return memText(r.memMb);
    case 'dr': return rateText(r.readKb, r.measured);
    case 'dw': return rateText(r.writeKb, r.measured);
    case 'io': return rateText(r.readKb + r.writeKb, r.measured);
    case 'gpu': return pctText(r.gpu);
    case 'net': return rateText(r.netKb);
    case 'thr': return countText(r.threads);
    default: return countText(r.handles);
  }
}

/* ---------------- 磁盘视图（按进程的磁盘 I/O，列对齐 Argus 磁盘页参考图） ---------------- */

type DiskColKey = 'name' | 'pid' | 'file' | 'rAvg' | 'wAvg' | 'tAvg' | 'prio' | 'resp' | 'orig';
interface DiskColDef { key: DiskColKey; label: string; w: number }
/** 列：名称 / PID / 文件 / 平均读取速率 / 平均写入速率 / 平均总速率 / I/O 优先级 / 响应时间 (ms) / 原始名称 */
const DISK_COLS: DiskColDef[] = [
  { key: 'name', label: '名称', w: 220 },
  { key: 'pid', label: 'PID', w: 76 },
  { key: 'file', label: '文件', w: 260 },
  { key: 'rAvg', label: '平均读取速率', w: 122 },
  { key: 'wAvg', label: '平均写入速率', w: 122 },
  { key: 'tAvg', label: '平均总速率', w: 118 },
  { key: 'prio', label: 'I/O 优先级', w: 96 },
  { key: 'resp', label: '响应时间 (ms)', w: 112 },
  { key: 'orig', label: '原始名称', w: 110 },
];
const diskSortKey = ref<DiskColKey>('tAvg');
const diskSortDir = ref<'asc' | 'desc'>('desc');
function toggleDiskSort(key: DiskColKey): void {
  if (key === 'file' || key === 'prio' || key === 'resp' || key === 'orig') return;
  if (diskSortKey.value === key) diskSortDir.value = diskSortDir.value === 'asc' ? 'desc' : 'asc';
  else {
    diskSortKey.value = key;
    diskSortDir.value = key === 'name' || key === 'pid' ? 'asc' : 'desc';
  }
}

interface DiskRow {
  id: string;
  row: ViewRow;
  name: string;
  exe: string;
  pid: number;
  /** 平均读取 / 平均写入 / 平均总速率（KB/s，自进入页面起每个推送周期的差值速率取均值） */
  rAvg: number;
  wAvg: number;
  tAvg: number;
  /** 文本：平均值还没攒到时退化为瞬时速率，仍没有就显示「—」 */
  rText: string;
  wText: string;
  tText: string;
  file: string;
  prio: string;
  resp: string;
  orig: string;
}
function diskRateText(kb: number): string { return kb > 0 ? fmtRate(kb) : '—'; }

/**
 * 磁盘视图行：只列有磁盘 I/O 的进程（累计读写字节 > 0 或观测到读写速率）。
 * 后端 ProcessRowVO 只给累计 ioReadBytes / ioWriteBytes：平均读写速率由推送周期差值取均值算出；
 * 「文件」「I/O 优先级」「响应时间」「原始名称」后端没有采集通道 → 一律「—」，不伪造。
 */
const diskView = computed<DiskRow[]>(() => {
  void ioAvgTick.value;
  const rt = rates.value;
  const out: DiskRow[] = [];
  for (const r of viewRows.value) {
    const rate = rt.get(r.pid) ?? { readKb: 0, writeKb: 0, netKb: 0 };
    const acc = ioAccum.get(r.pid);
    const raw = (r.raw ?? {}) as Record<string, unknown>;
    const hasBytes = toNum(raw.ioReadBytes) > 0 || toNum(raw.ioWriteBytes) > 0;
    const hasRate = rate.readKb > 0 || rate.writeKb > 0;
    if (!hasBytes && !hasRate && !(acc && acc.n > 0)) continue;
    const n = acc && acc.n > 0 ? acc.n : 0;
    const rAvg = n > 0 ? acc!.readKb / n : 0;
    const wAvg = n > 0 ? acc!.writeKb / n : 0;
    const tAvg = rAvg + wAvg;
    const rShown = rAvg > 0 ? rAvg : rate.readKb;
    const wShown = wAvg > 0 ? wAvg : rate.writeKb;
    out.push({
      id: `d-${r.pid}`, row: r, name: r.exe || r.label, exe: r.exe, pid: r.pid, rAvg, wAvg, tAvg,
      rText: diskRateText(rShown), wText: diskRateText(wShown), tText: diskRateText(rShown + wShown),
      file: '—', prio: '—', resp: '—', orig: '—',
    });
  }
  const dir = diskSortDir.value === 'asc' ? 1 : -1;
  const key = diskSortKey.value;
  const val = (d: DiskRow): number | string => {
    switch (key) {
      case 'name': return d.name.toLowerCase();
      case 'pid': return d.pid;
      case 'rAvg': return d.rAvg > 0 ? d.rAvg : -1;
      case 'wAvg': return d.wAvg > 0 ? d.wAvg : -1;
      default: return d.tAvg;
    }
  };
  out.sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb)) * dir;
    return (va - vb) * dir;
  });
  return out;
});

/** 磁盘表列 schema（prop 用 d_ 前缀，避免与进程表列宽存档串键） */
const diskColumns = computed<ReTableColumn[]>(() => DISK_COLS.map(c => ({
  prop: `d_${c.key}`,
  label: c.label,
  width: (c.key === 'name' || c.key === 'file') ? undefined : c.w,
  minWidth: c.w,
  align: (c.key === 'name' || c.key === 'file' || c.key === 'prio' || c.key === 'orig') ? 'left' : 'right',
  slot: `dcol-${c.key}`,
  headerSlot: `dhdr-${c.key}`,
  resizable: c.key !== 'file',
  showOverflowTooltip: false,
})) as ReTableColumn[]);

/** 传给 ReTable 的磁盘行（同上做一次宽化断言） */
const diskData = computed<Array<Record<string, unknown>>>(() => diskView.value as unknown as Array<Record<string, unknown>>);

function diskRowStyle(row: Record<string, unknown>): Record<string, string> {
  const d = row as unknown as DiskRow;
  return d.row && isRowSelected(d.row.pid) ? { backgroundColor: '#d9ebe1' } : {};
}

/** 磁盘表单元格文本 */
function diskCellText(d: DiskRow, key: DiskColKey): string {
  switch (key) {
    case 'pid': return String(d.pid);
    case 'rAvg': return d.rText;
    case 'wAvg': return d.wText;
    case 'tAvg': return d.tText;
    case 'file': return d.file;
    case 'prio': return d.prio;
    case 'resp': return d.resp;
    case 'orig': return d.orig;
    default: return d.name;
  }
}

/** 磁盘表热度：读写均值列按同一套阈值颜色（轻/重）整格着色，与进程表观感一致 */
function diskHeatStyle(d: DiskRow, key: DiskColKey): Record<string, string> | undefined {
  if (key !== 'rAvg' && key !== 'wAvg' && key !== 'tAvg') return undefined;
  const v = key === 'rAvg' ? d.rAvg : (key === 'wAvg' ? d.wAvg : d.tAvg);
  const shown = v > 0 ? v : 0;
  const c = heat.value;
  if (shown >= 1024) return { background: colMix(c.cpuColor, c.cpuHighPct) };
  if (shown >= 64) return { background: colMix(c.cpuColor, c.cpuLowPct) };
  return undefined;
}

/** 磁盘表表头合计行：平均速率列给出全部进程的合计，其余列给计数 / 留空 */
function diskHeadTotal(key: DiskColKey): string {
  const list = diskView.value;
  if (key === 'name') return `${list.length} 项`;
  let sum = 0;
  for (const d of list) {
    if (key === 'rAvg' && d.rAvg > 0) sum += d.rAvg;
    if (key === 'wAvg' && d.wAvg > 0) sum += d.wAvg;
    if (key === 'tAvg' && d.tAvg > 0) sum += d.tAvg;
  }
  return key === 'rAvg' || key === 'wAvg' || key === 'tAvg' ? (sum > 0 ? fmtRate(sum) : '—') : '';
}

/* ---------------- 顶部实时图表（面积阴影 + 平滑） ---------------- */

interface VitalSample { cpu: number | null; mem: number | null; disk: number; net: number; gpu: number | null }
const samples = ref<VitalSample[]>([]);
watch(() => props.history, list => {
  if (!list?.length) return;
  samples.value = list.slice(-60).map(p => ({
    cpu: p.cpuPercent ?? null,
    mem: p.memPercent ?? null,
    disk: (p.diskReadKbs ?? 0) + (p.diskWriteKbs ?? 0),
    net: (p.netRxKb ?? 0) + (p.netTxKb ?? 0),
    gpu: p.gpuPercent ?? null,
  }));
}, { immediate: true });
watch(() => props.whole, w => {
  if (!w) return;
  samples.value = [
    ...samples.value,
    {
      cpu: w.cpuPercent,
      mem: w.memPercent,
      disk: (w.diskReadKbs ?? 0) + (w.diskWriteKbs ?? 0),
      net: (w.netRxKb ?? 0) + (w.netTxKb ?? 0),
      gpu: w.gpuPercent,
    },
  ].slice(-60);
}, { immediate: true });

/** 平滑折线（Catmull-Rom → 三次贝塞尔）+ 面积路径（向下闭合到基线） */
function sparkCurve(values: Array<number | null>, width = 200, height = 56): { line: string; area: string } {
  const pts = values.filter((v): v is number => v != null);
  if (pts.length < 2) return { line: '', area: '' };
  const max = Math.max(...pts);
  const min = Math.min(...pts);
  const span = max - min || 1;
  const step = width / (pts.length - 1);
  const xy = pts.map((v, i) => ({ x: i * step, y: height - 4 - ((v - min) / span) * (height - 10) }));
  let line = `M${xy[0].x.toFixed(1)} ${xy[0].y.toFixed(1)}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[Math.max(0, i - 1)];
    const p1 = xy[i];
    const p2 = xy[i + 1];
    const p3 = xy[Math.min(xy.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    line += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return { line, area: `${line} L${width} ${height} L0 ${height} Z` };
}

/** 五张实时卡：左信息块、右图（吃满剩余宽度）；图上沿右上角标量程 */
const vitals = computed(() => {
  const w = props.whole;
  const v = samples.value;
  const peakOf = (series: Array<number | null>, fmt: (n: number) => string): string => {
    const pts = series.filter((n): n is number => n != null);
    return pts.length ? fmt(Math.max(...pts)) : '—';
  };
  const memUsed = w?.memUsedMb ?? null;
  const memTotal = w?.memTotalMb ?? props.spec?.memTotalMb ?? null;
  const memMain = memUsed != null && memTotal != null
    ? `${fmtMb(memUsed)} / ${fmtMb(memTotal)}`
    : (memUsed != null ? fmtMb(memUsed) : '—');
  const memSub = w?.memPercent != null ? `${Math.round(w.memPercent)}%` : '';
  const netMain = fmtRate((w?.netRxKb ?? 0) + (w?.netTxKb ?? 0));
  const netSub = w ? `收 ${fmtRate(w.netRxKb ?? 0)} 发 ${fmtRate(w.netTxKb ?? 0)}` : '';
  // 第三行小字（参考图：CPU「3.98 GHz 54 °C 33 W」/ 内存「75%」/ 磁盘「读… 写…」/ 网络「收… 发…」/ GPU「31 °C 43 W」）
  const parts = (arr: Array<string | null | undefined>): string => arr.filter((x): x is string => !!x).join(' ');
  const cpuSub = w ? parts([
    w.cpuFreqMhz != null && w.cpuFreqMhz > 0 ? `${(w.cpuFreqMhz / 1000).toFixed(2)} GHz` : '',
    w.cpuTempC != null && w.cpuTempC > 0 ? `${Math.round(w.cpuTempC)} °C` : '',
    w.cpuPowerW != null && w.cpuPowerW > 0 ? `${Math.round(w.cpuPowerW)} W` : '',
  ]) : '';
  const diskSub = w ? `读 ${fmtRate(w.diskReadKbs ?? 0)} 写 ${fmtRate(w.diskWriteKbs ?? 0)}` : '';
  const gpuSub = w ? parts([
    w.gpuTempC != null && w.gpuTempC > 0 ? `${Math.round(w.gpuTempC)} °C` : '',
    w.gpuPowerW != null && w.gpuPowerW > 0 ? `${Math.round(w.gpuPowerW)} W` : '',
  ]) : '';
  const mk = (key: string, label: string, value: string, peak: string, sub: string, series: Array<number | null>, tone: string) => {
    const c = sparkCurve(series);
    return { key, label, value, peak, sub, path: c.line, area: c.area, tone };
  };
  return [
    mk('cpu', 'CPU', pctText(w?.cpuPercent), peakOf(v.map(s => s.cpu), n => `${Math.round(n)}%`), cpuSub, v.map(s => s.cpu), 'cpu'),
    mk('mem', '内存', memMain, memTotal != null ? fmtMb(memTotal) : peakOf(v.map(s => s.mem), n => `${Math.round(n)}%`), memSub, v.map(s => s.mem), 'mem'),
    mk('disk', '磁盘', fmtRate((w?.diskReadKbs ?? 0) + (w?.diskWriteKbs ?? 0)), peakOf(v.map(s => s.disk), n => fmtRate(n)), diskSub, v.map(s => s.disk), 'io'),
    mk('net', '网络', netMain, peakOf(v.map(s => s.net), n => fmtRate(n)), netSub, v.map(s => s.net), 'net'),
    mk('gpu', 'GPU', pctText(w?.gpuPercent), peakOf(v.map(s => s.gpu), n => `${Math.round(n)}%`), gpuSub, v.map(s => s.gpu), 'gpu'),
  ];
});

function isCollapsed(key: string): boolean {
  return collapsed.value.has(key);
}
function toggleGroup(key: string): void {
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsed.value = next;
}

/** 应用色块：后端没有进程图标，用名字哈希出来的稳定色相，不冒充真实品牌图标 */
function tileStyle(name: string): Record<string, string> {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return { '--tile-hue': String(hash) };
}

/**
 * 进程图标：优先用静态资源目录里的官方图标（`src/assets/process-icons/<exe>.png`），
 * 其次按常见软件的内置字形（浏览器 / 终端 / 数据库 / 聊天工具 / 文档 / 系统组件…），
 * 取不到再退回通用文件字形。子进程取根进程（主进程）的 exe，图标与主进程一致。
 */
const iconFiles = import.meta.glob('../../assets/process-icons/*.{png,svg,ico}', {
  eager: true,
  import: 'default',
}) as Record<string, string>;
const iconMap = new Map<string, string>(
  Object.entries(iconFiles).map(([path, url]) => [
    (path.split('/').pop() || '').replace(/\.(png|svg|ico)$/i, '').toLowerCase(),
    url,
  ]),
);
function iconOf(name: string): string {
  const exe = (name || '').toLowerCase().replace(/\.exe$/i, '');
  return iconMap.get(exe) ?? iconMap.get((name || '').toLowerCase()) ?? '';
}

/** 进程族字形（16×16 路径） */
const GLYPHS: Record<string, string> = {
  browser: 'M8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z M3.1 7.4h9.8 M8 3c1.6 1.4 2.4 3.2 2.4 5s-.8 3.6-2.4 5c-1.6-1.4-2.4-3.2-2.4-5S6.4 4.4 8 3Z',
  terminal: 'M4 5.2 7 8l-3 2.8 M9 11h3.4',
  java: 'M5 7.2h6v2.9A2.4 2.4 0 0 1 8.6 12.5H7.4A2.4 2.4 0 0 1 5 10.1V7.2Z M6.4 4.6c.9.6.2 1.2 0 1.9',
  node: 'M8 2.6l4.6 2.6v5.6L8 13.4 3.4 10.8V5.2L8 2.6Z',
  python: 'M8 2.8c-1.7 0-2.6.8-2.6 1.9v1.5h2.6v.6H4.6c-1 0-1.7.8-1.7 1.9s.7 1.9 1.7 1.9h.7V9.9c0-1 .8-1.7 1.8-1.7h2.2c.8 0 1.4-.6 1.4-1.4V4.7c0-1.1-.9-1.9-2.7-1.9Z M6.3 4.5h.01',
  db: 'M4 5.2c0-1.1 1.8-2 4-2s4 .9 4 2-1.8 2-4 2-4-.9-4-2Z M4 5.2v5.6c0 1.1 1.8 2 4 2s4-.9 4-2V5.2',
  shield: 'M8 2.6l4.6 1.8v3.9c0 3-4.6 5.1-4.6 5.1S3.4 11.3 3.4 8.3V4.4L8 2.6Z',
  code: 'M6 5 3.6 8 6 11 M10 5l2.4 3L10 11',
  gear: 'M8 5.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Z M8 2.6v1.5 M8 11.9v1.5 M2.6 8h1.5 M11.9 8h1.5',
  folder: 'M2.6 4.8h4l1.4 1.6h5.4v5.8H2.6V4.8Z',
  chat: 'M3 4.4h7a1.6 1.6 0 0 1 1.6 1.6v3.2A1.6 1.6 0 0 1 10 10.8H6l-2.4 1.8V10.8H3A1.6 1.6 0 0 1 1.4 9.2V6A1.6 1.6 0 0 1 3 4.4Z',
  magnifier: 'M7 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z M10 10l3.2 3.2',
  doc: 'M4.6 2.8h3.9l2.9 2.9v7.5H4.6V2.8Z M8.4 2.9v3h3',
  box: 'M3.4 5.6 8 3.1l4.6 2.5v4.8L8 12.9 3.4 10.4V5.6Z M3.4 5.6 8 8.1l4.6-2.5 M8 8.1v4.8',
  star: 'M8 2.8l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 11l-3.2 1.7.6-3.6L2.8 6.6l3.6-.5L8 2.8Z',
  file: 'M4.6 2.8h3.9l2.9 2.9v7.5H4.6V2.8Z M8.4 2.9v3h3',
};
function familyOf(name: string): string {
  const n = (name || '').toLowerCase();
  if (/chrome|msedge|edge|firefox|opera|brave|chromium/.test(n)) return 'browser';
  if (/powershell|pwsh|cmd|conhost|wt\.exe|windowsterminal|bash|sh\.exe|terminal/.test(n)) return 'terminal';
  if (/java|jdk|javaw/.test(n)) return 'java';
  if (/node|deno|bun|npm|pnpm/.test(n)) return 'node';
  if (/python|pythonw/.test(n)) return 'python';
  if (/mysql|mysqld|sql|postgres|redis|mongo|oracle|mariadb/.test(n)) return 'db';
  if (/msmpeng|defender|security|antivirus|360|huorong/.test(n)) return 'shield';
  if (/code|devenv|idea|clion|webstorm|goland|pycharm|vim|emacs|cursor/.test(n)) return 'code';
  if (/svchost|services|lsass|wininit|winlogon|dwm|fontdrvhost|spoolsv|taskhost|sihost|system|registry|smss|csrss/.test(n)) return 'gear';
  if (/explorer/.test(n)) return 'folder';
  if (/wechat|weixin|qq|dingtalk|feishu|wework|telegram|discord|slack/.test(n)) return 'chat';
  if (/everything|search|listary|anytxt/.test(n)) return 'magnifier';
  if (/wps|winword|excel|powerpnt|office|notepad/.test(n)) return 'doc';
  if (/docker|dockerd|containerd|kubectl/.test(n)) return 'box';
  if (/steam|argus|taskmgr/.test(n)) return 'star';
  return 'file';
}
function glyphPath(name: string): string {
  return GLYPHS[familyOf(name)] ?? GLYPHS.file;
}

/* ---------------- 选中 / 多选 ---------------- */

function onRowClick(ev: MouseEvent, r: ViewRow): void {
  if (ev.shiftKey && selectedPid.value != null) {
    // 连选：按当前可见顺序取两行之间的全部行
    const order = viewRows.value.map(x => x.pid);
    const a = order.indexOf(selectedPid.value);
    const b = order.indexOf(r.pid);
    if (a >= 0 && b >= 0) {
      const [from, to] = a <= b ? [a, b] : [b, a];
      const next = new Set(ev.ctrlKey || ev.metaKey ? selectedPids.value : []);
      for (let i = from; i <= to; i++) next.add(order[i]);
      selectedPids.value = next;
      selectedPid.value = r.pid;
      return;
    }
  }
  if (ev.ctrlKey || ev.metaKey) {
    const next = new Set(selectedPids.value);
    if (next.has(r.pid)) next.delete(r.pid);
    else next.add(r.pid);
    selectedPids.value = next;
    selectedPid.value = next.has(r.pid) ? r.pid : (next.size ? [...next][next.size - 1] : null);
    return;
  }
  selectedPids.value = new Set([r.pid]);
  selectedPid.value = r.pid;
}
function clearSelection(): void {
  selectedPid.value = null;
  selectedPids.value = new Set();
}
function isRowSelected(pid: number): boolean {
  return selectedPids.value.has(pid) || pid === selectedPid.value;
}

/* ---------------- 右键菜单（对齐参考图：图标 + 快捷键 + 子菜单） ---------------- */

interface MenuTarget { pids: number[]; rows: ViewRow[]; name: string }
const menu = ref<{ visible: boolean; x: number; y: number; target: MenuTarget | null }>({
  visible: false, x: 0, y: 0, target: null,
});

const PRIORITIES: Array<{ label: string; value: ProcessPriority }> = [
  { label: '实时', value: 'RealTime' },
  { label: '高', value: 'High' },
  { label: '高于正常', value: 'AboveNormal' },
  { label: '正常', value: 'Normal' },
  { label: '低于正常', value: 'BelowNormal' },
  { label: '低', value: 'Idle' },
];

const menuItems = computed<ReContextMenuItem[]>(() => {
  const t = menu.value.target;
  const n = t?.pids.length ?? 0;
  const many = n > 1;
  const has = n > 0;
  const first = t?.rows[0] ?? null;
  const hasPid = (first?.pid ?? 0) > 0;
  const watchedNow = !!first && isWatched(first);
  const suspended = !!first && suspendedPids.value.has(first.pid);
  const curPriority = String(detail.value?.priorityClass ?? '').toLowerCase();
  const cmdLine = String(first?.raw.command ?? '').trim();
  const imgPath = String((first?.raw as Record<string, unknown> | undefined)?.path ?? '').trim();
  return [
    {
      label: many ? `结束所选的 ${n} 个进程` : '结束进程',
      icon: 'CircleClose',
      command: 'kill',
      danger: true,
      shortcut: 'Del',
      disabled: !has,
    },
    {
      label: '结束进程树',
      icon: 'Sort',
      command: 'kill-tree',
      disabled: !has || !hasPid,
      title: '结束该进程及其全部子进程',
    },
    { separator: true },
    {
      label: suspended ? '恢复进程' : '暂停进程',
      icon: suspended ? 'VideoPlay' : 'VideoPause',
      command: 'toggle-suspend',
      disabled: !has || !hasPid,
      title: suspended ? '恢复被挂起的进程' : '挂起进程（后端 suspend-or-resume 通道）',
    },
    { label: '效率模式', icon: 'MagicStick', command: 'efficiency', disabled: true, title: '当前通道未提供效率模式' },
    {
      label: '优先级',
      icon: 'Operation',
      // 稳定 command：推送使菜单项重算时，ReContextMenu 靠它认出「同一项」并保持子菜单展开
      command: 'm-priority',
      disabled: !has || !hasPid,
      children: PRIORITIES.map(p => ({
        label: p.label,
        command: `prio-${p.value}`,
        disabled: !has || !hasPid,
        checked: curPriority === p.value.toLowerCase(),
        radio: 'priority',
      })),
    },
    {
      label: '高级',
      icon: 'Setting',
      command: 'm-advanced',
      disabled: !has || !hasPid,
      children: [
        { label: '进程检查', icon: 'Search', command: 'inspect', disabled: !hasPid, title: '查看句柄 / 文件 / DLL 模块 / 线程' },
        { label: '添加规则', icon: 'CirclePlus', command: 'add-rule', disabled: true, title: '当前通道未提供规则通道' },
        { label: '创建内存转储文件', icon: 'Document', command: 'dump', disabled: true, title: '当前通道未提供转储通道' },
      ],
    },
    { separator: true },
    { label: '观察进程', icon: 'View', command: 'observe', disabled: !hasPid, title: '切到「历史」页签的进程观察视图' },
    {
      label: watchedNow ? '从关注移除' : '添加到关注',
      icon: watchedNow ? 'StarFilled' : 'Star',
      command: 'toggle-watch',
      disabled: !has,
    },
    { separator: true },
    {
      label: '窗口',
      icon: 'FullScreen',
      command: 'm-window',
      disabled: true,
      title: '当前通道未提供窗口枚举能力',
      children: [{ label: '无窗口信息', disabled: true }],
    },
    { label: '打开文件位置', icon: 'FolderOpened', command: 'open-location', disabled: true, title: '远程主机不提供文件位置' },
    {
      label: '复制',
      icon: 'CopyDocument',
      command: 'm-copy',
      disabled: !has,
      children: [
        { label: '名称', icon: 'CopyDocument', command: 'copy-name', shortcut: 'Ctrl+C', disabled: !has },
        { label: '映像名称', icon: 'Monitor', command: 'copy-image', disabled: !has },
        { label: 'PID', icon: 'Key', command: 'copy-pid', disabled: !has },
        { label: '映像路径', icon: 'Link', command: 'copy-path', disabled: !has || !imgPath },
        { label: '命令行', icon: 'Document', command: 'copy-cmd', disabled: !has || !cmdLine },
        { label: '复制“内存”', icon: 'Coin', command: 'copy-mem', disabled: !has },
        { separator: true },
        { label: '详细信息', icon: 'InfoFilled', command: 'copy-detail', shortcut: 'Ctrl+Shift+C', disabled: !has },
      ],
    },
    { label: '详细信息', icon: 'InfoFilled', command: 'detail', shortcut: 'Enter', disabled: !hasPid },
  ];
});

function openMenu(ev: MouseEvent, target: MenuTarget): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, target };
}
function openMenuForGroup(ev: MouseEvent, g: ViewGroup): void {
  openMenu(ev, { pids: g.rows.map(r => r.pid), rows: g.rows, name: g.title });
}
function openMenuForRow(ev: MouseEvent, r: ViewRow): void {
  // 右键已选中的行（多选）→ 对整组选中行生效；右键未选中的行 → 先单选它
  if (selectedPids.value.has(r.pid) && selectedPids.value.size > 1) {
    const list = viewRows.value.filter(x => selectedPids.value.has(x.pid));
    openMenu(ev, { pids: list.map(x => x.pid), rows: list, name: r.label });
    return;
  }
  selectedPids.value = new Set([r.pid]);
  selectedPid.value = r.pid;
  openMenu(ev, { pids: [r.pid], rows: [r], name: r.exe || r.label });
}

/** 当前可见行里以 pid 为根的全部后代 PID */
function descendantsOf(pid: number): number[] {
  const kids = new Map<number, number[]>();
  for (const r of viewRows.value) {
    if (!r.ppid) continue;
    const arr = kids.get(r.ppid);
    if (arr) arr.push(r.pid);
    else kids.set(r.ppid, [r.pid]);
  }
  const out: number[] = [];
  const stack = [...(kids.get(pid) ?? [])];
  while (stack.length) {
    const p = stack.pop() as number;
    out.push(p);
    for (const c of kids.get(p) ?? []) stack.push(c);
  }
  return out;
}

async function killPids(pids: number[], name: string): Promise<void> {
  let done = 0;
  let failed = 0;
  for (const pid of pids) {
    try {
      await killProcess(pid, props.hostId ?? undefined);
      done++;
    } catch {
      failed++;
    }
  }
  if (failed) message.warning(`已结束 ${done} 个，${failed} 个失败`);
  else message.success(`已结束 ${done} 个进程`);
  if (selectedPid.value != null && pids.includes(selectedPid.value)) clearSelection();
  void load(true);
}

async function confirmKill(t: MenuTarget): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    t.pids.length > 1 ? `结束 ${t.name} 的 ${t.pids.length} 个进程？` : `结束进程 ${t.name}（PID ${t.pids[0]}）？`,
    '结束进程', '结束', '取消', 'warning',
  );
  if (!ok) return;
  await killPids(t.pids, t.name);
}

async function killTreeOf(row: ViewRow): Promise<void> {
  const kids = descendantsOf(row.pid);
  const ok = await confirmThen(
    message.confirm,
    `结束进程 ${row.label}（PID ${row.pid}）${kids.length ? `及其 ${kids.length} 个子进程` : '（没有子进程）'}？`,
    '结束进程树', '结束', '取消', 'warning',
  );
  if (!ok) return;
  await killPids([row.pid, ...kids], row.label);
}

async function toggleSuspend(row: ViewRow): Promise<void> {
  const suspended = suspendedPids.value.has(row.pid);
  try {
    await controlProcess(row.pid, suspended ? 'resume' : 'suspend', props.hostId ?? undefined);
    const next = new Set(suspendedPids.value);
    if (suspended) next.delete(row.pid);
    else next.add(row.pid);
    suspendedPids.value = next;
    message.success(suspended ? '已恢复进程' : '已暂停进程');
  } catch (e) {
    message.error(e instanceof Error && e.message ? e.message : '操作失败');
  }
}

async function applyPriority(row: ViewRow, priority: ProcessPriority): Promise<void> {
  try {
    await setProcessPriority(row.pid, priority, props.hostId ?? undefined);
    const label = PRIORITIES.find(p => p.value === priority)?.label ?? priority;
    message.success(`优先级已设为 ${label}`);
    if (selectedPid.value === row.pid) void loadDetail(row.pid);
  } catch (e) {
    message.error(e instanceof Error && e.message ? e.message : '设置优先级失败');
  }
}

async function onMenuSelect(command: string): Promise<void> {
  const t = menu.value.target;
  if (!t) return;
  const row = t.rows[0];
  if (command === 'kill') {
    await confirmKill(t);
    return;
  }
  if (command === 'kill-tree') {
    if (row) await killTreeOf(row);
    return;
  }
  if (command === 'toggle-suspend') {
    if (row) await toggleSuspend(row);
    return;
  }
  if (command === 'inspect') {
    if (row) await openInspect(row);
    return;
  }
  if (command.startsWith('prio-')) {
    if (row) await applyPriority(row, command.slice(5) as ProcessPriority);
    return;
  }
  if (command === 'observe') {
    openHistory();
    return;
  }
  if (command === 'toggle-watch') {
    toggleWatch(t.rows);
    return;
  }
  if (command === 'detail') {
    selectedPid.value = t.pids[0] ?? null;
    selectedPids.value = new Set(t.pids);
    return;
  }
  if (command.startsWith('copy-')) {
    const rawRow = (row?.raw ?? {}) as Record<string, unknown>;
    const text = command === 'copy-name' ? t.rows.map(r => r.label).join(', ')
      : command === 'copy-image' ? t.rows.map(r => r.exe).join(', ')
        : command === 'copy-pid' ? t.pids.join(', ')
          : command === 'copy-path' ? String(rawRow.path ?? '')
            : command === 'copy-mem' ? memText(row?.memMb ?? 0)
              : command === 'copy-detail'
                ? [`名称：${row?.label ?? ''}`, `映像名称：${row?.exe ?? ''}`, `PID：${row?.pid ?? ''}`, `映像路径：${String(rawRow.path ?? '—')}`, `命令行：${String(rawRow.command ?? '—')}`, `内存：${memText(row?.memMb ?? 0)}`].join('\n')
                : String(rawRow.command ?? '');
    await copyText(text);
  }
}

async function copyText(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    message.success('已复制');
  } catch {
    message.warning('复制失败');
  }
}

/** 快捷方式：Ctrl+F 聚焦搜索、Del 结束选中进程、Enter 打开详情、Esc 关闭菜单 / 清空搜索 */
function onKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchEl.value?.focus();
    searchEl.value?.select();
    return;
  }
  const editing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (editing) return;
  if (inspect.value.open) {
    if (e.key === 'Escape') closeInspect();
    return;
  }
  if (menu.value.visible) {
    if (e.key === 'Escape') { menu.value.visible = false; return; }
    if (e.key === 'Delete') { void onMenuSelect('kill'); return; }
    if (e.key === 'Enter') { void onMenuSelect('detail'); return; }
    return;
  }
  if (selectedPids.value.size > 1) {
    if (e.key === 'Delete') {
      const list = viewRows.value.filter(r => selectedPids.value.has(r.pid));
      void confirmKill({ pids: list.map(r => r.pid), rows: list, name: list[0]?.label ?? '' });
    }
    return;
  }
  if (selectedPid.value == null) return;
  if (e.key === 'Delete') {
    const row = viewRows.value.find(r => r.pid === selectedPid.value);
    if (row) void killRow(row);
  }
}

/* ---------------- 详细信息面板开关 ---------------- */

const railVisible = computed<boolean>(() => panelMode.value === 'always'
  || (panelMode.value === 'selected' && selectedPid.value != null));

const panelTip = computed<string>(() => {
  if (panelMode.value === 'always') return '详细信息面板：始终显示\n单击改为“选中进程时显示”，右键可直接选择';
  if (panelMode.value === 'selected') return '详细信息面板：选中进程时显示\n单击隐藏，右键可直接选择';
  return '详细信息面板：隐藏\n单击改为“始终显示”，右键可直接选择';
});
function cyclePanel(): void {
  panelMode.value = panelMode.value === 'always' ? 'selected' : panelMode.value === 'selected' ? 'hidden' : 'always';
}

/* ---------------- 进程详情（右侧栏第二态） ---------------- */

const detail = ref<ProcessDetailInfo | null>(null);
const detailChildren = ref<ProcessInfo[]>([]);
const detailLoading = ref(false);
const detailError = ref('');
/** 详情里 CPU / 内存两张小实时图的历史样本（每次取详情追加一点） */
const detailCpuHist = ref<number[]>([]);
const detailMemHist = ref<number[]>([]);
const DETAIL_HIST_MAX = 40;

const detailRow = computed<ViewRow | null>(() => viewRows.value.find(r => r.pid === selectedPid.value) ?? null);
/** 详情头部「观察进程」眼睛是否点亮（= 在关注名单里） */
const detailWatch = computed<boolean>(() => {
  const r = detailRow.value;
  return !!r && isWatched(r);
});

const detailFacts = computed(() => {
  const d = detail.value;
  const row = detailRow.value;
  const raw = (row?.raw ?? {}) as Record<string, unknown>;
  const parentPid = toNum(d?.ppid ?? raw.ppid ?? row?.ppid);
  const hasPrio = d?.priorityClass != null || d?.priority != null;
  return {
    cpu: d?.cpuUsage ?? row?.cpu ?? null,
    memMb: d?.rss != null ? d.rss / 1048576 : (row?.memMb ?? null),
    threads: d?.threadCount ?? row?.threads ?? null,
    handles: d?.handleCount ?? null,
    status: d?.status ?? (raw.state != null ? String(raw.state) : '—'),
    startTime: (d?.startTimeMs != null && d.startTimeMs > 0)
      ? new Date(d.startTimeMs).toLocaleString('zh-CN', { hour12: false })
      : (raw.startTime != null && String(raw.startTime).trim() ? String(raw.startTime) : '—'),
    uptime: d?.runTimeSec != null ? fmtUptime(d.runTimeSec) : '—',
    priority: hasPrio ? String(d?.priorityClass ?? d?.priority) : '—',
    user: d?.user ?? (raw.user != null && String(raw.user).trim() ? String(raw.user) : '—'),
    integrity: d?.elevated == null ? '—' : (d.elevated ? '高 (已提升)' : '中'),
    arch: d?.wow64 == null ? '—' : (d.wow64 ? '32 位 (x86)' : '64 位 (x64)'),
    session: d?.sessionId != null ? String(d.sessionId) : '—',
    parentPid,
    privateBytes: bytesText(d?.privateBytes),
    rss: d?.rss != null ? bytesText(d.rss) : '—',
    sharedBytes: bytesText(d?.sharedBytes),
    virtualMemory: bytesText(d?.virtualMemory),
    ioRead: bytesText(d?.ioReadBytes),
    ioWrite: bytesText(d?.ioWrittenBytes),
    ioReadCount: d?.ioReadCount != null ? countText(d.ioReadCount) : '—',
    ioWriteCount: d?.ioWriteCount != null ? countText(d.ioWriteCount) : '—',
    cmd: String(d?.commandLine ?? row?.raw.command ?? ''),
  };
});

/** 详情「进程」段其余行（PID / 父进程 / 子进程单独渲染） */
const detailProcRows = computed<Array<{ k: string; v: string }>>(() => {
  const f = detailFacts.value;
  const paused = !!detailRow.value && suspendedPids.value.has(detailRow.value.pid);
  return [
    { k: '启动时间', v: f.startTime },
    { k: '运行时长', v: f.uptime },
    { k: '用户', v: f.user },
    { k: '完整性', v: f.integrity },
    { k: '架构', v: f.arch },
    { k: '优先级', v: f.priority },
    { k: 'I/O 优先级', v: '—' },
    { k: '内存优先级', v: '—' },
    { k: '效率模式', v: '—' },
    { k: '已暂停', v: paused ? '是' : '否' },
    { k: '会话', v: f.session },
  ];
});

/** 详情「资源」段：后端详情接口给了的显示数值，没给的显示「—」 */
const detailResourceRows = computed<Array<{ k: string; v: string }>>(() => {
  const f = detailFacts.value;
  const d = (detail.value ?? {}) as Record<string, unknown>;
  const pct = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v)}%` : '—');
  const cnt = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? countText(v) : '—');
  return [
    { k: '内核 CPU', v: pct(d.kernelCpuPercent) },
    { k: '用户 CPU', v: pct(d.userCpuPercent) },
    { k: '上下文切换', v: cnt(d.contextSwitches) },
    { k: '专用工作集', v: f.privateBytes },
    { k: '工作集', v: f.rss },
    { k: '共享工作集', v: f.sharedBytes },
    { k: '提交大小', v: bytesText(d.commitBytes) },
    { k: '虚拟地址空间', v: f.virtualMemory },
    { k: '分页池', v: bytesText(d.pagedPoolBytes) },
    { k: '非分页池', v: bytesText(d.nonPagedPoolBytes) },
    { k: '缺页', v: cnt(d.pageFaults) },
    { k: '磁盘读取', v: f.ioRead },
    { k: '磁盘写入', v: f.ioWrite },
    { k: 'I/O 读取', v: f.ioReadCount },
    { k: 'I/O 写入', v: f.ioWriteCount },
    { k: '其他 I/O', v: '—' },
    { k: 'GPU', v: '—' },
    { k: '专用 GPU 内存', v: '—' },
    { k: '共享 GPU 内存', v: '—' },
    { k: '网络', v: '—' },
    { k: '线程', v: countText(f.threads) },
    { k: '句柄', v: countText(f.handles) },
  ];
});

/** 详情「累计」段 */
const detailTotalRows = computed<Array<{ k: string; v: string }>>(() => {
  const d = (detail.value ?? {}) as Record<string, unknown>;
  const ms = typeof d.cpuTimeMs === 'number' ? fmtUptime(Math.round(d.cpuTimeMs / 1000)) : '—';
  const ums = typeof d.userCpuTimeMs === 'number' ? fmtUptime(Math.round(d.userCpuTimeMs / 1000)) : '—';
  return [{ k: 'CPU 时间', v: ms }, { k: '用户 CPU 时间', v: ums }];
});

/** 详情里的父进程：在已加载的行里找得到就给可点的链接 */
const parentRow = computed<ViewRow | null>(() => {
  const ppid = detailFacts.value.parentPid;
  return ppid > 0 ? (allByPid.value.get(ppid) ?? null) : null;
});

/** 详情里的子进程数量：优先详情接口给的直接子进程，否则用已加载行兜底 */
const detailChildCount = computed<number>(() => {
  const pid = selectedPid.value;
  if (pid == null) return 0;
  if (detailChildren.value.length) return detailChildren.value.length;
  return viewRows.value.filter(r => r.ppid === pid).length;
});

/** 详情小图：CPU 百分比 / 内存 MB 的曲线 */
/**
 * 详情小图与顶部统计同款：Catmull-Rom 平滑曲线 + 渐变面积，只是数据换成当前选中 PID 的历史样本。
 * 只有一个样本（刚选中进程）时先画当前值的水平线 + 面积，等后续推送到达再累积成曲线。
 */
function detailSpark(values: number[], maxHint?: number, width = 200, height = 56): { line: string; area: string } {
  if (!values.length) return { line: '', area: '' };
  const max = Math.max(maxHint ?? 0, ...values) || 1;
  const yOf = (v: number): number => height - 3 - (Math.min(v, max) / max) * (height - 8);
  if (values.length === 1) {
    const y = yOf(values[0]).toFixed(1);
    const line = `M0 ${y} L${width} ${y}`;
    return { line, area: `${line} L${width} ${height} L0 ${height} Z` };
  }
  const step = width / (values.length - 1);
  const xy = values.map((v, i) => ({ x: i * step, y: yOf(v) }));
  let line = `M${xy[0].x.toFixed(1)} ${xy[0].y.toFixed(1)}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[Math.max(0, i - 1)];
    const p1 = xy[i];
    const p2 = xy[i + 1];
    const p3 = xy[Math.min(xy.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    line += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return { line, area: `${line} L${width} ${height} L0 ${height} Z` };
}
const detailCpuSpark = computed(() => detailSpark(detailCpuHist.value, 100));
const detailMemSpark = computed(() => detailSpark(detailMemHist.value, Math.max(...detailMemHist.value, 1)));

function pushDetailSample(): void {
  const f = detailFacts.value;
  if (f.cpu != null) detailCpuHist.value = [...detailCpuHist.value, f.cpu].slice(-DETAIL_HIST_MAX);
  if (f.memMb != null) detailMemHist.value = [...detailMemHist.value, f.memMb].slice(-DETAIL_HIST_MAX);
}

async function loadDetail(pid: number): Promise<void> {
  const hid = props.hostId ?? undefined;
  detailLoading.value = true;
  detailError.value = '';
  detail.value = null;
  detailChildren.value = [];
  const [d, c] = await Promise.all([
    fetchProcessDetail(pid, hid).catch(() => null),
    fetchProcessChildren(pid, hid).catch(() => [] as ProcessInfo[]),
  ]);
  if (selectedPid.value !== pid) return;
  detail.value = d ?? null;
  detailChildren.value = Array.isArray(c) ? c : [];
  detailError.value = d ? '' : '进程详情通道未提供';
  detailLoading.value = false;
  pushDetailSample();
}

watch(selectedPid, pid => {
  detailCpuHist.value = [];
  detailMemHist.value = [];
  if (pid == null) {
    detail.value = null;
    detailChildren.value = [];
    detailError.value = '';
    detailLoading.value = false;
    return;
  }
  void loadDetail(pid);
});

async function killRow(row: ViewRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `结束进程 ${row.label}（PID ${row.pid}）？`,
    '结束进程', '结束', '取消', 'warning',
  );
  if (!ok) return;
  try {
    await killProcess(row.pid, props.hostId ?? undefined);
    message.success('已结束进程');
    clearSelection();
    void load(true);
  } catch (e) {
    message.error(e instanceof Error && e.message ? e.message : '结束进程失败');
  }
}

/* ---------------- 进程检查（句柄 / 文件 / DLL 模块 / 线程） ---------------- */

type InspectTab = 'handles' | 'files' | 'modules' | 'threads';
const inspect = ref<{
  open: boolean;
  pid: number;
  name: string;
  exe: string;
  tab: InspectTab;
  loading: boolean;
  partial: boolean;
  handles: ProcessHandleInfo[];
  files: ProcessHandleInfo[];
  modules: ProcessModuleInfo[];
  threads: ThreadInfo[];
}>({
  open: false, pid: 0, name: '', exe: '', tab: 'handles', loading: false, partial: false,
  handles: [], files: [], modules: [], threads: [],
});

const inspectTabs: Array<{ key: InspectTab; label: string }> = [
  { key: 'handles', label: '句柄' },
  { key: 'files', label: '文件' },
  { key: 'modules', label: 'DLL / 模块' },
  { key: 'threads', label: '线程' },
];

const inspectRowCount = computed<number>(() => {
  const s = inspect.value;
  if (s.tab === 'handles') return s.handles.length;
  if (s.tab === 'files') return s.files.length;
  if (s.tab === 'modules') return s.modules.length;
  return s.threads.length;
});

function threadField(t: ThreadInfo, key: string): string {
  const raw = t as Record<string, unknown>;
  const v = raw[key];
  return v == null || v === '' ? '—' : String(v);
}

async function loadInspect(): Promise<void> {
  const st = inspect.value;
  if (!st.open) return;
  st.loading = true;
  st.partial = false;
  const hid = props.hostId ?? undefined;
  let partial = false;
  const [h, m, t] = await Promise.all([
    fetchProcessHandles(st.pid, hid).catch(() => { partial = true; return [] as ProcessHandleInfo[]; }),
    fetchProcessModules(st.pid, hid).catch(() => { partial = true; return [] as ProcessModuleInfo[]; }),
    fetchProcessThreads(st.pid, hid).catch(() => { partial = true; return [] as ThreadInfo[]; }),
  ]);
  if (!inspect.value.open || inspect.value.pid !== st.pid) return;
  inspect.value.handles = Array.isArray(h) ? h : [];
  inspect.value.files = inspect.value.handles.filter(x => /file/i.test(String(x.kind ?? '')) || /[\\/]/.test(String(x.name ?? '')));
  inspect.value.modules = Array.isArray(m) ? m : [];
  inspect.value.threads = Array.isArray(t) ? t : [];
  inspect.value.partial = partial;
  inspect.value.loading = false;
}

async function openInspect(row: ViewRow): Promise<void> {
  inspect.value = { open: true, pid: row.pid, name: row.label, exe: row.exe, tab: 'handles', loading: true, partial: false, handles: [], files: [], modules: [], threads: [] };
  await loadInspect();
}
function closeInspect(): void {
  inspect.value.open = false;
}
async function copyInspect(): Promise<void> {
  const s = inspect.value;
  let text = '';
  if (s.tab === 'handles') text = s.handles.map(h => `${h.id}\t${h.kind ?? ''}\t${h.name ?? ''}\t${h.access ?? ''}`).join('\n');
  else if (s.tab === 'files') text = s.files.map(h => `${h.name ?? ''}\t${h.id}\t${h.access ?? ''}`).join('\n');
  else if (s.tab === 'modules') text = s.modules.map(m => `${m.baseAddress ?? ''}\t${m.size ?? ''}\t${m.path || m.name || ''}`).join('\n');
  else text = s.threads.map(t => `${t.tid}\t${threadField(t, 'priority')}\t${threadField(t, 'state')}\t${threadField(t, 'waitReason')}\t${threadField(t, 'cpuTime')}\t${threadField(t, 'contextSwitches')}`).join('\n');
  await copyText(text);
}

/* ---------------- 本机配置 / 页脚 ---------------- */

const specCards = computed(() => {
  const s = props.spec;
  const none = '通道未提供';
  const cpuSub = [s?.cpuCores ? `${s.cpuCores} 核` : '', s?.cpuThreads ? `${s.cpuThreads} 线程` : '', s?.cpuFreqGhz ? `基准 ${s.cpuFreqGhz} GHz` : '']
    .filter(Boolean).join(' · ');
  const memSub = [s?.memType ?? '', s?.memSpeedMt ? `${s.memSpeedMt} MT/s` : '', s?.memSlotsTotal ? `已用插槽 ${s.memSlotsUsed ?? '—'} / ${s.memSlotsTotal}` : '']
    .filter(Boolean).join(' · ');
  const disks = (s?.disks ?? [])
    .map(d => [d.model, d.sizeGb ? `${d.sizeGb} GB` : '', d.type, d.volumes].filter(Boolean).join(' · '))
    .filter(Boolean);
  const nics = (s?.nics ?? [])
    .map(n => [n.name, n.kind, n.speed].filter(Boolean).join(' · '))
    .filter(Boolean);
  const gpu = [s?.gpuModel ?? '', s?.gpuMemGb ? `${s.gpuMemGb} GB 显存` : ''].filter(Boolean).join(' · ');
  return [
    { key: 'cpu', icon: Cpu, title: '处理器', value: s?.cpuName || none, sub: cpuSub, tone: 'cpu' },
    { key: 'mem', icon: Coin, title: '内存', value: s?.memTotalMb ? fmtMb(s.memTotalMb) : none, sub: memSub, tone: 'mem' },
    { key: 'disk', icon: Files, title: '存储', value: disks[0] || none, sub: disks.slice(1).join('\n'), tone: 'io' },
    { key: 'net', icon: Connection, title: '以太网', value: nics[0] || none, sub: nics.slice(1).join('\n'), tone: 'net' },
    { key: 'gpu', icon: Monitor, title: '显卡', value: gpu || none, sub: '', tone: 'gpu' },
  ];
});

const operatorName = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return String(info.nickname ?? info.username ?? info.userName ?? '').trim();
});

const pagefileText = computed(() => {
  const w = props.whole;
  if (w?.pagefileUsedMb == null || w?.pagefileTotalMb == null) return '—';
  return `${Math.round(w.pagefileUsedMb)} / ${Math.round(w.pagefileTotalMb)} MB`;
});
const cacheText = computed(() => {
  const bytes = props.whole?.cachedBytes;
  return bytes == null ? '—' : fmtMb(bytes / 1048576);
});
const uptimeText = computed(() => (props.whole?.uptimeSec != null ? fmtUptime(props.whole.uptimeSec) : '—'));

async function copySpecs(): Promise<void> {
  const lines = [`${props.hostName || '主机'}`, ...specCards.value.map(c => `${c.title}：${c.value}`)];
  await copyText(lines.join('\n'));
}

onMounted(() => {
  loadWatch();
  loadCols();
  loadHeat();
  void load();
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  hideHoverPop();
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="ap">
    <!-- 工具条：搜索框（左） + 布局三态 / 关注 / 隐藏系统组件 / 详细信息面板（右） -->
    <div class="ap-toolbar">
      <label class="ap-search" :class="{ 'is-focus': searchFocus }">
        <ReIcon name="Search" :size="15" class="ap-search__ico" />
        <input
          ref="searchEl"
          v-model="keyword"
          class="ap-search__input"
          type="text"
          placeholder="进程、PID 或命令行，多个用 | 分隔"
          aria-label="搜索进程"
          @focus="searchFocus = true"
          @blur="searchFocus = false"
          @keydown.esc="keyword = ''"
        />
        <kbd v-if="!keyword" class="ap-search__kbd">Ctrl+F</kbd>
        <button v-else type="button" class="ap-search__clear" aria-label="清空搜索" @click="keyword = ''">
          <ReIcon name="Close" :size="13" />
        </button>
      </label>

      <div class="ap-tools">
        <div class="ap-seg" role="group" aria-label="进程列表布局">
          <button
            type="button"
            class="ap-seg__btn"
            :class="{ 'is-on': viewMode === 'app' }"
            aria-label="按应用"
            :aria-pressed="viewMode === 'app'"
            title="按应用"
            @click="viewMode = 'app'"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <rect x="3.2" y="3.2" width="5.6" height="5.6" rx="1.4" />
              <rect x="11.2" y="3.2" width="5.6" height="5.6" rx="1.4" />
              <rect x="3.2" y="11.2" width="5.6" height="5.6" rx="1.4" />
              <rect x="11.2" y="11.2" width="5.6" height="5.6" rx="1.4" />
            </svg>
          </button>
          <button
            type="button"
            class="ap-seg__btn"
            :class="{ 'is-on': viewMode === 'tree' }"
            aria-label="进程树"
            :aria-pressed="viewMode === 'tree'"
            title="进程树"
            @click="viewMode = 'tree'"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M4 5h4M4 5v10M4 10h4M4 15h4" />
              <path d="M10 5h6M10 10h6M10 15h6" />
            </svg>
          </button>
          <button
            type="button"
            class="ap-seg__btn"
            :class="{ 'is-on': viewMode === 'list' }"
            aria-label="列表"
            :aria-pressed="viewMode === 'list'"
            title="列表"
            @click="viewMode = 'list'"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M4 5h2M8 5h8M4 10h2M8 10h8M4 15h2M8 15h8" />
            </svg>
          </button>
          <button
            type="button"
            class="ap-seg__btn"
            :class="{ 'is-on': viewMode === 'disk' }"
            aria-label="磁盘"
            :aria-pressed="viewMode === 'disk'"
            title="磁盘"
            @click="viewMode = 'disk'"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <ellipse cx="10" cy="5.6" rx="5.6" ry="2.2" />
              <path d="M4.4 5.6v8.8c0 1.2 2.5 2.2 5.6 2.2s5.6-1 5.6-2.2V5.6" />
              <path d="M4.4 10c0 1.2 2.5 2.2 5.6 2.2s5.6-1 5.6-2.2" />
            </svg>
          </button>
        </div>

        <button
          type="button"
          class="ap-square ap-square--star"
          :class="{ 'is-on': onlyWatched }"
          aria-label="显示关注的进程"
          :aria-pressed="onlyWatched"
          title="显示关注的进程&#10;可在“更多操作”菜单中管理关注的进程。"
          @click="onlyWatched = !onlyWatched"
        >
          <ReIcon :name="onlyWatched ? 'StarFilled' : 'Star'" :size="16" />
        </button>

        <button
          type="button"
          class="ap-square"
          :class="{ 'is-on': hideSystem }"
          aria-label="隐藏 Windows 系统组件"
          :aria-pressed="hideSystem"
          title="隐藏 Windows 系统组件及额外隐藏名单中的进程，保留始终显示名单。仅影响列表显示。"
          @click="hideSystem = !hideSystem"
        >
          <ReIcon name="Hide" :size="16" />
        </button>

        <button
          type="button"
          class="ap-square"
          :class="{ 'is-on': panelMode !== 'hidden' }"
          aria-label="详细信息面板"
          :aria-pressed="panelMode !== 'hidden'"
          :title="panelTip"
          @click="cyclePanel"
          @contextmenu.prevent="cyclePanel"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
            <path d="M11.4 4.6v11" :fill="panelMode !== 'hidden' ? 'currentColor' : 'none'" class="ap-square__fill" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 顶部实时图表：五张卡 = 左信息块 + 右平滑面积图（吃满剩余宽度，右上角标量程） -->
    <div class="ap-vitals">
      <div v-for="v in vitals" :key="v.key" class="ap-vital" :class="`is-${v.tone}`">
        <div class="ap-vital__info">
          <div class="ap-vital__head">
            <i class="ap-vital__dot" aria-hidden="true"></i>
            <span class="ap-vital__label">{{ v.label }}</span>
          </div>
          <div class="ap-vital__value">{{ v.value }}</div>
          <div v-if="v.sub" class="ap-vital__sub">{{ v.sub }}</div>
        </div>
        <div class="ap-vital__chart">
          <span class="ap-vital__peak">{{ v.peak }}</span>
          <svg class="ap-vital__spark" viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient :id="`ap-vgrad-${v.key}`" x1="0" y1="0" x2="0" y2="1">
                <stop class="ap-vital__stop0" offset="0" />
                <stop class="ap-vital__stop1" offset="1" />
              </linearGradient>
            </defs>
            <path v-if="v.area" :d="v.area" :fill="`url(#ap-vgrad-${v.key})`" stroke="none" />
            <path v-if="v.path" :d="v.path" class="ap-vital__line" />
          </svg>
        </div>
      </div>
    </div>

    <div class="ap-body" :class="{ 'is-rail-hidden': !railVisible }">
      <div class="ap-tblarea">
        <div v-if="error" class="ap-empty">
          <b>进程列表加载失败</b>
          <p>{{ error }}</p>
          <ReButton icon="RefreshRight" :show-text="true" @click="load()">重试</ReButton>
        </div>
        <div v-else-if="!booted" class="ap-empty">正在读取进程列表…</div>

        <!-- 进程表：官方 ReTable（vxe 引擎）列 schema；表头分隔线与背景同色（不可见）但仍可拖拽列宽 -->
        <div
          v-else-if="viewMode !== 'disk'"
          class="ap-tablewrap ap-ptable"
          role="table"
          aria-label="进程列表"
          @click="onTableClick"
          @contextmenu="onTableCtx"
          @mouseover="onTableHover"
          @mouseout="onTableHoverOut"
          @scroll.passive="hideHoverPop"
        >
          <ReTable
            ref="tableRef"
            :data="reData"
            :columns="reColumns"
            row-key="id"
            table-id="argus-processes"
            :border="false"
            :pagination="false"
            :toolbar="false"
            :row-height="28"
            :row-style="reRowStyle"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            :context-menu="emptyCtxMenu"
            :empty-text="keyword || hideSystem || onlyWatched ? '没有符合条件的进程' : '当前主机没有返回进程记录'"
            @header-contextmenu="onReHeaderCtx"
          >
            <template v-for="c in visibleCols" :key="`col-${c.key}`" #[`col-${c.key}`]="{ row }">
              <span v-if="c.key === 'name'" class="ap-cell ap-cell--name">
                <!-- 按应用：组行 -->
                <template v-if="row.kind === 'group' && row.group">
                  <i class="ap-caret" :class="{ open: !row.collapsed }"></i>
                  <i class="ap-tile" :style="tileStyle(row.group.key)">
                    <img v-if="iconOf(row.group.key)" :src="iconOf(row.group.key)" alt="" />
                    <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(row.group.key)" /></svg>
                  </i>
                  <b class="ap-app">{{ row.group.title }}</b>
                  <span class="ap-count">{{ row.group.rows.length }}</span>
                  <span class="ap-sub">{{ row.group.exe }}</span>
                </template>
                <!-- 按应用：子进程行（图标与主进程一致） -->
                <template v-else-if="viewMode === 'app' && row.row">
                  <i class="ap-indent"></i>
                  <i class="ap-tile" :style="tileStyle(rootExeOf(row.row))">
                    <img v-if="iconOf(rootExeOf(row.row))" :src="iconOf(rootExeOf(row.row))" alt="" />
                    <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(rootExeOf(row.row))" /></svg>
                  </i>
                  <b class="ap-app">{{ row.row.label }}</b>
                  <span class="ap-sub">{{ row.row.exe }}</span>
                </template>
                <!-- 进程树 -->
                <template v-else-if="viewMode === 'tree' && row.row">
                  <i
                    class="ap-caret"
                    :class="{ open: !row.collapsed, 'ap-caret--none': !row.hasChildren }"
                    @click.stop="row.hasChildren && toggleGroup(`t-${row.row.pid}`)"
                  ></i>
                  <span class="ap-tree-indent" :style="{ width: `${row.depth * 14}px` }"></span>
                  <i class="ap-tile" :style="tileStyle(rootExeOf(row.row))">
                    <img v-if="iconOf(rootExeOf(row.row))" :src="iconOf(rootExeOf(row.row))" alt="" />
                    <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(rootExeOf(row.row))" /></svg>
                  </i>
                  <b class="ap-app">{{ row.row.exe || row.row.label }}</b>
                  <span class="ap-sub">{{ row.row.pid }}</span>
                </template>
                <!-- 列表 -->
                <template v-else-if="row.row">
                  <i class="ap-tile" :style="tileStyle(rootExeOf(row.row))">
                    <img v-if="iconOf(rootExeOf(row.row))" :src="iconOf(rootExeOf(row.row))" alt="" />
                    <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(rootExeOf(row.row))" /></svg>
                  </i>
                  <b class="ap-app">{{ row.row.label }}</b>
                  <span class="ap-sub">{{ row.row.exe }}</span>
                </template>
              </span>
              <span v-else class="ap-cell" :style="row.heat[c.key]">{{ rowText(row, c.key) }}</span>
            </template>
            <template v-for="c in visibleCols" :key="`hdr-${c.key}`" #[`hdr-${c.key}`]>
              <span class="ap-hd" :class="{ 'ap-hd--l': c.key === 'name' }">
                <b>{{ headTotalText(c.key) }}</b>
                <i>{{ c.label }}<em v-if="sortKey === columnSortKey(c.key)" class="ap-sort">{{ sortDir === 'asc' ? '▲' : '▼' }}</em></i>
              </span>
            </template>
          </ReTable>
        </div>

        <!-- 磁盘表：按进程的磁盘 I/O，UI 与进程表同一套（行高 / 热度 / 图标 / 选中 / 右键菜单 / 右侧详情） -->
        <div
          v-else
          class="ap-tablewrap ap-dtable"
          role="table"
          aria-label="磁盘 I/O 进程列表"
          @click="onTableClick"
          @contextmenu="onTableCtx"
          @mouseover="onTableHover"
          @mouseout="onTableHoverOut"
          @scroll.passive="hideHoverPop"
        >
          <ReTable
            ref="diskTableRef"
            :data="diskData"
            :columns="diskColumns"
            row-key="id"
            table-id="argus-disk"
            :border="false"
            :pagination="false"
            :toolbar="false"
            :row-height="28"
            :row-style="diskRowStyle"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            :context-menu="emptyCtxMenu"
            empty-text="当前主机没有磁盘 I/O 活跃的进程"
            @header-contextmenu="onReHeaderCtx"
          >
            <template v-for="c in DISK_COLS" :key="`dcol-${c.key}`" #[`dcol-${c.key}`]="{ row }">
              <span v-if="c.key === 'name'" class="ap-cell ap-cell--name">
                <i class="ap-tile" :style="tileStyle(rootExeOf(row.row))">
                  <img v-if="iconOf(rootExeOf(row.row))" :src="iconOf(rootExeOf(row.row))" alt="" />
                  <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(rootExeOf(row.row))" /></svg>
                </i>
                <b class="ap-app">{{ row.name }}</b>
                <span class="ap-sub">{{ row.exe }}</span>
              </span>
              <span
                v-else
                class="ap-cell"
                :class="{ 'ap-cell--l': c.key === 'file' || c.key === 'prio' || c.key === 'resp' || c.key === 'orig' }"
                :style="diskHeatStyle(row, c.key)"
              >{{ diskCellText(row, c.key) }}</span>
            </template>
            <template v-for="c in DISK_COLS" :key="`dhdr-${c.key}`" #[`dhdr-${c.key}`]>
              <span class="ap-hd" :class="{ 'ap-hd--l': c.key === 'name' || c.key === 'file' || c.key === 'prio' || c.key === 'resp' || c.key === 'orig' }">
                <b>{{ diskHeadTotal(c.key) }}</b>
                <i>{{ c.label }}<em v-if="diskSortKey === c.key" class="ap-sort">{{ diskSortDir === 'asc' ? '▲' : '▼' }}</em></i>
              </span>
            </template>
          </ReTable>
        </div>
      </div>
      <aside v-show="railVisible" class="ap-rail">
        <!-- 详情态：进程信息（进程 / 资源 / 累计 / 命令行），底部按钮固定在栏底 -->
        <template v-if="detailRow">
          <header class="ap-detail__head">
            <i class="ap-tile ap-tile--lg" :style="tileStyle(rootExeOf(detailRow))">
              <img v-if="iconOf(rootExeOf(detailRow))" :src="iconOf(rootExeOf(detailRow))" alt="" />
              <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path :d="glyphPath(rootExeOf(detailRow))" /></svg>
            </i>
            <div class="ap-detail__id">
              <b>{{ detailRow.label }}</b>
              <span>{{ detailRow.exe }}<template v-if="detailFacts.user && detailFacts.user !== '—'"> · {{ detailFacts.user }}</template></span>
            </div>
            <!-- 图标 2×2：第一行 复制 / 关闭，第二行 进程检查（放大镜）/ 观察进程（眼睛，参考图 Everything 详情头部） -->
            <div class="ap-rail__icons">
              <button type="button" class="ap-iconbtn" aria-label="复制命令行" title="复制命令行" @click="copyText(detailFacts.cmd)">
                <ReIcon name="CopyDocument" :size="15" />
              </button>
              <button type="button" class="ap-iconbtn" aria-label="关闭详情" title="关闭详情" @click="clearSelection">
                <ReIcon name="Close" :size="15" />
              </button>
              <button type="button" class="ap-iconbtn" aria-label="进程检查" title="进程检查（句柄 / 文件 / DLL 模块 / 线程）" @click="detailRow && openInspect(detailRow)">
                <ReIcon name="Search" :size="15" />
              </button>
              <button
                type="button"
                class="ap-iconbtn ap-iconbtn--eye"
                :class="{ 'is-on': detailWatch }"
                aria-label="观察进程"
                :aria-pressed="detailWatch"
                :title="detailWatch ? '停止观察进程（从关注名单移除）' : '观察进程（加入关注名单）'"
                @click="detailRow && toggleWatch([detailRow])"
              >
                <ReIcon name="View" :size="15" />
              </button>
            </div>
          </header>

          <!-- 与顶部统计同款的小实时图（平滑曲线 + 渐变面积），数据是当前选中 PID 的历史样本 -->
          <div class="ap-detail__cards">
            <div class="ap-detail__card is-cpu">
              <div class="ap-detail__card-top">
                <span class="ap-detail__card-k"><i class="ap-vital__dot"></i>CPU</span>
                <strong>{{ pctText(detailFacts.cpu) }}</strong>
              </div>
              <div class="ap-detail__chart">
                <svg class="ap-detail__spark" viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="ap-dgrad-cpu" x1="0" y1="0" x2="0" y2="1">
                      <stop class="ap-vital__stop0" offset="0" />
                      <stop class="ap-vital__stop1" offset="1" />
                    </linearGradient>
                  </defs>
                  <path v-if="detailCpuSpark.area" :d="detailCpuSpark.area" fill="url(#ap-dgrad-cpu)" stroke="none" />
                  <path v-if="detailCpuSpark.line" :d="detailCpuSpark.line" class="ap-vital__line" />
                </svg>
              </div>
            </div>
            <div class="ap-detail__card is-mem">
              <div class="ap-detail__card-top">
                <span class="ap-detail__card-k"><i class="ap-vital__dot"></i>内存</span>
                <strong>{{ detailFacts.memMb != null ? memText(detailFacts.memMb) : '—' }}</strong>
              </div>
              <div class="ap-detail__chart">
                <svg class="ap-detail__spark" viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="ap-dgrad-mem" x1="0" y1="0" x2="0" y2="1">
                      <stop class="ap-vital__stop0" offset="0" />
                      <stop class="ap-vital__stop1" offset="1" />
                    </linearGradient>
                  </defs>
                  <path v-if="detailMemSpark.area" :d="detailMemSpark.area" fill="url(#ap-dgrad-mem)" stroke="none" />
                  <path v-if="detailMemSpark.line" :d="detailMemSpark.line" class="ap-vital__line" />
                </svg>
              </div>
            </div>
          </div>

          <section class="ap-sec">
            <h4>进程</h4>
            <dl class="ap-kv">
              <div><dt>PID</dt><dd>{{ detailRow.pid }}</dd></div>
              <div>
                <dt>父进程</dt>
                <dd>
                  <button v-if="parentRow" type="button" class="ap-link" @click="onRowClick($event, parentRow)">{{ parentRow.pid }} · {{ parentRow.exe }}</button>
                  <span v-else>{{ detailFacts.parentPid > 0 ? detailFacts.parentPid : '—' }}</span>
                </dd>
              </div>
              <div><dt>子进程</dt><dd>{{ detailChildCount }}</dd></div>
              <div v-for="r in detailProcRows" :key="r.k"><dt>{{ r.k }}</dt><dd :title="r.v">{{ r.v }}</dd></div>
            </dl>
          </section>

          <section class="ap-sec">
            <h4>资源</h4>
            <dl class="ap-kv">
              <div v-for="r in detailResourceRows" :key="r.k"><dt>{{ r.k }}</dt><dd :title="r.v">{{ r.v }}</dd></div>
            </dl>
          </section>

          <section class="ap-sec">
            <h4>累计</h4>
            <dl class="ap-kv">
              <div v-for="r in detailTotalRows" :key="r.k"><dt>{{ r.k }}</dt><dd>{{ r.v }}</dd></div>
            </dl>
          </section>

          <section class="ap-sec">
            <h4>命令行</h4>
            <div class="ap-detail__cmd">
              <p :title="detailFacts.cmd">{{ detailFacts.cmd || '通道未提供' }}</p>
            </div>
          </section>

          <div class="ap-detail__acts">
            <ReButton type="danger" :show-text="true" icon="CircleClose" @click="killRow(detailRow)">结束进程</ReButton>
            <ReButton :show-text="true" icon="Sort" @click="killTreeOf(detailRow)">结束进程树</ReButton>
          </div>
          <p v-if="detailLoading" class="ap-tip">正在读取进程详情…</p>
          <p v-else-if="detailError" class="ap-tip">{{ detailError }}</p>
        </template>

        <!-- 本机配置态（无分隔线） -->
        <template v-else>
          <header class="ap-rail__head">
            <span class="ap-rail__title">本机配置</span>
            <span class="ap-rail__icons">
              <button type="button" class="ap-iconbtn" aria-label="复制主机信息" title="复制主机信息" @click="copySpecs">
                <ReIcon name="CopyDocument" :size="15" />
              </button>
            </span>
          </header>
          <p class="ap-tip">
            <b>操作提示</b>
            单击应用或进程查看详情，再次单击取消选中；右键打开操作菜单。
          </p>
          <div class="ap-specs">
            <div v-for="c in specCards" :key="c.key" class="ap-spec">
              <i class="ap-spec__icon" :class="`is-${c.tone}`">
                <component :is="c.icon" />
              </i>
              <div class="ap-spec__body">
                <b>{{ c.title }}</b>
                <span class="ap-spec__value" :class="{ muted: c.value === '通道未提供' }" :title="c.value">{{ c.value }}</span>
                <small v-if="c.sub" :title="c.sub">{{ c.sub }}</small>
              </div>
            </div>
          </div>
        </template>
      </aside>
    </div>

    <footer class="ap-foot">
      <span class="ap-foot__ver">v0.8.0</span>
      <span>线程 {{ countText(headTotals.threads) }}</span>
      <span>句柄 {{ countText(headTotals.handles) }}</span>
      <span>缓存 {{ cacheText }}</span>
      <span>分页缓冲池 {{ pagefileText }}</span>
      <span>已运行 {{ uptimeText }}</span>
      <span class="ap-foot__right">
        <span class="ap-foot__live"><i aria-hidden="true"></i>实时刷新</span>
        <span class="ap-foot__admin">{{ operatorName || '管理员' }}</span>
      </span>
    </footer>

    <!-- 行右键菜单 -->
    <ArgusHoverPop
      :show="!!hoverPop"
      :x="hoverPop?.x ?? 0"
      :y="hoverPop?.y ?? 0"
      :title="hoverTitle"
      :tag="hoverPop ? `PID ${hoverPop.row.pid}` : ''"
      :fields="hoverFields"
      :message="hoverMessage"
    />

    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="252"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />

    <!-- 表头右键菜单（参考图 7） -->
    <ReContextMenu
      :items="headerMenuItems"
      :visible="hmenu.visible"
      :x="hmenu.x"
      :y="hmenu.y"
      :min-width="220"
      @select="onHeaderMenuSelect"
      @close="hmenu.visible = false"
    />

    <!-- 颜色阈值配置弹窗 -->
    <Teleport to="body">
      <div v-if="heatDialogOpen" class="ap-modal" role="dialog" aria-modal="true" aria-label="颜色阈值" @click.self="heatDialogOpen = false">
        <div class="ap-modal__panel ap-modal__panel--sm">
          <header class="ap-modal__head"><b class="ap-modal__title">单元格颜色阈值</b></header>
          <div class="ap-heat">
            <div class="ap-heat__row"><span>CPU 轻阈值（%）</span><input v-model.number="heatDraft.cpuLow" type="number" min="0" step="1" /></div>
            <div class="ap-heat__row"><span>CPU 重阈值（%）</span><input v-model.number="heatDraft.cpuHigh" type="number" min="0" step="1" /></div>
            <div class="ap-heat__row"><span>CPU 颜色</span><input v-model="heatDraft.cpuColor" type="color" /></div>
            <div class="ap-heat__row"><span>CPU 轻底色透明度（%）</span><input v-model.number="heatDraft.cpuLowPct" type="number" min="0" max="100" step="1" /></div>
            <div class="ap-heat__row"><span>CPU 重底色透明度（%）</span><input v-model.number="heatDraft.cpuHighPct" type="number" min="0" max="100" step="1" /></div>
            <div class="ap-heat__row"><span>内存阈值（GB）</span><input v-model.number="heatDraft.memGb" type="number" min="0" step="0.1" /></div>
            <div class="ap-heat__row"><span>内存颜色</span><input v-model="heatDraft.memColor" type="color" /></div>
            <div class="ap-heat__row"><span>内存底色透明度（%）</span><input v-model.number="heatDraft.memPct" type="number" min="0" max="100" step="1" /></div>
          </div>
          <footer class="ap-modal__foot">
            <button type="button" class="ap-btn" @click="resetHeatDialog">恢复默认</button>
            <span class="ap-modal__spacer"></span>
            <button type="button" class="ap-btn" @click="heatDialogOpen = false">取消</button>
            <button type="button" class="ap-btn ap-btn--primary" @click="applyHeatDialog">应用</button>
          </footer>
        </div>
      </div>
    </Teleport>

    <!-- 选择列弹窗 -->
    <Teleport to="body">
      <div v-if="colsDialogOpen" class="ap-modal" role="dialog" aria-modal="true" aria-label="选择列" @click.self="colsDialogOpen = false">
        <div class="ap-modal__panel ap-modal__panel--sm">
          <header class="ap-modal__head"><b class="ap-modal__title">选择列</b></header>
          <div class="ap-cols">
            <label v-for="c in COLS" :key="c.key" class="ap-cols__item" :class="{ 'is-disabled': c.key === 'name' }">
              <input type="checkbox" :checked="!hiddenCols.has(c.key)" :disabled="c.key === 'name'" @change="toggleColVisible(c.key)" />
              <span>{{ c.label }}</span>
            </label>
          </div>
          <footer class="ap-modal__foot">
            <button type="button" class="ap-btn" @click="resetCols">恢复默认列</button>
            <span class="ap-modal__spacer"></span>
            <button type="button" class="ap-btn ap-btn--primary" @click="colsDialogOpen = false">关闭</button>
          </footer>
        </div>
      </div>
    </Teleport>

    <!-- 进程检查弹窗（句柄 / 文件 / DLL 模块 / 线程） -->
    <Teleport to="body">
      <div v-if="inspect.open" class="ap-modal" role="dialog" aria-modal="true" aria-label="进程检查" @click.self="closeInspect">
        <div class="ap-modal__panel ap-modal__panel--wide">
          <header class="ap-modal__head">
            <span class="ap-modal__id">
              <b>{{ inspect.name }}</b>
              <span>进程检查 · PID {{ inspect.pid }}</span>
            </span>
            <span class="ap-modal__head-tools">
              <button type="button" class="ap-iconbtn" aria-label="复制" title="复制当前页数据" @click="copyInspect">
                <ReIcon name="CopyDocument" :size="15" />
              </button>
              <button type="button" class="ap-iconbtn" aria-label="刷新" title="刷新" @click="loadInspect">
                <ReIcon name="RefreshRight" :size="15" />
              </button>
            </span>
          </header>
          <div class="ap-modal__tabs" role="tablist">
            <button
              v-for="t in inspectTabs"
              :key="t.key"
              type="button"
              role="tab"
              class="ap-tab"
              :class="{ 'is-on': inspect.tab === t.key }"
              :aria-selected="inspect.tab === t.key"
              @click="inspect.tab = t.key"
            >{{ t.label }}</button>
          </div>
          <p v-if="inspect.partial" class="ap-modal__note">结果不完整：查询超时、达到数量限制或部分数据无法读取。</p>
          <div class="ap-modal__body">
            <div v-if="inspect.loading" class="ap-modal__empty">正在读取…</div>
            <template v-else-if="inspect.tab === 'handles'">
              <table class="ap-itbl" aria-label="句柄列表">
                <thead><tr><th>句柄值</th><th>类型</th><th>名称</th><th class="num">访问掩码</th></tr></thead>
                <tbody>
                  <tr v-for="h in inspect.handles" :key="`h-${h.id}`">
                    <td class="mono">{{ h.id }}</td><td>{{ h.kind || '—' }}</td><td :title="h.name">{{ h.name || '—' }}</td><td class="num">{{ h.access || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
            <template v-else-if="inspect.tab === 'files'">
              <table class="ap-itbl" aria-label="文件列表">
                <thead><tr><th>路径</th><th class="num">句柄值</th><th class="num">访问掩码</th></tr></thead>
                <tbody>
                  <tr v-for="h in inspect.files" :key="`f-${h.id}`">
                    <td :title="h.name">{{ h.name || '—' }}</td><td class="num mono">{{ h.id }}</td><td class="num">{{ h.access || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
            <template v-else-if="inspect.tab === 'modules'">
              <table class="ap-itbl" aria-label="模块列表">
                <thead><tr><th class="num">地址</th><th class="num">大小（字节）</th><th>路径</th></tr></thead>
                <tbody>
                  <tr v-for="(m, i) in inspect.modules" :key="`m-${i}`">
                    <td class="num mono">{{ m.baseAddress || '—' }}</td>
                    <td class="num">{{ m.size != null ? Number(m.size).toLocaleString() : '—' }}</td>
                    <td :title="m.path || m.name">{{ m.path || m.name || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
            <template v-else>
              <table class="ap-itbl" aria-label="线程列表">
                <thead><tr><th class="num">TID</th><th>地址</th><th class="num">优先级</th><th class="num">状态码</th><th class="num">等待原因码</th><th class="num">CPU 时间（毫秒）</th><th class="num">上下文切换</th></tr></thead>
                <tbody>
                  <tr v-for="t in inspect.threads" :key="`t-${t.tid}`">
                    <td class="num">{{ t.tid }}</td>
                    <td class="mono">{{ threadField(t, 'startAddress') }}</td>
                    <td class="num">{{ threadField(t, 'priority') }}</td>
                    <td class="num">{{ threadField(t, 'state') }}</td>
                    <td class="num">{{ threadField(t, 'waitReason') }}</td>
                    <td class="num">{{ threadField(t, 'cpuTime') }}</td>
                    <td class="num">{{ threadField(t, 'contextSwitches') }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
            <div v-if="!inspect.loading && inspectRowCount === 0" class="ap-modal__empty">该通道未返回记录</div>
          </div>
          <footer class="ap-modal__foot">
            <span class="ap-modal__count">{{ inspectRowCount }} 条</span>
            <span class="ap-modal__spacer"></span>
            <button type="button" class="ap-modal__close" @click="closeInspect">关闭</button>
          </footer>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped lang="scss">
/* 版式按参考图：行高 28 / 表头 48 / 右栏 336 / 底栏 34 */
.ap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.35;
}

/* ---------------- 工具条 ---------------- */
.ap-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 12px;
  background: var(--bg-container);
}
.ap-search {
  position: relative;
  flex: 0 1 560px;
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
.ap-search.is-focus {
  border-color: var(--brand-500);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand-500) 16%, transparent);
}
.ap-search__ico { flex: 0 0 auto; }
.ap-search__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: 13px;
}
.ap-search__input::placeholder { color: var(--text-tertiary); }
.ap-search__kbd {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--border-default);
  border-radius: 4px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font: 11px/1.4 inherit;
}
.ap-search__clear {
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
.ap-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }

.ap-tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.ap-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.ap-seg__btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.ap-seg__btn svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ap-seg__btn.is-on { background: var(--bg-container); color: var(--text-primary); box-shadow: 0 1px 2px rgb(0 0 0 / .08); }
.ap-seg__btn:hover { color: var(--text-primary); }
.ap-square {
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
.ap-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ap-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.ap-square.is-on .ap-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }
.ap-square--star.is-on { color: #f0a020; border-color: #f0a020; }

/* ---------------- 顶部实时图表：左信息块 + 右平滑面积图 ---------------- */
.ap-vitals {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-vital {
  display: grid;
  grid-template-columns: 124px minmax(0, 1fr); /* 左侧信息块固定宽（容得下第三行小字），右侧图表吃满剩余宽度 */
  align-items: stretch;
  gap: 8px;
  min-height: 84px;
  padding: 8px 12px 6px;
  border-right: 1px solid var(--border-subtle);
  color: var(--argus-cpu);
  overflow: hidden;
}
.ap-vital:last-child { border-right: 0; }
.ap-vital.is-mem { color: var(--argus-mem); }
.ap-vital.is-io { color: var(--argus-io); }
.ap-vital.is-net { color: var(--argus-net); }
.ap-vital.is-gpu { color: var(--argus-gpu); }
.ap-vital__info { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
.ap-vital__head { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-secondary); }
.ap-vital__dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.ap-vital__value {
  max-width: 100%;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 22px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  white-space: nowrap;
}
.ap-vital__sub { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ap-vital__chart { position: relative; min-width: 0; min-height: 54px; }
.ap-vital__peak {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
  font-size: 10px;
  color: var(--text-tertiary);
  pointer-events: none;
}
.ap-vital__spark { position: absolute; inset: 12px 0 0 0; width: 100%; height: calc(100% - 12px); display: block; }
.ap-vital__stop0 { stop-color: currentColor; stop-opacity: .28; }
.ap-vital__stop1 { stop-color: currentColor; stop-opacity: 0; }
.ap-vital__line { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linejoin: round; stroke-linecap: round; }

/* ---------------- 主体：左表 + 右栏 ---------------- */
.ap-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
}
.ap-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.ap-body.is-rail-hidden > .ap-rail { display: none; }

/* ---------------- 表格：官方 ReTable（vxe 引擎）外观校准 ---------------- */
.ap-tblarea {
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--bg-container);
}
.ap-tablewrap {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 10px;
  background: var(--bg-container);
  /* vxe 主题变量：表头与背景同色、表头分隔线也用背景色（等价于不显示）、行悬停色 */
  --vxe-table-header-background-color: var(--bg-container);
  --vxe-table-header-font-color: var(--text-primary);
  --vxe-table-body-background-color: var(--bg-container);
  --vxe-table-row-hover-background-color: var(--bg-hover);
  --vxe-table-row-strip-background-color: var(--bg-container);
  --vxe-table-border-color: var(--border-subtle);
  --vxe-table-font-size: 12px;
  font-size: 12px;
  color: var(--text-primary);
}
.ap-tablewrap :deep(.re-table) { flex: 1 1 auto; min-height: 0; background: var(--bg-container); }
.ap-tablewrap :deep(.vxe-table) { font-size: 12px; color: var(--text-primary); background: var(--bg-container); }

/* 表头：高 48、两行（合计 + 列名）；分隔线颜色与背景一致（看不到线），列宽拖拽手柄仍可用 */
.ap-tablewrap :deep(.vxe-table--header-wrapper),
.ap-tablewrap :deep(.vxe-table--header) { background: var(--bg-container); }
.ap-tablewrap :deep(.vxe-header--column) {
  height: 48px;
  padding: 0;
  background-color: var(--bg-container);
  border-right-color: var(--bg-container);
  border-left-color: var(--bg-container);
  cursor: pointer;
  user-select: none;
}
.ap-tablewrap :deep(.vxe-header--column .vxe-cell) {
  height: 48px;
  padding: 0 10px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
}
.ap-tablewrap :deep(.vxe-header--column .vxe-cell--wrapper) { width: 100%; display: flex; justify-content: flex-end; }
.ap-tablewrap :deep(.vxe-header--column .vxe-cell--title) { max-width: 100%; }
/* 列宽拖拽手柄（vxe 原生）：平时不可见，悬停时给出淡色提示条 */
.ap-tablewrap :deep(.vxe-cell--col-resizable) { border-color: transparent; background: transparent; }
.ap-tablewrap :deep(.vxe-cell--col-resizable:hover),
.ap-tablewrap :deep(.vxe-cell--col-resizable.active) { background: color-mix(in srgb, var(--brand-500) 26%, transparent); }

/* 数据行：高 28；悬停 / 选中底色 */
.ap-tablewrap :deep(.vxe-body--row) { height: 28px; background-color: var(--bg-container); }
.ap-tablewrap :deep(.vxe-body--row:hover),
.ap-tablewrap :deep(.vxe-table--render-default .vxe-body--row.row--hover) { background-color: var(--bg-hover); }
.ap-tablewrap :deep(.vxe-body--row.is-selected),
.ap-tablewrap :deep(.vxe-body--row.is-selected:hover),
.ap-tablewrap :deep(.vxe-table--render-default .vxe-body--row.is-selected.row--hover) { background-color: #d9ebe1; }
.ap-tablewrap :deep(.vxe-body--column) { padding: 0; height: 28px; background-color: transparent; }
.ap-tablewrap :deep(.vxe-body--column .vxe-cell) { height: 28px; padding: 0 7px; line-height: 28px; }
.ap-tablewrap :deep(.vxe-body--column .vxe-cell--wrapper) { display: block; width: 100%; overflow: hidden; }
.ap-tablewrap :deep(.vxe-body--row.ap-row--group) { font-weight: 600; }

/* 单元格内容：负外边距吃掉 .vxe-cell 的左右 7px 内边距 → 热度底色整格填满（28px 高 × 整列宽） */
.ap-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0;
  height: 28px;
  margin: 0 -7px;
  padding: 0 7px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  box-sizing: border-box;
}
.ap-cell--name { justify-content: flex-start; gap: 6px; }
.ap-cell--l { justify-content: flex-start; }
.ap-hd {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  max-width: 100%;
  line-height: 15px;
  white-space: nowrap;
}
.ap-hd--l { align-items: flex-start; }
.ap-hd b { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 12px; font-weight: 600; color: var(--text-primary); }
.ap-hd i { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-style: normal; font-size: 11px; color: var(--text-tertiary); }
.ap-tablewrap :deep(.vxe-header--column:hover) .ap-hd i { color: var(--text-secondary); }
.ap-sort { margin-left: 2px; font-size: 9px; font-style: normal; color: var(--brand-500); }

.ap-caret {
  width: 0;
  height: 0;
  flex: 0 0 auto;
  border-left: 4px solid var(--text-tertiary);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform .12s;
}
.ap-caret.open { transform: rotate(90deg); }
.ap-caret--none { border-left-color: transparent; }
.ap-tree-indent { flex: none; display: inline-block; }

.ap-tile {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: hsl(var(--tile-hue, 210) 70% 92%);
  color: hsl(var(--tile-hue, 210) 55% 34%);
  font-size: 9px;
  font-style: normal;
  font-weight: 600;
  overflow: hidden;
}
.ap-tile svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ap-tile img { width: 12px; height: 12px; object-fit: contain; }
.ap-tile--lg { width: 32px; height: 32px; border-radius: 8px; font-size: 14px; }
.ap-tile--lg svg { width: 20px; height: 20px; }
.ap-tile--lg img { width: 24px; height: 24px; }
.ap-app { overflow: hidden; text-overflow: ellipsis; }
.ap-count { color: var(--text-tertiary); font-size: 11px; }
.ap-sub { color: var(--text-secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
.ap-indent { display: inline-block; width: 26px; flex: none; }

.ap-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 24px;
  color: var(--text-secondary);
}
.ap-empty b { color: var(--text-primary); }
.ap-empty p { margin: 0; font-size: 12px; }

/* ---------------- 右栏 ---------------- */
.ap-rail {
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
.ap-rail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
}
.ap-rail__title { font-size: 14px; font-weight: 600; }
/* 详情头部图标：2×2 —— 第一行 复制 / 关闭，第二行 进程检查 / 观察进程（参考图 Everything 头部） */
.ap-rail__icons { display: grid; grid-template-columns: repeat(2, 28px); gap: 2px 4px; flex: 0 0 auto; }
.ap-iconbtn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}
.ap-iconbtn:hover { background: var(--bg-hover); color: var(--text-primary); }
.ap-iconbtn.is-on { color: var(--brand-500); }
.ap-iconbtn.is-on:hover { color: var(--brand-500); background: color-mix(in srgb, var(--brand-500) 12%, transparent); }

.ap-detail__head { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.ap-detail__id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.ap-detail__id b { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__id span { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.ap-tip {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 1.55;
}
.ap-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }

.ap-sec { flex: 0 0 auto; }
.ap-sec h4 {
  margin: 0 0 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}
.ap-kv { margin: 0; display: flex; flex-direction: column; gap: 3px; }
.ap-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 1px 0; }
.ap-kv dt { flex: 0 0 auto; color: var(--text-tertiary); font-size: 12px; }
.ap-kv dd { margin: 0; font-size: 12px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; }
.ap-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--brand-500);
  font: inherit;
  cursor: pointer;
}
.ap-link:hover { text-decoration: underline; }

/* 详情里的 CPU / 内存小图：与顶部统计卡同款（圆点标题 + 大数字 + 平滑曲线 + 渐变面积），数据 = 当前选中 PID */
.ap-detail__cards { display: grid; grid-template-columns: 1fr; gap: 8px; flex: 0 0 auto; }
.ap-detail__card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  overflow: hidden;
  color: var(--argus-cpu);
}
.ap-detail__card.is-cpu { color: var(--argus-cpu); }
.ap-detail__card.is-mem { color: var(--argus-mem); }
.ap-detail__card-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.ap-detail__card-k {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
}
.ap-detail__card strong { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.ap-detail__chart { position: relative; height: 46px; }
.ap-detail__spark { display: block; width: 100%; height: 46px; }

.ap-detail__cmd p {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-family: var(--font-family-mono, monospace);
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  max-height: 96px;
  overflow: auto;
}
/* 底部按钮固定贴在栏底（滚动区下方，不随内容滚走） */
.ap-detail__acts {
  position: sticky;
  bottom: 0;
  z-index: 2;
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  margin: auto -12px 0; /* margin-top:auto：内容不足时也贴栏底；内容超出时 sticky 吸底 */
  padding: 10px 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-detail__acts > * { flex: 1 1 0; }
.ap-detail__acts :deep(.stub-rebutton),
.ap-detail__acts :deep(button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  border-radius: 6px;
  font-size: 13px;
}
.ap-detail__acts :deep(.is-danger),
.ap-detail__acts :deep(.el-button--danger) {
  background: #d93026;
  border-color: #d93026;
  color: #fff;
}
.ap-detail__acts :deep(.el-button--danger:hover) {
  background: #c22a21;
  border-color: #c22a21;
}

/* 本机配置卡片（无分隔线） */
.ap-specs { display: flex; flex-direction: column; gap: 2px; }
.ap-spec {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 2px;
  border-bottom: 0;
}
.ap-spec__icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  font-size: 15px;
}
.ap-spec__icon.is-cpu { background: color-mix(in srgb, var(--argus-cpu) 16%, transparent); color: var(--argus-cpu); }
.ap-spec__icon.is-mem { background: color-mix(in srgb, var(--argus-mem) 16%, transparent); color: var(--argus-mem); }
.ap-spec__icon.is-io { background: color-mix(in srgb, var(--argus-io) 16%, transparent); color: var(--argus-io); }
.ap-spec__icon.is-net { background: color-mix(in srgb, var(--argus-net) 16%, transparent); color: var(--argus-net); }
.ap-spec__icon.is-gpu { background: color-mix(in srgb, var(--argus-gpu) 16%, transparent); color: var(--argus-gpu); }
.ap-spec__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ap-spec b { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
.ap-spec__value { font-size: 13px; color: var(--text-primary); overflow-wrap: anywhere; }
.ap-spec__value.muted { color: var(--text-tertiary); }
.ap-spec small { font-size: 11px; color: var(--text-tertiary); overflow-wrap: anywhere; white-space: pre-line; }

/* ---------------- 底栏 ---------------- */
.ap-foot {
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
.ap-foot__ver { color: var(--text-tertiary); }
.ap-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.ap-foot__live { display: inline-flex; align-items: center; gap: 5px; color: var(--text-secondary); }
.ap-foot__live i { width: 6px; height: 6px; border-radius: 50%; background: var(--brand-500); }
.ap-foot__admin {
  padding: 2px 10px;
  border: 1px solid var(--brand-500);
  border-radius: 999px;
  color: var(--brand-500);
  font-size: 11px;
}

/* ---------------- 弹窗（进程检查 / 颜色阈值 / 选择列） ---------------- */
.ap-modal {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: grid;
  place-items: center;
  background: rgb(15 18 25 / .35);
}
.ap-modal__panel {
  display: flex;
  flex-direction: column;
  width: min(880px, calc(100vw - 48px));
  max-height: calc(100vh - 64px);
  border: 1px solid var(--border-default);
  border-radius: 10px;
  background: var(--bg-container);
  color: var(--text-primary);
  box-shadow: 0 12px 40px rgb(0 0 0 / .22);
  overflow: hidden;
  font-size: 12px;
}
.ap-modal__panel--wide { width: min(920px, calc(100vw - 48px)); }
.ap-modal__panel--sm { width: min(440px, calc(100vw - 48px)); }
.ap-modal__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px 6px;
}
.ap-modal__id { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.ap-modal__id b { font-size: 15px; font-weight: 600; }
.ap-modal__id span { font-size: 11px; color: var(--text-tertiary); }
.ap-modal__head-tools { display: flex; gap: 4px; }
.ap-modal__title { font-size: 14px; font-weight: 600; }
.ap-modal__tabs { display: flex; gap: 4px; padding: 0 16px; }
.ap-tab {
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}
.ap-tab:hover { color: var(--text-primary); }
.ap-tab.is-on { border-color: var(--border-default); background: var(--bg-fill); color: var(--text-primary); }
.ap-modal__note { margin: 8px 16px 0; font-size: 11px; color: var(--text-secondary); }
.ap-modal__body { flex: 1 1 auto; min-height: 160px; max-height: 52vh; overflow: auto; margin: 8px 16px 0; border: 1px solid var(--border-subtle); border-radius: 8px; }
.ap-modal__empty { padding: 22px; text-align: center; color: var(--text-tertiary); }
.ap-modal__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  margin-top: 8px;
  border-top: 1px solid var(--border-subtle);
}
.ap-modal__count { font-size: 11px; color: var(--text-tertiary); }
.ap-modal__spacer { flex: 1 1 auto; }
.ap-modal__close, .ap-btn {
  height: 30px;
  padding: 0 14px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: 12px;
  cursor: pointer;
}
.ap-modal__close:hover, .ap-btn:hover { background: var(--bg-hover); }
.ap-btn--primary { border-color: var(--brand-500); background: var(--brand-500); color: #fff; }

.ap-itbl { width: 100%; border-collapse: collapse; }
.ap-itbl th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}
.ap-itbl td {
  padding: 5px 10px;
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 420px;
}
.ap-itbl .num { text-align: right; font-variant-numeric: tabular-nums; }
.ap-itbl .mono { font-family: var(--font-family-mono, monospace); }
.ap-itbl tbody tr:hover { background: var(--bg-hover); }

.ap-heat { display: flex; flex-direction: column; gap: 6px; padding: 4px 16px 0; }
.ap-heat__row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.ap-heat__row span { font-size: 12px; color: var(--text-secondary); }
.ap-heat__row input[type='number'] {
  width: 92px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: var(--bg-container);
  color: var(--text-primary);
  font: inherit;
}
.ap-heat__row input[type='color'] { width: 52px; height: 26px; padding: 0; border: 1px solid var(--border-default); border-radius: 6px; background: none; }

.ap-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; padding: 4px 16px 0; }
.ap-cols__item { display: flex; align-items: center; gap: 8px; padding: 4px 2px; cursor: pointer; }
.ap-cols__item.is-disabled { color: var(--text-tertiary); cursor: default; }
</style>
