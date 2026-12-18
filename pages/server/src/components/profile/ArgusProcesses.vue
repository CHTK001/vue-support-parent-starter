<script setup lang="ts">
/**
 * 主机进程页 —— 按 Argus 进程页截图复刻（整页只有这一块：没有读数带、没有页签）。
 *
 * <p>版式对照参考图：表头每列带全机合计（小字在标签上方）、行高 28 的分组/进程行、
 * 右侧 336px「本机配置」卡片栏、底部状态条。颜色用 koi 卡片令牌
 * （`--bg-container` / `--bg-fill` / `--border-*` / `--text-*`），强调色取 `--argus-*`。</p>
 *
 * <p>数据口径：列表 `/ms/system/processes`；全机合计来自 `/ms/server/host/profile/{id}`
 * （`HostProfile.info`）；磁盘读写的 KB/s 由两次 2 秒采样之差算出（后端只给累计字节）。
 * 后端没有的通道一律「—」，不拿 0 冒充。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { confirmThen, message } from "@repo/core";
import { getUserInfo } from "@repo/utils";
import { Cpu, Coin, Files, Connection, Monitor } from "@element-plus/icons-vue";
import ReButton from "@repo/ui/re-button";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import {
  fetchProcessChildren,
  fetchProcessDetail,
  fetchProcessThreads,
  fetchProcesses,
  killProcess,
  type ProcessDetailInfo,
  type ProcessInfo,
  type ThreadInfo,
} from "../../api/hostRuntime";
import { fmtMb, fmtRate, fmtUptime } from "./perf-detail/model";
import type { HostSpec } from "./ProcessHostSpec.vue";

/** 全机口径（详情接口 `/ms/server/host/profile/{id}` 的 info 精选字段） */
export interface WholeMachine {
  cpuPercent: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  cachedBytes: number | null;
  pagefileUsedMb: number | null;
  pagefileTotalMb: number | null;
  uptimeSec: number | null;
  threadCount: number | null;
  handleCount: number | null;
  processCount: number | null;
  gpuPercent: number | null;
}

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  spec?: HostSpec | null;
  whole?: WholeMachine | null;
  refreshMs?: number;
}>(), { hostId: null, hostName: "", spec: null, whole: null, refreshMs: 2000 });

/* ---------------- 状态 ---------------- */

const rows = ref<ProcessInfo[]>([]);
const total = ref(0);
const loading = ref(false);
const booted = ref(false);
const error = ref("");
const keyword = ref("");
const filterOpen = ref(false);
const viewMode = ref<"app" | "list">("app");
const collapsed = ref<Set<string>>(new Set());
const selectedPid = ref<number | null>(null);
const intervalMs = ref(Math.max(1000, props.refreshMs));

const route = useRoute();
const router = useRouter();

/** 打开同一主机的历史页（加密 query 入口，不把主键明文写进地址栏） */
function openHistory(): void {
  const id = Number(route.params.id) || Number(route.query.hostId) || props.hostId || 0;
  if (!id) {
    message.warning("缺少主机标识，无法打开历史记录");
    return;
  }
  void router.push({ name: "HostHistoryQuery", query: { hostId: String(id) } });
}

