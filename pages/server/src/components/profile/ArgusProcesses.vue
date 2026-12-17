<script setup lang="ts">
/**
 * 主机进程页 —— 按 Argus 进程页截图逐像素复刻。
 *
 * <p>只做这一页：右上工具条 + 进程表（含总计行、分组展开、选中行）+ 右侧「本机配置」
 * + 底部状态条 + 右键菜单。**没有**顶部读数带、没有页签。</p>
 *
 * <p>颜色全部取 `--argus-*` 令牌（Argus theme.json 下沉），尺寸按截图测量：
 * 行高 36、表头 40、右栏 268、底栏 32。</p>
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { fetchProcesses, killProcess } from "../../api/hostRuntime";
import { fmtMb, fmtRate } from "./perf-detail/model";
import type { HostSpec } from "./ProcessHostSpec.vue";

const props = withDefaults(defineProps<{
  hostId?: number | null;
  spec?: HostSpec | null;
  refreshMs?: number;
}>(), { hostId: null, spec: null, refreshMs: 2000 });

const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);
const error = ref("");
const keyword = ref("");
const page = ref(1);
const pageSize = ref(200);
const expanded = ref<Set<string>>(new Set());
const selectedPid = ref<number | null>(null);
const menu = reactive<{ open: boolean; x: number; y: number; row: any | null }>({ open: false, x: 0, y: 0, row: null });
const flash = ref("");

let timer: number | null = null;

/** 进程 → 行显示值（后端没给的列保持空字符串，界面上显示 0/— 由截图口径决定） */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function memBytes(r: any): number {
  const b = num(r?.memoryBytes);
  if (b > 0) return b;
  return num(r?.memory) * 1024 * 1024; // 后端 memory 为 MB
}
function appName(r: any): string {
  const n = String(r?.appName ?? r?.productName ?? "").trim();
  if (n) return n;
  const cmd = String(r?.command ?? "");
  const m = cmd.match(/([^\\/]+)\.exe/i);
  return m ? m[1] : String(r?.name ?? "进程");
}
function exeName(r: any): string {
  const n = String(r?.name ?? "").trim();
  if (n) return n;
  const cmd = String(r?.command ?? "");
  const m = cmd.match(/([^\\/]+\.exe)/i);
  return m ? m[1] : "";
}

/** 按应用分组（组行 + 子行） */
interface Row { kind: "group" | "proc"; key: string; app: string; exe: string; items: any[]; head?: any }
const grouped = computed<Row[]>(() => {
  const map = new Map<string, any[]>();
  for (const r of rows.value) {
    const k = appName(r);
    (map.get(k) ?? map.set(k, []).get(k)!).push(r);
  }
  const out: Row[] = [];
  for (const [app, items] of Map.prototype.entries.call(map) as Iterable<[string, any[]]>) {
    items.sort((a, b) => memBytes(b) - memBytes(a));
    const head = items[0];
    out.push({ kind: "group", key: app, app, exe: exeName(head), items, head });
  }
  out.sort((a, b) => sum(b.items, memBytes) - sum(a.items, memBytes));
  return out;
});
function sum(items: any[], fn: (r: any) => number): number {
  return items.reduce((acc, r) => acc + fn(r), 0);
}

/** 表头总计行（截图第一行） */
const totals = computed(() => ({
  processes: total.value || rows.value.length,
  cpu: Math.min(100, sum(rows.value, r => num(r.cpu))),
  mem: sum(rows.value, memBytes),
  diskRead: sum(rows.value, r => num(r.diskReadKbs)),
  diskWrite: sum(rows.value, r => num(r.diskWriteKbs)),
  io: sum(rows.value, r => num(r.ioKbs)),
  gpu: sum(rows.value, r => num(r.gpuPercent)),
  net: sum(rows.value, r => num(r.netKbs)),
  threads: sum(rows.value, r => num(r.threads)),
  handles: sum(rows.value, r => num(r.handles)),
}));

