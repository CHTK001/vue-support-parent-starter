<script setup lang="ts">
/**
 * 主机任务计划页 —— 主机资产右侧工作区页签（Argus 风格，与 ArgusDevices / ArgusFirewall 同一套版式）：
 * 顶栏（主机名 + 元信息 + 平台徽标 + 刷新） / 工具条（搜索 + 状态分段 + 右栏开关） / 静态统计带 /
 * 任务表 + 右侧详情栏 / 底栏 / ReContextMenu 右键。
 *
 * <p>数据来自跨平台 SPI `SystemInfoProvider.scheduledTasks(host)`（`GET /ms/system/scheduled-tasks?hostId=`），
 * 列的是「这台主机自己的计划任务」，不是平台侧批量作业台账：</p>
 * <ul>
 *   <li>Windows：任务计划程序（Get-ScheduledTask）；</li>
 *   <li>Linux：systemd 定时器（systemctl list-timers / show）+ cron（/etc/crontab、/etc/cron.d、crontab -l、/etc/cron.*）；</li>
 *   <li>macOS：launchd（/Library/LaunchDaemons、/Library/LaunchAgents、~/Library/LaunchAgents 的 plist）+ launchctl list。</li>
 * </ul>
 * <p>只读、只手动刷新（顶栏 / 详情 / 右键），不订阅 SSE / socket，无定时器；拿不到的字段显示「—」，不编造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReIcon from '@repo/ui/re-icon';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReErrorState from '@repo/ui/re-error-state';
import { fetchScheduledTasks, type ScheduledTaskRow } from '../../api/hostRuntime';
import { copyText } from './useRowContextMenu';
import ArgusHoverPop from './ArgusHoverPop.vue';

const props = withDefaults(defineProps<{
  hostId?: number | null;
  hostName?: string;
  /** 主机台账里的平台标识：WINDOWS / LINUX / MACOS… */
  platform?: string;
}>(), { hostId: null, hostName: '', platform: '' });

const DASH = '—';
const text = (v: unknown): string => (v == null ? '' : String(v).trim());
const dash = (v: unknown): string => text(v) || DASH;
function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/* ---------------- 行模型 ---------------- */

type ColKey = 'name' | 'source' | 'schedule' | 'action' | 'state' | 'user';
const COL_LABEL: Record<ColKey, string> = {
  name: '任务名',
  source: '来源',
  schedule: '触发规则',
  action: '执行动作',
  state: '状态',
  user: '运行身份',
};
const cols: ColKey[] = ['name', 'source', 'schedule', 'action', 'state', 'user'];

type StateKind = 'on' | 'off' | 'running' | 'unknown';

interface TaskRow {
  id: string;
  name: string;
  path: string;
  source: string;
  schedule: string;
  action: string;
  user: string;
  stateRaw: string;
  stateText: string;
  stateKind: StateKind;
  enabled: boolean | null;
  nextRun: string;
  lastRun: string;
  description: string;
  searchText: string;
}

const rows = ref<ScheduledTaskRow[]>([]);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const updatedAt = ref<Date | null>(null);
let reqSeq = 0;

/** 后端状态词 → 中文展示（认不出的原样展示，不编造） */
function stateTextOf(raw: string, enabled: boolean | null): string {
  const s = raw.trim();
  const low = s.toLowerCase();
  if (low === 'ready') return '就绪';
  if (low === 'running') return '运行中';
  if (low === 'queued') return '排队中';
  if (low === 'disabled') return '已停用';
  if (low === 'active') return '活动中';
  if (low === 'waiting') return '等待触发';
  if (low === 'inactive') return '未激活';
  if (low === 'elapsed') return '已到期';
  if (low === 'enabled') return '已启用';
  if (low === 'static') return '静态';
  if (low === 'masked') return '已屏蔽';
  if (s) return s;
  if (enabled === true) return '已启用';
  if (enabled === false) return '已停用';
  return DASH;
}
function stateKindOf(raw: string, enabled: boolean | null): StateKind {
  const low = raw.trim().toLowerCase();
  if (low === 'running' || low === '运行中' || low === 'queued' || low === '排队中') return 'running';
  if (enabled === false || low === 'disabled' || low === 'inactive' || low === '未激活' || low === '未加载' || low === '已停用') return 'off';
  if (enabled === true || ['ready', 'active', 'waiting', '已加载', '已启用', '静态', 'static'].includes(low)) return 'on';
  return 'unknown';
}

const view = computed<TaskRow[]>(() => rows.value.map((d, i) => {
  const rawState = text(d.state);
  const enabled = d.enabled === true ? true : d.enabled === false ? false : null;
  const name = dash(d.name);
  const source = dash(d.source);
  const schedule = dash(d.schedule);
  const action = dash(d.action);
  const user = dash(d.user);
  const path = dash(d.path);
  const description = dash(d.description);
  const nextRun = text(d.nextRun);
  const lastRun = text(d.lastRun);
  const searchText = `${name} ${source} ${schedule} ${action} ${user} ${rawState} ${path} ${description} ${nextRun} ${lastRun}`.toLowerCase();
  return {
    id: `tsk-${i}`,
    name, path, source, schedule, action, user,
    stateRaw: rawState,
    stateText: stateTextOf(rawState, enabled),
    stateKind: stateKindOf(rawState, enabled),
    enabled, nextRun, lastRun, description, searchText,
  };
}));

