<script setup lang="ts">
/**
 * 主机进程页 —— 按 Argus 进程页截图复刻（整页只有这一块）。
 *
 * <p>结构：右上工具条 + 进程表（合计行 / 表头 / 分组父行 / 子行）+ 右侧「本机配置」栏
 * + 底部状态条 + 右键菜单。<b>没有</b>顶部读数带、没有页签。</p>
 *
 * <p>颜色全部取 `--argus-*`（Argus theme.json 已下沉到 tokens.css），这里不写任何色值。</p>
 *
 * <p>数据口径：列表来自 `/ms/system/processes`，磁盘读写是<b>两次采样之差</b>换算出的
 * KB/s（后端给的是累计字节）；GPU / 每进程网络 / 句柄后端没有通道，显示「—」，
 * 不拿 0 冒充。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { confirmThen, message } from "@repo/core";
import { getUserInfo } from "@repo/utils";
import ReButton from "@repo/ui/re-button";
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import { fetchProcesses, killProcess, type ProcessInfo } from "../../api/hostRuntime";
import { fmtMb, fmtRate, fmtUptime, type PerfModel } from "./perf-detail/model";
import type { HostSpec } from "./ProcessHostSpec.vue";

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  spec?: HostSpec | null;
  perf?: PerfModel | null;
  refreshMs?: number;
}>(), { hostId: null, hostName: "", spec: null, perf: null, refreshMs: 2000 });

/* ---------------- 状态 ---------------- */

const rows = ref<ProcessInfo[]>([]);
const total = ref(0);
const loading = ref(false);
const booted = ref(false);
const error = ref("");
const keyword = ref("");
const filterOpen = ref(false);
/** 视图：按应用分组 / 平铺 */
const viewMode = ref<"app" | "list">("app");
const collapsed = ref<Set<string>>(new Set());
const selectedPid = ref<number | null>(null);
const intervalMs = ref(Math.max(1000, props.refreshMs));

/** 每行的派生速率（KB/s），按两次采样差值算，后端只给累计字节 */
interface RowRate { readKb: number; writeKb: number; netKb: number }
const rates = ref<Map<number, RowRate>>(new Map());
let prevSample = new Map<number, { read: number; write: number; at: number }>();
let timer: number | null = null;

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
/** 后端 `memory` 是 MB；`memoryBytes` 优先 */
function memMb(r: ProcessInfo): number {
  const bytes = toNum(r.memoryBytes);
  if (bytes > 0) return bytes / 1048576;
  return toNum(r.memory);
}
function exeName(r: ProcessInfo): string {
  const n = String(r.name ?? "").trim();
  if (n) return n;
  const m = String(r.command ?? "").match(/([^\\/]+\.exe)/i);
  return m ? m[1] : "";
}
/** 分组键：去掉 .exe 的进程名（后端没有「产品名」字段，不臆造） */
function appOf(r: ProcessInfo): string {
  const exe = exeName(r);
  const base = exe.replace(/\.exe$/i, "");
  return base || exe || "未知进程";
}
function threadOf(r: ProcessInfo): number | null {
  const v = r.threads ?? r.threadCount;
  return v == null ? null : toNum(v);
}
/** 句柄：后端进程通道未提供，恒 null */
function handleOf(r: ProcessInfo): number | null {
  const v = (r as Record<string, unknown>).handleCount;
  return typeof v === "number" ? v : null;
}
function rateOf(r: ProcessInfo): RowRate {
  return rates.value.get(r.pid) ?? { readKb: 0, writeKb: 0, netKb: 0 };
}
function gpuOf(r: ProcessInfo): number | null {
  return typeof r.gpuPercent === "number" ? r.gpuPercent : null;
}

/* ---------------- 取数 ---------------- */

async function load(silent = false): Promise<void> {
  const hid = props.hostId;
  if (!hid) {
    rows.value = [];
    total.value = 0;
    booted.value = true;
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
      next.set(r.pid, {
        readKb,
        writeKb,
        netKb: toNum(r.networkRxKb) + toNum(r.networkTxKb),
      });
    }
    prevSample = new Map(list.map(r => [r.pid, { read: toNum(r.ioReadBytes), write: toNum(r.ioWriteBytes), at }]));
    rates.value = next;
    rows.value = list;
    total.value = toNum(res?.total) || list.length;
    booted.value = true;
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
    booted.value = true;
  } finally {
    loading.value = false;
  }
}