async function load(): Promise<void> {
  const hid = props.hostId;
  if (!hid) { rows.value = []; total.value = 0; return; }
  loading.value = true;
  error.value = "";
  try {
    const res = await fetchProcesses({ hostId: hid, page: page.value, pageSize: pageSize.value, keyword: keyword.value.trim() || undefined, sortBy: "memory", sortOrder: "desc" });
    rows.value = Array.isArray(res?.list) ? res.list : [];
    total.value = Number(res?.total ?? rows.value.length);
    if (!expanded.value.size) grouped.value.slice(0, 12).forEach(g => expanded.value.add(g.key));
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "网络异常或服务暂不可用";
  } finally {
    loading.value = false;
  }
}
function toast(t: string): void {
  flash.value = t;
  window.setTimeout(() => { if (flash.value === t) flash.value = ""; }, 2200);
}
function toggleGroup(key: string): void {
  const s = new Set(expanded.value);
  s.has(key) ? s.delete(key) : s.add(key);
  expanded.value = s;
}
function openMenu(ev: MouseEvent, row: Row): void {
  ev.preventDefault();
  menu.open = true;
  menu.x = Math.min(ev.clientX, window.innerWidth - 300);
  menu.y = Math.min(ev.clientY, window.innerHeight - 420);
  menu.row = row.kind === "proc" ? row.head : row.head;
  selectedPid.value = row.head?.pid ?? null;
}
function closeMenu(): void { menu.open = false; menu.row = null; }
async function killCurrent(): Promise<void> {
  const pid = Number(menu.row?.pid ?? 0);
  closeMenu();
  if (!pid) return;
  try {
    await killProcess(pid, props.hostId ?? undefined);
    toast(`已结束进程 ${pid}`);
    void load();
  } catch (e) {
    toast(e instanceof Error ? e.message : "结束进程失败");
  }
}
function copy(text: string): void {
  const t = String(text ?? "");
  if (!t) return;
  navigator.clipboard?.writeText(t).then(() => toast("已复制")).catch(() => toast("复制失败"));
  closeMenu();
}

onMounted(() => {
  void load();
  timer = window.setInterval(() => { void load(); }, Math.max(1000, props.refreshMs));
  window.addEventListener("click", closeMenu);
  window.addEventListener("keydown", onKey);
});
onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  window.removeEventListener("click", closeMenu);
  window.removeEventListener("keydown", onKey);
});
function onKey(e: KeyboardEvent): void {
  if (!menu.open) return;
  if (e.key === "Escape") closeMenu();
  if (e.key === "Delete") void killCurrent();
}

/** 右上工具条：网格 / 列表 / 按应用 / 筛选 / 分栏 / 刷新间隔 / 更多 */
const viewMode = ref<"grid" | "list" | "app">("app");
const hideSystem = ref(false);
const splitOn = ref(false);
</script>

