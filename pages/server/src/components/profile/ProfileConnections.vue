<script setup lang="ts">
/**
 * 连接分区 —— 按参考图（Argus「连接」页）复刻的 TCP / UDP 连接表。
 *
 * <p>结构（对应截图）：</p>
 * <ul>
 *   <li>外框 1px 边框；表头八列：进程 / PID / 协议 / 本地地址 / 本地端口 / 远程地址 / 远程端口 / 状态；</li>
 *   <li>行高 27：进程前 14px 图标位，协议列 IPv6 带「v6」小胶囊，状态列「圆点 + 监听 / 已连接」；</li>
 *   <li>默认按本地端口升序（与截图一致），八列全部可点击排序（升 → 降 → 原序）；</li>
 *   <li>底栏左「监听 N · 已连接 N · UDP N」，右「双击连接可转到对应进程。」；</li>
 *   <li>行右键：转到进程 · 结束 {进程名} · 断开此连接 · 复制 ▸ · 置顶 · 添加备注；双击行转进程。</li>
 * </ul>
 *
 * <p>不承载业务数据、不发请求：rows / loading / error 由父级（画像页）传入，数据由后台时间轮的
 * host-section 推送实时覆盖。后端没有的能力（断开连接、置顶、备注）在菜单里置灰并写明原因，不伪造。</p>
 */
import { computed, ref } from 'vue';
import { message } from '@repo/core';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import { copyText, useRowContextMenu } from './useRowContextMenu';

type Row = Record<string, any>;

interface Props {
  rows: Row[];
  keyword?: string;
  loading?: boolean;
  error?: string;
  /** 兼容画像页统一的分区入参（连接页按全量展示，不分页） */
  paged?: boolean;
  page?: number;
  pageSize?: number;
  total?: number;
  truncated?: boolean;
  busyKey?: string;
  hostId?: number;
}
const props = withDefaults(defineProps<Props>(), {
  keyword: '', loading: false, error: '', paged: false, page: 1, pageSize: 50,
  total: 0, truncated: false, busyKey: '', hostId: undefined,
});

const emit = defineEmits<{
  (e: 'refresh'): void;
  (e: 'close', row: Row): void;
  (e: 'goto-process', row: Row): void;
}>();

/* ==================== 行数据归一 ==================== */

/** 通配地址：监听态的对端在这些取值上代表「没有远程地址」 */
const WILDCARD = new Set(['', '*', '0.0.0.0', '::', '[::]', '0:0:0:0:0:0:0:0']);

