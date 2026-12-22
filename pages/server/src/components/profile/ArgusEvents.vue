<script setup lang="ts">
/**
 * 主机系统事件页 —— 主机资产右侧工作区页签（Argus 风格，与 ArgusDevices / ArgusSchedule / ArgusFirewall 同一套版式）：
 * 顶栏（主机名 + 元信息 + 平台徽标 + 刷新） / 工具条（搜索 + 通道选择 + 级别选择 + 右栏开关） / 静态统计带 /
 * 事件表（时间 / 级别 / 通道 / 来源 / 事件 ID / 消息）+ 右侧详情栏 / 底栏 / ReContextMenu 右键。
 *
 * <p>数据来自跨平台只读 SPI `SystemInfoProvider.systemEvents(host)`（`GET /ms/system/system-events?hostId=`）：</p>
 * <ul>
 *   <li>Windows：事件查看器通道 System / Application / Security（Get-WinEvent，各最近 80 条）；</li>
 *   <li>Linux：journalctl -n 300 -o json（拿不到时回退 /var/log/syslog、/var/log/messages、dmesg）；</li>
 *   <li>macOS：log show --last 1h --style compact --info（最近 300 行）。</li>
 * </ul>
 * <p>只读、只手动刷新（顶栏 / 详情 / 右键），不订阅 SSE / socket，无定时器；拿不到的字段显示「—」，不编造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReIcon from '@repo/ui/re-icon';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReErrorState from '@repo/ui/re-error-state';
import { fetchSystemEvents, type SystemEventRow } from '../../api/hostRuntime';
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

type ColKey = 'time' | 'level' | 'channel' | 'source' | 'eventId' | 'message';
const COL_LABEL: Record<ColKey, string> = {
  time: '时间',
  level: '级别',
  channel: '通道',
  source: '来源',
  eventId: '事件 ID',
  message: '消息',
};
const cols: ColKey[] = ['time', 'level', 'channel', 'source', 'eventId', 'message'];

type LevelKey = 'critical' | 'error' | 'warning' | 'info' | 'verbose';
const LEVEL_LABEL: Record<LevelKey, string> = {
  critical: '严重',
  error: '错误',
  warning: '警告',
  info: '信息',
  verbose: '详细',
};
const LEVEL_OPTIONS: Array<{ value: 'all' | LevelKey; label: string }> = [
  { value: 'all', label: '全部级别' },
  { value: 'critical', label: '严重' },
  { value: 'error', label: '错误' },
  { value: 'warning', label: '警告' },
  { value: 'info', label: '信息' },
  { value: 'verbose', label: '详细' },
];

interface EventView {
  id: string;
  time: string;
  level: LevelKey;
  levelLabel: string;
  rawLevel: string;
  source: string;
  channel: string;
  eventId: string;
  message: string;
  searchText: string;
}

const rows = ref<SystemEventRow[]>([]);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const updatedAt = ref<Date | null>(null);
let reqSeq = 0;

/** 后端归一化级别兜底：认不出的按 info 处理，同时保留原始词（详情里展示） */
function levelOf(v: unknown): LevelKey {
  const s = text(v).toLowerCase();
  if (s === 'critical' || s === 'fatal' || s === 'alert' || s === 'emerg' || s === 'emergency') return 'critical';
  if (s === 'error' || s === 'err' || s === 'severe') return 'error';
  if (s === 'warning' || s === 'warn') return 'warning';
  if (s === 'verbose' || s === 'debug' || s === 'trace') return 'verbose';
  return 'info';
}

const view = computed<EventView[]>(() => rows.value.map((d, i) => {
  const lv = levelOf(d.level);
  const time = dash(d.time);
  const source = dash(d.source);
  const channel = dash(d.channel);
  const eventId = dash(d.eventId);
  const messageText = dash(d.message);
  const rawLevel = text(d.level);
  return {
    id: `ev-${i}`,
    time,
    level: lv,
    levelLabel: LEVEL_LABEL[lv],
    rawLevel,
    source,
    channel,
    eventId,
    message: messageText,
    searchText: `${time} ${lv} ${LEVEL_LABEL[lv]} ${rawLevel} ${source} ${channel} ${eventId} ${messageText}`.toLowerCase(),
  };
}));

/* ---------------- 平台 ---------------- */

