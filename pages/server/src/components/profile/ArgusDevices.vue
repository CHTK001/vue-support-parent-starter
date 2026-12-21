<script setup lang="ts">
/**
 * 主机设备管理页 —— 与最新进程页（ArgusProcesses）/ 防火墙页（ArgusFirewall）同一套版式：
 * 顶栏（主机名 + 元信息 + 平台徽标 + 刷新） / 工具条（搜索 + 状态分段 + 右栏开关） /
 * 静态统计带 / 设备表（ReTable）+ 右侧详情栏 / 底栏 / ReContextMenu 右键。
 *
 * <p>数据来自跨平台 SPI `SystemInfoProvider.devices(host)`（`GET /ms/system/devices?hostId=`）：
 * Windows 走 Win32_PnPEntity（名称 / 厂商 / 服务 / 类 / 枚举器 / 安装时间 / 状态 / 实例标识），
 * POSIX 走 lspci -nn。通道拿不到的字段显示「—」，不编造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import ReButton from '@repo/ui/re-button';
import ReIcon from '@repo/ui/re-icon';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReTable, { type ReTableColumn } from '@repo/ui/re-table';
import ReErrorState from '@repo/ui/re-error-state';
import { fetchDevices, type DeviceInfo } from '../../api/hostRuntime';
import { copyText } from './useRowContextMenu';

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

type ColKey = 'name' | 'manufacturer' | 'service' | 'deviceClass' | 'enumerator' | 'installed';
const COL_LABEL: Record<ColKey, string> = {
  name: '名称',
  manufacturer: '厂商',
  service: '服务',
  deviceClass: '类',
  enumerator: '枚举器',
  installed: '安装时间',
};
const COL_W: Record<ColKey, number> = {
  name: 300,
  manufacturer: 170,
  service: 110,
  deviceClass: 130,
  enumerator: 84,
  installed: 132,
};

type StatusKind = 'ok' | 'bad' | 'unknown';

interface DevRow {
  id: string;
  name: string;
  manufacturer: string;
  service: string;
  deviceClass: string;
  enumerator: string;
  installed: string;
  statusRaw: string;
  statusKind: StatusKind;
  instanceId: string;
}

const rows = ref<DeviceInfo[]>([]);
const loading = ref(false);
const booted = ref(false);
const error = ref('');
const updatedAt = ref<Date | null>(null);
let reqSeq = 0;

function statusKindOf(v: string): StatusKind {
  const s = v.trim().toUpperCase();
  // 空 = 通道没上报；字面量 UNKNOWN（WMI 设备状态可能回 Unknown）= 状态未知，都不算「需要关注」
  if (!s || s === 'UNKNOWN' || s === '未知') return 'unknown';
  if (s === 'OK' || s === 'STARTED' || s === 'RUNNING' || s === 'CONNECTED') return 'ok';
  return 'bad';
}

const view = computed<DevRow[]>(() => rows.value.map((d, i) => {
  const s = text(d.status);
  const rawEnum = text(d.enumerator).toUpperCase();
  // PNPDeviceID 以 {GUID} 开头的软件设备（SWD\...）在 Win32_PnPEntity 里前缀就是 GUID，统一归 SWD
  const en = !rawEnum || rawEnum.startsWith('{') ? (rawEnum.startsWith('{') ? 'SWD' : DASH) : rawEnum;
  return {
    // 行标识只用序号：vxe 会把 rowid 属性做 URL 编码，实例标识里的反斜杠（ROOT\DISPLAY\0000 等）会回查不到
    id: `dv-${i}`,
    name: dash(d.name),
    manufacturer: dash(d.manufacturer),
    service: dash(d.service),
    deviceClass: dash(d.deviceClass),
    enumerator: en,
    installed: dash(d.installed),
    statusRaw: s,
    statusKind: statusKindOf(s),
    instanceId: dash(d.instanceId),
  };
}));

/* ---------------- 平台 ---------------- */

const platformKind = computed(() => {
  const p = props.platform.toUpperCase();
  if (p.includes('WINDOWS') || p === 'WIN') return 'windows';
  if (p.includes('MAC') || p.includes('DARWIN')) return 'macos';
  if (p.includes('LINUX') || p === 'UNIX') return 'linux';
  // 平台标识缺失时按枚举器判断：出现 ROOT/SWD/ACPI 即 Windows
  const hasWinEnum = view.value.some(r => ['ROOT', 'SWD', 'ACPI', 'PCI', 'USB', 'HID', 'NET'].includes(r.enumerator));
  return hasWinEnum ? 'windows' : 'other';
});
const platformInfo = computed(() => {
  switch (platformKind.value) {
    case 'windows':
      return { label: 'Windows', source: 'Win32_PnPEntity（CIM/PowerShell）', missing: '安装时间（InstallDate）当前通道多数为空；设备父子树未采集' };
    case 'linux':
      return { label: 'Linux', source: 'lspci -nn', missing: '厂商 / 服务 / 安装时间无对应概念' };
    case 'macos':
      return { label: 'macOS', source: '当前通道未提供设备清单', missing: 'macOS 设备清单通道未提供' };
    default:
      return { label: '未知平台', source: '按枚举器推断', missing: '平台未知，字段以返回数据为准' };
  }
});