/* ---------------- 平台 ---------------- */

const platformKind = computed(() => {
  const p = props.platform.toUpperCase();
  if (p.includes('WINDOWS') || p === 'WIN') return 'windows';
  if (p.includes('MAC') || p.includes('DARWIN')) return 'macos';
  if (p.includes('LINUX') || p === 'UNIX') return 'linux';
  if (view.value.some(r => r.source.includes('任务计划'))) return 'windows';
  if (view.value.some(r => r.source.includes('launchd'))) return 'macos';
  if (view.value.some(r => /systemd|cron/.test(r.source))) return 'linux';
  return 'other';
});
const platformInfo = computed(() => {
  switch (platformKind.value) {
    case 'windows':
      return { label: 'Windows', source: '任务计划程序（Get-ScheduledTask）', missing: '下次 / 上次运行时间当前通道未取；动作 / 触发规则压成文本摘要' };
    case 'linux':
      return { label: 'Linux', source: 'systemd 定时器（systemctl list-timers / show）＋ cron（/etc/crontab、/etc/cron.d、crontab -l、/etc/cron.*）', missing: 'cron 无启用状态与下次运行时间；at 队列 / anacron 未采集；非 root 账号仅当前用户与 root 的 crontab 可见（root 需免密 sudo 不保证）' };
    case 'macos':
      return { label: 'macOS', source: 'launchd（LaunchDaemons / LaunchAgents 的 plist，plutil 转 JSON）＋ launchctl list', missing: '/System/Library 下的系统自带作业未列举；下次 / 上次运行时间未取' };
    default:
      return { label: '未知平台', source: '按返回数据的来源字段推断', missing: '平台未知，字段以返回数据为准' };
  }
});

/* ---------------- 取数 ---------------- */

async function loadTasks(silent = false): Promise<void> {
  const id = props.hostId;
  if (!id) {
    error.value = '缺少主机标识，无法读取任务计划';
    booted.value = true;
    return;
  }
  const mine = ++reqSeq;
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const list = await fetchScheduledTasks(id);
    if (mine !== reqSeq) return;
    rows.value = Array.isArray(list) ? list : [];
    updatedAt.value = new Date();
    if (selectedId.value && !view.value.some(r => r.id === selectedId.value)) {
      selectedId.value = null;
      if (narrow.value) railVisible.value = false;
    }
  } catch (e) {
    if (mine !== reqSeq) return;
    error.value = errText(e, '任务计划读取失败，请稍后重试');
  } finally {
    if (mine === reqSeq) {
      loading.value = false;
      booted.value = true;
    }
  }
}
function reload(): void {
  void loadTasks();
}