function restartTimer(): void {
  if (timer) window.clearInterval(timer);
  timer = window.setInterval(() => void load(true), intervalMs.value);
}

watch(() => props.hostId, () => {
  prevSample = new Map();
  rates.value = new Map();
  void load();
});
watch(intervalMs, restartTimer);

/* ---------------- 分组 / 合计 ---------------- */

interface GroupRow {
  key: string;
  items: ProcessInfo[];
}
const groups = computed<GroupRow[]>(() => {
  const map = new Map<string, ProcessInfo[]>();
  for (const r of rows.value) {
    const k = appOf(r);
    const bucket = map.get(k);
    if (bucket) bucket.push(r);
    else map.set(k, [r]);
  }
  return [...map.entries()]
    .map(([key, items]) => ({ key, items }))
    .sort((a, b) => sumOf(b.items, memMb) - sumOf(a.items, memMb));
});
function sumOf(list: ProcessInfo[], fn: (r: ProcessInfo) => number): number {
  return list.reduce((acc, r) => acc + fn(r), 0);
}

/** 合计行：后端全局计数优先，逐行聚合兜底 */
const totals = computed(() => {
  const p = props.perf;
  const threads = p?.threadCount ?? null;
  const handles = p?.handleCount ?? null;
  return {
    processes: p?.processCount ?? total.value ?? rows.value.length,
    cpu: sumOf(rows.value, r => toNum(r.cpu)),
    memMb: sumOf(rows.value, memMb),
    readKb: sumOf(rows.value, r => rateOf(r).readKb),
    writeKb: sumOf(rows.value, r => rateOf(r).writeKb),
    netKb: sumOf(rows.value, r => rateOf(r).netKb),
    gpu: sumOf(rows.value, r => gpuOf(r) ?? 0),
    gpuKnown: rows.value.some(r => gpuOf(r) != null),
    threads: threads,
    handles: handles,
  };
});

function toggleGroup(key: string): void {
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsed.value = next;
}
function expandAll(): void { collapsed.value = new Set(); }
function collapseAll(): void { collapsed.value = new Set(groups.value.map(g => g.key)); }

/* ---------------- 右键菜单 ---------------- */

interface MenuTarget { pid: number | null; items: ProcessInfo[]; pids: number[]; name: string }
const menu = ref<{ visible: boolean; x: number; y: number; target: MenuTarget | null }>({
  visible: false, x: 0, y: 0, target: null,
});

const menuItems = computed<ReContextMenuItem[]>(() => {
  const t = menu.value.target;
  const many = (t?.pids.length ?? 0) > 1;
  const hasPid = !!t?.pids.length;
  const noChannel = "后端未提供该通道";
  return [
    {
      label: many ? `结束全部 ${t?.pids.length} 个进程` : "结束进程",
      command: "kill",
      danger: true,
      shortcut: "Del",
      disabled: !hasPid,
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
    { label: many ? "折叠分组" : "展开分组", command: "expand", disabled: !t },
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
    { label: "详细信息", disabled: true, shortcut: "Enter", hint: "后端未提供该通道" },
  ];
});

function openMenuAt(ev: MouseEvent, target: MenuTarget): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, target };
}
function openMenuForGroup(ev: MouseEvent, g: GroupRow): void {
  openMenuAt(ev, {
    pid: g.items[0]?.pid ?? null,
    items: g.items,
    pids: g.items.map(r => r.pid),
    name: g.key,
  });
}
function openMenuForProc(ev: MouseEvent, r: ProcessInfo): void {
  selectedPid.value = r.pid;
  openMenuAt(ev, { pid: r.pid, items: [r], pids: [r.pid], name: exeName(r) || appOf(r) });
}