/* ---------------- 取数 ---------------- */

async function loadDevices(silent = false): Promise<void> {
  const id = props.hostId;
  if (!id) {
    error.value = '缺少主机标识，无法读取设备清单';
    booted.value = true;
    return;
  }
  const mine = ++reqSeq;
  if (!silent) loading.value = true;
  error.value = '';
  try {
    const list = await fetchDevices(id);
    if (mine !== reqSeq) return;
    rows.value = Array.isArray(list) ? list : [];
    updatedAt.value = new Date();
  } catch (e) {
    if (mine !== reqSeq) return;
    error.value = errText(e, '设备清单读取失败，请稍后重试');
  } finally {
    if (mine === reqSeq) {
      loading.value = false;
      booted.value = true;
    }
  }
}
function reload(): void {
  void loadDevices();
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
const statusFilter = ref<'all' | 'ok' | 'bad'>('all');
const sortKey = ref<ColKey | ''>('');
const sortDir = ref<'asc' | 'desc'>('asc');
const railVisible = ref(true);
/** 组件根节点（量容器宽度用：主机资产工作区页签宽度有限，窄容器下默认收起右侧详情栏给设备表让位） */
const rootEl = ref<HTMLElement | null>(null);
/** 容器宽度 < 1000px 视为窄容器：默认不展开右栏；点选设备自动展开、关闭详情自动收起 */
const narrow = ref(false);
let resizeObserver: ResizeObserver | null = null;

const kwParts = computed(() => keyword.value.trim().toLowerCase().split(/\s*\|\s*/).filter(Boolean));
function matchKw(r: DevRow): boolean {
  const parts = kwParts.value;
  if (!parts.length) return true;
  const hay = `${r.name} ${r.manufacturer} ${r.service} ${r.deviceClass} ${r.enumerator} ${r.instanceId} ${r.installed}`.toLowerCase();
  return parts.some(p => hay.includes(p));
}
const viewFiltered = computed<DevRow[]>(() => view.value.filter(r => {
  if (statusFilter.value === 'ok' && r.statusKind !== 'ok') return false;
  if (statusFilter.value === 'bad' && r.statusKind !== 'bad') return false;
  return matchKw(r);
}));

const statusOptions = computed(() => {
  const list = view.value;
  const ok = list.filter(r => r.statusKind === 'ok').length;
  const bad = list.filter(r => r.statusKind === 'bad').length;
  return [
    { value: 'all' as const, label: '全部', n: list.length },
    { value: 'ok' as const, label: '正常', n: ok },
    { value: 'bad' as const, label: '异常', n: bad },
  ];
});

function sortVal(r: DevRow, key: ColKey): string | number {
  if (key === 'name') return r.name.toLowerCase();
  if (key === 'manufacturer') return r.manufacturer.toLowerCase();
  if (key === 'service') return r.service.toLowerCase();
  if (key === 'deviceClass') return r.deviceClass.toLowerCase();
  if (key === 'enumerator') return r.enumerator.toLowerCase();
  return r.installed === DASH ? '' : r.installed;
}
const tableRows = computed<DevRow[]>(() => {
  const list = viewFiltered.value.slice();
  const k = sortKey.value;
  if (!k) return list.sort((a, b) => a.enumerator.localeCompare(b.enumerator) || a.name.localeCompare(b.name));
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return list.sort((a, b) => {
    const av = sortVal(a, k);
    const bv = sortVal(b, k);
    const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'zh-CN');
    return c * dir;
  });
});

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

const tableData = computed<Record<string, unknown>[]>(() => tableRows.value.map(r => ({
  ...r,
  id: r.id,
  name: r.name,
  manufacturer: r.manufacturer,
  service: r.service,
  deviceClass: r.deviceClass,
  enumerator: r.enumerator,
  installed: r.installed,
})));

const cols = computed<ColKey[]>(() => ['name', 'manufacturer', 'service', 'deviceClass', 'enumerator', 'installed']);
const reColumns = computed<ReTableColumn[]>(() => cols.value.map(k => ({
  prop: k,
  label: COL_LABEL[k],
  width: k === 'name' ? undefined : COL_W[k],
  minWidth: k === 'name' ? 150 : COL_W[k],
  align: 'left',
  slot: `col-${k}`,
  headerSlot: `hdr-${k}`,
  showOverflowTooltip: false,
  resizable: true,
})) as ReTableColumn[]);