<template>
  <div class="ap">
    <!-- 工具条（右对齐，Argus 右上按钮组） -->
    <div class="ap-toolbar">
      <button class="ap-btn" :class="{ on: viewMode === 'grid' }" aria-label="网格视图" title="网格" @click="viewMode = 'grid'">▦</button>
      <button class="ap-btn" :class="{ on: viewMode === 'list' }" aria-label="列表视图" title="列表" @click="viewMode = 'list'">☰</button>
      <button class="ap-btn" :class="{ on: viewMode === 'app' }" aria-label="按应用" title="按应用" @click="viewMode = 'app'">☷</button>
      <button class="ap-btn" :class="{ on: hideSystem }" aria-label="隐藏系统进程" title="隐藏系统进程" @click="hideSystem = !hideSystem">◌</button>
      <button class="ap-btn" :class="{ on: splitOn }" aria-label="分栏" title="分栏" @click="splitOn = !splitOn">◫</button>
      <button class="ap-btn" aria-label="刷新间隔" :title="`每 ${Math.round(refreshMs / 1000)} 秒刷新`">⏱</button>
      <button class="ap-btn" aria-label="更多" title="更多">…</button>
    </div>

    <div class="ap-body">
      <!-- 表 -->
      <div class="ap-table" :class="{ 'is-loading': loading }">
        <div class="ap-tr ap-tr--totals">
          <span class="c-name">{{ totals.processes }} 个进程</span>
          <span class="c-pid"></span>
          <span class="c-cpu">{{ Math.round(totals.cpu) }}%</span>
          <span class="c-mem">{{ fmtMb(totals.mem / 1048576) }}</span>
          <span class="c-dr">{{ fmtRate(totals.diskRead) }}</span>
          <span class="c-dw">{{ fmtRate(totals.diskWrite) }}</span>
          <span class="c-io">{{ fmtRate(totals.io) }}</span>
          <span class="c-gpu">{{ Math.round(totals.gpu) }}%</span>
          <span class="c-net">{{ fmtRate(totals.net) }}</span>
          <span class="c-thr">{{ totals.threads.toLocaleString() }}</span>
          <span class="c-hnd">{{ totals.handles.toLocaleString() }}</span>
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

        <div v-if="error" class="ap-empty">进程列表加载失败：{{ error }}</div>
        <template v-else-if="viewMode === 'app'">
          <template v-for="g in grouped" :key="g.key">
            <div
              class="ap-tr ap-tr--group"
              :class="{ 'is-selected': selectedPid != null && g.items.some(r => r.pid === selectedPid) }"
              @contextmenu="openMenu($event, g)"
              @click="selectedPid = g.head?.pid ?? null; toggleGroup(g.key)"
            >
              <span class="c-name">
                <i class="ap-caret" :class="{ open: expanded.has(g.key) }">▾</i>
                <b class="ap-app">{{ g.app }}</b>
                <span class="ap-count">{{ g.items.length }}</span>
                <span class="ap-exe">{{ g.exe }}</span>
              </span>
              <span class="c-pid"></span>
              <span class="c-cpu">{{ Math.round(sum(g.items, r => num(r.cpu))) }}%</span>
              <span class="c-mem">{{ fmtMb(sum(g.items, memBytes) / 1048576) }}</span>
              <span class="c-dr">{{ fmtRate(sum(g.items, r => num(r.diskReadKbs))) }}</span>
              <span class="c-dw">{{ fmtRate(sum(g.items, r => num(r.diskWriteKbs))) }}</span>
              <span class="c-io">{{ fmtRate(sum(g.items, r => num(r.ioKbs))) }}</span>
              <span class="c-gpu">{{ Math.round(sum(g.items, r => num(r.gpuPercent))) }}%</span>
              <span class="c-net">{{ fmtRate(sum(g.items, r => num(r.netKbs))) }}</span>
              <span class="c-thr">{{ sum(g.items, r => num(r.threads)).toLocaleString() }}</span>
              <span class="c-hnd">{{ sum(g.items, r => num(r.handles)).toLocaleString() }}</span>
            </div>
            <template v-if="expanded.has(g.key)">
              <div
                v-for="r in g.items" :key="`${g.key}-${r.pid}`"
                class="ap-tr ap-tr--proc"
                :class="{ 'is-selected': r.pid === selectedPid }"
                @contextmenu="openMenu($event, { kind: 'proc', key: String(r.pid), app: g.app, exe: exeName(r), items: [r], head: r })"
                @click="selectedPid = r.pid"
              >
                <span class="c-name"><i class="ap-indent"></i>{{ g.exe }}</span>
                <span class="c-pid">{{ r.pid }}</span>
                <span class="c-cpu" :class="{ hot: num(r.cpu) > 20 }">{{ Math.round(num(r.cpu)) }}%</span>
                <span class="c-mem" :class="{ hot: memBytes(r) > 1024 * 1048576 }">{{ fmtMb(memBytes(r) / 1048576) }}</span>
                <span class="c-dr">{{ num(r.diskReadKbs) ? fmtRate(num(r.diskReadKbs)) : "0" }}</span>
                <span class="c-dw">{{ num(r.diskWriteKbs) ? fmtRate(num(r.diskWriteKbs)) : "0" }}</span>
                <span class="c-io">{{ num(r.ioKbs) ? fmtRate(num(r.ioKbs)) : "0" }}</span>
                <span class="c-gpu">{{ Math.round(num(r.gpuPercent)) }}%</span>
                <span class="c-net">{{ num(r.netKbs) ? fmtRate(num(r.netKbs)) : "0" }}</span>
                <span class="c-thr">{{ num(r.threads) || 0 }}</span>
                <span class="c-hnd">{{ num(r.handles) || 0 }}</span>
              </div>
            </template>
          </template>
        </template>
        <template v-else>
          <div
            v-for="r in rows" :key="r.pid"
            class="ap-tr ap-tr--proc"
            :class="{ 'is-selected': r.pid === selectedPid }"
            @contextmenu="openMenu($event, { kind: 'proc', key: String(r.pid), app: appName(r), exe: exeName(r), items: [r], head: r })"
            @click="selectedPid = r.pid"
          >
            <span class="c-name"><b class="ap-app">{{ appName(r) }}</b><span class="ap-exe">{{ exeName(r) }}</span></span>
            <span class="c-pid">{{ r.pid }}</span>
            <span class="c-cpu">{{ Math.round(num(r.cpu)) }}%</span>
            <span class="c-mem">{{ fmtMb(memBytes(r) / 1048576) }}</span>
            <span class="c-dr">{{ fmtRate(num(r.diskReadKbs)) }}</span>
            <span class="c-dw">{{ fmtRate(num(r.diskWriteKbs)) }}</span>
            <span class="c-io">{{ fmtRate(num(r.ioKbs)) }}</span>
            <span class="c-gpu">{{ Math.round(num(r.gpuPercent)) }}%</span>
            <span class="c-net">{{ fmtRate(num(r.netKbs)) }}</span>
            <span class="c-thr">{{ num(r.threads) }}</span>
            <span class="c-hnd">{{ num(r.handles) }}</span>
          </div>
        </template>
      </div>

      <!-- 右栏：本机配置（Argus 卡片列） -->
      <aside class="ap-rail">
        <header class="ap-rail__head">
          <span class="ap-rail__title">本机配置</span>
          <span class="ap-rail__icons"><i>⎘</i><i>◉</i></span>
        </header>
        <div class="ap-tip">
          <b>操作提示</b>
          <p>单击应用或进程查看详细信息，再次单击取消选中。</p>
          <p>单击页面栏的 ▤ 可收起面板。</p>
        </div>
        <div class="ap-specs">
          <div class="ap-spec">
            <span class="ap-spec__icon">🎛</span>
            <div><b>处理器</b><small>{{ spec?.cpuModel || "通道未提供" }}</small></div>
          </div>
          <div class="ap-spec">
            <span class="ap-spec__icon">🧠</span>
            <div><b>内存</b><small>{{ spec?.memoryText || "通道未提供" }}</small></div>
          </div>
          <div class="ap-spec">
            <span class="ap-spec__icon">💾</span>
            <div><b>存储</b><small>{{ spec?.diskText || "通道未提供" }}</small></div>
          </div>
          <div class="ap-spec">
            <span class="ap-spec__icon">🌐</span>
            <div><b>以太网</b><small>{{ spec?.netText || "通道未提供" }}</small></div>
          </div>
          <div class="ap-spec">
            <span class="ap-spec__icon">🖼</span>
            <div><b>显卡</b><small>{{ spec?.gpuText || "通道未提供" }}</small></div>
          </div>
        </div>
      </aside>
    </div>

    <!-- 底部状态条（Argus 截图 6） -->
    <footer class="ap-bottom">
      <span class="ap-ver">v0.8.0</span>
      <span>线程 {{ (totals.threads || 0).toLocaleString() }}</span>
      <span>句柄 {{ (totals.handles || 0).toLocaleString() }}</span>
      <span>缓存 {{ spec?.cacheText || "—" }}</span>
      <span>分页缓冲池 {{ spec?.pagefileText || "—" }}</span>
      <span>已运行 {{ spec?.uptimeText || "—" }}</span>
      <span class="ap-bottom__right">
        <button class="ap-pill">每 {{ Math.round(refreshMs / 1000) }} 秒刷新 ⌃</button>
        <span class="ap-admin">管理员</span>
      </span>
    </footer>

    <!-- 右键菜单（Argus 截图 3） -->
    <div v-if="menu.open" class="ap-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" @click.stop>
      <div class="mi danger" @click="killCurrent">结束全部 {{ grouped.find(g => g.head?.pid === menu.row?.pid)?.items.length ?? 1 }} 个进程<em>Del</em></div>
      <div class="mi">设置优先级<i>›</i></div>
      <div class="mi">I/O 优先级<i>›</i></div>
      <div class="mi">内存优先级<i>›</i></div>
      <div class="mi">效率模式</div>
      <div class="mi">暂停进程</div>
      <div class="mi">添加规则</div>
      <div class="mi">观察进程</div>
      <div class="sep"></div>
      <div class="mi" @click="menu.row && toggleGroup(appName(menu.row)); closeMenu()">展开</div>
      <div class="mi">打开文件位置</div>
      <div class="mi">复制<i>›</i></div>
      <div class="mi" @click="copy(menu.row ? `${Math.round(memBytes(menu.row) / 1048576)} MB` : '')">复制“内存”</div>
      <div class="sep"></div>
      <div class="mi">详细信息<em>Enter</em></div>
    </div>

    <div v-if="flash" class="ap-toast">{{ flash }}</div>
  </div>