function numOf(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 把 `地址:端口` 展示串拆成地址与端口（兼容 `[::]:8080`） */
function splitAddr(text: string): { addr: string; port: number } {
  const s = String(text ?? '').trim();
  if (!s) return { addr: '', port: 0 };
  const i = s.lastIndexOf(':');
  if (i <= 0) return { addr: s, port: 0 };
  const port = numOf(s.slice(i + 1));
  return port > 0 ? { addr: s.slice(0, i).replace(/^\[|\]$/g, ''), port } : { addr: s, port: 0 };
}

interface ConnView {
  raw: Row;
  key: string;
  pid: number;
  pidText: string;
  process: string;
  processSort: string;
  /** TCP / UDP / 其它（大写） */
  proto: string;
  /** TCP4=0 / TCP6=1 / UDP4=2 / UDP6=3 / 其它=9 */
  protoRank: number;
  v6: boolean;
  localAddr: string;
  localAddrText: string;
  localPort: number;
  localPortText: string;
  remoteAddr: string;
  remoteAddrText: string;
  remotePort: number;
  remotePortText: string;
  /** 归一后的大写状态：LISTEN / ESTABLISHED / UNCONN … */
  state: string;
  stateText: string;
  stateTone: 'listen' | 'est' | 'idle' | 'other';
  stateRank: number;
}

/** 状态中文/色调：LISTEN → 监听，ESTABLISHED → 已连接，UDP 的 UNCONN 只留灰点 */
function stateOf(state: string): { text: string; tone: ConnView['stateTone']; rank: number } {
  if (state === 'LISTEN' || state === 'LISTENING') return { text: '监听', tone: 'listen', rank: 0 };
  if (state === 'ESTABLISHED' || state === 'ESTAB') return { text: '已连接', tone: 'est', rank: 1 };
  if (!state || state === 'UNCONN' || state === 'NONE' || state === 'UNKNOWN') return { text: '', tone: 'idle', rank: 3 };
  return { text: state, tone: 'other', rank: 2 };
}

function buildView(raw: Row): ConnView {
  const protoRaw = String(raw.protocol ?? raw.proto ?? raw.type ?? '').trim().toLowerCase();
  const proto = protoRaw.startsWith('udp') ? 'UDP' : protoRaw.startsWith('tcp') ? 'TCP' : (protoRaw ? protoRaw.toUpperCase() : '—');
  const protoRank = proto === 'TCP' ? 0 : proto === 'UDP' ? 2 : 9;

  let localAddr = String(raw.localAddr ?? raw.localAddress ?? '').trim();
  let localPort = numOf(raw.localPort ?? raw.port);
  if (!localAddr && localPort <= 0) {
    const s = splitAddr(String(raw.local ?? raw.localAddress ?? ''));
    localAddr = s.addr;
    localPort = s.port;
  }
  let remoteAddr = String(raw.remoteAddr ?? raw.remoteAddress ?? '').trim();
  let remotePort = numOf(raw.remotePort);
  if (!remoteAddr && remotePort <= 0) {
    const s = splitAddr(String(raw.remote ?? raw.remoteAddress ?? ''));
    remoteAddr = s.addr;
    remotePort = s.port;
  }

  const v6 = /(?:^|[^0-9])6$/.test(protoRaw) || protoRaw.includes('v6') || localAddr.includes(':');
  const pid = numOf(raw.pid);
  const state = String(raw.state ?? '').trim().toUpperCase();
  const st = stateOf(state);
  const process = String(raw.process ?? '').trim();
  const remoteWild = WILDCARD.has(remoteAddr);

  return {
    raw,
    key: `${pid}|${protoRaw}|${localAddr}|${localPort}|${remoteAddr}|${remotePort}|${state}`,
    pid,
    pidText: pid > 0 ? String(pid) : '—',
    process: process || '—',
    processSort: process.toLowerCase(),
    proto,
    protoRank,
    v6,
    localAddr,
    localAddrText: localAddr || '—',
    localPort,
    localPortText: localPort > 0 ? String(localPort) : '—',
    remoteAddr: remoteWild ? '' : remoteAddr,
    remoteAddrText: remoteWild ? '' : remoteAddr,
    remotePort,
    remotePortText: remotePort > 0 ? String(remotePort) : '',
    state,
    stateText: st.text,
    stateTone: st.tone,
    stateRank: st.rank,
  };
}

const views = computed<ConnView[]>(() => props.rows.map(buildView));

/* ==================== 表头排序（八列全部可排，三态：升 → 降 → 原序） ==================== */

type SortKey = 'process' | 'pid' | 'proto' | 'localAddr' | 'localPort' | 'remoteAddr' | 'remotePort' | 'state';
type SortDir = 'asc' | 'desc' | '';

/** 默认按本地端口升序（与参考图一致） */
const sortKey = ref<SortKey | ''>('localPort');
const sortDir = ref<SortDir>('asc');

const SORT_VALUE: Record<SortKey, (v: ConnView) => string | number> = {
  process: v => v.processSort,
  pid: v => v.pid,
  proto: v => v.protoRank + (v.v6 ? 1 : 0),
  localAddr: v => v.localAddr.toLowerCase(),
  localPort: v => v.localPort,
  remoteAddr: v => v.remoteAddr.toLowerCase(),
  remotePort: v => v.remotePort,
  state: v => v.stateRank,
};

/** 主值相同时的兜底顺序：本地端口 → 协议族 → 本地地址 → PID */
function tieBreak(a: ConnView, b: ConnView): number {
  return (a.localPort - b.localPort)
    || ((a.protoRank + (a.v6 ? 1 : 0)) - (b.protoRank + (b.v6 ? 1 : 0)))
    || a.localAddr.localeCompare(b.localAddr)
    || (a.pid - b.pid);
}

function toggleSort(key: SortKey): void {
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
  sortDir.value = '';
}

const sortedViews = computed<ConnView[]>(() => {
  if (!sortKey.value || !sortDir.value) return views.value;
  const get = SORT_VALUE[sortKey.value];
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...views.value].sort((a, b) => {
    const av = get(a);
    const bv = get(b);
    const cmp = typeof av === 'number' && typeof bv === 'number'
      ? av - bv
      : String(av).localeCompare(String(bv), 'zh-CN');
    return (cmp * dir) || tieBreak(a, b);
  });
});