function onTableClick(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  const th = t.closest('.vxe-header--column') as HTMLElement | null;
  if (th) {
    const wrap = ev.currentTarget as HTMLElement | null;
    const ths = wrap ? Array.from(wrap.querySelectorAll('.vxe-header--column')) : [];
    const col = cols.value[ths.indexOf(th)];
    if (col) toggleSort(col);
    return;
  }
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(decodeRowId(tr.getAttribute('rowid')));
  if (row) selectRow(row);
}

/** vxe 把 row-key 写进 rowid 属性时做了 URL 编码（实例标识含 \ 与 {}），取回前先解码 */
function decodeRowId(raw: string | null): string {
  if (!raw) return '';
  try { return decodeURIComponent(raw); } catch { return raw; }
}

/* ---------------- 统计带 ---------------- */

const stats = computed(() => {
  const list = view.value;
  const total = list.length;
  const enums = new Set(list.map(r => r.enumerator).filter(e => e !== DASH));
  const ok = list.filter(r => r.statusKind === 'ok').length;
  const bad = list.filter(r => r.statusKind === 'bad').length;
  const unknown = total - ok - bad;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return { total, enums: enums.size, ok, bad, unknown, okPct: pct(ok), badPct: pct(bad), unknownPct: pct(unknown) };
});

const enumeratorSummary = computed(() => {
  const map = new Map<string, number>();
  for (const r of view.value) map.set(r.enumerator, (map.get(r.enumerator) ?? 0) + 1);
  return [...map.entries()]
    .map(([k, n]) => ({ k, n }))
    .sort((a, b) => b.n - a.n || a.k.localeCompare(b.k))
    .slice(0, 10);
});

/* ---------------- 选中 / 详情栏 ---------------- */

const selectedId = ref<string | null>(null);
const rowById = computed(() => new Map(view.value.map(r => [r.id, r])));
const selectedRow = computed<DevRow | null>(() => (selectedId.value ? rowById.value.get(selectedId.value) ?? null : null));

function selectRow(row: DevRow): void {
  selectedId.value = selectedId.value === row.id ? null : row.id;
  if (selectedId.value) {
    // 窄容器右栏默认收起：选中设备要把详情栏展开出来
    if (!railVisible.value) railVisible.value = true;
  } else if (narrow.value) {
    // 再次单击取消选中：窄容器顺手收起右栏，把宽度还给设备表
    railVisible.value = false;
  }
}
function clearSelection(): void {
  selectedId.value = null;
  if (narrow.value) railVisible.value = false;
}

function reRowStyle(row: Record<string, unknown>): Record<string, string> {
  const r = row as unknown as DevRow;
  if (r && r.id === selectedId.value) return { backgroundColor: 'var(--brand-50)' };
  return {};
}

const emptyText = computed(() => {
  if (!rows.value.length) return '当前主机没有返回设备记录';
  return '没有匹配的设备，可调整关键字或筛选条件';
});

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ visible: boolean; x: number; y: number; row: DevRow | null }>({ visible: false, x: 0, y: 0, row: null });

function onTableCtx(ev: MouseEvent): void {
  const t = ev.target as HTMLElement | null;
  if (!t) return;
  const tr = t.closest('.vxe-body--row') as HTMLElement | null;
  if (!tr) return;
  const row = rowById.value.get(decodeRowId(tr.getAttribute('rowid')));
  if (!row) return;
  ev.preventDefault();
  selectedId.value = row.id;
  menu.value = { visible: true, x: ev.clientX, y: ev.clientY, row };
}

const menuItems = computed<ReContextMenuItem[]>(() => {
  const r = menu.value.row;
  const has = !!r;
  return [
    { label: '复制名称', icon: 'CopyDocument', command: 'copy-name', disabled: !has || r?.name === DASH },
    { label: '复制厂商', command: 'copy-manufacturer', disabled: !has || r?.manufacturer === DASH },
    { label: '复制服务', command: 'copy-service', disabled: !has || r?.service === DASH },
    { label: '复制设备类', command: 'copy-class', disabled: !has || r?.deviceClass === DASH },
    { label: '复制枚举器', command: 'copy-enumerator', disabled: !has || r?.enumerator === DASH },
    { label: '复制实例标识', command: 'copy-id', disabled: !has || r?.instanceId === DASH },
    { separator: true },
    { label: '复制整行', icon: 'Tickets', command: 'copy-row', disabled: !has },
    { separator: true },
    { label: '刷新设备清单', icon: 'Refresh', command: 'refresh' },
  ];
});