const platformKind = computed(() => {
  const p = props.platform.toUpperCase();
  if (p.includes('WINDOWS') || p === 'WIN') return 'windows';
  if (p.includes('MAC') || p.includes('DARWIN')) return 'macos';
  if (p.includes('LINUX') || p === 'UNIX') return 'linux';
  if (view.value.some(r => ['System', 'Application', 'Security'].includes(r.channel))) return 'windows';
  if (view.value.some(r => r.channel === 'unified log')) return 'macos';
  if (view.value.some(r => ['journald', 'syslog', 'dmesg'].includes(r.channel))) return 'linux';
  return 'other';
});
const platformInfo = computed(() => {
  switch (platformKind.value) {
    case 'windows':
      return { label: 'Windows', source: '事件查看器通道 System / Application / Security（Get-WinEvent，各取最近 80 条）', missing: 'Security 通道需管理员身份，普通账号下该通道为空；单条消息超过 1000 字符截断；不支持按时间范围 / 事件 ID 检索' };
    case 'linux':
      return { label: 'Linux', source: 'journalctl -n 300 -o json（回退 /var/log/syslog、/var/log/messages、dmesg）', missing: '无 systemd 或无权限时回退纯文本日志：级别按关键字推断、时间保留原始月日；未采集 audit.log 与容器日志' };
    case 'macos':
      return { label: 'macOS', source: 'log show --last 1h --style compact --info（最近 300 行统一日志）', missing: '仅最近 1 小时、最近 300 行；发送方 / 级别按 compact 列解析，解析不出时整行作为消息' };
    default:
      return { label: '未知平台', source: '按返回数据的通道字段推断', missing: '平台未知，字段以返回数据为准' };
  }
});

/* ---------------- 取数 ---------------- */

async function loadEvents(silent = false): Promise<void> {
  const id = props.hostId;
  if (!id) {
    error.value = '缺少主机标识，无法读取系统事件';
    booted.value = true;
    return;
  }
  const mine = ++reqSeq;
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const list = await fetchSystemEvents(id);
    if (mine !== reqSeq) return;
    rows.value = Array.isArray(list) ? list : [];
    updatedAt.value = new Date();
    if (selectedId.value && !view.value.some(r => r.id === selectedId.value)) {
      selectedId.value = null;
      if (narrow.value) railVisible.value = false;
    }
  } catch (e) {
    if (mine !== reqSeq) return;
    error.value = errText(e, '系统事件读取失败，请稍后重试');
  } finally {
    if (mine === reqSeq) {
      loading.value = false;
      booted.value = true;
    }
  }
}
function reload(): void {
  void loadEvents();
}

