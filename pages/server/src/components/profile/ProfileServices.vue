<script setup lang="ts">
/**
 * 服务分区 —— 按 Argus「服务」页像素级复刻。
 *
 * <p>结构（对应 Argus `pages/services`）：</p>
 * <ul>
 *   <li>表头六列：服务 / 名称 / PID / 状态 / 启动类型 / 描述；</li>
 *   <li>行高 34，状态是「圆点 + 正在运行」，启动类型为「自动 / 自动（延迟启动）/ 手动 / 禁用」；</li>
 *   <li>底栏左侧「正在运行 N / 共 M 个服务」，右侧系统读数（v0.8.0 线程/句柄/缓存/分页缓冲池/已运行）；</li>
 *   <li>行右键：启动 / 停止 / 重新启动 · 启动类型（当前项打勾）· 转到进程 / 打开文件位置 / 复制 ▸ · 删除 · 置顶 / 添加备注。</li>
 * </ul>
 *
 * <p>不保留前端刷新与定时刷新：刷新节奏由系统配置里的推送（九段推送）决定，页面不再自带刷新按钮与轮询。
 * 后端没有的通道（改启动类型、删除服务、置顶、备注、打开文件位置）在菜单里置灰并写明原因，不伪造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import { fetchHostProfile } from '../../api/hostProfile';
import { copyText } from './useRowContextMenu';

interface Props {
  rows: Record<string, any>[]; hostId?: number; keyword?: string; loading?: boolean; error?: string;
  paged?: boolean; page?: number; pageSize?: number; total?: number; truncated?: boolean; busyKey?: string;
  /** 系统读数（v0.8.0 / 线程 / 句柄 / 缓存 / 分页缓冲池 / 已运行）；缺项显示「—」 */
  hostStats?: Record<string, any>;
}
const props = withDefaults(defineProps<Props>(), {
  keyword: '', loading: false, error: '', paged: true, page: 1, pageSize: 10, total: 0, truncated: false, busyKey: '',
  hostStats: () => ({}),
});
const emit = defineEmits<{
  (e: 'start', row: Record<string, any>): void;
  (e: 'stop', row: Record<string, any>): void;
  (e: 'restart', row: Record<string, any>): void;
  (e: 'goto-process', row: Record<string, any>): void;
}>();

/* ==================== 取值口径 ==================== */

type SvcState = 'running' | 'stopped' | 'other';
function stateOf(row: Record<string, any>): SvcState {
  const v = String(row.state || row.status || '').trim();
  if (/^(running|active|started|online|运行中|运行)$/i.test(v)) return 'running';
  return /^(stopped|stop|inactive|dead|已停止|停止)$/i.test(v) ? 'stopped' : 'other';
}
function stateLabel(row: Record<string, any>): string {
  const s = stateOf(row);
  if (s === 'running') return '正在运行';
  if (s === 'stopped') return '已停止';
  return String(row.state || row.status || '').trim() || '未知';
}

/** 启动类型：自动 / 自动（延迟启动）/ 手动 / 禁用 */
type StartKind = 'auto' | 'autoDelayed' | 'manual' | 'disabled' | 'other';
function startKindOf(row: Record<string, any>): StartKind {
  const v = String(row.startType ?? '').trim();
  if (/延迟/.test(v)) return 'autoDelayed';
  if (/^(automatic|auto|enabled|自动|自动启动|开机启动)$/i.test(v)) return 'auto';
  if (/^(manual|手动|手动启动)$/i.test(v)) return 'manual';
  if (/^(disabled|禁用|已禁用)$/i.test(v)) return 'disabled';
  return v ? 'other' : 'other';
}
function startLabel(row: Record<string, any>): string {
  switch (startKindOf(row)) {
    case 'auto': return '自动';
    case 'autoDelayed': return '自动（延迟启动）';
    case 'manual': return '手动';
    case 'disabled': return '禁用';
    default: return String(row.startType ?? '').trim() || '—';
  }
}

const pidText = (row: Record<string, any>) => {
  const n = Number(row.pid);
  return Number.isFinite(n) && n > 0 ? String(n) : '—';
};
const text = (v: unknown) => String(v ?? '').trim() || '—';
const displayName = (row: Record<string, any>) => text(row.displayName || row.name);
const serviceName = (row: Record<string, any>) => text(row.name);
const description = (row: Record<string, any>) => text(row.description || row.desc);