function onMenuSelect(command: string): void {
  const r = menu.value.row;
  if (command === 'refresh') { reload(); return; }
  if (!r) return;
  const map: Record<string, string> = {
    'copy-name': r.name === DASH ? '' : r.name,
    'copy-manufacturer': r.manufacturer === DASH ? '' : r.manufacturer,
    'copy-service': r.service === DASH ? '' : r.service,
    'copy-class': r.deviceClass === DASH ? '' : r.deviceClass,
    'copy-enumerator': r.enumerator === DASH ? '' : r.enumerator,
    'copy-id': r.instanceId === DASH ? '' : r.instanceId,
    'copy-row': [r.name, r.manufacturer, r.service, r.deviceClass, r.enumerator, r.installed].join('\t'),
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

/** 按组件自身宽度切换窄/宽容器；进入窄容器时自动收起右栏，变宽后保持用户当前选择 */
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
  statusFilter.value = 'all';
  sortKey.value = '';
  sortDir.value = 'asc';
  railVisible.value = !narrow.value;
  void loadDevices();
});

onMounted(() => {
  // 只拉一次：设备页不订阅 SSE / socket，也没有定时器，之后只有点刷新（顶栏 / 详情 / 右键）才会重新取数
  void loadDevices();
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
  window.removeEventListener('keydown', onKeydown);
  resizeObserver?.disconnect();
  resizeObserver = null;
});

defineExpose({ reload });
</script>

