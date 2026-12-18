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
import { computed, onBeforeUnmount, ref } from 'vue';
import { message } from '@repo/core';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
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

/** 底部系统读数：v0.8.0 线程 句柄 缓存 分页缓冲池 已运行 */
const sysStats = computed(() => {
  const s = props.hostStats || {};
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

/** 后端未提供的通道统一置灰并写明原因，不伪造成功 */
const NOT_SUPPORTED = '通道未提供';

const menuItems = computed<ReContextMenuItem[]>(() => {
  const row = menu.value.row;
  if (!row) return [];
  const running = stateOf(row) === 'running';
  const kind = startKindOf(row);
  const busy = !!props.busyKey && props.busyKey === serviceName(row);
  return [
    { label: '启动', icon: 'VideoPlay', disabled: running || busy, onClick: () => emit('start', row) },
    { label: '停止', icon: 'VideoPause', disabled: !running || busy, onClick: () => emit('stop', row) },
    { label: '重新启动', icon: 'RefreshRight', disabled: !running || busy, onClick: () => emit('restart', row) },
    { divider: true },
    { label: '启动类型：自动', checked: kind === 'auto', disabled: true, hint: NOT_SUPPORTED },
    { label: '启动类型：自动（延迟启动）', checked: kind === 'autoDelayed', disabled: true, hint: NOT_SUPPORTED },
    { label: '启动类型：手动', checked: kind === 'manual', disabled: true, hint: NOT_SUPPORTED },
    { label: '启动类型：禁用', checked: kind === 'disabled', disabled: true, hint: NOT_SUPPORTED },
    { divider: true },
    { label: '转到进程', icon: 'Connection', disabled: true, hint: '请在「进程」分区按 PID 检索' },
    { label: '打开文件位置', icon: 'FolderOpened', disabled: true, hint: NOT_SUPPORTED },
    {
      label: '复制', icon: 'CopyDocument',
      children: [
        { label: '复制服务名', onClick: () => copyText(serviceName(row), '服务名已复制') },
        { label: '复制显示名称', onClick: () => copyText(displayName(row), '名称已复制') },
        { label: '复制 PID', disabled: pidText(row) === '—', onClick: () => copyText(pidText(row), 'PID 已复制') },
      ],
    },
    { divider: true },
    { label: '删除', icon: 'Delete', danger: true, disabled: true, hint: NOT_SUPPORTED },
    { divider: true },
    { label: '置顶', icon: 'Top', disabled: true, hint: NOT_SUPPORTED },
    { label: '添加备注', icon: 'EditPen', disabled: true, hint: NOT_SUPPORTED },
  ];
});

function onRowDblClick(row: Record<string, any>): void {
  // 双击 = 启动/停止切换（Argus 行内同义），与右键菜单共用同一 emit
  if (stateOf(row) === 'running') emit('stop', row); else emit('start', row);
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
    <!-- 失败横幅（外壳错误块不带重试，这里只报告原因，刷新由推送驱动） -->
    <div v-if="error" class="svc-error" role="alert">{{ error }}</div>

    <!-- 六列表格 -->
    <div class="svc-table" role="table">
      <div class="svc-head" role="row">
        <span role="columnheader">服务</span>
        <span role="columnheader">名称</span>
        <span role="columnheader" class="num">PID</span>
        <span role="columnheader">状态</span>
        <span role="columnheader">启动类型</span>
        <span role="columnheader">描述</span>
      </div>
      <div class="svc-body" role="rowgroup">
        <div v-if="loading && !rows.length" class="svc-skeleton" aria-busy="true">
          <i v-for="n in 8" :key="n" />
        </div>
        <div
          v-for="row in rows"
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
        <span>{{ sysStats.version }}</span>
        <span>线程 {{ sysStats.threads }}</span>
        <span>句柄 {{ sysStats.handles }}</span>
        <span>缓存 {{ sysStats.cache }}</span>
        <span>分页缓冲池 {{ sysStats.pagefile }}</span>
        <span>已运行 {{ sysStats.uptime }}</span>
      </span>
    </footer>

    <Teleport to="body">
      <ReContextMenu
        v-if="menu.visible"
        :items="menuItems"
        :x="menu.x"
        :y="menu.y"
        @close="closeMenu"
      />
    </Teleport>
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
  color: var(--argus-ink);
  font-size: 13px;
  line-height: 1.4;
  background: var(--argus-window-bg);
}
.svc-error {
  margin: 8px 12px 0;
  padding: 6px 10px;
  border: 1px solid var(--argus-danger);
  border-radius: 6px;
  color: var(--argus-danger);
  font-size: 12px;
}

/* 列宽对齐 Argus：服务 220 / 名称 170 / PID 70 / 状态 110 / 启动类型 160 / 描述自适应 */
.svc-table {
  --svc-cols: 220px 170px 70px 110px 160px minmax(200px, 1fr);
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
.svc-head {
  position: sticky;
  top: 0;
  z-index: 1;
  height: 34px;
  background: var(--argus-layer-strong);
  border-bottom: 1px solid var(--argus-stroke);
  color: var(--argus-ink-2);
  font-size: 12px;
  white-space: nowrap;
}
.svc-row {
  height: 34px;
  border-bottom: 1px solid var(--argus-stroke);
  white-space: nowrap;
  cursor: default;
}
.svc-row:hover { background: var(--argus-hover); }
.svc-row.sel { background: var(--argus-hover); }
.svc-row.busy { opacity: 0.6; }
.svc-row > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.c-svc, .c-name, .c-start { color: var(--argus-ink); }
.c-desc { color: var(--argus-ink-2); }
.num { font-variant-numeric: tabular-nums; text-align: right; color: var(--argus-ink-2); }

/* 状态：圆点 + 文案（运行绿、停止灰、其它黄） */
.c-state { display: inline-flex; align-items: center; gap: 6px; }
.c-state .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--argus-ink-3); flex: none; }
.c-state.is-running .dot { background: var(--argus-net); }
.c-state.is-stopped .dot { background: var(--argus-ink-3); }
.c-state.is-other .dot { background: var(--argus-io); }
.c-state.is-running { color: var(--argus-ink); }

.svc-empty,
.svc-skeleton { padding: 24px 12px; color: var(--argus-ink-3); font-size: 12px; text-align: center; }
.svc-skeleton i { display: block; height: 28px; margin-bottom: 6px; border-radius: 6px; background: var(--argus-hover); }

/* 底栏：左计数、右系统读数；无刷新/定时控件 */
.svc-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 32px;
  padding: 0 12px;
  border-top: 1px solid var(--argus-stroke);
  background: var(--argus-layer-strong);
  color: var(--argus-ink-2);
  font-size: 12px;
  white-space: nowrap;
}
.foot-spacer { flex: 1 1 auto; }
.foot-sys { display: inline-flex; align-items: center; gap: 14px; color: var(--argus-ink-2); }
.foot-sys > span { font-variant-numeric: tabular-nums; }
</style>