/** 每行的派生速率（KB/s）：后端只给累计字节，用两次采样差值算 */
interface RowRate { readKb: number; writeKb: number; netKb: number }
const rates = ref<Map<number, RowRate>>(new Map());
let prevSample = new Map<number, { read: number; write: number; at: number }>();
let timer: number | null = null;

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function memMb(r: ProcessInfo): number {
  const bytes = toNum(r.memoryBytes);
  return bytes > 0 ? bytes / 1048576 : toNum(r.memory);
}
function exeName(r: ProcessInfo): string {
  const name = String(r.name ?? "").trim();
  if (name) return name;
  const m = String(r.command ?? "").match(/([^\\/]+\.exe)/i);
  return m ? m[1] : "";
}
function appOf(r: ProcessInfo): string {
  const exe = exeName(r);
  return exe.replace(/\.exe$/i, "") || exe || "未知进程";
}
function threadOf(r: ProcessInfo): number | null {
  const v = r.threads ?? r.threadCount;
  return v == null ? null : toNum(v);
}
function handleOf(r: ProcessInfo): number | null {
  const v = (r as Record<string, unknown>).handleCount;
  return typeof v === "number" ? v : null;
}
function gpuOf(r: ProcessInfo): number | null {
  return typeof r.gpuPercent === "number" ? r.gpuPercent : null;
}
function rateOf(r: ProcessInfo): RowRate {
  return rates.value.get(r.pid) ?? { readKb: 0, writeKb: 0, netKb: 0 };
}
function pctText(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value)}%`;
}
function countText(value: number | null | undefined): string {
  return value == null ? "—" : Number(value).toLocaleString();
}
function rateText(kb: number): string {
  return kb > 0 ? fmtRate(kb) : "—";
}
function memText(mb: number): string {
  return fmtMb(mb);
}

/* ---------------- 取数 ---------------- */

async function load(silent = false): Promise<void> {
  const hid = props.hostId;
  if (!hid) {
    rows.value = [];
    total.value = 0;
    booted.value = true;
    error.value = "";
    return;
  }
  if (!silent) loading.value = true;
  error.value = "";
  try {
    const res = await fetchProcesses({
      hostId: hid,
      page: 1,
      pageSize: 400,
      keyword: keyword.value.trim() || undefined,
      sortBy: "memory",
      sortOrder: "desc",
    });
    const list = Array.isArray(res?.list) ? res.list : [];
    const at = Date.now();
    const next = new Map<number, RowRate>();
    for (const r of list) {
      const prev = prevSample.get(r.pid);
      const readBytes = toNum(r.ioReadBytes);
      const writeBytes = toNum(r.ioWriteBytes);
      let readKb = 0;
      let writeKb = 0;
      if (prev && at - prev.at >= 200) {
        const dt = (at - prev.at) / 1000;
        readKb = Math.max(0, (readBytes - prev.read) / 1024 / dt);
        writeKb = Math.max(0, (writeBytes - prev.write) / 1024 / dt);
      }
      next.set(r.pid, { readKb, writeKb, netKb: toNum(r.networkRxKb) + toNum(r.networkTxKb) });
    }
    prevSample = new Map(list.map(r => [r.pid, { read: toNum(r.ioReadBytes), write: toNum(r.ioWriteBytes), at }]));
    rates.value = next;
    rows.value = list;
    total.value = toNum(res?.total) || list.length;
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
    booted.value = true;
  }
}

function restartTimer(): void {
  if (timer) window.clearInterval(timer);
  timer = window.setInterval(() => void load(true), intervalMs.value);
}
function cycleInterval(): void {
  intervalMs.value = intervalMs.value >= 10000 ? 2000 : intervalMs.value + (intervalMs.value < 5000 ? 3000 : 5000);
}

watch(() => props.hostId, () => {
  prevSample = new Map();
  rates.value = new Map();
  booted.value = false;
  void load();
});
watch(intervalMs, restartTimer);

/* ---------------- 视图模型 ---------------- */

interface ViewRow {
  pid: number;
  label: string;
  exe: string;
  cpu: number;
  memMb: number;
  readKb: number;
  writeKb: number;
  netKb: number;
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
  gpu: number | null;
  threads: number | null;
  handles: number | null;
}
interface ViewGroup { key: string; rows: ViewRow[]; totals: Totals }

function viewRowOf(r: ProcessInfo): ViewRow {
  const rate = rateOf(r);
  return {
    pid: r.pid,
    label: String(r.description || exeName(r) || appOf(r)),
    exe: exeName(r),
    cpu: toNum(r.cpu),
    memMb: memMb(r),
    readKb: rate.readKb,
    writeKb: rate.writeKb,
    netKb: rate.netKb,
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
    gpu: anyGpu ? sumOf(list, r => r.gpu ?? 0) : null,
    threads: anyThread ? sumOf(list, r => r.threads ?? 0) : null,
    handles: anyHandle ? sumOf(list, r => r.handles ?? 0) : null,
  };
}

const viewRows = computed<ViewRow[]>(() => rows.value.map(viewRowOf));
const viewGroups = computed<ViewGroup[]>(() => {
  const map = new Map<string, ViewRow[]>();
  for (const r of viewRows.value) {
    const key = appOf(r.raw);
    const bucket = map.get(key);
    if (bucket) bucket.push(r);
    else map.set(key, [r]);
  }
  return [...map.entries()]
    .map(([key, list]) => ({ key, rows: list, totals: totalsOf(list) }))
    .sort((a, b) => b.totals.memMb - a.totals.memMb);
});

/** 表头合计：全机口径优先（参照图就是整机 100% / 90%），逐行聚合兜底 */
const headTotals = computed(() => {
  const w = props.whole;
  const base = totalsOf(viewRows.value);
  const memTotal = w?.memTotalMb ?? props.spec?.memTotalMb ?? null;
  const memUsed = w?.memUsedMb ?? base.memMb;
  return {
    processes: w?.processCount ?? total.value ?? viewRows.value.length,
    cpu: w?.cpuPercent ?? base.cpu,
    mem: memTotal && memTotal > 0 ? Math.round((memUsed / memTotal) * 100) : null,
    memFallback: memUsed,
    readKb: base.readKb,
    writeKb: base.writeKb,
    netKb: base.netKb,
    gpu: w?.gpuPercent ?? base.gpu,
    threads: w?.threadCount ?? base.threads,
    handles: w?.handleCount ?? base.handles,
  };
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
function expandAll(): void { collapsed.value = new Set(); }
function collapseAll(): void { collapsed.value = new Set(viewGroups.value.map(g => g.key)); }

/** 应用色块：后端没有进程图标，用名字哈希出来的稳定色相，不冒充真实品牌图标 */
function tileStyle(name: string): Record<string, string> {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return { "--tile-hue": String(hash) };
}

/* ---------------- 右键菜单 ---------------- */

interface MenuTarget { pids: number[]; rows: ViewRow[]; name: string }
const menu = ref<{ visible: boolean; x: number; y: number; target: MenuTarget | null }>({
  visible: false, x: 0, y: 0, target: null,
});

const menuItems = computed<ReContextMenuItem[]>(() => {
  const t = menu.value.target;
  const many = (t?.pids.length ?? 0) > 1;
  const has = !!t?.pids.length;
  const noChannel = "后端未提供该通道";
  return [
    {
      label: many ? `结束全部 ${t?.pids.length} 个进程` : "结束进程",
      command: "kill",
      danger: true,
      shortcut: "Del",
      disabled: !has,
    },
    { separator: true },
    { label: "设置优先级", disabled: true, hint: noChannel },
    { label: "I/O 优先级", disabled: true, hint: noChannel },
    { label: "内存优先级", disabled: true, hint: noChannel },
    { label: "效率模式", disabled: true, hint: noChannel },
    { label: "暂停进程", disabled: true, hint: noChannel },
    { label: "添加规则", disabled: true, hint: noChannel },
    { label: "观察进程", disabled: true, hint: noChannel },
    { separator: true },
    { label: isCollapsed(t?.name ?? "") ? "展开分组" : "折叠分组", command: "expand", disabled: !t },
    { label: "打开文件位置", disabled: true, hint: "远程主机不提供" },
    {
      label: "复制",
      children: [
        { label: "名称", command: "copy-name", disabled: !t },
        { label: "PID", command: "copy-pid", disabled: !t },
        { label: "内存", command: "copy-mem", disabled: !t },
        { label: "命令行", command: "copy-cmd", disabled: !t },
      ],
    },
    { separator: true },
    { label: "详细信息", command: "detail", shortcut: "Enter", disabled: !has },
  ];
});

function openMenu(ev: MouseEvent, target: MenuTarget): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, target };
}
function openMenuForGroup(ev: MouseEvent, g: ViewGroup): void {
  openMenu(ev, { pids: g.rows.map(r => r.pid), rows: g.rows, name: g.key });
}
function openMenuForRow(ev: MouseEvent, r: ViewRow): void {
  selectedPid.value = r.pid;
  openMenu(ev, { pids: [r.pid], rows: [r], name: r.exe || appOf(r.raw) });
}

async function onMenuSelect(command: string): Promise<void> {
  const t = menu.value.target;
  if (!t) return;
  if (command === "kill") {
    const ok = await confirmThen(
      message.confirm,
      t.pids.length > 1 ? `结束 ${t.name} 的 ${t.pids.length} 个进程？` : `结束进程 ${t.name}（PID ${t.pids[0]}）？`,
      "结束进程",
      "结束",
      "取消",
      "warning",
    );
    if (!ok) return;
    let done = 0;
    let failed = 0;
    for (const pid of t.pids) {
      try {
        await killProcess(pid, props.hostId ?? undefined);
        done++;
      } catch {
        failed++;
      }
    }
    if (failed) message.warning(`已结束 ${done} 个，${failed} 个失败`);
    else message.success(`已结束 ${done} 个进程`);
    void load(true);
    return;
  }
  if (command === "expand") {
    toggleGroup(t.name);
    return;
  }
  if (command === "detail") {
    selectedPid.value = t.pids[0] ?? null;
    return;
  }
  if (command.startsWith("copy-")) {
    const r = t.rows[0];
    const text = command === "copy-name" ? r.label
      : command === "copy-pid" ? t.pids.join(", ")
        : command === "copy-mem" ? memText(r.memMb)
          : String(r.raw.command ?? "");
    await copyText(text);
  }
}

async function copyText(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    message.success("已复制");
  } catch {
    message.warning("复制失败");
  }
}

/** 快捷方式：Del 结束选中进程、Enter 打开详情、Esc 关闭菜单 */
function onKeydown(e: KeyboardEvent): void {
  const editing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (editing) return;
  if (menu.value.visible) {
    if (e.key === "Escape") { menu.value.visible = false; return; }
    if (e.key === "Delete") { void onMenuSelect("kill"); return; }
    if (e.key === "Enter") { void onMenuSelect("detail"); return; }
    return;
  }
  if (selectedPid.value == null) return;
  if (e.key === "Delete") {
    const row = viewRows.value.find(r => r.pid === selectedPid.value);
    if (row) void killRow(row);
  }
  if (e.key === "Enter") menu.value.target = null;
}

function applyKeyword(): void {
  void load();
}

/* ---------------- 进程详情（右侧栏第二态） ---------------- */

const detail = ref<ProcessDetailInfo | null>(null);
const detailChildren = ref<ProcessInfo[]>([]);
const detailThreads = ref<ThreadInfo[]>([]);
const detailLoading = ref(false);
const detailError = ref("");

const detailRow = computed<ViewRow | null>(() => viewRows.value.find(r => r.pid === selectedPid.value) ?? null);

const detailFacts = computed(() => {
  const d = detail.value;
  const row = detailRow.value;
  return {
    cpu: d?.cpuUsage ?? row?.cpu ?? null,
    memMb: d?.rss != null ? d.rss / 1048576 : (row?.memMb ?? null),
    threads: d?.threadCount ?? row?.threads ?? null,
    handles: d?.handleCount ?? null,
    status: d?.status ?? "通道未提供",
    uptime: d?.runTimeSec != null ? fmtUptime(d.runTimeSec) : "通道未提供",
    priority: d?.priorityClass ?? (d?.priority != null ? String(d.priority) : "通道未提供"),
    user: d?.user ?? "通道未提供",
    session: d?.sessionId != null ? String(d.sessionId) : "通道未提供",
    cmd: String(d?.commandLine ?? row?.raw.command ?? ""),
  };
});

async function loadDetail(pid: number): Promise<void> {
  const hid = props.hostId ?? undefined;
  detailLoading.value = true;
  detailError.value = "";
  detail.value = null;
  detailChildren.value = [];
  detailThreads.value = [];
  const [d, c, t] = await Promise.all([
    fetchProcessDetail(pid, hid).catch(() => null),
    fetchProcessChildren(pid, hid).catch(() => [] as ProcessInfo[]),
    fetchProcessThreads(pid, hid).catch(() => [] as ThreadInfo[]),
  ]);
  if (selectedPid.value !== pid) return;
  detail.value = d ?? null;
  detailChildren.value = Array.isArray(c) ? c : [];
  detailThreads.value = Array.isArray(t) ? t : [];
  detailError.value = d ? "" : "进程详情通道未提供";
  detailLoading.value = false;
}

watch(selectedPid, pid => {
  if (pid == null) {
    detail.value = null;
    detailChildren.value = [];
    detailThreads.value = [];
    detailError.value = "";
    detailLoading.value = false;
    return;
  }
  void loadDetail(pid);
});

function clearSelection(): void {
  selectedPid.value = null;
}

async function killRow(row: ViewRow): Promise<void> {
  const ok = await confirmThen(
    message.confirm,
    `结束进程 ${row.label}（PID ${row.pid}）？`,
    "结束进程",
    "结束",
    "取消",
    "warning",
  );
  if (!ok) return;
  try {
    await killProcess(row.pid, props.hostId ?? undefined);
    message.success("已结束进程");
    selectedPid.value = null;
    void load(true);
  } catch (e) {
    message.error(e instanceof Error && e.message ? e.message : "结束进程失败");
  }
}

/* ---------------- 本机配置 / 页脚 ---------------- */

const specCards = computed(() => {
  const s = props.spec;
  const none = "通道未提供";
  const cpuSub = [s?.cpuCores ? `${s.cpuCores} 核` : "", s?.cpuThreads ? `${s.cpuThreads} 线程` : "", s?.cpuFreqGhz ? `基准 ${s.cpuFreqGhz} GHz` : ""]
    .filter(Boolean).join(" · ");
  const memSub = [s?.memType ?? "", s?.memSpeedMt ? `${s.memSpeedMt} MT/s` : "", s?.memSlotsTotal ? `已用插槽 ${s.memSlotsUsed ?? "—"} / ${s.memSlotsTotal}` : ""]
    .filter(Boolean).join(" · ");
  const disks = (s?.disks ?? [])
    .map(d => [d.model, d.sizeGb ? `${d.sizeGb} GB` : "", d.type, d.volumes].filter(Boolean).join(" · "))
    .filter(Boolean);
  const nics = (s?.nics ?? [])
    .map(n => [n.name, n.kind, n.speed].filter(Boolean).join(" · "))
    .filter(Boolean);
  const gpu = [s?.gpuModel ?? "", s?.gpuMemGb ? `${s.gpuMemGb} GB 显存` : ""].filter(Boolean).join(" · ");
  return [
    { key: "cpu", icon: Cpu, title: "处理器", value: s?.cpuName || none, sub: cpuSub, tone: "cpu" },
    { key: "mem", icon: Coin, title: "内存", value: s?.memTotalMb ? fmtMb(s.memTotalMb) : none, sub: memSub, tone: "mem" },
    { key: "disk", icon: Files, title: "存储", value: disks[0] || none, sub: disks.slice(1).join("\n"), tone: "io" },
    { key: "net", icon: Connection, title: "以太网", value: nics[0] || none, sub: nics.slice(1).join("\n"), tone: "net" },
    { key: "gpu", icon: Monitor, title: "显卡", value: gpu || none, sub: "", tone: "gpu" },
  ];
});

const operatorName = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return String(info.nickname ?? info.username ?? info.userName ?? "").trim();
});

const pagefileText = computed(() => {
  const w = props.whole;
  if (w?.pagefileUsedMb == null || w?.pagefileTotalMb == null) return "—";
  return `${Math.round(w.pagefileUsedMb)} / ${Math.round(w.pagefileTotalMb)} MB`;
});
const cacheText = computed(() => {
  const bytes = props.whole?.cachedBytes;
  return bytes == null ? "—" : fmtMb(bytes / 1048576);
});
const uptimeText = computed(() => (props.whole?.uptimeSec != null ? fmtUptime(props.whole.uptimeSec) : "—"));

async function copySpecs(): Promise<void> {
  const lines = [`${props.hostName || "主机"}`, ...specCards.value.map(c => `${c.title}：${c.value}`)];
  await copyText(lines.join("\n"));
}

onMounted(() => {
  void load();
  restartTimer();
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <div class="ap">
    <div class="ap-toolbar">
      <input
        v-if="filterOpen"
        v-model="keyword"
        class="ap-filter"
        type="search"
        placeholder="搜索名称、PID、路径或服务"
        aria-label="过滤进程"
        @keyup.enter="applyKeyword"
        @blur="applyKeyword"
      >
      <ReButton layout="square" icon="Grid" tip="网格视图" aria-label="网格视图" disabled />
      <ReButton
        layout="square"
        icon="List"
        tip="平铺列表"
        aria-label="平铺列表"
        :type="viewMode === 'list' ? 'primary' : 'default'"
        @click="viewMode = 'list'"
      />
      <ReButton
        layout="square"
        icon="Operation"
        tip="按应用分组"
        aria-label="按应用分组"
        :type="viewMode === 'app' ? 'primary' : 'default'"
        @click="viewMode = 'app'"
      />
      <ReButton
        layout="square"
        icon="Filter"
        tip="过滤"
        aria-label="过滤"
        :type="filterOpen ? 'primary' : 'default'"
        @click="filterOpen = !filterOpen"
      />
      <ReButton layout="square" icon="Switch" tip="分屏" aria-label="分屏" disabled />
      <ReButton
        layout="square"
        icon="Timer"
        :tip="`每 ${Math.round(intervalMs / 1000)} 秒刷新`"
        aria-label="切换刷新间隔"
        @click="cycleInterval"
      />
      <ReButton layout="square" icon="Refresh" tip="立即刷新" aria-label="立即刷新" :loading="loading" @click="load()" />
      <ReButton layout="square" icon="TrendCharts" tip="历史记录" aria-label="历史记录" @click="openHistory" />
      <ReButton layout="square" icon="Expand" tip="全部展开" aria-label="全部展开" @click="expandAll" />
      <ReButton layout="square" icon="Fold" tip="全部折叠" aria-label="全部折叠" @click="collapseAll" />
    </div>

    <div class="ap-body">
      <div class="ap-table">
        <!-- 表头：每列上方是全机合计（对照参考图），下面是列名 -->
        <div class="ap-tr ap-tr--head">
          <span class="c-name">
            <b>{{ headTotals.processes }} 个进程</b><i>名称</i>
          </span>
          <span class="c-pid"><b></b><i>PID</i></span>
          <span class="c-cpu"><b>{{ pctText(headTotals.cpu) }}</b><i>CPU</i></span>
          <span class="c-mem">
            <b>{{ headTotals.mem != null ? `${headTotals.mem}%` : memText(headTotals.memFallback) }}</b><i>内存</i>
          </span>
          <span class="c-dr"><b>{{ rateText(headTotals.readKb) }}</b><i>磁盘读取</i></span>
          <span class="c-dw"><b>{{ rateText(headTotals.writeKb) }}</b><i>磁盘写入</i></span>
          <span class="c-io"><b>{{ rateText(headTotals.readKb + headTotals.writeKb) }}</b><i>I/O</i></span>
          <span class="c-gpu"><b>{{ pctText(headTotals.gpu) }}</b><i>GPU</i></span>
          <span class="c-net"><b>{{ rateText(headTotals.netKb) }}</b><i>网络</i></span>
          <span class="c-thr"><b>{{ countText(headTotals.threads) }}</b><i>线程</i></span>
          <span class="c-hnd"><b>{{ countText(headTotals.handles) }}</b><i>句柄</i></span>
        </div>

        <div v-if="error" class="ap-empty">
          <b>进程列表加载失败</b>
          <p>{{ error }}</p>
          <ReButton icon="RefreshRight" :show-text="true" @click="load()">重试</ReButton>
        </div>
        <div v-else-if="!booted" class="ap-empty">正在读取进程列表…</div>
        <div v-else-if="!viewRows.length" class="ap-empty">当前主机没有返回进程记录</div>

        <template v-else-if="viewMode === 'app'">
          <template v-for="g in viewGroups" :key="g.key">
            <div class="ap-tr ap-tr--group" @contextmenu.prevent="openMenuForGroup($event, g)" @click="toggleGroup(g.key)">
              <span class="c-name">
                <i class="ap-caret" :class="{ open: !isCollapsed(g.key) }"></i>
                <i class="ap-tile" :style="tileStyle(g.key)">{{ g.key.slice(0, 1).toUpperCase() }}</i>
                <b class="ap-app">{{ g.key }}</b>
                <span class="ap-count">{{ g.rows.length }}</span>
                <span class="ap-sub">{{ g.rows[0]?.exe }}</span>
              </span>
              <span class="c-pid"></span>
              <span class="c-cpu">{{ pctText(g.totals.cpu) }}</span>
              <span class="c-mem">{{ memText(g.totals.memMb) }}</span>
              <span class="c-dr">{{ rateText(g.totals.readKb) }}</span>
              <span class="c-dw">{{ rateText(g.totals.writeKb) }}</span>
              <span class="c-io">{{ rateText(g.totals.readKb + g.totals.writeKb) }}</span>
              <span class="c-gpu">{{ pctText(g.totals.gpu) }}</span>
              <span class="c-net">{{ rateText(g.totals.netKb) }}</span>
              <span class="c-thr">{{ countText(g.totals.threads) }}</span>
              <span class="c-hnd">{{ countText(g.totals.handles) }}</span>
            </div>
            <template v-if="!isCollapsed(g.key)">
              <div
                v-for="r in g.rows"
                :key="`${g.key}-${r.pid}`"
                class="ap-tr ap-tr--proc"
                :class="{ 'is-selected': r.pid === selectedPid }"
                @contextmenu.prevent="openMenuForRow($event, r)"
                @click="selectedPid = r.pid"
              >
                <span class="c-name"><i class="ap-indent"></i><span class="ap-sub">{{ r.label }}</span></span>
                <span class="c-pid">{{ r.pid }}</span>
                <span class="c-cpu" :class="{ hot: r.cpu >= 20 }">{{ pctText(r.cpu) }}</span>
                <span class="c-mem">{{ memText(r.memMb) }}</span>
                <span class="c-dr">{{ rateText(r.readKb) }}</span>
                <span class="c-dw">{{ rateText(r.writeKb) }}</span>
                <span class="c-io">{{ rateText(r.readKb + r.writeKb) }}</span>
                <span class="c-gpu">{{ pctText(r.gpu) }}</span>
                <span class="c-net">{{ rateText(r.netKb) }}</span>
                <span class="c-thr">{{ countText(r.threads) }}</span>
                <span class="c-hnd">{{ countText(r.handles) }}</span>
              </div>
            </template>
          </template>
        </template>

        <template v-else>
          <div
            v-for="r in viewRows"
            :key="r.pid"
            class="ap-tr ap-tr--proc"
            :class="{ 'is-selected': r.pid === selectedPid }"
            @contextmenu.prevent="openMenuForRow($event, r)"
            @click="selectedPid = r.pid"
          >
            <span class="c-name">
              <i class="ap-tile" :style="tileStyle(appOf(r.raw))">{{ appOf(r.raw).slice(0, 1).toUpperCase() }}</i>
              <b class="ap-app">{{ appOf(r.raw) }}</b>
              <span class="ap-sub">{{ r.exe }}</span>
            </span>
            <span class="c-pid">{{ r.pid }}</span>
            <span class="c-cpu" :class="{ hot: r.cpu >= 20 }">{{ pctText(r.cpu) }}</span>
            <span class="c-mem">{{ memText(r.memMb) }}</span>
            <span class="c-dr">{{ rateText(r.readKb) }}</span>
            <span class="c-dw">{{ rateText(r.writeKb) }}</span>
            <span class="c-io">{{ rateText(r.readKb + r.writeKb) }}</span>
            <span class="c-gpu">{{ pctText(r.gpu) }}</span>
            <span class="c-net">{{ rateText(r.netKb) }}</span>
            <span class="c-thr">{{ countText(r.threads) }}</span>
            <span class="c-hnd">{{ countText(r.handles) }}</span>
          </div>
        </template>
      </div>

      <aside class="ap-rail">
        <template v-if="detailRow">
          <header class="ap-rail__head">
            <button class="ap-back" type="button" @click="clearSelection">← 本机配置</button>
            <ReButton layout="square" icon="CopyDocument" tip="复制命令行" aria-label="复制命令行" @click="copyText(detailFacts.cmd)" />
          </header>
          <div class="ap-detail__title">
            <b>{{ detailRow.label }}</b>
            <span>PID {{ detailRow.pid }}</span>
          </div>
          <div class="ap-detail__cards">
            <div class="ap-detail__card">
              <b>CPU</b>
              <strong>{{ pctText(detailFacts.cpu) }}</strong>
              <small>{{ countText(detailFacts.threads) }} 线程</small>
            </div>
            <div class="ap-detail__card">
              <b>内存</b>
              <strong>{{ detailFacts.memMb != null ? memText(detailFacts.memMb) : "—" }}</strong>
              <small>{{ countText(detailFacts.handles) }} 句柄</small>
            </div>
          </div>
          <dl class="ap-kv">
            <div><dt>状态</dt><dd>{{ detailFacts.status }}</dd></div>
            <div><dt>运行时长</dt><dd>{{ detailFacts.uptime }}</dd></div>
            <div><dt>优先级</dt><dd>{{ detailFacts.priority }}</dd></div>
            <div><dt>用户</dt><dd>{{ detailFacts.user }}</dd></div>
            <div><dt>会话</dt><dd>{{ detailFacts.session }}</dd></div>
          </dl>
          <div class="ap-detail__cmd">
            <b>命令行</b>
            <p :title="detailFacts.cmd">{{ detailFacts.cmd || "通道未提供" }}</p>
          </div>
          <div class="ap-detail__list">
            <b>子进程 <span>{{ detailChildren.length }}</span></b>
            <div v-if="!detailChildren.length" class="ap-detail__empty">没有子进程</div>
            <div v-for="c in detailChildren.slice(0, 12)" :key="c.pid" class="ap-detail__row">
              <span>{{ String(c.description || exeName(c) || c.name) }}</span><em>{{ c.pid }}</em>
            </div>
          </div>
          <div class="ap-detail__list">
            <b>线程 <span>{{ detailThreads.length }}</span></b>
            <div v-if="!detailThreads.length" class="ap-detail__empty">没有线程记录</div>
            <div v-for="t in detailThreads.slice(0, 12)" :key="t.tid" class="ap-detail__row">
              <span>TID {{ t.tid }}</span><em>{{ t.state || "—" }}</em>
            </div>
          </div>
          <div class="ap-detail__acts">
            <ReButton icon="CircleClose" type="danger" :show-text="true" @click="killRow(detailRow)">结束进程</ReButton>
            <ReButton icon="Back" :show-text="true" @click="clearSelection">返回</ReButton>
          </div>
          <p v-if="detailLoading" class="ap-tip">正在读取进程详情…</p>
          <p v-else-if="detailError" class="ap-tip">{{ detailError }}</p>
        </template>

        <template v-else>
          <header class="ap-rail__head">
            <span class="ap-rail__title">本机配置</span>
            <span class="ap-rail__icons">
              <ReButton layout="square" icon="CopyDocument" tip="复制主机信息" aria-label="复制主机信息" @click="copySpecs" />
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
        <button class="ap-pill" type="button" @click="cycleInterval">每 {{ Math.round(intervalMs / 1000) }} 秒刷新</button>
        <span v-if="operatorName" class="ap-admin">{{ operatorName }}</span>
      </span>
    </footer>

    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="248"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />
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

.ap-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 40px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.ap-filter {
  flex: 0 1 260px;
  height: 28px;
  margin-right: auto;
  padding: 0 10px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: var(--bg-container);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}
.ap-filter::placeholder { color: var(--text-tertiary); }

.ap-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
}

.ap-table {
  min-height: 0;
  overflow: auto;
  background: var(--bg-container);
}
.ap-tr {
  display: grid;
  grid-template-columns: minmax(240px, 1fr) 76px 78px 100px 104px 104px 96px 66px 92px 72px 84px;
  min-width: 1080px;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}
.ap-tr > span {
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.ap-tr > .c-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  text-align: left;
}

/* 表头：合计在上、列名在下 */
.ap-tr--head {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 48px;
  align-items: end;
  padding-bottom: 4px;
  background: var(--bg-container);
  border-bottom: 1px solid var(--border-default);
}
.ap-tr--head > span {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}
.ap-tr--head > .c-name { align-items: flex-start; }
.ap-tr--head b { font-size: 12px; font-weight: 600; color: var(--text-primary); }
.ap-tr--head i { font-style: normal; font-size: 11px; color: var(--text-tertiary); }

.ap-tr--group { height: 30px; font-weight: 600; }
.ap-tr--group:hover,
.ap-tr--proc:hover { background: var(--bg-hover); }
.ap-tr.is-selected { background: color-mix(in srgb, var(--brand-500) 10%, transparent); }
.ap-tr--group .c-mem,
.ap-tr--proc .c-mem { color: var(--text-primary); }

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
}
.ap-app { overflow: hidden; text-overflow: ellipsis; }
.ap-count { color: var(--text-tertiary); font-size: 11px; }
.ap-sub { color: var(--text-secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
.ap-indent { display: inline-block; width: 26px; }
.c-cpu.hot { color: var(--argus-io); }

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

/* 右栏：卡片列，撑满高度 */
.ap-rail {
  align-self: stretch;
  min-height: 0;
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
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
.ap-rail__icons { display: flex; gap: 4px; }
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
.ap-specs { display: flex; flex-direction: column; gap: 2px; }
.ap-spec {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 2px;
  border-bottom: 1px solid var(--border-subtle);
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
.ap-pill {
  padding: 2px 10px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.ap-pill:hover { background: var(--bg-hover); }
.ap-admin {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: 11px;
}

/* 进程详情（右栏第二态） */
.ap-back {
  padding: 2px 8px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.ap-back:hover { background: var(--bg-hover); color: var(--text-primary); }
.ap-detail__title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ap-detail__title b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__title span { color: var(--text-tertiary); font-size: 11px; }
.ap-detail__cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ap-detail__card {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.ap-detail__card b { font-size: 11px; font-weight: 600; color: var(--text-secondary); }
.ap-detail__card strong { font-size: 18px; font-variant-numeric: tabular-nums; }
.ap-detail__card small { font-size: 11px; color: var(--text-tertiary); }
.ap-kv { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.ap-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.ap-kv dt { color: var(--text-tertiary); font-size: 11px; }
.ap-kv dd { margin: 0; font-size: 12px; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__cmd { display: flex; flex-direction: column; gap: 4px; }
.ap-detail__cmd b { font-size: 11px; color: var(--text-secondary); }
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
  max-height: 84px;
  overflow: auto;
}
.ap-detail__list { display: flex; flex-direction: column; gap: 2px; }
.ap-detail__list > b { font-size: 11px; color: var(--text-secondary); }
.ap-detail__list > b span { color: var(--text-tertiary); font-weight: 400; }
.ap-detail__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 3px 0;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 11px;
}
.ap-detail__row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-detail__row em { font-style: normal; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.ap-detail__empty { padding: 4px 0; color: var(--text-tertiary); font-size: 11px; }
.ap-detail__acts { display: flex; gap: 8px; justify-content: flex-end; }
</style>