function sortState(key: SortKey): SortDir {
  return sortKey.value === key ? sortDir.value : '';
}

function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  const s = sortState(key);
  return s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : 'none';
}

function caretClass(key: SortKey): string {
  return `is-${sortState(key) || 'none'}`;
}

/* ==================== 底栏计数 ==================== */

const listenCount = computed(() => views.value.filter(v => v.state === 'LISTEN' || v.state === 'LISTENING').length);
const establishedCount = computed(() => views.value.filter(v => v.state === 'ESTABLISHED' || v.state === 'ESTAB').length);
const udpCount = computed(() => views.value.filter(v => v.proto === 'UDP').length);

/* ==================== 行右键菜单（对齐参考图） ==================== */

const { menu, open: openMenu, close: closeMenu } = useRowContextMenu<ConnView>();

function busyKeyOf(v: ConnView): string {
  return `netproc-${v.pid}-${v.localPort}`;
}

function isBusy(v: ConnView): boolean {
  return !!props.busyKey && props.busyKey === busyKeyOf(v);
}

/** 「结束 System」这类系统进程不给杀：PID 0（Idle）/ 4（System）不可结束 */
function cannotKill(v: ConnView): boolean {
  return v.pid <= 0 || v.pid === 4;
}

const menuItems = computed<ReContextMenuItem[]>(() => {
  const v = menu.row;
  if (!v) return [];
  const busy = isBusy(v);
  return [
    {
      label: '转到进程',
      icon: 'Right',
      command: 'goto-process',
      disabled: v.pid <= 0,
      title: v.pid > 0 ? `在「进程」页签查看 PID ${v.pid}` : '该连接没有归属进程',
    },
    {
      label: `结束 ${v.process}`,
      icon: 'CircleClose',
      danger: true,
      command: 'kill',
      disabled: cannotKill(v) || busy,
      title: cannotKill(v) ? '系统进程（PID 0 / 4）不能结束' : `结束 PID ${v.pid}（${v.process}）`,
    },
    {
      label: '断开此连接',
      icon: 'Close',
      command: 'disconnect',
      disabled: true,
      title: '当前通道未提供断开连接的能力',
    },
    { separator: true },
    {
      label: '复制',
      icon: 'CopyDocument',
      children: [
        { label: '本地地址', command: 'copy-local', disabled: v.localAddrText === '—' && v.localPortText === '—' },
        { label: '远程地址', command: 'copy-remote', disabled: !v.remoteAddrText && !v.remotePortText },
        { label: 'PID', command: 'copy-pid', disabled: v.pid <= 0 },
        { label: '进程名', command: 'copy-process', disabled: v.process === '—' },
      ],
    },
    { separator: true },
    {
      label: '置顶',
      icon: 'Top',
      command: 'pin',
      disabled: true,
      title: '当前通道未提供置顶连接的能力',
    },
    {
      label: '添加备注',
      icon: 'EditPen',
      command: 'note',
      disabled: true,
      title: '当前通道未提供连接备注的能力',
    },
  ];
});