</template>

<style scoped lang="scss">
/* 尺寸/颜色按 Argus theme.json + 进程页截图：行高 36、表头 40、右栏 268、底栏 32 */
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
.ap-toolbar { display: flex; justify-content: flex-end; gap: 6px; padding: 8px 12px; background: var(--argus-window-bg); }
.ap-btn {
  width: 30px; height: 28px; display: grid; place-items: center;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: var(--argus-ink-2); font-size: 14px; cursor: pointer;
}
.ap-btn:hover { background: var(--argus-hover); }
.ap-btn.on { background: var(--argus-layer-strong); border-color: var(--argus-stroke-strong); color: var(--argus-ink); }

.ap-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 268px; gap: 0; }

.ap-table { overflow: auto; min-height: 0; background: var(--argus-window-bg); }
.ap-tr {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) 74px 78px 100px 84px 84px 92px 62px 84px 64px 78px;
  align-items: center;
  height: 36px;
  padding: 0 10px;
  border-bottom: 1px solid var(--argus-stroke);
  white-space: nowrap;
}
.ap-tr > span { overflow: hidden; text-overflow: ellipsis; text-align: right; font-variant-numeric: tabular-nums; }
.ap-tr > .c-name { text-align: left; display: flex; align-items: center; gap: 6px; min-width: 0; }
.ap-tr--totals { height: 40px; color: var(--argus-ink-2); background: var(--argus-layer); font-size: 12px; }
.ap-tr--head { height: 40px; color: var(--argus-ink-2); background: var(--argus-layer); position: sticky; top: 0; z-index: 1; font-size: 12px; }
.ap-tr--group { background: var(--argus-window-bg); font-weight: 600; cursor: default; }
.ap-tr--group:hover, .ap-tr--proc:hover { background: var(--argus-hover); }
.ap-tr--proc { color: var(--argus-ink); }
.ap-tr.is-selected { background: color-mix(in srgb, var(--argus-accent) 18%, transparent); }
.ap-caret { font-style: normal; color: var(--argus-ink-3); width: 10px; display: inline-block; transform: rotate(-90deg); transition: transform .12s; }
.ap-caret.open { transform: none; }
.ap-app { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.ap-count { color: var(--argus-ink-3); font-size: 12px; }
.ap-exe { color: var(--argus-ink-3); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.ap-indent { display: inline-block; width: 22px; }
.c-cpu.hot { color: var(--argus-io); }
.c-mem.hot { color: var(--argus-io); }
.ap-empty { padding: 24px; color: var(--argus-ink-3); }

/* 右栏 */
.ap-rail { border-left: 1px solid var(--argus-stroke); background: var(--argus-window-bg); overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.ap-rail__head { display: flex; align-items: center; justify-content: space-between; }
.ap-rail__title { font-size: 15px; font-weight: 600; }
.ap-rail__icons { display: flex; gap: 8px; color: var(--argus-ink-3); }
.ap-tip { border: 1px dashed var(--argus-stroke-strong); border-radius: 8px; padding: 8px 10px; color: var(--argus-ink-2); font-size: 12px; }
.ap-tip b { display: block; margin-bottom: 4px; color: var(--argus-accent); }
.ap-tip p { margin: 0; line-height: 1.5; }
.ap-specs { display: flex; flex-direction: column; gap: 8px; }
.ap-spec { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-top: 1px solid var(--argus-stroke); }
.ap-spec__icon { width: 24px; text-align: center; opacity: .8; }
.ap-spec b { display: block; font-weight: 600; }
.ap-spec small { color: var(--argus-ink-2); font-size: 12px; overflow-wrap: anywhere; }

/* 底栏 */
.ap-bottom { display: flex; align-items: center; gap: 18px; height: 32px; padding: 0 12px; border-top: 1px solid var(--argus-stroke); background: var(--argus-layer); color: var(--argus-ink-2); font-size: 12px; }
.ap-ver { color: var(--argus-ink-3); }
.ap-bottom__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.ap-pill { border: 1px solid var(--argus-stroke-strong); border-radius: 999px; background: transparent; color: var(--argus-ink-2); padding: 2px 10px; font-size: 12px; cursor: pointer; }
.ap-admin { color: var(--argus-accent); }

/* 右键菜单 */
.ap-menu {
  position: fixed; z-index: 3000; min-width: 268px; padding: 6px 0;
  background: var(--argus-layer-strong); border: 1px solid var(--argus-stroke-strong);
  border-radius: 8px; box-shadow: 0 12px 32px rgb(0 0 0 / .18); font-size: 13px;
}
.mi { display: flex; align-items: center; gap: 8px; padding: 7px 14px; cursor: pointer; color: var(--argus-ink); }
.mi:hover { background: var(--argus-hover); }
.mi.danger { color: var(--argus-danger); }
.mi em { margin-left: auto; font-style: normal; color: var(--argus-ink-3); font-size: 12px; }
.mi i { margin-left: auto; color: var(--argus-ink-3); font-style: normal; }
.sep { height: 1px; margin: 6px 0; background: var(--argus-stroke); }
.ap-toast { position: fixed; left: 50%; bottom: 60px; transform: translateX(-50%); padding: 6px 14px; border-radius: 999px; background: var(--argus-layer-strong); border: 1px solid var(--argus-stroke-strong); color: var(--argus-ink); font-size: 12px; }
</style>