const updatedText = computed(() => {
  if (loading.value) return '刷新中…';
  if (!updatedAt.value) return '尚未刷新';
  const d = updatedAt.value;
  return `更新于 ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
});
const updatedFull = computed(() => (updatedAt.value ? `最后一次手动刷新：${updatedAt.value.toLocaleString()}` : '尚未成功拉取'));

/* ---------------- 搜索 / 筛选 / 排序 ---------------- */

const keyword = ref('');
const searchFocus = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);
const stateFilter = ref<'all' | 'on' | 'off'>('all');
const sortKey = ref<ColKey | ''>('');
const sortDir = ref<'asc' | 'desc'>('asc');
const railVisible = ref(true);
const rootEl = ref<HTMLElement | null>(null);
const narrow = ref(false);
let resizeObserver: ResizeObserver | null = null;

const kwParts = computed(() => keyword.value.trim().toLowerCase().split(/\s*\|\s*/).filter(Boolean));
const filterActive = computed(() => kwParts.value.length > 0 || stateFilter.value !== 'all');

const viewFiltered = computed<TaskRow[]>(() => view.value.filter(r => {
  if (stateFilter.value === 'on' && r.stateKind !== 'on' && r.stateKind !== 'running') return false;
  if (stateFilter.value === 'off' && r.stateKind !== 'off') return false;
  const parts = kwParts.value;
  if (!parts.length) return true;
  return parts.some(p => r.searchText.includes(p));
}));

const stateOptions = computed(() => {
  const list = view.value;
  const on = list.filter(r => r.stateKind === 'on' || r.stateKind === 'running').length;
  const off = list.filter(r => r.stateKind === 'off').length;
  return [
    { value: 'all' as const, label: '全部', n: list.length },
    { value: 'on' as const, label: '启用', n: on },
    { value: 'off' as const, label: '停用', n: off },
  ];
});

function sortVal(r: TaskRow, key: ColKey): string {
  if (key === 'name') return r.name.toLowerCase();
  if (key === 'source') return r.source.toLowerCase();
  if (key === 'schedule') return r.schedule.toLowerCase();
  if (key === 'action') return r.action.toLowerCase();
  if (key === 'state') return r.stateText.toLowerCase();
  return r.user.toLowerCase();
}
const tableRows = computed<TaskRow[]>(() => {
  const list = viewFiltered.value.slice();
  const k = sortKey.value;
  if (!k) return list.sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return list.sort((a, b) => sortVal(a, k).localeCompare(sortVal(b, k), 'zh-CN', { numeric: true }) * dir);
});
function toggleSort(key: ColKey): void {
  if (sortKey.value !== key) { sortKey.value = key; sortDir.value = 'asc'; return; }
  if (sortDir.value === 'asc') { sortDir.value = 'desc'; return; }
  sortKey.value = '';
  sortDir.value = 'asc';
}

/* ---------------- 统计带 ---------------- */

const stats = computed(() => {
  const list = view.value;
  const total = list.length;
  const on = list.filter(r => r.stateKind === 'on' || r.stateKind === 'running').length;
  const off = list.filter(r => r.stateKind === 'off').length;
  const unknown = total - on - off;
  const sources = new Set(list.map(r => r.source).filter(s => s !== DASH));
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return { total, on, off, unknown, sources: sources.size, onPct: pct(on), offPct: pct(off), unknownPct: pct(unknown) };
});

const sourceSummary = computed(() => {
  const map = new Map<string, number>();
  for (const r of view.value) map.set(r.source, (map.get(r.source) ?? 0) + 1);
  return [...map.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
});

/* ---------------- 选中 / 详情栏 ---------------- */

const selectedId = ref<string | null>(null);
const rowById = computed(() => new Map(view.value.map(r => [r.id, r] as const)));
const selectedRow = computed<TaskRow | null>(() => (selectedId.value ? rowById.value.get(selectedId.value) ?? null : null));

function selectRow(row: TaskRow): void {
  selectedId.value = selectedId.value === row.id ? null : row.id;
  if (selectedId.value) {
    if (!railVisible.value) railVisible.value = true;
  } else if (narrow.value) {
    railVisible.value = false;
  }
}
function clearSelection(): void {
  selectedId.value = null;
  if (narrow.value) railVisible.value = false;
}

const emptyText = computed(() => {
  if (!rows.value.length) return platformKind.value === 'windows' ? '当前主机没有返回计划任务' : '当前主机没有返回计划任务（systemd 定时器 / cron / launchd 均为空或通道不可用）';
  return '没有匹配的任务，可调整关键字或状态筛选条件';
});

/* ---------------- 表格点击 ---------------- */

function onTableClick(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  hideHoverPop();
  const th = t.closest('.tsk-th') as HTMLElement | null;
  if (th) {
    const col = th.getAttribute('data-col') as ColKey | null;
    if (col && cols.includes(col)) toggleSort(col);
    return;
  }
  const tr = t.closest('.tsk-tr') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(tr.getAttribute('data-id') || '');
  if (row) selectRow(row);
}

/* ---------------- 行悬停详情浮层 ---------------- */

const hoverPop = ref<{ row: TaskRow; x: number; y: number } | null>(null);
let hoverTimer: number | null = null;
function hideHoverPop(): void {
  if (hoverTimer != null) {
    window.clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverPop.value = null;
}
function onRowHoverEnter(ev: MouseEvent, row: TaskRow): void {
  if (hoverPop.value && hoverPop.value.row.id === row.id) return;
  if (hoverTimer != null) window.clearTimeout(hoverTimer);
  const x = ev.clientX;
  const y = ev.clientY;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = null;
    hoverPop.value = { row, x, y };
  }, 280);
}
const hoverTitle = computed(() => hoverPop.value?.row.name ?? '');
const hoverFields = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return [];
  return [
    { label: '状态', value: r.stateText },
    { label: '来源', value: r.source, muted: r.source === DASH },
    { label: '触发规则', value: r.schedule, mono: true, muted: r.schedule === DASH },
    { label: '执行动作', value: r.action, mono: true, muted: r.action === DASH },
    { label: '运行身份', value: r.user, muted: r.user === DASH },
    { label: '位置', value: r.path, mono: true, muted: r.path === DASH },
    { label: '下次运行', value: r.nextRun || DASH, mono: true, muted: !r.nextRun },
    { label: '上次运行', value: r.lastRun || DASH, mono: true, muted: !r.lastRun },
  ];
});
const hoverMessage = computed(() => {
  const d = hoverPop.value?.row.description ?? '';
  return d && d !== DASH ? d : '';
});

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ visible: boolean; x: number; y: number; row: TaskRow | null }>({ visible: false, x: 0, y: 0, row: null });

function onTableCtx(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  const tr = t.closest('.tsk-tr') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(tr.getAttribute('data-id') || '');
  if (!row) return;
  ev.preventDefault();
  hideHoverPop();
  selectedId.value = row.id;
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, row };
}

const menuItems = computed<ReContextMenuItem[]>(() => {
  const r = menu.value.row;
  const has = !!r;
  return [
    { label: '复制任务名', icon: 'CopyDocument', command: 'copy-name', disabled: !has || r?.name === DASH },
    { label: '复制触发规则', icon: 'Timer', command: 'copy-schedule', disabled: !has || r?.schedule === DASH },
    { label: '复制执行动作', icon: 'VideoPlay', command: 'copy-action', disabled: !has || r?.action === DASH },
    { label: '复制位置', icon: 'FolderOpened', command: 'copy-path', disabled: !has || r?.path === DASH },
    { separator: true },
    { label: '复制整行', icon: 'Tickets', command: 'copy-row', disabled: !has },
    { separator: true },
    { label: '刷新任务计划', icon: 'Refresh', command: 'refresh' },
  ];
});

function copyRowText(r: TaskRow): string {
  return [r.name, r.source, r.schedule, r.action, r.stateText, r.user].map(v => (v === DASH ? '' : v)).join('\t');
}

function onMenuSelect(command: string): void {
  const r = menu.value.row;
  if (command === 'refresh') { reload(); return; }
  if (!r) return;
  const map: Record<string, string> = {
    'copy-name': r.name === DASH ? '' : r.name,
    'copy-schedule': r.schedule === DASH ? '' : r.schedule,
    'copy-action': r.action === DASH ? '' : r.action,
    'copy-path': r.path === DASH ? '' : r.path,
    'copy-row': copyRowText(r),
  };
  const value = map[command] ?? '';
  if (!value) return;
  void copyText(value).then(ok => {
    if (ok) message.success('已复制');
    else message.warning('复制失败');
  });
}

/* ---------------- 快捷键 ---------------- */

function onKeydown(ev: KeyboardEvent): void {
  const t = ev.target as HTMLElement | null;
  const editing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'f') {
    ev.preventDefault();
    searchEl.value?.focus();
    searchEl.value?.select();
    return;
  }
  if (editing) return;
  if (ev.key === 'Escape' && selectedId.value) clearSelection();
}

function applyWidth(width: number): void {
  const next = width > 0 && width < 1000;
  if (next === narrow.value) return;
  narrow.value = next;
  if (next) railVisible.value = false;
}

watch(() => props.hostId, (id, prev) => {
  if (id === prev) return;
  reqSeq += 1;
  rows.value = [];
  booted.value = false;
  error.value = '';
  updatedAt.value = null;
  selectedId.value = null;
  menu.value.visible = false;
  keyword.value = '';
  stateFilter.value = 'all';
  sortKey.value = '';
  sortDir.value = 'asc';
  railVisible.value = !narrow.value;
  void loadTasks();
});

onMounted(() => {
  // 只拉一次：不订阅 SSE / socket，也没有定时器；之后只有顶栏 / 详情 / 右键的刷新才会重新取数
  void loadTasks();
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

defineExpose({ reload });
</script>

<template>
  <div ref="rootEl" class="tsk">
    <!-- 顶栏 -->
    <header class="tsk-head">
      <div class="tsk-head__id">
        <h1 class="tsk-head__title" :title="hostName || `主机 #${hostId}`">{{ hostName || `主机 #${hostId}` }}</h1>
        <span class="tsk-head__meta">任务计划</span>
        <span class="tsk-chip" :class="`is-${platformKind}`" :title="`目标机平台：${platformInfo.label}`">
          <i aria-hidden="true"></i>{{ platformInfo.label }}
        </span>
      </div>
      <div class="tsk-head__acts">
        <span class="tsk-updated" :title="updatedFull">{{ updatedText }}</span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新读取任务计划"
          aria-label="刷新任务计划"
          :loading="loading"
          @click="reload"
        />
      </div>
    </header>

    <!-- 工具条 -->
    <div class="tsk-toolbar">
      <label class="tsk-search" :class="{ 'is-focus': searchFocus }">
        <ReIcon name="Search" :size="15" class="tsk-search__ico" />
        <input
          ref="searchEl"
          v-model="keyword"
          class="tsk-search__input"
          type="text"
          placeholder="任务名、来源、触发规则、执行动作或运行身份，多个用 | 分隔"
          aria-label="搜索任务计划"
          @focus="searchFocus = true"
          @blur="searchFocus = false"
          @keydown.esc="keyword = ''"
        />
        <kbd v-if="!keyword" class="tsk-search__kbd">Ctrl+F</kbd>
        <button v-else type="button" class="tsk-search__clear" aria-label="清空搜索" @click="keyword = ''">
          <ReIcon name="Close" :size="13" />
        </button>
      </label>

      <div class="tsk-filters">
        <div class="tsk-fgrp">
          <span class="tsk-fgrp__label">状态</span>
          <div class="tsk-seg" role="group" aria-label="按状态筛选">
            <button
              v-for="o in stateOptions"
              :key="`st-${o.value}`"
              type="button"
              class="tsk-seg__btn"
              :class="{ 'is-on': stateFilter === o.value }"
              :aria-pressed="stateFilter === o.value"
              @click="stateFilter = o.value"
            >{{ o.label }}<span class="tsk-seg__n">{{ o.n }}</span></button>
          </div>
        </div>
        <button
          type="button"
          class="tsk-square"
          :class="{ 'is-on': railVisible }"
          aria-label="详情面板"
          :aria-pressed="railVisible"
          title="显示 / 隐藏右侧详情栏"
          @click="railVisible = !railVisible"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
            <path d="M11.4 4.6v11" :fill="railVisible ? 'currentColor' : 'none'" class="tsk-square__fill" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 统计带 -->
    <div class="tsk-stats" aria-label="任务统计">
      <div class="tsk-stat is-accent">
        <i class="tsk-stat__ico"><ReIcon name="Timer" :size="17" /></i>
        <div class="tsk-stat__body">
          <span class="tsk-stat__label">任务总数</span>
          <b class="tsk-stat__value">{{ stats.total }}</b>
          <span class="tsk-stat__sub">{{ filterActive ? `筛选命中 ${viewFiltered.length} 条` : `共 ${stats.sources} 类来源` }}</span>
        </div>
      </div>
      <div class="tsk-stat is-net">
        <i class="tsk-stat__ico"><ReIcon name="CircleCheck" :size="17" /></i>
        <div class="tsk-stat__body">
          <span class="tsk-stat__label">启用</span>
          <b class="tsk-stat__value">{{ stats.on }}</b>
          <span class="tsk-stat__sub">占全部任务的 {{ stats.onPct }}%</span>
          <div class="tsk-bar" aria-hidden="true"><i class="is-net" :style="{ width: `${stats.onPct}%` }"></i></div>
        </div>
      </div>
      <div class="tsk-stat is-danger">
        <i class="tsk-stat__ico"><ReIcon name="CircleClose" :size="17" /></i>
        <div class="tsk-stat__body">
          <span class="tsk-stat__label">停用</span>
          <b class="tsk-stat__value">{{ stats.off }}</b>
          <span class="tsk-stat__sub">{{ stats.off ? `已停用 / 未加载的任务 ${stats.off} 个` : '没有停用的任务' }}</span>
        </div>
      </div>
      <div class="tsk-stat is-io">
        <i class="tsk-stat__ico"><ReIcon name="InfoFilled" :size="17" /></i>
        <div class="tsk-stat__body">
          <span class="tsk-stat__label">状态未知</span>
          <b class="tsk-stat__value">{{ stats.unknown }}</b>
          <span class="tsk-stat__sub">无启用概念或通道未上报（如 cron）</span>
        </div>
      </div>
    </div>

    <!-- 主体：表格 + 右栏 -->
    <div class="tsk-body" :class="{ 'is-rail-hidden': !railVisible }">
      <div class="tsk-tblarea">
        <div v-if="error && rows.length" class="tsk-banner" role="alert">
          <ReIcon name="Warning" :size="14" />
          <span class="tsk-banner__text" :title="error">刷新失败：{{ error }}</span>
          <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
        </div>
        <div v-if="error && !rows.length" class="tsk-state">
          <ReErrorState
            type="error"
            title="任务计划读取失败"
            :description="error"
            retry-text="重试"
            :loading="loading"
            @retry="reload"
          />
        </div>
        <div v-else-if="!booted" class="tsk-state">
          <ReErrorState type="loading" description="正在读取任务计划…" />
        </div>
        <div
          v-else
          class="tsk-tablewrap"
          role="grid"
          aria-label="任务计划清单"
          @click="onTableClick"
          @contextmenu="onTableCtx"
          @scroll.passive="hideHoverPop"
        >
          <div class="tsk-thead" role="row">
            <div
              v-for="k in cols"
              :key="`h-${k}`"
              class="tsk-th"
              :class="`tsk-col-${k}`"
              role="columnheader"
              :data-col="k"
              :title="`点击按「${COL_LABEL[k]}」排序`"
            >
              <span class="tsk-hd" :class="{ 'is-sort': sortKey === k }">
                {{ COL_LABEL[k] }}<em v-if="sortKey === k" class="tsk-sort">{{ sortDir === 'asc' ? '▲' : '▼' }}</em>
              </span>
            </div>
          </div>
          <div class="tsk-tbody" role="rowgroup">
            <template v-if="tableRows.length">
              <div
                v-for="r in tableRows"
                :key="r.id"
                class="tsk-tr"
                :class="{ 'is-sel': r.id === selectedId }"
                role="row"
                :data-id="r.id"
                :aria-selected="r.id === selectedId"
                @mouseenter="onRowHoverEnter($event, r)"
                @mouseleave="hideHoverPop"
              >
                <div class="tsk-td tsk-col-name" role="gridcell">
                  <i class="tsk-dot" :class="`is-${r.stateKind}`" aria-hidden="true"></i>
                  <b class="tsk-name" :title="r.path !== DASH ? `${r.name}\n${r.path}` : r.name">{{ r.name }}</b>
                </div>
                <div class="tsk-td tsk-col-source" role="gridcell">
                  <span class="tsk-src" :title="r.source">{{ r.source }}</span>
                </div>
                <div class="tsk-td tsk-col-schedule" role="gridcell">
                  <span class="tsk-cell tsk-mono" :class="{ 'is-muted': r.schedule === DASH }" :title="r.schedule">{{ r.schedule }}</span>
                </div>
                <div class="tsk-td tsk-col-action" role="gridcell">
                  <span class="tsk-cell tsk-mono" :class="{ 'is-muted': r.action === DASH }" :title="r.action">{{ r.action }}</span>
                </div>
                <div class="tsk-td tsk-col-state" role="gridcell">
                  <span class="tsk-statepill" :class="`is-${r.stateKind}`" :title="r.stateRaw || r.stateText">{{ r.stateText }}</span>
                </div>
                <div class="tsk-td tsk-col-user" role="gridcell">
                  <span class="tsk-cell" :class="{ 'is-muted': r.user === DASH }" :title="r.user">{{ r.user }}</span>
                </div>
              </div>
            </template>
            <div v-else class="tsk-empty">
              <ReErrorState type="empty" :description="emptyText" />
            </div>
          </div>
        </div>
      </div>

      <aside v-show="railVisible" class="tsk-rail">
        <!-- 详情态 -->
        <template v-if="selectedRow">
          <header class="tsk-detail__head">
            <i class="tsk-detail__ico" :class="`is-${selectedRow.stateKind}`">
              <ReIcon :name="selectedRow.stateKind === 'off' ? 'CircleClose' : 'Timer'" :size="17" />
            </i>
            <div class="tsk-detail__id">
              <b :title="selectedRow.name">{{ selectedRow.name }}</b>
              <span :title="selectedRow.path">{{ selectedRow.source }}<template v-if="selectedRow.path !== DASH"> · {{ selectedRow.path }}</template></span>
            </div>
            <button type="button" class="tsk-iconbtn" aria-label="关闭详情" title="关闭详情" @click="clearSelection">
              <ReIcon name="Close" :size="15" />
            </button>
          </header>
          <div class="tsk-detail__badges">
            <span class="tsk-tag">{{ selectedRow.source }}</span>
            <span class="tsk-statepill" :class="`is-${selectedRow.stateKind}`">{{ selectedRow.stateText }}</span>
            <span v-if="selectedRow.enabled === true" class="tsk-tag">已启用</span>
            <span v-else-if="selectedRow.enabled === false" class="tsk-tag">已停用</span>
          </div>
          <p class="tsk-tip">
            <b>任务说明</b>
            该任务由 {{ platformInfo.source }} 采集；字段缺失时显示「—」，不伪造。
          </p>
          <section class="tsk-sec">
            <h4>任务字段</h4>
            <dl class="tsk-kv">
              <div><dt>任务名</dt><dd :title="selectedRow.name">{{ selectedRow.name }}</dd></div>
              <div><dt>来源</dt><dd>{{ selectedRow.source }}</dd></div>
              <div><dt>状态</dt><dd>{{ selectedRow.stateRaw || selectedRow.stateText }}</dd></div>
              <div><dt>触发规则</dt><dd :title="selectedRow.schedule">{{ selectedRow.schedule }}</dd></div>
              <div><dt>运行身份</dt><dd :title="selectedRow.user">{{ selectedRow.user }}</dd></div>
              <div v-if="selectedRow.nextRun"><dt>下次运行</dt><dd>{{ selectedRow.nextRun }}</dd></div>
              <div v-if="selectedRow.lastRun"><dt>上次运行</dt><dd>{{ selectedRow.lastRun }}</dd></div>
            </dl>
          </section>
          <section class="tsk-sec">
            <h4>执行动作</h4>
            <div class="tsk-pre">{{ selectedRow.action }}</div>
          </section>
          <section v-if="selectedRow.description !== DASH" class="tsk-sec">
            <h4>描述</h4>
            <div class="tsk-pre">{{ selectedRow.description }}</div>
          </section>
          <section class="tsk-sec">
            <h4>位置</h4>
            <div class="tsk-pre">{{ selectedRow.path }}</div>
          </section>
          <div class="tsk-detail__acts">
            <ReButton icon="CopyDocument" :show-text="true" @click="onMenuSelect('copy-row')">复制整行</ReButton>
            <ReButton icon="Refresh" :show-text="true" :loading="loading" @click="reload">刷新</ReButton>
          </div>
        </template>

        <!-- 说明态 -->
        <template v-else>
          <header class="tsk-rail__head">
            <span class="tsk-rail__title">任务计划说明</span>
          </header>
          <p class="tsk-tip">
            <b>操作提示</b>
            单击任务行查看详情，再次单击取消选中；右键打开操作菜单；点表头可按该列排序。Ctrl+F 聚焦搜索，Esc 关闭详情。
          </p>
          <div class="tsk-plat">
            <div class="tsk-plat__row"><span>当前平台</span><b>{{ platformInfo.label }}</b></div>
            <div class="tsk-plat__row"><span>数据来源</span><b>{{ platformInfo.source }}</b></div>
            <div class="tsk-plat__row"><span>通道缺口</span><b>{{ platformInfo.missing }}</b></div>
          </div>
          <section class="tsk-sec">
            <h4>图例</h4>
            <div class="tsk-legend">
              <span><i class="tsk-dot is-on"></i>已启用 / 就绪</span>
              <span><i class="tsk-dot is-running"></i>运行中 / 排队中</span>
              <span><i class="tsk-dot is-off"></i>已停用 / 未加载</span>
              <span><i class="tsk-dot is-unknown"></i>无启用概念或未上报</span>
            </div>
          </section>
          <section class="tsk-sec">
            <h4>来源分布</h4>
            <dl class="tsk-kv">
              <div v-for="g in sourceSummary" :key="g.k"><dt>{{ g.k }}</dt><dd>{{ g.n }}</dd></div>
            </dl>
          </section>
        </template>
      </aside>
    </div>

    <footer class="tsk-foot">
      <span class="tsk-foot__ver">任务 {{ stats.total }}</span>
      <span>启用 {{ stats.on }}</span>
      <span>停用 {{ stats.off }}</span>
      <span>来源 {{ stats.sources }}</span>
      <span>平台 {{ platformInfo.label }}</span>
      <span class="tsk-foot__right">
        <span class="tsk-foot__updated" :title="updatedFull">{{ updatedText }}</span>
        <span class="tsk-foot__live"><i aria-hidden="true"></i>手动刷新</span>
      </span>
    </footer>

    <ArgusHoverPop
      :show="!!hoverPop"
      :x="hoverPop?.x ?? 0"
      :y="hoverPop?.y ?? 0"
      :title="hoverTitle"
      :tag="hoverPop?.row.stateText ?? ''"
      :fields="hoverFields"
      :message="hoverMessage"
    />

    <ReContextMenu
      :items="menuItems"
      :visible="menu.visible"
      :x="menu.x"
      :y="menu.y"
      :min-width="220"
      @select="onMenuSelect"
      @close="menu.visible = false"
    />
  </div>
</template>

<script lang="ts">
export default { name: 'ArgusSchedule' };
</script>

<style scoped lang="scss">
.tsk {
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
.tsk-head { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; min-height: 46px; padding: 6px 12px 0; background: var(--bg-container); }
.tsk-head__id { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1 1 auto; }
.tsk-head__title { margin: 0; max-width: 46%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); }
.tsk-head__meta { flex: 0 0 auto; font-size: 13px; color: var(--text-tertiary); }
.tsk-chip { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 5px; align-self: center; height: 22px; padding: 0 9px; border: 1px solid var(--border-subtle); border-radius: 999px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; }
.tsk-chip i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-accent); }
.tsk-chip.is-linux i { background: var(--argus-io); }
.tsk-chip.is-macos i { background: var(--argus-mem); }
.tsk-chip.is-other i { background: var(--text-tertiary); }
.tsk-head__acts { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.tsk-updated { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }

/* ---------------- 工具条 ---------------- */
.tsk-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 4px 12px 6px; background: var(--bg-container); }
.tsk-search { position: relative; flex: 0 1 460px; min-width: 220px; display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; border: 1px solid var(--border-default); border-radius: 6px; background: var(--bg-container); color: var(--text-tertiary); }
.tsk-search.is-focus { border-color: var(--brand-500); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-500) 24%, transparent); }
.tsk-search__ico { flex: 0 0 auto; }
.tsk-search__input { flex: 1 1 auto; min-width: 0; height: 100%; border: 0; outline: none; background: transparent; color: var(--text-primary); font: inherit; font-size: 12.5px; }
.tsk-search__input::placeholder { color: var(--text-tertiary); }
.tsk-search__kbd { flex: 0 0 auto; padding: 1px 6px; border: 1px solid var(--border-default); border-radius: 4px; background: var(--bg-fill); color: var(--text-tertiary); font: 11px/1.4 inherit; }
.tsk-search__clear { flex: 0 0 auto; display: grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 4px; background: transparent; color: var(--text-tertiary); cursor: pointer; }
.tsk-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }
.tsk-filters { margin-left: auto; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
.tsk-fgrp { display: inline-flex; align-items: center; gap: 6px; }
.tsk-fgrp__label { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.tsk-seg { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill); }
.tsk-seg__btn { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--text-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; }
.tsk-seg__btn:hover { color: var(--text-primary); }
.tsk-seg__btn.is-on { background: var(--bg-container); color: var(--text-primary); font-weight: 600; box-shadow: 0 1px 2px color-mix(in srgb, var(--text-primary) 10%, transparent); }
.tsk-seg__n { font-size: 11px; color: var(--text-tertiary); font-weight: 400; font-variant-numeric: tabular-nums; }
.tsk-square { display: grid; place-items: center; width: 34px; height: 30px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); color: var(--text-secondary); cursor: pointer; }
.tsk-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.tsk-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.tsk-square.is-on .tsk-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }

/* ---------------- 统计带 ---------------- */
.tsk-stats { flex: 0 0 auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 4px 12px 10px; background: var(--bg-container); }
.tsk-stat { display: flex; align-items: flex-start; gap: 10px; min-width: 0; padding: 10px 12px; border: 1px solid var(--border-subtle); border-radius: 10px; background: var(--bg-fill); color: var(--argus-cpu); }
.tsk-stat.is-accent { color: var(--argus-accent); }
.tsk-stat.is-net { color: var(--argus-net); }
.tsk-stat.is-danger { color: var(--argus-danger); }
.tsk-stat.is-io { color: var(--argus-io); }
.tsk-stat__ico { flex: 0 0 auto; display: grid; place-items: center; width: 32px; height: 32px; margin-top: 2px; border-radius: 9px; background: color-mix(in srgb, currentColor 13%, transparent); font-style: normal; }
.tsk-stat__body { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.tsk-stat__label { font-size: 11px; color: var(--text-secondary); }
.tsk-stat__value { margin-top: 1px; font-size: 22px; font-weight: 600; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.tsk-stat__sub { margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--text-tertiary); }
.tsk-bar { display: flex; height: 5px; margin-top: 6px; border-radius: 999px; background: var(--border-subtle); overflow: hidden; }
.tsk-bar i { display: block; height: 100%; }
.tsk-bar .is-net { background: var(--argus-net); }

/* ---------------- 主体 ---------------- */
.tsk-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 336px; }
.tsk-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.tsk-body.is-rail-hidden > .tsk-rail { display: none; }
.tsk-tblarea { min-height: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--bg-container); }
.tsk-banner { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; margin: 6px 10px 0; padding: 5px 10px; border: 1px solid color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle)); border-radius: 8px; background: color-mix(in srgb, var(--argus-danger) 8%, var(--bg-container)); color: var(--argus-danger); font-size: 12px; }
.tsk-banner__text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tsk-state { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 24px; overflow: auto; }
.tsk-state > * { width: 100%; max-width: 560px; }