<template>
  <div ref="rootEl" class="dv">
    <!-- 顶栏 -->
    <header class="dv-head">
      <div class="dv-head__id">
        <h1 class="dv-head__title" :title="hostName || `主机 #${hostId}`">{{ hostName || `主机 #${hostId}` }}</h1>
        <span class="dv-head__meta">设备</span>
        <span class="dv-chip" :class="`is-${platformKind}`" :title="`目标机平台：${platformInfo.label}`">
          <i aria-hidden="true"></i>{{ platformInfo.label }}
        </span>
      </div>
      <div class="dv-head__acts">
        <span class="dv-updated" :title="updatedFull">{{ updatedText }}</span>
        <ReButton
          layout="square"
          icon="Refresh"
          tip="重新读取设备清单"
          aria-label="刷新设备清单"
          :loading="loading"
          @click="reload"
        />
      </div>
    </header>

    <!-- 工具条 -->
    <div class="dv-toolbar">
      <label class="dv-search" :class="{ 'is-focus': searchFocus }">
        <ReIcon name="Search" :size="15" class="dv-search__ico" />
        <input
          ref="searchEl"
          v-model="keyword"
          class="dv-search__input"
          type="text"
          placeholder="名称、厂商、服务、类、枚举器或实例标识，多个用 | 分隔"
          aria-label="搜索设备"
          @focus="searchFocus = true"
          @blur="searchFocus = false"
          @keydown.esc="keyword = ''"
        />
        <kbd v-if="!keyword" class="dv-search__kbd">Ctrl+F</kbd>
        <button v-else type="button" class="dv-search__clear" aria-label="清空搜索" @click="keyword = ''">
          <ReIcon name="Close" :size="13" />
        </button>
      </label>

      <div class="dv-filters">
        <div class="dv-fgrp">
          <span class="dv-fgrp__label">状态</span>
          <div class="dv-seg" role="group" aria-label="按设备状态筛选">
            <button
              v-for="o in statusOptions"
              :key="`st-${o.value}`"
              type="button"
              class="dv-seg__btn"
              :class="{ 'is-on': statusFilter === o.value }"
              :aria-pressed="statusFilter === o.value"
              @click="statusFilter = o.value"
            >{{ o.label }}<span class="dv-seg__n">{{ o.n }}</span></button>
          </div>
        </div>
        <button
          type="button"
          class="dv-square"
          :class="{ 'is-on': railVisible }"
          aria-label="详情面板"
          :aria-pressed="railVisible"
          title="显示 / 隐藏右侧详情栏"
          @click="railVisible = !railVisible"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="3.2" y="4.2" width="13.6" height="11.6" rx="2.2" />
            <path d="M11.4 4.6v11" :fill="railVisible ? 'currentColor' : 'none'" class="dv-square__fill" />
          </svg>
        </button>
      </div>
    </div>

    <!-- 统计带 -->
    <div class="dv-stats" aria-label="设备统计">
      <div class="dv-stat is-accent">
        <i class="dv-stat__ico"><ReIcon name="Cpu" :size="17" /></i>
        <div class="dv-stat__body">
          <span class="dv-stat__label">设备总数</span>
          <b class="dv-stat__value">{{ stats.total }}</b>
          <span class="dv-stat__sub">{{ kwParts.length || statusFilter !== 'all' ? `筛选命中 ${viewFiltered.length} 条` : `全部设备已载入 · ${stats.enums} 类枚举器` }}</span>
        </div>
      </div>
      <div class="dv-stat is-net">
        <i class="dv-stat__ico"><ReIcon name="CircleCheck" :size="17" /></i>
        <div class="dv-stat__body">
          <span class="dv-stat__label">正常</span>
          <b class="dv-stat__value">{{ stats.ok }}</b>
          <span class="dv-stat__sub">占全部设备的 {{ stats.okPct }}%</span>
          <div class="dv-bar" aria-hidden="true"><i class="is-net" :style="{ width: `${stats.okPct}%` }"></i></div>
        </div>
      </div>
      <div class="dv-stat is-danger">
        <i class="dv-stat__ico"><ReIcon name="Warning" :size="17" /></i>
        <div class="dv-stat__body">
          <span class="dv-stat__label">需要关注</span>
          <b class="dv-stat__value">{{ stats.bad }}</b>
          <span class="dv-stat__sub">{{ stats.bad ? `状态不是 OK 的设备 ${stats.bad} 个` : '没有状态异常的设备' }}</span>
        </div>
      </div>
      <div class="dv-stat is-io">
        <i class="dv-stat__ico"><ReIcon name="InfoFilled" :size="17" /></i>
        <div class="dv-stat__body">
          <span class="dv-stat__label">状态未知</span>
          <b class="dv-stat__value">{{ stats.unknown }}</b>
          <span class="dv-stat__sub">设备状态未上报（通道未提供）</span>
        </div>
      </div>
    </div>

    <!-- 主体：表格 + 右栏 -->
    <div class="dv-body" :class="{ 'is-rail-hidden': !railVisible }">
      <div class="dv-tblarea">
        <div v-if="error && rows.length" class="dv-banner" role="alert">
          <ReIcon name="Warning" :size="14" />
          <span class="dv-banner__text" :title="error">刷新失败：{{ error }}</span>
          <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
        </div>
        <div v-if="error && !rows.length" class="dv-state">
          <ReErrorState
            type="error"
            title="设备清单读取失败"
            :description="error"
            retry-text="重试"
            :loading="loading"
            @retry="reload"
          />
        </div>
        <div v-else-if="!booted" class="dv-state">
          <ReErrorState type="loading" description="正在读取设备清单…" />
        </div>
        <div
          v-else
          class="dv-tablewrap"
          role="table"
          aria-label="设备清单"
          @click="onTableClick"
          @contextmenu="onTableCtx"
        >
          <ReTable
            :data="tableData"
            :columns="reColumns"
            row-key="id"
            table-id="argus-devices"
            :pagination="false"
            :toolbar="false"
            :row-height="28"
            :row-style="reRowStyle"
            :layout-table="{ fill: true }"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false }, search: false }"
            :empty-text="emptyText"
          >
            <template v-for="k in cols" :key="`dcol-${k}`" #[`col-${k}`]="{ row }">
              <span v-if="k === 'name'" class="dv-cell dv-cell--name">
                <i class="dv-dot" :class="`is-${row.statusKind}`" aria-hidden="true"></i>
                <b class="dv-name" :title="row.name">{{ row.name }}</b>
              </span>
              <span v-else-if="k === 'installed'" class="dv-cell" :class="{ 'is-muted': row.installed === DASH }">{{ row.installed }}</span>
              <span v-else class="dv-cell" :class="{ 'is-muted': row[k] === DASH }" :title="row[k]">{{ row[k] }}</span>
            </template>
            <template v-for="k in cols" :key="`dhdr-${k}`" #[`hdr-${k}`]>
              <span class="dv-hd" :class="{ 'is-sort': sortKey === k }" :title="`点击按「${COL_LABEL[k]}」排序`">
                {{ COL_LABEL[k] }}<em v-if="sortKey === k" class="dv-sort">{{ sortDir === 'asc' ? '▲' : '▼' }}</em>
              </span>
            </template>
            <!-- 自己给空态：ReTable 默认 #empty 在本地空数组时会先走骨架分支，空表/筛选无结果时停在「正在加载」 -->
            <template #empty>
              <ReErrorState type="empty" :description="emptyText" />
            </template>
          </ReTable>
        </div>
      </div>

      <aside v-show="railVisible" class="dv-rail">
        <!-- 详情态 -->
        <template v-if="selectedRow">
          <header class="dv-detail__head">
            <i class="dv-detail__ico" :class="`is-${selectedRow.statusKind}`">
              <ReIcon :name="selectedRow.statusKind === 'bad' ? 'Warning' : 'Cpu'" :size="17" />
            </i>
            <div class="dv-detail__id">
              <b :title="selectedRow.name">{{ selectedRow.name }}</b>
              <span :title="selectedRow.instanceId">{{ selectedRow.enumerator }}<template v-if="selectedRow.deviceClass !== DASH"> · {{ selectedRow.deviceClass }}</template></span>
            </div>
            <button type="button" class="dv-iconbtn" aria-label="关闭详情" title="关闭详情" @click="clearSelection">
              <ReIcon name="Close" :size="15" />
            </button>
          </header>
          <div class="dv-detail__badges">
            <span class="dv-tag">{{ selectedRow.enumerator }}</span>
            <span v-if="selectedRow.deviceClass !== DASH" class="dv-tag">{{ selectedRow.deviceClass }}</span>
            <span v-if="selectedRow.statusKind !== 'unknown'" class="dv-en" :class="`is-${selectedRow.statusKind}`"><i aria-hidden="true"></i>{{ selectedRow.statusRaw }}</span>
          </div>
          <p class="dv-tip">
            <b>设备说明</b>
            该设备由 {{ platformInfo.source }} 采集；字段缺失时显示「—」，不伪造。
          </p>
          <section class="dv-sec">
            <h4>设备字段</h4>
            <dl class="dv-kv">
              <div><dt>名称</dt><dd :title="selectedRow.name">{{ selectedRow.name }}</dd></div>
              <div><dt>厂商</dt><dd :title="selectedRow.manufacturer">{{ selectedRow.manufacturer }}</dd></div>
              <div><dt>服务</dt><dd :title="selectedRow.service">{{ selectedRow.service }}</dd></div>
              <div><dt>设备类</dt><dd :title="selectedRow.deviceClass">{{ selectedRow.deviceClass }}</dd></div>
              <div><dt>枚举器</dt><dd>{{ selectedRow.enumerator }}</dd></div>
              <div><dt>安装时间</dt><dd>{{ selectedRow.installed }}</dd></div>
              <div><dt>状态</dt><dd>{{ selectedRow.statusRaw || DASH }}</dd></div>
            </dl>
          </section>
          <section class="dv-sec">
            <h4>实例标识</h4>
            <div class="dv-pre">{{ selectedRow.instanceId }}</div>
          </section>
          <div class="dv-detail__acts">
            <ReButton icon="CopyDocument" :show-text="true" @click="onMenuSelect('copy-row')">复制整行</ReButton>
            <ReButton icon="Refresh" :show-text="true" :loading="loading" @click="reload">刷新</ReButton>
          </div>
        </template>

        <!-- 说明态 -->
        <template v-else>
          <header class="dv-rail__head">
            <span class="dv-rail__title">设备说明</span>
          </header>
          <p class="dv-tip">
            <b>操作提示</b>
            单击设备行查看详情，再次单击取消选中；右键打开操作菜单。Ctrl+F 聚焦搜索，Esc 关闭详情。
          </p>
          <div class="dv-plat">
            <div class="dv-plat__row"><span>当前平台</span><b>{{ platformInfo.label }}</b></div>
            <div class="dv-plat__row"><span>数据来源</span><b>{{ platformInfo.source }}</b></div>
            <div class="dv-plat__row"><span>通道缺口</span><b>{{ platformInfo.missing }}</b></div>
          </div>
          <section class="dv-sec">
            <h4>图例</h4>
            <div class="dv-legend">
              <span><i class="dv-dot is-ok"></i>状态正常（OK）</span>
              <span><i class="dv-dot is-bad"></i>状态异常（非 OK）</span>
              <span><i class="dv-dot is-unknown"></i>状态未上报</span>
              <span><i class="dv-tag">ROOT</i>枚举器：设备来源总线 / 根枚举</span>
            </div>
          </section>
          <section class="dv-sec">
            <h4>枚举器分布</h4>
            <dl class="dv-kv">
              <div v-for="g in enumeratorSummary" :key="g.k"><dt>{{ g.k }}</dt><dd>{{ g.n }}</dd></div>
            </dl>
          </section>
        </template>
      </aside>
    </div>

    <footer class="dv-foot">
      <span class="dv-foot__ver">设备 {{ stats.total }}</span>
      <span>枚举器 {{ stats.enums }}</span>
      <span>正常 {{ stats.ok }}</span>
      <span>异常 {{ stats.bad }}</span>
      <span>平台 {{ platformInfo.label }}</span>
      <span class="dv-foot__right">
        <span class="dv-foot__updated" :title="updatedFull">{{ updatedText }}</span>
        <span class="dv-foot__live"><i aria-hidden="true"></i>手动刷新</span>
      </span>
    </footer>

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
export default { name: 'ArgusDevices' };
</script>