function addrText(v: ConnView): string {
  const a = v.localAddrText === '—' ? '' : v.localAddrText;
  const p = v.localPortText === '—' ? '' : v.localPortText;
  return a && p ? `${a}:${p}` : (a || p);
}
function remoteText(v: ConnView): string {
  return v.remoteAddrText && v.remotePortText ? `${v.remoteAddrText}:${v.remotePortText}` : (v.remoteAddrText || v.remotePortText);
}

function copyAndToast(text: string, label: string): void {
  void (async () => {
    const ok = await copyText(text);
    if (ok) message.success(`${label}已复制`);
    else message.warning(`${label}为空或复制失败`);
  })();
}

function onMenuSelect(command: string): void {
  const v = menu.row;
  closeMenu();
  if (!v) return;
  if (command === 'goto-process') {
    if (v.pid > 0) emit('goto-process', v.raw);
    return;
  }
  if (command === 'kill') {
    if (!cannotKill(v)) emit('close', v.raw);
    return;
  }
  const map: Record<string, { text: string; label: string }> = {
    'copy-local': { text: addrText(v), label: '本地地址' },
    'copy-remote': { text: remoteText(v), label: '远程地址' },
    'copy-pid': { text: v.pid > 0 ? String(v.pid) : '', label: 'PID' },
    'copy-process': { text: v.process === '—' ? '' : v.process, label: '进程名' },
  };
  const hit = map[command];
  if (!hit) return;
  copyAndToast(hit.text, hit.label);
}

/** 双击连接 → 转到对应进程 */
function onRowDblClick(v: ConnView): void {
  if (v.pid > 0) emit('goto-process', v.raw);
}
</script>