const updatedText = computed(() => {
  if (loading.value) return '刷新中…';
  if (!updatedAt.value) return '尚未刷新';
  const d = updatedAt.value;
  return `更新于 ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
});
const updatedFull = computed(() => (updatedAt.value ? `最后一次手动刷新：${updatedAt.value.toLocaleString()}` : '尚未成功拉取'));

/* ---------------- 搜索 / 筛选 ---------------- */

const keyword = ref('');
const searchFocus = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);
const channelFilter = ref('all');
const levelFilter = ref<'all' | LevelKey>('all');
const railVisible = ref(true);
const sortKey = ref<ColKey | ''>('');
const sortDir = ref<'asc' | 'desc'>('asc');
const rootEl = ref<HTMLElement | null>(null);
const narrow = ref(false);
let resizeObserver: ResizeObserver | null = null;

const kwParts = computed(() => keyword.value.trim().toLowerCase().split(/\s*\|\s*/).filter(Boolean));
const filterActive = computed(() => kwParts.value.length > 0 || channelFilter.value !== 'all' || levelFilter.value !== 'all');

const channelOptions = computed(() => {
  const map = new Map<string, number>();
  for (const r of view.value) map.set(r.channel, (map.get(r.channel) ?? 0) + 1);
  return [...map.entries()].map(([k, n]) => ({ value: k, label: `${k}（${n}）`, n })).sort((a, b) => b.n - a.n || a.value.localeCompare(b.value));
});

const LEVEL_RANK: Record<LevelKey, number> = { critical: 0, error: 1, warning: 2, info: 3, verbose: 4 };
function sortVal(r: EventView, key: ColKey): string | number {
  if (key === 'time') return r.time === DASH ? '' : r.time;
  if (key === 'level') return LEVEL_RANK[r.level];
  if (key === 'channel') return r.channel.toLowerCase();
  if (key === 'source') return r.source.toLowerCase();
  if (key === 'eventId') return r.eventId === DASH ? '' : r.eventId;
  return r.message.toLowerCase();
}
/** 表头排序：未选排序列时保留接口原始顺序；点一次升序、再点降序、第三次清空回到原始顺序 */
function cmpRows(a: EventView, b: EventView): number {
  const k = sortKey.value;
  if (!k) return 0;
  const dir = sortDir.value === 'asc' ? 1 : -1;
  const av = sortVal(a, k);
  const bv = sortVal(b, k);
  const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'zh-CN', { numeric: true });
  return c * dir;
}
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

const viewFiltered = computed<EventView[]>(() => {
  const list = view.value.filter(r => {
    if (channelFilter.value !== 'all' && r.channel !== channelFilter.value) return false;
    if (levelFilter.value !== 'all' && r.level !== levelFilter.value) return false;
    const parts = kwParts.value;
    if (!parts.length) return true;
    return parts.some(p => r.searchText.includes(p));
  });
  return sortKey.value ? [...list].sort(cmpRows) : list;
});

/* ---------------- 统计带 ---------------- */

const stats = computed(() => {
  const list = view.value;
  const total = list.length;
  const bad = list.filter(r => r.level === 'critical' || r.level === 'error').length;
  const warn = list.filter(r => r.level === 'warning').length;
  const quiet = total - bad - warn;
  const channels = new Set(list.map(r => r.channel).filter(c => c !== DASH));
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return { total, bad, warn, quiet, channels: channels.size, badPct: pct(bad), warnPct: pct(warn), quietPct: pct(quiet) };
});

const channelSummary = computed(() => {
  const map = new Map<string, number>();
  for (const r of view.value) map.set(r.channel, (map.get(r.channel) ?? 0) + 1);
  return [...map.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
});

const levelSummary = computed(() => {
  const order: LevelKey[] = ['critical', 'error', 'warning', 'info', 'verbose'];
  return order.map(lv => ({ lv, label: LEVEL_LABEL[lv], n: view.value.filter(r => r.level === lv).length })).filter(x => x.n > 0);
});

/* ---------------- 选中 / 详情栏 ---------------- */

const selectedId = ref<string | null>(null);
const rowById = computed(() => new Map(view.value.map(r => [r.id, r] as const)));
const selectedRow = computed<EventView | null>(() => (selectedId.value ? rowById.value.get(selectedId.value) ?? null : null));

function selectRow(row: EventView): void {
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
  if (!rows.value.length) return '当前主机没有返回系统事件（通道为空或当前身份无权限）';
  return '没有匹配的事件，可调整关键字、通道或级别筛选';
});

/* ---------------- 表格交互 ---------------- */

/* ---------------- 行悬停详情浮层 ---------------- */

const hoverPop = ref<{ row: EventView; x: number; y: number } | null>(null);
let hoverTimer: number | null = null;
function hideHoverPop(): void {
  if (hoverTimer != null) {
    window.clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  hoverPop.value = null;
}
function onRowHoverEnter(ev: MouseEvent, row: EventView): void {
  if (hoverPop.value && hoverPop.value.row.id === row.id) return;
  if (hoverTimer != null) window.clearTimeout(hoverTimer);
  const x = ev.clientX;
  const y = ev.clientY;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = null;
    hoverPop.value = { row, x, y };
  }, 280);
}
const hoverTitle = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return '';
  return r.source !== DASH ? r.source : r.channel !== DASH ? r.channel : r.levelLabel;
});
const hoverFields = computed(() => {
  const r = hoverPop.value?.row;
  if (!r) return [];
  const lv = r.rawLevel && r.rawLevel !== r.levelLabel ? `${r.levelLabel}（${r.rawLevel}）` : r.levelLabel;
  return [
    { label: '时间', value: r.time, mono: true },
    { label: '级别', value: lv },
    { label: '通道', value: r.channel },
    { label: '来源', value: r.source },
    { label: '事件 ID', value: r.eventId, mono: true },
  ];
});
const hoverMessage = computed(() => {
  const m = hoverPop.value?.row.message ?? '';
  return m && m !== DASH ? m : '';
});

function onTableClick(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  hideHoverPop();
  const th = t.closest('.ev-th') as HTMLElement | null;
  if (th) {
    const col = th.getAttribute('data-col') as ColKey | null;
    if (col && cols.includes(col)) toggleSort(col);
    return;
  }
  const tr = t.closest('.ev-tr') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(tr.getAttribute('data-id') || '');
  if (row) selectRow(row);
}

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ visible: boolean; x: number; y: number; row: EventView | null }>({ visible: false, x: 0, y: 0, row: null });

function onTableCtx(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  const tr = t.closest('.ev-tr') as HTMLElement | null;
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
    { label: '复制消息', icon: 'CopyDocument', command: 'copy-message', disabled: !has || r?.message === DASH },
    { label: '复制来源', icon: 'Connection', command: 'copy-source', disabled: !has || r?.source === DASH },
    { label: '复制事件 ID', icon: 'Key', command: 'copy-id', disabled: !has || r?.eventId === DASH },
    { separator: true },
    { label: '复制整行', icon: 'Tickets', command: 'copy-row', disabled: !has },
    { separator: true },
    { label: '刷新系统事件', icon: 'Refresh', command: 'refresh' },
  ];
});

function copyRowText(r: EventView): string {
  return [r.time, r.levelLabel, r.channel, r.source, r.eventId, r.message].map(v => (v === DASH ? '' : v)).join('\t');
}

function copyToClipboard(value: string, okText = '已复制'): void {
  if (!value) return;
  void copyText(value).then(ok => {
    if (ok) message.success(okText);
    else message.warning('复制失败');
  });
}

function onMenuSelect(command: string): void {
  const r = menu.value.row;
  if (command === 'refresh') { reload(); return; }
  if (!r) return;
  const map: Record<string, string> = {
    'copy-message': r.message === DASH ? '' : r.message,
    'copy-source': r.source === DASH ? '' : r.source,
    'copy-id': r.eventId === DASH ? '' : r.eventId,
    'copy-row': copyRowText(r),
  };
  copyToClipboard(map[command] ?? '');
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
  channelFilter.value = 'all';
  levelFilter.value = 'all';
  railVisible.value = !narrow.value;
  void loadEvents();
});
watch(channelOptions, (opts) => {
  if (channelFilter.value !== 'all' && !opts.some(o => o.value === channelFilter.value)) channelFilter.value = 'all';
});

onMounted(() => {
  // 只拉一次：不订阅 SSE / socket，也没有定时器；之后只有顶栏 / 详情 / 右键的刷新才会重新取数
  void loadEvents();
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
  <div ref="rootEl" class="ev">
    <!-- 顶栏 -->
    <header class="ev-head">
      <div class="ev-head__id">
        <h1 class="ev-head__title" :title="hostName || `主机 #${hostId}`">{{ hostName || `主机 #${hostId}` }}</h1>
        <span class="ev-head__meta">系统事件</span>
        <span class="ev-chip" :class="`is-${platformKind}`" :title="`目标机平台：${platformInfo.label}`">
          <i aria-hidden="true"></i>{{ platformInfo.label }}
        </span>
      </div>
      <div class="ev-head__acts">
        <span class="ev-updated" :title="updatedFull">{{ updatedText }}</span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新读取系统事件"
          aria-label="刷新系统事件"
          :loading="loading"
          @click="reload"
        />
      </div>
    </header>

    <!-- 工具条 -->
    <div class="ev-toolbar">
      <label class="ev-search" :class="{ 'is-focus': searchFocus }">
        <ReIcon name="Search" :size="15" class="ev-search__ico" />
        <input
          ref="searchEl"
          v-model="keyword"
          class="ev-search__input"
          type="text"
          placeholder="消息、来源、通道或事件 ID，多个用 | 分隔"
          aria-label="搜索系统事件"
          @focus="searchFocus = true"
          @blur="searchFocus = false"
          @keydown.esc="keyword = ''"
        />
        <kbd v-if="!keyword" class="ev-search__kbd">Ctrl+F</kbd>
        <button v-else type="button" class="ev-search__clear" aria-label="清空搜索" @click="keyword = ''">
          <ReIcon name="Close" :size="13" />
        </button>
      </label>

      <div class="ev-filters">
        <label class="ev-fgrp">
          <span class="ev-fgrp__label">通道</span>
          <select v-model="channelFilter" class="ev-select" aria-label="按通道筛选">
            <option value="all">全部通道</option>
            <option v-for="o in channelOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </label>
        <label class="ev-fgrp">
          <span class="ev-fgrp__label">级别</span>
          <select v-model="levelFilter" class="ev-select" aria-label="按级别筛选">
            <option v-for="o in LEVEL_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </label>
        <button
          type="button"
          class="ev-square"
          :class="{ 'is-on': railVisible }"
          aria-label="详情面板"
          :aria-pressed="railVisible"
          title="显示 / 隐藏右侧详情栏"
          @click="railVisible = !railVisible"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
            <path d="M11.4 4.6v11" :fill="railVisible ? 'currentColor' : 'none'" class="ev-square__fill" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 统计带 -->
    <div class="ev-stats" aria-label="事件统计">
      <div class="ev-stat is-accent">
        <i class="ev-stat__ico"><ReIcon name="Tickets" :size="17" /></i>
        <div class="ev-stat__body">
          <span class="ev-stat__label">事件总数</span>
          <b class="ev-stat__value">{{ stats.total }}</b>
          <span class="ev-stat__sub">{{ filterActive ? `筛选命中 ${viewFiltered.length} 条` : `共 ${stats.channels} 个通道` }}</span>
        </div>
      </div>
      <div class="ev-stat is-danger">
        <i class="ev-stat__ico"><ReIcon name="CircleClose" :size="17" /></i>
        <div class="ev-stat__body">
          <span class="ev-stat__label">严重 / 错误</span>
          <b class="ev-stat__value">{{ stats.bad }}</b>
          <span class="ev-stat__sub">占全部事件的 {{ stats.badPct }}%</span>
          <div class="ev-bar" aria-hidden="true"><i class="is-danger" :style="{ width: `${stats.badPct}%` }"></i></div>
        </div>
      </div>
      <div class="ev-stat is-warn">
        <i class="ev-stat__ico"><ReIcon name="Warning" :size="17" /></i>
        <div class="ev-stat__body">
          <span class="ev-stat__label">警告</span>
          <b class="ev-stat__value">{{ stats.warn }}</b>
          <span class="ev-stat__sub">占全部事件的 {{ stats.warnPct }}%</span>
          <div class="ev-bar" aria-hidden="true"><i class="is-warn" :style="{ width: `${stats.warnPct}%` }"></i></div>
        </div>
      </div>
      <div class="ev-stat is-io">
        <i class="ev-stat__ico"><ReIcon name="InfoFilled" :size="17" /></i>
        <div class="ev-stat__body">
          <span class="ev-stat__label">信息及其他</span>
          <b class="ev-stat__value">{{ stats.quiet }}</b>
          <span class="ev-stat__sub">信息 / 详细级别，占 {{ stats.quietPct }}%</span>
        </div>
      </div>
    </div>

    <!-- 主体：表格 + 右栏 -->
    <div class="ev-body" :class="{ 'is-rail-hidden': !railVisible }">
      <div class="ev-tblarea">
        <div v-if="error && rows.length" class="ev-banner" role="alert">
          <ReIcon name="Warning" :size="14" />
          <span class="ev-banner__text" :title="error">刷新失败：{{ error }}</span>
          <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
        </div>
        <div v-if="error && !rows.length" class="ev-state">
          <ReErrorState
            type="error"
            title="系统事件读取失败"
            :description="error"
            retry-text="重试"
            :loading="loading"
            @retry="reload"
          />
        </div>
        <div v-else-if="!booted" class="ev-state">
          <ReErrorState type="loading" description="正在读取系统事件…" />
        </div>
        <div
          v-else
          class="ev-tablewrap"
          role="grid"
          aria-label="系统事件清单"
          @click="onTableClick"
          @contextmenu="onTableCtx"
          @scroll.passive="hideHoverPop"
        >
          <div class="ev-thead" role="row">
            <div
              v-for="k in cols"
              :key="`h-${k}`"
              class="ev-th"
              :class="`ev-col-${k}`"
              role="columnheader"
              :data-col="k"
              :title="`点击按「${COL_LABEL[k]}」排序`"
            >
              <span class="ev-hd" :class="{ 'is-sort': sortKey === k }">
                {{ COL_LABEL[k] }}<em v-if="sortKey === k" class="ev-sort">{{ sortDir === 'asc' ? '▲' : '▼' }}</em>
              </span>
            </div>
          </div>
          <div class="ev-tbody" role="rowgroup">
            <template v-if="viewFiltered.length">
              <div
                v-for="r in viewFiltered"
                :key="r.id"
                class="ev-tr"
                :class="{ 'is-sel': r.id === selectedId }"
                role="row"
                :data-id="r.id"
                :aria-selected="r.id === selectedId"
                @mouseenter="onRowHoverEnter($event, r)"
                @mouseleave="hideHoverPop"
              >
                <div class="ev-td ev-col-time" role="gridcell">
                  <span class="ev-cell ev-mono" :class="{ 'is-muted': r.time === DASH }" :title="r.time">{{ r.time }}</span>
                </div>
                <div class="ev-td ev-col-level" role="gridcell">
                  <span class="ev-pill" :class="`is-${r.level}`" :title="r.rawLevel || r.levelLabel">{{ r.levelLabel }}</span>
                </div>
                <div class="ev-td ev-col-channel" role="gridcell">
                  <span class="ev-cell" :class="{ 'is-muted': r.channel === DASH }" :title="r.channel">{{ r.channel }}</span>
                </div>
                <div class="ev-td ev-col-source" role="gridcell">
                  <span class="ev-cell" :class="{ 'is-muted': r.source === DASH }" :title="r.source">{{ r.source }}</span>
                </div>
                <div class="ev-td ev-col-eventId" role="gridcell">
                  <span class="ev-cell ev-mono" :class="{ 'is-muted': r.eventId === DASH }" :title="r.eventId">{{ r.eventId }}</span>
                </div>
                <div class="ev-td ev-col-message" role="gridcell">
                  <span class="ev-cell" :class="{ 'is-muted': r.message === DASH }" :title="r.message">{{ r.message }}</span>
                </div>
              </div>
            </template>
            <div v-else class="ev-empty">
              <ReErrorState type="empty" :description="emptyText" />
            </div>
          </div>
        </div>
      </div>

      <aside v-show="railVisible" class="ev-rail">
        <!-- 详情态 -->
        <template v-if="selectedRow">
          <header class="ev-detail__head">
            <i class="ev-detail__ico" :class="`is-${selectedRow.level}`">
              <ReIcon :name="selectedRow.level === 'critical' || selectedRow.level === 'error' ? 'CircleClose' : 'Tickets'" :size="17" />
            </i>
            <div class="ev-detail__id">
              <b :title="selectedRow.source">{{ selectedRow.source }}</b>
              <span :title="`${selectedRow.time} · ${selectedRow.channel}`">{{ selectedRow.time }} · {{ selectedRow.channel }}</span>
            </div>
            <button type="button" class="ev-iconbtn" aria-label="关闭详情" title="关闭详情" @click="clearSelection">
              <ReIcon name="Close" :size="15" />
            </button>
          </header>
          <div class="ev-detail__badges">
            <span class="ev-pill" :class="`is-${selectedRow.level}`">{{ selectedRow.levelLabel }}</span>
            <span class="ev-tag">{{ selectedRow.channel }}</span>
            <span v-if="selectedRow.eventId !== DASH" class="ev-tag">事件 ID {{ selectedRow.eventId }}</span>
          </div>
          <p class="ev-tip">
            <b>事件说明</b>
            该事件由 {{ platformInfo.source }} 采集；字段缺失时显示「—」，不伪造。
          </p>
          <section class="ev-sec">
            <h4>事件字段</h4>
            <dl class="ev-kv">
              <div><dt>时间</dt><dd>{{ selectedRow.time }}</dd></div>
              <div><dt>级别</dt><dd>{{ selectedRow.levelLabel }}<template v-if="selectedRow.rawLevel && selectedRow.rawLevel !== selectedRow.levelLabel">（{{ selectedRow.rawLevel }}）</template></dd></div>
              <div><dt>通道</dt><dd :title="selectedRow.channel">{{ selectedRow.channel }}</dd></div>
              <div><dt>来源</dt><dd :title="selectedRow.source">{{ selectedRow.source }}</dd></div>
              <div><dt>事件 ID</dt><dd>{{ selectedRow.eventId }}</dd></div>
            </dl>
          </section>
          <section class="ev-sec">
            <h4>消息</h4>
            <div class="ev-pre">{{ selectedRow.message }}</div>
          </section>
          <div class="ev-detail__acts">
            <ReButton icon="CopyDocument" :show-text="true" :disabled="selectedRow.message === DASH" @click="copyToClipboard(selectedRow.message === DASH ? '' : selectedRow.message)">复制消息</ReButton>
            <ReButton icon="Refresh" :show-text="true" :loading="loading" @click="reload">刷新</ReButton>
          </div>
        </template>

        <!-- 说明态 -->
        <template v-else>
          <header class="ev-rail__head">
            <span class="ev-rail__title">系统事件说明</span>
          </header>
          <p class="ev-tip">
            <b>操作提示</b>
            单击事件查看详情，再次单击取消选中；右键打开操作菜单。Ctrl+F 聚焦搜索，Esc 关闭详情。页面只读，不改动主机日志。
          </p>
          <div class="ev-plat">
            <div class="ev-plat__row"><span>当前平台</span><b>{{ platformInfo.label }}</b></div>
            <div class="ev-plat__row"><span>数据来源</span><b>{{ platformInfo.source }}</b></div>
            <div class="ev-plat__row"><span>通道缺口</span><b>{{ platformInfo.missing }}</b></div>
          </div>
          <section class="ev-sec">
            <h4>级别图例</h4>
            <div class="ev-legend">
              <span v-for="l in levelSummary" :key="l.lv"><i class="ev-pill" :class="`is-${l.lv}`">{{ l.label }}</i>{{ l.n }} 条</span>
              <span v-if="!levelSummary.length" class="is-muted">暂无事件</span>
            </div>
          </section>
          <section class="ev-sec">
            <h4>通道分布</h4>
            <dl class="ev-kv">
              <div v-for="g in channelSummary" :key="g.k"><dt>{{ g.k }}</dt><dd>{{ g.n }}</dd></div>
            </dl>
          </section>
        </template>
      </aside>
    </div>

    <footer class="ev-foot">
      <span class="ev-foot__ver">事件 {{ stats.total }}</span>
      <span>错误及以上 {{ stats.bad }}</span>
      <span>警告 {{ stats.warn }}</span>
      <span>通道 {{ stats.channels }}</span>
      <span>平台 {{ platformInfo.label }}</span>
      <span class="ev-foot__right">
        <span class="ev-foot__updated" :title="updatedFull">{{ updatedText }}</span>
        <span class="ev-foot__live"><i aria-hidden="true"></i>手动刷新</span>
      </span>
    </footer>

    <ArgusHoverPop
      :show="!!hoverPop"
      :x="hoverPop?.x ?? 0"
      :y="hoverPop?.y ?? 0"
      :title="hoverTitle"
      :tag="hoverPop?.row.levelLabel ?? ''"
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
export default { name: 'ArgusEvents' };
</script>

<style scoped lang="scss">
.ev {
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
.ev-head { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; min-height: 46px; padding: 6px 12px 0; background: var(--bg-container); }
.ev-head__id { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1 1 auto; }
.ev-head__title { margin: 0; max-width: 46%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); }
.ev-head__meta { flex: 0 0 auto; font-size: 13px; color: var(--text-tertiary); }
.ev-chip { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 5px; align-self: center; height: 22px; padding: 0 9px; border: 1px solid var(--border-subtle); border-radius: 999px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; }
.ev-chip i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-accent); }
.ev-chip.is-linux i { background: var(--argus-io); }
.ev-chip.is-macos i { background: var(--argus-mem); }
.ev-chip.is-other i { background: var(--text-tertiary); }
.ev-head__acts { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.ev-updated { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }

/* ---------------- 工具条 ---------------- */
.ev-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 4px 12px 6px; background: var(--bg-container); }
.ev-search { position: relative; flex: 0 1 440px; min-width: 220px; display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; border: 1px solid var(--border-default); border-radius: 6px; background: var(--bg-container); color: var(--text-tertiary); }
.ev-search.is-focus { border-color: var(--brand-500); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-500) 24%, transparent); }
.ev-search__ico { flex: 0 0 auto; }
.ev-search__input { flex: 1 1 auto; min-width: 0; height: 100%; border: 0; outline: none; background: transparent; color: var(--text-primary); font: inherit; font-size: 12.5px; }
.ev-search__input::placeholder { color: var(--text-tertiary); }
.ev-search__kbd { flex: 0 0 auto; padding: 1px 6px; border: 1px solid var(--border-default); border-radius: 4px; background: var(--bg-fill); color: var(--text-tertiary); font: 11px/1.4 inherit; }
.ev-search__clear { flex: 0 0 auto; display: grid; place-items: center; width: 20px; height: 20px; border: 0; border-radius: 4px; background: transparent; color: var(--text-tertiary); cursor: pointer; }
.ev-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }
.ev-filters { margin-left: auto; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px 10px; min-width: 0; }
.ev-fgrp { display: inline-flex; align-items: center; gap: 6px; }
.ev-fgrp__label { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.ev-select {
  height: 30px; max-width: 190px; padding: 0 22px 0 8px; border: 1px solid var(--border-default); border-radius: 6px;
  background-color: var(--bg-container); color: var(--text-primary); font: inherit; font-size: 12px; cursor: pointer;
  appearance: none; -webkit-appearance: none;
  background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
  background-position: calc(100% - 12px) 13px, calc(100% - 8px) 13px; background-size: 4px 4px, 4px 4px; background-repeat: no-repeat;
}
.ev-select:focus { outline: none; border-color: var(--brand-500); }
.ev-square { display: grid; place-items: center; width: 34px; height: 30px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); color: var(--text-secondary); cursor: pointer; }
.ev-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.ev-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.ev-square.is-on .ev-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }

/* ---------------- 统计带 ---------------- */
.ev-stats { flex: 0 0 auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 4px 12px 10px; background: var(--bg-container); }
.ev-stat { display: flex; align-items: flex-start; gap: 10px; min-width: 0; padding: 10px 12px; border: 1px solid var(--border-subtle); border-radius: 10px; background: var(--bg-fill); color: var(--argus-accent); }
.ev-stat.is-accent { color: var(--argus-accent); }
.ev-stat.is-danger { color: var(--argus-danger); }
.ev-stat.is-warn { color: var(--argus-io); }
.ev-stat.is-io { color: var(--text-secondary); }
.ev-stat__ico { flex: 0 0 auto; display: grid; place-items: center; width: 32px; height: 32px; margin-top: 2px; border-radius: 9px; background: color-mix(in srgb, currentColor 13%, transparent); font-style: normal; }
.ev-stat__body { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.ev-stat__label { font-size: 11px; color: var(--text-secondary); }
.ev-stat__value { margin-top: 1px; font-size: 22px; font-weight: 600; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.ev-stat__sub { margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--text-tertiary); }
.ev-bar { display: flex; height: 5px; margin-top: 6px; border-radius: 999px; background: var(--border-subtle); overflow: hidden; }
.ev-bar i { display: block; height: 100%; }
.ev-bar .is-danger { background: var(--argus-danger); }
.ev-bar .is-warn { background: var(--argus-io); }

/* ---------------- 主体 ---------------- */
.ev-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 336px; }
.ev-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.ev-body.is-rail-hidden > .ev-rail { display: none; }
.ev-tblarea { min-height: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--bg-container); }
.ev-banner { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; margin: 6px 10px 0; padding: 5px 10px; border: 1px solid color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle)); border-radius: 8px; background: color-mix(in srgb, var(--argus-danger) 8%, var(--bg-container)); color: var(--argus-danger); font-size: 12px; }
.ev-banner__text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ev-state { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 24px; overflow: auto; }
.ev-state > * { width: 100%; max-width: 560px; }