<style scoped lang="scss">
.dv {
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
.dv-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 46px;
  padding: 6px 12px 0;
  background: var(--bg-container);
}
.dv-head__id { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 1 1 auto; }
.dv-head__title {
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
.dv-head__meta { flex: 0 0 auto; font-size: 13px; color: var(--text-tertiary); }
.dv-chip {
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
.dv-chip i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-accent); }
.dv-chip.is-linux i { background: var(--argus-io); }
.dv-chip.is-macos i { background: var(--argus-mem); }
.dv-chip.is-other i { background: var(--text-tertiary); }
.dv-head__acts { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.dv-updated { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }

/* ---------------- 工具条 ---------------- */
.dv-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 42px;
  padding: 4px 12px 6px;
  background: var(--bg-container);
}
.dv-search {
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
.dv-search.is-focus {
  border-color: var(--brand-500);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-500) 24%, transparent);
}
.dv-search__ico { flex: 0 0 auto; }
.dv-search__input {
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
.dv-search__input::placeholder { color: var(--text-tertiary); }
.dv-search__kbd {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--border-default);
  border-radius: 4px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font: 11px/1.4 inherit;
}
.dv-search__clear {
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
.dv-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }
.dv-filters {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 12px;
  min-width: 0;
}
.dv-fgrp { display: inline-flex; align-items: center; gap: 6px; }
.dv-fgrp__label { font-size: 11px; color: var(--text-tertiary); white-space: nowrap; }
.dv-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-fill);
}
.dv-seg__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.dv-seg__btn:hover { color: var(--text-primary); }
.dv-seg__btn.is-on {
  background: var(--bg-container);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--text-primary) 10%, transparent);
}
.dv-seg__n { font-size: 11px; color: var(--text-tertiary); font-weight: 400; font-variant-numeric: tabular-nums; }
.dv-square {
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
.dv-square svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.dv-square.is-on { color: var(--brand-500); border-color: var(--brand-500); }
.dv-square.is-on .dv-square__fill { fill: color-mix(in srgb, var(--brand-500) 22%, transparent); }

/* ---------------- 统计带 ---------------- */
.dv-stats {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 4px 12px 10px;
  background: var(--bg-container);
}
.dv-stat {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-fill);
  color: var(--argus-cpu);
}
.dv-stat.is-accent { color: var(--argus-accent); }
.dv-stat.is-net { color: var(--argus-net); }
.dv-stat.is-danger { color: var(--argus-danger); }
.dv-stat.is-io { color: var(--argus-io); }
.dv-stat__ico {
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
.dv-stat__body { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.dv-stat__label { font-size: 11px; color: var(--text-secondary); }
.dv-stat__value { margin-top: 1px; font-size: 22px; font-weight: 600; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--text-primary); }
.dv-stat__sub { margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--text-tertiary); }
.dv-bar { display: flex; height: 5px; margin-top: 6px; border-radius: 999px; background: var(--border-subtle); overflow: hidden; }
.dv-bar i { display: block; height: 100%; }
.dv-bar .is-net { background: var(--argus-net); }