.tsk-tablewrap { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 10px; background: var(--bg-container); font-size: 12px; color: var(--text-primary); --tsk-cols: minmax(150px, 1.15fr) 104px minmax(112px, 0.95fr) minmax(150px, 1.25fr) 82px 92px; }
.tsk-thead { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: var(--tsk-cols); min-width: 700px; background: var(--bg-container); border-bottom: 1px solid var(--border-subtle); }
.tsk-th { height: 36px; padding: 0 8px; display: flex; align-items: center; min-width: 0; cursor: pointer; user-select: none; }
.tsk-tbody { min-width: 700px; }
.tsk-tr { display: grid; grid-template-columns: var(--tsk-cols); height: 28px; align-items: stretch; background-color: var(--bg-container); border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 55%, transparent); cursor: default; }
.tsk-tr:hover { background-color: var(--bg-hover); }
.tsk-tr.is-sel { background-color: var(--brand-50); }
.tsk-td { height: 28px; padding: 0 8px; display: flex; align-items: center; min-width: 0; overflow: hidden; }
.tsk-col-name { gap: 6px; }
.tsk-empty { min-height: 200px; display: flex; align-items: center; justify-content: center; padding: 16px; }
.tsk-empty > * { width: 100%; max-width: 460px; }
.tsk-hd { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.tsk-hd.is-sort { color: var(--text-primary); }
.tsk-sort { font-style: normal; font-size: 9px; color: var(--brand-500); }
.tsk-cell { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tsk-cell.is-muted { color: var(--text-tertiary); }
.tsk-mono { font-family: var(--font-family-mono, monospace); font-size: 11.5px; }
.tsk-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.tsk-src { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 4px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.tsk-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary); }
.tsk-dot.is-on { background: var(--argus-net); }
.tsk-dot.is-running { background: var(--argus-accent); }
.tsk-dot.is-off { background: var(--argus-danger); opacity: 0.75; }
.tsk-dot.is-unknown { background: var(--text-tertiary); }
.tsk-statepill { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.tsk-statepill.is-on { color: var(--argus-net); border-color: color-mix(in srgb, var(--argus-net) 35%, var(--border-subtle)); }
.tsk-statepill.is-running { color: var(--argus-accent); border-color: color-mix(in srgb, var(--argus-accent) 35%, var(--border-subtle)); }
.tsk-statepill.is-off { color: var(--argus-danger); border-color: color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle)); }