/* 时间列 152px：等宽 11.5px 的「2026-12-21 10:15:02」约 131px + 左右 padding 16px，132px 会把秒数截掉 */
.ev-tablewrap { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 10px; background: var(--bg-container); font-size: 12px; color: var(--text-primary); --ev-cols: 152px 68px 88px minmax(100px, 0.85fr) 66px minmax(170px, 2fr); }
.ev-thead { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: var(--ev-cols); min-width: 704px; background: var(--bg-container); border-bottom: 1px solid var(--border-subtle); }
.ev-th { height: 36px; padding: 0 8px; display: flex; align-items: center; min-width: 0; cursor: pointer; user-select: none; }
.ev-tbody { min-width: 704px; }
.ev-tr { display: grid; grid-template-columns: var(--ev-cols); height: 28px; align-items: stretch; background-color: var(--bg-container); border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 55%, transparent); cursor: default; }
.ev-tr:hover { background-color: var(--bg-hover); }
.ev-tr.is-sel { background-color: var(--brand-50); }
.ev-td { height: 28px; padding: 0 8px; display: flex; align-items: center; min-width: 0; overflow: hidden; }
.ev-empty { min-height: 200px; display: flex; align-items: center; justify-content: center; padding: 16px; }
.ev-empty > * { width: 100%; max-width: 460px; }
.ev-hd { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.ev-hd.is-sort { color: var(--text-primary); }
.ev-sort { font-style: normal; font-size: 9px; color: var(--brand-500); }
.ev-cell { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ev-cell.is-muted { color: var(--text-tertiary); }
.ev-mono { font-family: var(--font-family-mono, monospace); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.ev-pill { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; font-style: normal; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.ev-pill.is-critical { color: var(--argus-danger); border-color: color-mix(in srgb, var(--argus-danger) 45%, var(--border-subtle)); background: color-mix(in srgb, var(--argus-danger) 12%, transparent); font-weight: 600; }
.ev-pill.is-error { color: var(--argus-danger); border-color: color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle)); }
.ev-pill.is-warning { color: var(--argus-io); border-color: color-mix(in srgb, var(--argus-io) 36%, var(--border-subtle)); }
.ev-pill.is-info { color: var(--text-secondary); }
.ev-pill.is-verbose { color: var(--text-tertiary); }

/* ---------------- 右栏 ---------------- */
.ev-rail { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px 12px; border-left: 1px solid var(--border-subtle); background: var(--bg-container); }
.ev-rail__head { display: flex; align-items: center; justify-content: space-between; }
.ev-rail__title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.ev-tip { margin: 0; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; line-height: 1.55; }
.ev-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }
.ev-plat { display: flex; flex-direction: column; gap: 6px; }
.ev-plat__row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.ev-plat__row span { color: var(--text-tertiary); flex: 0 0 auto; }
.ev-plat__row b { font-weight: 500; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.ev-sec h4 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--text-primary); }
.ev-kv { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.ev-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.ev-kv dt { color: var(--text-tertiary); flex: 0 0 auto; }
.ev-kv dd { margin: 0; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.ev-pre { padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill); color: var(--text-primary); font-family: var(--font-family-mono, monospace); font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; max-height: 260px; overflow: auto; }
.ev-legend { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--text-secondary); }
.ev-legend span { display: inline-flex; align-items: center; gap: 6px; }
.ev-legend .is-muted { color: var(--text-tertiary); }
.ev-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; white-space: nowrap; font-style: normal; }
.ev-detail__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ev-detail__ico { flex: 0 0 auto; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: color-mix(in srgb, currentColor 13%, transparent); color: var(--text-secondary); font-style: normal; }
.ev-detail__ico.is-critical, .ev-detail__ico.is-error { color: var(--argus-danger); }
.ev-detail__ico.is-warning { color: var(--argus-io); }
.ev-detail__ico.is-verbose { color: var(--text-tertiary); }
.ev-detail__id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ev-detail__id b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ev-detail__id span { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ev-iconbtn { flex: 0 0 auto; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--text-tertiary); cursor: pointer; }
.ev-iconbtn:hover { background: var(--bg-hover); color: var(--text-primary); }
.ev-detail__badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ev-detail__acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: auto; }