/* ---------------- 主体 ---------------- */
.dv-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 336px; }
.dv-body.is-rail-hidden { grid-template-columns: minmax(0, 1fr); }
.dv-body.is-rail-hidden > .dv-rail { display: none; }
.dv-tblarea { min-height: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--bg-container); }
.dv-banner {
  flex: 0 0 auto; display: flex; align-items: center; gap: 8px;
  margin: 6px 10px 0; padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--argus-danger) 32%, var(--border-subtle));
  border-radius: 8px;
  background: color-mix(in srgb, var(--argus-danger) 8%, var(--bg-container));
  color: var(--argus-danger); font-size: 12px;
}
.dv-banner__text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dv-state { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 24px; overflow: auto; }
.dv-state > * { width: 100%; max-width: 560px; }

.dv-tablewrap {
  flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 0 10px;
  background: var(--bg-container);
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
.dv-tablewrap :deep(.re-table) { flex: 1 1 auto; min-height: 0; background: var(--bg-container); }
.dv-tablewrap :deep(.vxe-table) { font-size: 12px; color: var(--text-primary); background: var(--bg-container); }
.dv-tablewrap :deep(.vxe-table--header-wrapper),
.dv-tablewrap :deep(.vxe-table--header) { background: var(--bg-container); }
.dv-tablewrap :deep(.vxe-header--column) {
  height: 36px; padding: 0; background-color: var(--bg-container);
  border-bottom: 1px solid var(--border-subtle); cursor: pointer; user-select: none;
}
.dv-tablewrap :deep(.vxe-header--column .vxe-cell) { height: 36px; padding: 0 8px; display: flex; align-items: center; }
.dv-tablewrap :deep(.vxe-body--row) { height: 28px; background-color: var(--bg-container); cursor: default; }
.dv-tablewrap :deep(.vxe-body--row:hover) { background-color: var(--bg-hover); }
.dv-tablewrap :deep(.vxe-body--column) { padding: 0; height: 28px; background-color: transparent; }
.dv-tablewrap :deep(.vxe-body--column .vxe-cell) { height: 28px; padding: 0 8px; line-height: 28px; }

.dv-hd { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--text-tertiary); }
.dv-hd.is-sort { color: var(--text-primary); }
.dv-sort { font-style: normal; font-size: 9px; color: var(--brand-500); }
.dv-cell { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dv-cell.is-muted { color: var(--text-tertiary); }
.dv-cell--name { width: 100%; }
.dv-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.dv-dot { flex: 0 0 auto; width: 6px; height: 6px; border-radius: 50%; background: var(--text-tertiary); }
.dv-dot.is-ok { background: var(--argus-net); }
.dv-dot.is-bad { background: var(--argus-danger); }
.dv-dot.is-unknown { background: var(--text-tertiary); }

/* ---------------- 右栏 ---------------- */
.dv-rail {
  min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px;
  padding: 10px 12px; border-left: 1px solid var(--border-subtle); background: var(--bg-container);
}
.dv-rail__head { display: flex; align-items: center; justify-content: space-between; }
.dv-rail__title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.dv-tip {
  margin: 0; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px;
  background: var(--bg-fill); color: var(--text-secondary); font-size: 11px; line-height: 1.55;
}
.dv-tip b { display: block; margin-bottom: 2px; color: var(--text-primary); font-weight: 600; }
.dv-plat { display: flex; flex-direction: column; gap: 6px; }
.dv-plat__row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.dv-plat__row span { color: var(--text-tertiary); flex: 0 0 auto; }
.dv-plat__row b { font-weight: 500; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.dv-sec h4 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--text-primary); }
.dv-kv { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.dv-kv > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 11px; }
.dv-kv dt { color: var(--text-tertiary); flex: 0 0 auto; }
.dv-kv dd { margin: 0; color: var(--text-primary); text-align: right; overflow-wrap: anywhere; }
.dv-pre {
  padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-fill);
  color: var(--text-primary); font-family: var(--font-family-mono, monospace); font-size: 11px;
  line-height: 1.5; overflow-wrap: anywhere;
}
.dv-legend { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--text-secondary); }
.dv-legend span { display: inline-flex; align-items: center; gap: 6px; }
.dv-legend .dv-dot { margin: 0; }
.dv-tag {
  display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px;
  border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-secondary);
  font-size: 11px; white-space: nowrap; font-style: normal;
}
.dv-detail__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dv-detail__ico {
  flex: 0 0 auto; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px;
  background: color-mix(in srgb, currentColor 13%, transparent); color: var(--argus-net); font-style: normal;
}
.dv-detail__ico.is-bad { color: var(--argus-danger); }
.dv-detail__ico.is-unknown { color: var(--text-tertiary); }
.dv-detail__id { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dv-detail__id b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dv-detail__id span { font-size: 11px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dv-iconbtn {
  flex: 0 0 auto; display: grid; place-items: center; width: 26px; height: 26px;
  border: 0; border-radius: 6px; background: transparent; color: var(--text-tertiary); cursor: pointer;
}
.dv-iconbtn:hover { background: var(--bg-hover); color: var(--text-primary); }
.dv-detail__badges { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dv-en { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--argus-net); }
.dv-en i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.dv-en.is-bad { color: var(--argus-danger); }
.dv-en.is-unknown { color: var(--text-tertiary); }
.dv-detail__acts { display: flex; gap: 8px; justify-content: flex-end; margin-top: auto; }

/* ---------------- 底栏 ---------------- */
.dv-foot {
  flex: 0 0 auto; display: flex; align-items: center; gap: 18px; height: 30px;
  padding: 0 12px; border-top: 1px solid var(--border-subtle);
  background: var(--bg-container); color: var(--text-secondary); font-size: 11px;
  white-space: nowrap; overflow: hidden;
}
.dv-foot__ver { color: var(--text-tertiary); }
.dv-foot__right { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.dv-foot__updated { font-variant-numeric: tabular-nums; color: var(--text-tertiary); }
.dv-foot__live { display: inline-flex; align-items: center; gap: 5px; }
.dv-foot__live i { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-io); }

/* ---------------- 响应式（按组件自身宽度，不按视口：主机资产工作区页签在 1440 视口下也只有约 920px 宽） ---------------- */
@container (max-width: 1020px) {
  /* 窄容器：搜索框独占一行，状态筛选与右栏开关落到第二行，避免筛选组被挤成两行悬在搜索框右侧 */
  .dv-toolbar { flex-wrap: wrap; row-gap: 6px; padding-bottom: 8px; }
  .dv-search { flex: 1 1 100%; }
  .dv-filters { margin-left: 0; flex: 1 1 100%; justify-content: flex-start; }
}
@container (max-width: 840px) {
  .dv-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dv-head { flex-wrap: wrap; }
  .dv-head__title { max-width: 60%; }
  .dv-foot { gap: 12px; }
}
@container (max-width: 620px) {
  .dv-stats { grid-template-columns: minmax(0, 1fr); }
  .dv-foot { gap: 10px; }
}
@media (max-width: 900px) {
  /* 视口本身很窄时主从左右分栏放不下：详情栏改为堆到表格下方，不再挤压表格宽度 */
  .dv-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  .dv-body.is-rail-hidden { grid-template-rows: minmax(0, 1fr); }
  .dv-rail { max-height: 46%; border-left: 0; border-top: 1px solid var(--border-subtle); }
}
</style>