async function onMenuSelect(command: string): Promise<void> {
  const t = menu.value.target;
  if (!t) return;
  if (command === "kill") {
    const ok = await confirmThen(
      message.confirm,
      t.pids.length > 1 ? `结束 ${t.name} 的 ${t.pids.length} 个进程？` : `结束进程 ${t.name}（PID ${t.pid}）？`,
      "结束进程",
      { type: "warning" },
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
  if (command.startsWith("copy-")) {
    const r = t.items[0];
    const text = command === "copy-name"
      ? exeName(r) || appOf(r)
      : command === "copy-pid" ? String(t.pids.join(", "))
        : command === "copy-mem" ? fmtMb(memMb(r))
          : String(r.command ?? "");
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

/* ---------------- 其它 ---------------- */

function onKeydown(e: KeyboardEvent): void {
  if (e.key === "Escape" && menu.value.visible) menu.value.visible = false;
  if (e.key === "Delete" && menu.value.visible) void onMenuSelect("kill");
}
function applyKeyword(): void {
  void load();
}

const specCards = computed(() => {
  const s = props.spec;
  const none = "通道未提供";
  const cpu = [s?.cpuCores ? `${s.cpuCores} 核` : "", s?.cpuThreads ? `${s.cpuThreads} 线程` : "", s?.cpuFreqGhz ? `${s.cpuFreqGhz} GHz` : ""]
    .filter(Boolean).join(" · ");
  const mem = [s?.memTotalMb ? fmtMb(s.memTotalMb) : "", s?.memType ?? "", s?.memSpeedMt ? `${s.memSpeedMt} MT/s` : ""]
    .filter(Boolean).join(" · ");
  const disk = (s?.disks ?? []).map(d => [d.model, d.sizeGb ? `${d.sizeGb} GB` : "", d.volumes].filter(Boolean).join(" "))
    .filter(Boolean).join("；");
  const nic = (s?.nics ?? []).map(n => [n.name, n.kind, n.speed].filter(Boolean).join(" · "))
    .filter(Boolean).join("；");
  const gpu = [s?.gpuModel ?? "", s?.gpuMemGb ? `${s.gpuMemGb} GB` : ""].filter(Boolean).join(" · ");
  return [
    { key: "cpu", icon: "Cpu", title: "处理器", value: s?.cpuName || none, sub: cpu },
    { key: "mem", icon: "Coin", title: "内存", value: s?.memTotalMb ? fmtMb(s.memTotalMb) : none, sub: mem },
    { key: "disk", icon: "Files", title: "存储", value: disk || none, sub: "" },
    { key: "net", icon: "Connection", title: "以太网", value: nic || none, sub: "" },
    { key: "gpu", icon: "Monitor", title: "显卡", value: gpu || none, sub: "" },
  ];
});

const operatorName = computed(() => {
  const info = getUserInfo<Record<string, unknown>>() ?? {};
  return String(info.nickname ?? info.username ?? info.userName ?? "").trim();
});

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
        placeholder="按名称 / PID 过滤"
        aria-label="过滤进程"
        @keyup.enter="applyKeyword"
        @blur="applyKeyword"
      >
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
      <ReButton
        layout="square"
        icon="Timer"
        :tip="`每 ${Math.round(intervalMs / 1000)} 秒刷新`"
        aria-label="刷新间隔"
        @click="intervalMs = intervalMs >= 10000 ? 2000 : intervalMs + (intervalMs < 5000 ? 3000 : 5000)"
      />
      <ReButton
        layout="square"
        icon="Refresh"
        tip="立即刷新"
        aria-label="立即刷新"
        :loading="loading"
        @click="load()"
      />
      <ReButton layout="square" icon="Expand" tip="全部展开" aria-label="全部展开" @click="expandAll" />
      <ReButton layout="square" icon="Fold" tip="全部折叠" aria-label="全部折叠" @click="collapseAll" />
    </div>

    <div class="ap-body">
      <div class="ap-table">
        <!-- 合计行（Argus 表头第一行） -->
        <div class="ap-tr ap-tr--totals">
          <span class="c-name">{{ totals.processes }} 个进程</span>
          <span class="c-pid"></span>
          <span class="c-cpu">{{ Math.round(totals.cpu) }}%</span>
          <span class="c-mem">{{ fmtMb(totals.memMb) }}</span>
          <span class="c-dr">{{ fmtRate(totals.readKb) }}</span>
          <span class="c-dw">{{ fmtRate(totals.writeKb) }}</span>
          <span class="c-io">{{ fmtRate(totals.readKb + totals.writeKb) }}</span>
          <span class="c-gpu">{{ totals.gpuKnown ? `${Math.round(totals.gpu)}%` : "—" }}</span>
          <span class="c-net">{{ fmtRate(totals.netKb) }}</span>
          <span class="c-thr">{{ totals.threads != null ? totals.threads.toLocaleString() : "—" }}</span>
          <span class="c-hnd">{{ totals.handles != null ? totals.handles.toLocaleString() : "—" }}</span>
        </div>

        <div class="ap-tr ap-tr--head">
          <span class="c-name">名称</span>
          <span class="c-pid">PID</span>
          <span class="c-cpu">CPU</span>
          <span class="c-mem">内存</span>
          <span class="c-dr">磁盘读取</span>
          <span class="c-dw">磁盘写入</span>
          <span class="c-io">I/O</span>
          <span class="c-gpu">GPU</span>
          <span class="c-net">网络</span>
          <span class="c-thr">线程</span>
          <span class="c-hnd">句柄</span>
        </div>

        <div v-if="error" class="ap-empty">
          <b>进程列表加载失败</b>
          <p>{{ error }}</p>
          <ReButton icon="RefreshRight" :show-text="true" @click="load()">重试</ReButton>
        </div>
        <div v-else-if="!booted" class="ap-empty">正在读取进程列表…</div>
        <div v-else-if="!rows.length" class="ap-empty">当前主机没有返回进程记录</div>

        <template v-else-if="viewMode === 'app'">
          <template v-for="g in groups" :key="g.key">
            <div
              class="ap-tr ap-tr--group"
              @contextmenu.prevent="openMenuForGroup($event, g)"
              @click="toggleGroup(g.key)"
            >
              <span class="c-name">
                <i class="ap-caret" :class="{ open: !collapsed.has(g.key) }"></i>
                <b class="ap-app">{{ g.key }}</b>
                <span class="ap-count">{{ g.items.length }}</span>
              </span>
              <span class="c-pid"></span>
              <span class="c-cpu">{{ Math.round(sumOf(g.items, r => toNum(r.cpu))) }}%</span>
              <span class="c-mem">{{ fmtMb(sumOf(g.items, memMb)) }}</span>
              <span class="c-dr">{{ fmtRate(sumOf(g.items, r => rateOf(r).readKb)) }}</span>
              <span class="c-dw">{{ fmtRate(sumOf(g.items, r => rateOf(r).writeKb)) }}</span>
              <span class="c-io">{{ fmtRate(sumOf(g.items, r => rateOf(r).readKb + rateOf(r).writeKb)) }}</span>
              <span class="c-gpu">{{ g.items.some(r => gpuOf(r) != null) ? `${Math.round(sumOf(g.items, r => gpuOf(r) ?? 0))}%` : "—" }}</span>
              <span class="c-net">{{ fmtRate(sumOf(g.items, r => rateOf(r).netKb)) }}</span>
              <span class="c-thr">{{ g.items.every(r => threadOf(r) == null) ? "—" : sumOf(g.items, r => threadOf(r) ?? 0).toLocaleString() }}</span>
              <span class="c-hnd">{{ g.items.every(r => handleOf(r) == null) ? "—" : sumOf(g.items, r => handleOf(r) ?? 0).toLocaleString() }}</span>
            </div>
            <template v-if="!collapsed.has(g.key)">
              <div
                v-for="r in g.items"
                :key="`${g.key}-${r.pid}`"
                class="ap-tr ap-tr--proc"
                :class="{ 'is-selected': r.pid === selectedPid }"
                @contextmenu.prevent="openMenuForProc($event, r)"
                @click="selectedPid = r.pid"
              >
                <span class="c-name">
                  <i class="ap-indent"></i>
                  <span class="ap-sub">{{ String(r.description || exeName(r) || appOf(r)) }}</span>
                </span>
                <span class="c-pid">{{ r.pid }}</span>
                <span class="c-cpu" :class="{ hot: toNum(r.cpu) >= 20 }">{{ Math.round(toNum(r.cpu)) }}%</span>
                <span class="c-mem">{{ fmtMb(memMb(r)) }}</span>
                <span class="c-dr">{{ rateOf(r).readKb ? fmtRate(rateOf(r).readKb) : "—" }}</span>
                <span class="c-dw">{{ rateOf(r).writeKb ? fmtRate(rateOf(r).writeKb) : "—" }}</span>
                <span class="c-io">{{ rateOf(r).readKb + rateOf(r).writeKb ? fmtRate(rateOf(r).readKb + rateOf(r).writeKb) : "—" }}</span>
                <span class="c-gpu">{{ gpuOf(r) != null ? `${Math.round(gpuOf(r) as number)}%` : "—" }}</span>
                <span class="c-net">{{ rateOf(r).netKb ? fmtRate(rateOf(r).netKb) : "—" }}</span>
                <span class="c-thr">{{ threadOf(r) ?? "—" }}</span>
                <span class="c-hnd">{{ handleOf(r) ?? "—" }}</span>
              </div>
            </template>
          </template>
        </template>

        <template v-else>
          <div
            v-for="r in rows"
            :key="r.pid"
            class="ap-tr ap-tr--proc"
            :class="{ 'is-selected': r.pid === selectedPid }"
            @contextmenu.prevent="openMenuForProc($event, r)"
            @click="selectedPid = r.pid"
          >
            <span class="c-name">
              <b class="ap-app">{{ appOf(r) }}</b>
              <span class="ap-sub">{{ exeName(r) }}</span>
            </span>
            <span class="c-pid">{{ r.pid }}</span>
            <span class="c-cpu" :class="{ hot: toNum(r.cpu) >= 20 }">{{ Math.round(toNum(r.cpu)) }}%</span>
            <span class="c-mem">{{ fmtMb(memMb(r)) }}</span>
            <span class="c-dr">{{ rateOf(r).readKb ? fmtRate(rateOf(r).readKb) : "—" }}</span>
            <span class="c-dw">{{ rateOf(r).writeKb ? fmtRate(rateOf(r).writeKb) : "—" }}</span>
            <span class="c-io">{{ rateOf(r).readKb + rateOf(r).writeKb ? fmtRate(rateOf(r).readKb + rateOf(r).writeKb) : "—" }}</span>
            <span class="c-gpu">{{ gpuOf(r) != null ? `${Math.round(gpuOf(r) as number)}%` : "—" }}</span>
            <span class="c-net">{{ rateOf(r).netKb ? fmtRate(rateOf(r).netKb) : "—" }}</span>
            <span class="c-thr">{{ threadOf(r) ?? "—" }}</span>
            <span class="c-hnd">{{ handleOf(r) ?? "—" }}</span>
          </div>
        </template>
      </div>

      <aside class="ap-rail">
        <header class="ap-rail__head">
          <span class="ap-rail__title">本机配置</span>
          <ReButton layout="square" icon="CopyDocument" tip="复制主机信息" aria-label="复制主机信息" @click="copyText(`${props.hostName}\n${specCards.map(c => `${c.title}：${c.value}`).join('\n')}`)" />
        </header>
        <p class="ap-tip">单击进程行选中，右键打开操作菜单；顶部按钮可切换平铺 / 分组与刷新间隔。</p>
        <div class="ap-specs">
          <div v-for="c in specCards" :key="c.key" class="ap-spec">
            <div class="ap-spec__body">
              <b>{{ c.title }}</b>
              <span class="ap-spec__value" :class="{ muted: c.value === '通道未提供' }" :title="c.value">{{ c.value }}</span>
              <small v-if="c.sub">{{ c.sub }}</small>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <footer class="ap-foot">
      <span class="ap-foot__id">{{ props.hostName || (hostId ? `主机 #${hostId}` : "") }}</span>
      <span>线程 {{ totals.threads != null ? totals.threads.toLocaleString() : "—" }}</span>
      <span>句柄 {{ totals.handles != null ? totals.handles.toLocaleString() : "—" }}</span>
      <span>分页缓冲 {{ perf?.pagefileUsedMb != null && perf?.pagefileTotalMb != null ? `${Math.round(perf.pagefileUsedMb)} / ${Math.round(perf.pagefileTotalMb)} MB` : "—" }}</span>
      <span>已运行 {{ perf?.uptimeSec != null ? fmtUptime(perf.uptimeSec) : "—" }}</span>
      <span class="ap-foot__right">
        <button class="ap-pill" type="button" @click="intervalMs = intervalMs >= 10000 ? 2000 : intervalMs + (intervalMs < 5000 ? 3000 : 5000)">
          每 {{ Math.round(intervalMs / 1000) }} 秒刷新
        </button>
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
/* 尺寸按 Argus 进程页：行高 36、表头/合计 40、右栏 268、底栏 32 */
.ap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--argus-window-bg);
  color: var(--argus-ink);
  font-size: 13px;
  line-height: 1.4;
}

.ap-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  height: 42px;
  padding: 0 12px;
  border-bottom: 1px solid var(--argus-stroke);
  background: var(--argus-window-bg);
}
.ap-filter {
  flex: 0 1 240px;
  height: 28px;
  margin-right: auto;
  padding: 0 10px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 6px;
  background: var(--argus-layer);
  color: var(--argus-ink);
  font-size: 12px;
  outline: none;
}
.ap-filter::placeholder { color: var(--argus-ink-3); }

.ap-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 268px;
}