<template>
  <div class="cn">
    <div v-if="error" class="cn-error" role="alert">{{ error }}</div>

    <!-- 连接表：外框 1px，表头 36，行高 27 -->
    <div class="cn-panel" role="table" aria-label="连接列表">
      <div class="cn-head" role="row">
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('process')"
          tabindex="0"
          @click="toggleSort('process')"
          @keydown.enter.prevent="toggleSort('process')"
          @keydown.space.prevent="toggleSort('process')"
        >进程<i class="caret" :class="caretClass('process')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort h-num"
          :aria-sort="ariaSort('pid')"
          tabindex="0"
          @click="toggleSort('pid')"
          @keydown.enter.prevent="toggleSort('pid')"
          @keydown.space.prevent="toggleSort('pid')"
        >PID<i class="caret" :class="caretClass('pid')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort h-end"
          :aria-sort="ariaSort('proto')"
          tabindex="0"
          @click="toggleSort('proto')"
          @keydown.enter.prevent="toggleSort('proto')"
          @keydown.space.prevent="toggleSort('proto')"
        >协议<i class="caret" :class="caretClass('proto')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('localAddr')"
          tabindex="0"
          @click="toggleSort('localAddr')"
          @keydown.enter.prevent="toggleSort('localAddr')"
          @keydown.space.prevent="toggleSort('localAddr')"
        >本地地址<i class="caret" :class="caretClass('localAddr')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort h-end h-num"
          :aria-sort="ariaSort('localPort')"
          tabindex="0"
          @click="toggleSort('localPort')"
          @keydown.enter.prevent="toggleSort('localPort')"
          @keydown.space.prevent="toggleSort('localPort')"
        >本地端口<i class="caret" :class="caretClass('localPort')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('remoteAddr')"
          tabindex="0"
          @click="toggleSort('remoteAddr')"
          @keydown.enter.prevent="toggleSort('remoteAddr')"
          @keydown.space.prevent="toggleSort('remoteAddr')"
        >远程地址<i class="caret" :class="caretClass('remoteAddr')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort h-end h-num"
          :aria-sort="ariaSort('remotePort')"
          tabindex="0"
          @click="toggleSort('remotePort')"
          @keydown.enter.prevent="toggleSort('remotePort')"
          @keydown.space.prevent="toggleSort('remotePort')"
        >远程端口<i class="caret" :class="caretClass('remotePort')" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort h-end"
          :aria-sort="ariaSort('state')"
          tabindex="0"
          @click="toggleSort('state')"
          @keydown.enter.prevent="toggleSort('state')"
          @keydown.space.prevent="toggleSort('state')"
        >状态<i class="caret" :class="caretClass('state')" aria-hidden="true" /></span>
      </div>

      <div class="cn-body" role="rowgroup">
        <template v-if="views.length">
          <div
            v-for="v in sortedViews"
            :key="v.key"
            class="cn-row"
            :class="{ 'is-busy': isBusy(v) }"
            role="row"
            @dblclick="onRowDblClick(v)"
            @contextmenu.prevent.stop="openMenu($event, v)"
          >
            <span class="c-proc" :title="v.process">
              <ReIcon name="Monitor" :size="14" class="c-ico" />
              <span class="c-proc__text">{{ v.process }}</span>
            </span>
            <span class="c-pid h-num" :title="v.pidText">{{ v.pidText }}</span>
            <span class="c-proto">{{ v.proto }}<i v-if="v.v6" class="v6">v6</i></span>
            <span class="c-laddr" :title="v.localAddrText">{{ v.localAddrText }}</span>
            <span class="c-lport h-num" :title="v.localPortText">{{ v.localPortText }}</span>
            <span class="c-raddr" :title="v.remoteAddrText">{{ v.remoteAddrText }}</span>
            <span class="c-rport h-num" :title="v.remotePortText">{{ v.remotePortText }}</span>
            <span class="c-state" :class="`is-${v.stateTone}`">
              <i class="dot" aria-hidden="true" />
              <span v-if="v.stateText" class="c-state__text">{{ v.stateText }}</span>
            </span>
          </div>
        </template>
        <div v-else-if="loading" class="cn-empty" aria-busy="true">正在读取连接…</div>
        <div v-else class="cn-empty">{{ keyword ? '没有匹配的连接' : '该主机未上报连接' }}</div>
      </div>
    </div>

    <!-- 底栏：左三类计数，右操作提示（无刷新 / 定时控件：节奏由后台时间轮推送决定） -->
    <footer class="cn-foot">
      <span class="cn-foot__count">监听 {{ listenCount }} · 已连接 {{ establishedCount }} · UDP {{ udpCount }}</span>
      <span class="cn-foot__hint">双击连接可转到对应进程。</span>
    </footer>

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
/* 尺寸 / 颜色按参考图取样：外框 1px #E6E6E6、表头 36、行高 27、v6 胶囊 24×16、底栏 27。 */
.cn {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  border: 1px solid var(--border-default, #e6e6e6);
  background: var(--bg-container, #f9f9f9);
  color: var(--text-primary, #1b1c22);
  font-size: 13px;
  line-height: 1.4;
}
.cn-error {
  margin: 8px 12px 0;
  padding: 6px 10px;
  border: 1px solid var(--status-danger, #c42b1c);
  border-radius: 6px;
  color: var(--status-danger, #c42b1c);
  font-size: 12px;
}

/* 八列表格：进程 / PID / 协议 / 本地地址 / 本地端口 / 远程地址 / 远程端口 / 状态 */
.cn-panel {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}
.cn-head,
.cn-row {
  display: grid;
  /* 列宽按参考图实测（内容宽 1800 时列起点 22 / 547 / 611 / 709 / 1115 / 1219 / 1630 / 1736） */
  grid-template-columns:
    minmax(160px, 525fr) 64px 98px minmax(140px, 406fr) 104px
    minmax(140px, 411fr) 106px 86px;
  align-items: center;
  column-gap: 0;
  min-width: 1120px;
  padding: 0 10px;
}
.cn-head {
  position: sticky;
  top: 0;
  z-index: 1;
  flex: 0 0 auto;
  /* 高度 35 + 底边 1px = 参考图表头 36 */
  height: 35px;
  border-bottom: 1px solid var(--border-default, #e6e6e6);
  background: var(--bg-container, #f9f9f9);
  color: var(--text-secondary, #5b5f6d);
  font-size: 12px;
  white-space: nowrap;
  user-select: none;
}
.cn-head > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 100%;
  min-width: 0;
  padding-left: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cn-head > span:hover {
  background: var(--bg-hover, #efefef);
}
.cn-head .h-num {
  justify-content: flex-end;
  padding-left: 0;
  padding-right: 15px;
}
.cn-head .h-end .caret {
  margin-left: auto;
  margin-right: 20px;
}
.cn-head .h-end.h-num .caret {
  margin-left: 4px;
  margin-right: 6px;
}

/* 可点击排序（升 → 降 → 原序）；未排序灰向下，升序翻转向上并高亮，降序向下并高亮 */
.h-sort {
  cursor: pointer;
  outline: none;
}
.h-sort:focus-visible {
  outline: 2px solid var(--brand-500, #005a9e);
  outline-offset: -2px;
}
.caret {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: -3px;
  border-right: 1px solid var(--text-tertiary, #8e92a0);
  border-bottom: 1px solid var(--text-tertiary, #8e92a0);
  transform: rotate(45deg);
}
.caret.is-asc {
  margin-top: 3px;
  border-color: var(--brand-600, #005a9e);
  transform: rotate(225deg);
}
.caret.is-desc {
  border-color: var(--brand-600, #005a9e);
}

.cn-row {
  height: 27px;
  white-space: nowrap;
  cursor: default;
}
.cn-row:hover {
  background: var(--bg-hover, #f2f2f3);
}
.cn-row.is-busy {
  opacity: 0.6;
}
.cn-row > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cn-row .h-num {
  padding-right: 15px;
  text-align: right;
}
.c-proc {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-left: 0 !important;
  color: var(--text-primary, #1b1c22);
}
.c-ico {
  flex: none;
  color: var(--text-secondary, #5b5f6d);
}
.c-proc__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.c-pid {
  color: var(--text-tertiary, #8e92a0);
}
.c-laddr,
.c-proto,
.c-lport,
.c-raddr,
.c-rport {
  color: var(--text-primary, #1b1c22);
}
/* 协议列：IPv6 的小胶囊 v6 */
.c-proto {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.c-proto .v6 {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 6px;
  border: 1px solid #d6d6d6;
  border-radius: 8px;
  background: #f8f8f8;
  color: var(--text-primary, #1b1c22);
  font-size: 11px;
  font-style: normal;
  line-height: 1;
}

/* 状态列：圆点 + 文案（监听蓝 / 已连接绿 / UDP 灰点无文字 / 其它深灰） */
.c-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary, #1b1c22);
}
.c-state .dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-tertiary, #8e92a0);
}
.c-state.is-listen .dot {
  background: #0a8bbd;
}
.c-state.is-est .dot {
  background: var(--status-success, #1f9d55);
}
.c-state.is-other .dot {
  background: var(--text-secondary, #5b5f6d);
}
.c-state.is-idle {
  color: var(--text-tertiary, #8e92a0);
}
.c-state__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cn-empty {
  padding: 24px 12px;
  color: var(--text-tertiary, #8e92a0);
  font-size: 12px;
  text-align: center;
}

/* 底栏：左计数、右提示；无刷新 / 定时控件 */
.cn-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  /* 高度 26 + 顶边 1px = 参考图底栏 27 */
  height: 26px;
  padding: 0 12px;
  border-top: 1px solid var(--border-default, #e6e6e6);
  background: var(--bg-container, #f9f9f9);
  color: var(--text-secondary, #5b5f6d);
  font-size: 12px;
  white-space: nowrap;
}
.cn-foot__count {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cn-foot__hint {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