/* ---------------- 右栏 ---------------- */
.tsk-rail { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 12px; border-left: 1px solid var(--border-subtle); background: var(--bg-container); }
.tsk-rail__head { display: flex; align-items: center; justify-content: space-between; }
.tsk-rail__title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.tsk-tip { margin: 0; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; line-height: 1.55; }
.tsk-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }
.tsk-plat { display: flex; flex-direction: column; gap: 6px; }
.tsk-plat__row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.tsk-plat__row span { color: var(--text-tertiary); flex: 0 0 auto; }
.tsk-plat__row b { font-weight: 500; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.tsk-sec h4 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--text-primary); }
.tsk-kv { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.tsk-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.tsk-kv dt { color: var(--text-tertiary); flex: 0 0 auto; }
.tsk-kv dd { margin: 0; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.tsk-pre { padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill); color: var(--text-primary); font-family: var(--font-family-mono, monospace); font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; }
.tsk-legend { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--text-secondary); }
.tsk-legend span { display: inline-flex; align-items: center; gap: 6px; }
.tsk-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; font-style: normal; }
.tsk-detail__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tsk-detail__ico { flex: 0 0 auto; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: color-mix(in srgb, currentColor 13%, transparent); color: var(--argus-net); font-style: normal; }
.tsk-detail__ico.is-off { color: var(--argus-danger); }
.tsk-detail__ico.is-running { color: var(--argus-accent); }
.tsk-detail__ico.is-unknown { color: var(--text-tertiary); }
.tsk-detail__id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.tsk-detail__id b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tsk-detail__id span { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tsk-iconbtn { flex: 0 0 auto; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--text-tertiary); cursor: pointer; }
.tsk-iconbtn:hover { background: var(--bg-hover); color: var(--text-primary); }
.tsk-detail__badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tsk-detail__acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: auto; }