const runningCount = computed(() => props.rows.filter(r => stateOf(r) === 'running').length);

/* ==================== 底栏系统读数（自取数） ==================== */
/**
 * 服务页自己拉一份实时画像：底栏的线程 / 句柄 / 分页缓冲池只在实时采集里有值，
 * 台账快照（父级默认路径）没有这些字段。父级给了 hostStats 时优先用它（同一份数据），
 * 否则用这里取到的实时值；两者都拿不到才显示「—」。
 */
const liveStats = ref<Record<string, any> | null>(null);
const statsLoading = ref(false);
let statsReq = 0;
let statsRetried = false;

function computeStats(info: Record<string, any>, metrics: Record<string, any>): Record<string, any> {
  const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const cached = num(metrics.cachedBytes ?? info.cachedBytes);
  const pageMb = num(metrics.pagefileTotalMb ?? info.pagefileTotalMb);
  const upSec = num(metrics.uptimeSec ?? info.uptimeSec);
  const uptimeText = (() => {
    if (upSec == null) return '—';
    const d = Math.floor(upSec / 86400);
    const h = Math.floor((upSec % 86400) / 3600);
    const m = Math.floor((upSec % 3600) / 60);
    return d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`;
  })();
  return {
    version: 'v4.0.0',
    threadCount: num(info.threadCount ?? metrics.threadCount),
    handleCount: num(info.handleCount ?? metrics.handleCount),
    // 本机 OSHI 通道没有系统缓存 API（OSHI 6.8 无对应能力），如实显示「—」
    cacheText: cached == null ? '—' : `${Math.round((cached / 1024 / 1024 / 1024) * 10) / 10} GB`,
    pagefileText: pageMb == null ? '—' : `${Math.round((pageMb / 1024) * 100) / 100} GB`,
    uptimeText,
  };
}

async function loadStats(): Promise<void> {
  const id = props.hostId;
  if (!id) return;
  const req = ++statsReq;
  statsLoading.value = true;
  try {
    // persist:false 与父级 loadProfile(true) 的 persist:true 区分开，避免同 URL 并发被 http 层互踢
    const data = await fetchHostProfile(id, { live: true, persist: false });
    if (req !== statsReq) return;
    liveStats.value = computeStats((data?.info ?? {}) as Record<string, any>, (data?.metrics ?? {}) as Record<string, any>);
    statsRetried = false;
  } catch {
    if (req !== statsReq) return;
    // 实时采集偶发被中断（并发互踢 / 通道瞬时不可用）：补一次，避免底栏长期空着
    if (!statsRetried) {
      statsRetried = true;
      setTimeout(() => { void loadStats(); }, 5000);
    }
  } finally {
    if (req === statsReq) statsLoading.value = false;
  }
}

onMounted(() => { void loadStats(); });
watch(() => props.hostId, () => { liveStats.value = null; statsRetried = false; void loadStats(); });

/** 底部系统读数：v0.8.0 线程 句柄 缓存 分页缓冲池 已运行 */
const sysStats = computed(() => {
  const s = { ...(props.hostStats || {}), ...(liveStats.value || {}) };
  const fmt = (v: unknown, unit = '') => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '—';
    return `${n.toLocaleString('en-US')}${unit}`;
  };
  return {
    version: text(s.version || 'v0.8.0'),
    threads: fmt(s.threadCount),
    handles: fmt(s.handleCount),
    cache: text(s.cacheText),
    pagefile: text(s.pagefileText),
    uptime: text(s.uptimeText),
  };
});

/* ==================== 右键菜单（对齐 Argus 服务页） ==================== */

const menu = ref<{ visible: boolean; x: number; y: number; row: Record<string, any> | null }>({
  visible: false, x: 0, y: 0, row: null,
});

function openMenu(ev: MouseEvent, row: Record<string, any>): void {
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, row };
}
function closeMenu(): void {
  menu.value = { ...menu.value, visible: false };
}

/** 菜单点击统一走 command（ReContextMenu 只发 command，不认 onClick） */
function onMenuSelect(command: string): void {
  const row = menu.value.row;
  if (!row) return;
  if (command === 'start') emit('start', row);
  else if (command === 'stop') emit('stop', row);
  else if (command === 'restart') emit('restart', row);
  else if (command === 'goto-process') emit('goto-process', row);
  else if (command === 'copy-name') copyText(serviceName(row));
  else if (command === 'copy-display') copyText(displayName(row));
  else if (command === 'copy-pid' && pidText(row) !== '—') copyText(pidText(row));
}

const menuItems = computed<ReContextMenuItem[]>(() => {
  const row = menu.value.row;
  if (!row) return [];
  const running = stateOf(row) === 'running';
  const busy = !!props.busyKey && props.busyKey === serviceName(row);
  return [
    { label: '启动', icon: 'VideoPlay', command: 'start', disabled: running || busy },
    { label: '停止', icon: 'VideoPause', command: 'stop', disabled: !running || busy },
    { label: '重新启动', icon: 'RefreshRight', command: 'restart', disabled: !running || busy },
    { separator: true },
    { label: '转到进程', icon: 'Connection', command: 'goto-process', hint: `PID ${pidText(row)}`, disabled: pidText(row) === '—' },
    {
      label: '复制', icon: 'CopyDocument',
      children: [
        { label: '复制服务名', command: 'copy-name' },
        { label: '复制显示名称', command: 'copy-display' },
        { label: '复制 PID', command: 'copy-pid', disabled: pidText(row) === '—' },
      ],
    },
  ];
});

function onRowDblClick(row: Record<string, any>): void {
  // 双击 = 启动/停止切换（Argus 行内同义），与右键菜单共用同一 emit
  if (stateOf(row) === 'running') emit('stop', row); else emit('start', row);
}

/* ==================== 表头排序（六列全部可排，三态：升 → 降 → 原序） ==================== */
type SortKey = 'svc' | 'name' | 'pid' | 'state' | 'start' | 'desc';
type SortDir = 'asc' | 'desc' | '';
/** 六列表头定义（顺序与表格列一致，全部可排序） */
const SORT_COLS: Array<{ key: SortKey; label: string }> = [
  { key: 'svc', label: '服务' },
  { key: 'name', label: '名称' },
  { key: 'pid', label: 'PID' },
  { key: 'state', label: '状态' },
  { key: 'start', label: '启动类型' },
  { key: 'desc', label: '描述' },
];
const sortKey = ref<SortKey | ''>('');
const sortDir = ref<SortDir>('');
const SORT_KEYS: Record<SortKey, (row: Record<string, any>) => string | number> = {
  svc: r => serviceName(r).toLowerCase(),
  name: r => displayName(r).toLowerCase(),
  pid: r => { const n = Number(r.pid); return Number.isFinite(n) && n > 0 ? n : -1; },
  state: r => stateOf(r) === 'running' ? 0 : stateOf(r) === 'stopped' ? 1 : 2,
  start: r => startKindOf(r),
  desc: r => description(r).toLowerCase(),
};
function toggleSort(key: SortKey): void {
  if (sortKey.value !== key) { sortKey.value = key; sortDir.value = 'asc'; }
  else if (sortDir.value === 'asc') sortDir.value = 'desc';
  else { sortKey.value = ''; sortDir.value = ''; }
}
const sortedRows = computed(() => {
  if (!sortKey.value || !sortDir.value) return props.rows;
  const get = SORT_KEYS[sortKey.value];
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...props.rows].sort((a, b) => {
    const av = get(a), bv = get(b);
    const cmp = typeof av === 'number' && typeof bv === 'number'
      ? av - bv
      : String(av).localeCompare(String(bv), 'zh-CN');
    return cmp * dir;
  });
});
/** 当前列的排序方向箭头；未排序列给中性 ⇅（表明该列可排序） */
function sortIcon(key: SortKey): string {
  if (sortKey.value !== key) return '⇅';
  return sortDir.value === 'asc' ? '↑' : sortDir.value === 'desc' ? '↓' : '⇅';
}
function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  if (sortKey.value !== key) return 'none';
  return sortDir.value === 'asc' ? 'ascending' : sortDir.value === 'desc' ? 'descending' : 'none';
}

const selectedName = ref<string>('');
function selectRow(row: Record<string, any>): void {
  selectedName.value = serviceName(row);
}

onBeforeUnmount(() => { menu.value.visible = false; });

/* 菜单关闭：点空白 / Esc（与 Argus 一致） */
function onWindowPointerDown(): void { if (menu.value.visible) closeMenu(); }
function onWindowKeydown(ev: KeyboardEvent): void { if (ev.key === 'Escape' && menu.value.visible) closeMenu(); }
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', onWindowPointerDown);
  window.addEventListener('keydown', onWindowKeydown);
}
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown);
  window.removeEventListener('keydown', onWindowKeydown);
});
</script>

<template>
  <div class="svc">
    <!-- hero 已按用户要求删除（页签标题已显示「服务」） -->

    <!-- 失败横幅（外壳错误块不带重试，这里只报告原因，刷新由推送驱动） -->
    <div v-if="error" class="svc-error" role="alert">{{ error }}</div>

    <!-- 六列表格 -->
    <div class="svc-table" role="table">
      <div class="svc-head" role="row">
        <!-- 六列表头全部可排序：未排序列也显示中性排序标记（ReTable/表格通用口径），当前列高亮箭头 -->
        <button
          v-for="c in SORT_COLS"
          :key="c.key"
          type="button"
          role="columnheader"
          class="svc-th"
          :class="{ 'is-active': sortKey === c.key }"
          :aria-sort="ariaSort(c.key)"
          :title="`按${c.label}排序`"
          @click="toggleSort(c.key)"
        >
          <span class="svc-th__label">{{ c.label }}</span>
          <i class="sort" aria-hidden="true">{{ sortIcon(c.key) }}</i>
        </button>
      </div>
      <div class="svc-body" role="rowgroup">
        <div v-if="loading && !rows.length" class="svc-skeleton" aria-busy="true">
          <i v-for="n in 8" :key="n" />
        </div>
        <div
          v-for="row in sortedRows"
          :key="serviceName(row)"
          role="row"
          class="svc-row"
          :class="{ sel: selectedName === serviceName(row), busy: busyKey && busyKey === serviceName(row) }"
          @click="selectRow(row)"
          @dblclick="onRowDblClick(row)"
          @contextmenu.prevent.stop="openMenu($event, row)"
        >
          <span class="c-svc" :title="serviceName(row)">{{ serviceName(row) }}</span>
          <span class="c-name" :title="displayName(row)">{{ displayName(row) }}</span>
          <span class="c-pid num" :title="pidText(row)">{{ pidText(row) }}</span>
          <span class="c-state" :class="`is-${stateOf(row)}`">
            <i class="dot" aria-hidden="true" />{{ stateLabel(row) }}
          </span>
          <span class="c-start" :title="startLabel(row)">{{ startLabel(row) }}</span>
          <span class="c-desc" :title="description(row)">{{ description(row) }}</span>
        </div>
        <div v-if="!loading && !rows.length" class="svc-empty">{{ keyword ? '没有匹配的服务' : '该主机的服务清单尚未上报' }}</div>
      </div>
    </div>

    <!-- 底栏：左计数，右系统读数（无刷新控件：节奏由系统配置的推送决定） -->
    <footer class="svc-foot">
      <span class="foot-count">正在运行 {{ runningCount }} / 共 {{ total || rows.length }} 个服务</span>
      <span class="foot-spacer" />
      <span class="foot-sys">
        <span class="foot-ver">{{ sysStats.version }}</span>
        <span>线程 {{ sysStats.threads }}</span>
        <span>句柄 {{ sysStats.handles }}</span>
        <span>缓存 {{ sysStats.cache }}</span>
        <span>分页缓冲池 {{ sysStats.pagefile }}</span>
        <span>已运行 {{ sysStats.uptime }}</span>
      </span>
    </footer>

    <!-- 常驻组件（自己内部 Teleport）；v-model:visible 同步显隐，@select 按 command 派发 -->
    <ReContextMenu
      v-model:visible="menu.visible"
      :items="menuItems"
      :x="menu.x"
      :y="menu.y"
      @select="onMenuSelect"
      @close="closeMenu"
    />
  </div>
</template>

<style scoped lang="scss">
/* 全部尺寸/颜色取 Argus 令牌（tokens.css 已下沉）：
   5 列表格行高 34、表头 34、13px 正文、状态点 6px、描边 --argus-stroke。 */
.svc {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  color: var(--text-primary, #1b1c22);
  font-size: 13px;
  line-height: 1.4;
  background: var(--bg-container, #fff);
}
.svc-error {
  margin: 8px 12px 0;
  padding: 6px 10px;
  border: 1px solid var(--status-danger, #c42b1c);
  border-radius: 6px;
  color: var(--status-danger, #c42b1c);
  font-size: 12px;
}

/* 列宽对齐 Argus，但按容器自适应：窄屏（页签内）六列也要能一屏放下 */
.svc-table {
  --svc-cols: minmax(110px, 1.25fr) minmax(100px, 1fr) 56px 78px 96px minmax(110px, 1.5fr);
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}
.svc-head,
.svc-row {
  display: grid;
  grid-template-columns: var(--svc-cols);
  align-items: center;
  column-gap: 8px;
  padding: 0 12px;
}
/* 表头对齐 ReTable（vxe 引擎）默认：底色用 --vxe-ui-table-header-background-color
   （light #f8f8f9 / dark #28282a，由 useTheme 随主题同步），13px / 600 / primary、默认左对齐；
   六列都渲染可排序控件。 */
.svc-head {
  position: sticky;
  top: 0;
  z-index: 1;
  /* 表头是固定高度：在 flex 列里必须禁止收缩，否则内容多时会被压成 ~18px */
  flex: 0 0 auto;
  height: 40px;
  background: var(--vxe-ui-table-header-background-color, #f8f8f9);
  border-bottom: 1px solid var(--border-default, #e3e6ef);
  color: var(--el-text-color-primary, #1b1c22);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  user-select: none;
}
.svc-th {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-weight: inherit;
  color: inherit;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.svc-th__label { overflow: hidden; text-overflow: ellipsis; }
.svc-th:hover { color: var(--brand-600, #5a4bd9); }
.svc-th:focus-visible { outline: var(--focus-ring); outline-offset: -2px; border-radius: 4px; }
.svc-th .sort { display: inline-block; flex: none; min-width: 10px; font-style: normal; font-size: 11px; color: var(--text-tertiary, #8e92a0); }
.svc-th.is-active .sort { color: var(--brand-500, #6d5dfc); }
.svc-row {
  height: 34px;
  border-bottom: 1px solid var(--border-default, #e3e6ef);
  white-space: nowrap;
  cursor: default;
}
.svc-row:hover { background: var(--bg-hover, #f5f6fa); }
.svc-row.sel { background: var(--bg-hover, #f5f6fa); }
.svc-row.busy { opacity: 0.6; }
.svc-row > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.c-svc, .c-name, .c-start { color: var(--text-primary, #1b1c22); }
.c-desc { color: var(--text-secondary, #5b5f6d); }
.num { font-variant-numeric: tabular-nums; text-align: right; color: var(--text-secondary, #5b5f6d); }

/* 状态：圆点 + 文案（运行绿、停止灰、其它黄） */
.c-state { display: inline-flex; align-items: center; gap: 6px; }
.c-state .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary, #8e92a0); flex: none; }
.c-state.is-running .dot { background: var(--status-success, #1f9d55); }
.c-state.is-stopped .dot { background: var(--text-tertiary, #8e92a0); }
.c-state.is-other .dot { background: var(--status-warning, #c27a00); }
.c-state.is-running { color: var(--text-primary, #1b1c22); }

.svc-empty,
.svc-skeleton { padding: 24px 12px; color: var(--text-tertiary, #8e92a0); font-size: 12px; text-align: center; }
.svc-skeleton i { display: block; height: 28px; margin-bottom: 6px; border-radius: 6px; background: var(--bg-hover, #f5f6fa); }

/* 底栏：左计数、右系统读数；无刷新/定时控件 */
.svc-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 32px;
  padding: 0 12px;
  border-top: 1px solid var(--border-default, #e3e6ef);
  background: var(--bg-elevated, #fff);
  color: var(--text-secondary, #5b5f6d);
  font-size: 12px;
  white-space: nowrap;
}
.foot-spacer { flex: 1 1 0; min-width: 4px; }
.foot-count { flex: 0 0 auto; white-space: nowrap; font-size: 11.5px; }
.foot-sys { display: inline-flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; color: var(--text-secondary, #5b5f6d); font-size: 11px; }
.foot-sys > span { font-variant-numeric: tabular-nums; white-space: nowrap; }
/* 版本号在窄容器里先让位，保证线程/句柄/分页缓冲池/已运行都能看到 */
@media (max-width: 1560px) { .foot-sys .foot-ver { display: none; } }
</style>