.ap-table {
  min-height: 0;
  overflow: auto;
}
.ap-tr {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) 76px 74px 100px 88px 88px 92px 64px 88px 66px 74px;
  align-items: center;
  height: 36px;
  padding: 0 12px;
  border-bottom: 1px solid var(--argus-stroke);
  white-space: nowrap;
}
.ap-tr > span {
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ap-tr > .c-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  text-align: left;
}
.ap-tr--totals,
.ap-tr--head {
  height: 40px;
  position: sticky;
  color: var(--argus-ink-2);
  background: var(--argus-layer);
  font-size: 12px;
}
.ap-tr--totals { top: 0; z-index: 2; }
.ap-tr--head { top: 40px; z-index: 1; }
.ap-tr--group { font-weight: 600; }
.ap-tr--group:hover,
.ap-tr--proc:hover { background: var(--argus-hover); }
.ap-tr.is-selected { background: color-mix(in srgb, var(--argus-accent) 16%, transparent); }

.ap-caret {
  width: 0;
  height: 0;
  border-left: 5px solid var(--argus-ink-3);
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  transition: transform .12s;
}
.ap-caret.open { transform: rotate(90deg); }
.ap-app { overflow: hidden; text-overflow: ellipsis; }
.ap-count { color: var(--argus-ink-3); font-size: 12px; }
.ap-sub { color: var(--argus-ink-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.ap-indent { display: inline-block; width: 22px; }
.c-cpu.hot { color: var(--argus-io); }

.ap-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 24px;
  color: var(--argus-ink-2);
}
.ap-empty b { color: var(--argus-ink); }
.ap-empty p { margin: 0; font-size: 12px; }

.ap-rail {
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-left: 1px solid var(--argus-stroke);
}
.ap-rail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ap-rail__title { font-size: 15px; font-weight: 600; }
.ap-tip {
  margin: 0;
  padding: 8px 10px;
  border: 1px dashed var(--argus-stroke-strong);
  border-radius: 8px;
  color: var(--argus-ink-2);
  font-size: 12px;
  line-height: 1.5;
}
.ap-specs { display: flex; flex-direction: column; gap: 8px; }
.ap-spec {
  padding: 10px 12px;
  border: 1px solid var(--argus-stroke);
  border-radius: 8px;
  background: var(--argus-layer);
}
.ap-spec__body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ap-spec b { font-size: 12px; font-weight: 600; color: var(--argus-ink-2); }
.ap-spec__value {
  font-size: 13px;
  color: var(--argus-ink);
  overflow-wrap: anywhere;
}
.ap-spec__value.muted { color: var(--argus-ink-3); }
.ap-spec small { font-size: 11px; color: var(--argus-ink-3); overflow-wrap: anywhere; }

.ap-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 18px;
  height: 32px;
  padding: 0 12px;
  border-top: 1px solid var(--argus-stroke);
  background: var(--argus-layer);
  color: var(--argus-ink-2);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
}
.ap-foot__id { color: var(--argus-ink-3); }
.ap-foot__right { margin-left: auto; display: flex; align-items: center; gap: 12px; }
.ap-pill {
  padding: 2px 10px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--argus-ink-2);
  font-size: 12px;
  cursor: pointer;
}
.ap-pill:hover { background: var(--argus-hover); }
.ap-admin { color: var(--argus-accent); }
</style>