/* ---------------- 底栏 ---------------- */
.tsk-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 18px; height: 30px; padding: 0 12px; border-top: 1px solid var(--border-subtle); background: var(--bg-container); color: var(--text-secondary); font-size: 11px; white-space: nowrap; overflow: hidden; }
.tsk-foot__ver { color: var(--text-tertiary); }
.tsk-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.tsk-foot__updated { font-variant-numeric: tabular-nums; color: var(--text-tertiary); }
.tsk-foot__live { display: inline-flex; align-items: center; gap: 5px; }
.tsk-foot__live i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-io); }

/* ---------------- 响应式（按组件自身宽度） ---------------- */
@container (max-width: 1020px) {
  .tsk-toolbar { flex-wrap: wrap; row-gap: 6px; padding-bottom: 8px; }
  .tsk-search { flex: 1 1 100%; }
  .tsk-filters { margin-left: 0; flex: 1 1 100%; justify-content: flex-start; }
}
@container (max-width: 840px) {
  .tsk-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tsk-head { flex-wrap: wrap; }
  .tsk-head__title { max-width: 60%; }
  .tsk-foot { gap: 12px; }
}
@container (max-width: 620px) {
  .tsk-stats { grid-template-columns: minmax(0, 1fr); }
  .tsk-foot { gap: 10px; }
}
@media (max-width: 900px) {
  .tsk-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .tsk-body.is-rail-hidden { grid-template-rows: minmax(0, 1fr); }
  .tsk-rail { max-height: 46%; border-left: 0; border-top: 1px solid var(--border-subtle); }
}
</style>