/* ---------------- 底栏 ---------------- */
.ev-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 18px; height: 30px; padding: 0 12px; border-top: 1px solid var(--border-subtle); background: var(--bg-container); color: var(--text-secondary); font-size: 11px; white-space: nowrap; overflow: hidden; }
.ev-foot__ver { color: var(--text-tertiary); }
.ev-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.ev-foot__updated { font-variant-numeric: tabular-nums; color: var(--text-tertiary); }
.ev-foot__live { display: inline-flex; align-items: center; gap: 5px; }
.ev-foot__live i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-io); }

/* ---------------- 响应式（按组件自身宽度） ---------------- */
@container (max-width: 1020px) {
  .ev-toolbar { flex-wrap: wrap; row-gap: 6px; padding-bottom: 8px; }
  .ev-search { flex: 1 1 100%; }
  .ev-filters { margin-left: 0; flex: 1 1 100%; justify-content: flex-start; }
}
@container (max-width: 840px) {
  .ev-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ev-head { flex-wrap: wrap; }
  .ev-head__title { max-width: 60%; }
  .ev-foot { gap: 12px; }
}
@container (max-width: 620px) {
  .ev-stats { grid-template-columns: minmax(0, 1fr); }
  .ev-foot { gap: 10px; }
}
@media (max-width: 900px) {
  .ev-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .ev-body.is-rail-hidden { grid-template-rows: minmax(0, 1fr); }
  .ev-rail { max-height: 46%; border-left: 0; border-top: 1px solid var(--border-subtle); }
}
</style>
