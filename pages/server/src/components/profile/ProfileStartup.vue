<script setup lang="ts">
/**
 * 启动项分区 —— 按参考图（Windows 启动项管理器）像素级复刻。
 *
 * <p>结构：</p>
 * <ul>
 *   <li>表头五列：名称 / 发布者 / 状态 / 位置 / 命令；五列全部可点击排序（升 → 降 → 原序）；</li>
 *   <li>行高 27，名称前 14px 图标位，名称后「文件不存在」徽标；</li>
 *   <li>状态列为 25×14 开关（开 #005A9E / 关 #8E92A0）+「已启用 / 已禁用」；</li>
 *   <li>底栏左侧「已启用 N / 共 M 项」，右侧管理员提示；</li>
 *   <li>行右键：禁用 / 启用 · 打开文件位置 · 复制 ▸ · 删除 · 置顶 · 添加备注。</li>
 * </ul>
 *
 * <p>不保留前端刷新按钮与轮询：数据由画像页的 SSE 分区推送（后台时间轮 host-section）实时覆盖，
 * 组件只消费父级传入的 rows；启用 / 禁用写成功后 emit('refresh') 让父级回读一次真实状态。</p>
 *
 * <p>启用位口径：{@code enabled === false} 才是已禁用；{@code true} 是已启用；{@code null}
 * 表示目标机在 StartupApproved 里没有登记（Windows 此时按默认随登录启动），界面按已启用显示。</p>
 *
 * <p>后端没有的能力（删除、置顶、备注）在菜单里置灰并写明原因，不伪造。</p>
 */
import { computed, ref } from 'vue';
import { message } from '@repo/core';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import { setStartupItemEnabled, type StartupItem } from '../../api/hostProfile';
import { copyText, useRowContextMenu } from './useRowContextMenu';

type Row = Record<string, any>;

interface Props {
  /** 启动项行（父级从分区接口 / host-section 推送得到） */
  rows: Row[];
  /** 主机 id（启用 / 禁用写接口用） */
  hostId?: number;
  /** 关键字（仅用于空表文案） */
  keyword?: string;
  loading?: boolean;
  error?: string;
}
const props = withDefaults(defineProps<Props>(), {
  hostId: undefined, keyword: '', loading: false, error: '',
});

const emit = defineEmits<{
  (e: 'refresh'): void;
  (e: 'open-location', path: string): void;
}>();

/* ==================== 取值口径 ==================== */

/** 行稳定键：同名项可能同时出现在注册表与计划任务里，带上来源与位置 */
function rowKey(row: Row): string {
  return `${row.name ?? ''}|${row.source ?? ''}|${row.location ?? ''}`;
}

/** 是否已启用：false 才是禁用；true / null（无 StartupApproved 记录，Windows 默认随登录启动）都按已启用 */
function isEnabled(row: Row): boolean {
  return row.enabled !== false;
}

/** 状态悬浮说明 */
function statusTip(row: Row): string {
  if (row.enabled === false) return '已禁用：不会随登录 / 开机启动';
  if (row.enabled === null || row.enabled === undefined) {
    return '系统未登记启用位，按默认（随登录启动）显示为已启用';
  }
  return '已启用：随登录 / 开机启动';
}

const nameText = (row: Row): string => String(row.name ?? '').trim() || '—';
const publisherText = (row: Row): string => String(row.publisher ?? '').trim() || '—';
const commandText = (row: Row): string => String(row.command ?? '').trim() || '—';
const isFileMissing = (row: Row): boolean => row.fileMissing === true;

/** 「位置」列文案：把来源 / 作用域翻成参考图的中文口径 */
function locationLabel(row: Row): string {
  const source = String(row.source ?? '').trim();
  const scope = String(row.scope ?? '').trim().toLowerCase();
  const raw = String(row.location ?? '').toUpperCase();
  if (source.includes('注册表')) {
    const allUsers = source.includes('系统') || raw.startsWith('HKLM');
    if (!allUsers) return '注册表（当前用户）';
    const is32 = source.includes('32') || raw.includes('WOW6432NODE');
    return is32 ? '注册表（所有用户，32 位）' : '注册表（所有用户）';
  }
  if (source.includes('启动文件夹')) {
    return scope === 'system' ? '启动文件夹（所有用户）' : '启动文件夹（当前用户）';
  }
  if (source.includes('计划任务')) {
    return scope === 'system' ? '计划任务（SYSTEM）' : '计划任务（当前用户）';
  }
  return source || '—';
}

/** 取命令里的首个可执行文件路径（兼容带引号路径） */
function executablePath(row: Row): string {
  const cmd = String(row.command ?? '').trim();
  if (!cmd) return '';
  const m = cmd.match(/^"([^"]+)"/) ?? cmd.match(/^([^\s"]+)/);
  return m ? m[1] : '';
}

/** 可执行文件所在目录；相对命令 / 空命令返回空串（不猜测） */
function locationDir(row: Row): string {
  const p = executablePath(row);
  if (!p) return '';
  if (!/^[A-Za-z]:[\\/]/.test(p) && !p.startsWith('/')) return '';
  const idx = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  return idx > 0 ? p.slice(0, idx) : '';
}

/** 底栏计数：已启用 = enabled 不为 false 的行 */
const enabledCount = computed(() => props.rows.filter(r => isEnabled(r)).length);
const total = computed(() => props.rows.length);

/* ==================== 表头排序（五列全部可排，三态：升 → 降 → 原序） ==================== */

type SortKey = 'name' | 'publisher' | 'state' | 'location' | 'command';
type SortDir = 'asc' | 'desc' | '';

const sortKey = ref<SortKey | ''>('');
const sortDir = ref<SortDir>('');

/** 各列的排序取值：文本列按中文排序规则，状态列按 禁用(0) / 已启用(1) */
const SORT_VALUE: Record<SortKey, (row: Row) => string | number> = {
  name: r => nameText(r).toLowerCase(),
  publisher: r => publisherText(r).toLowerCase(),
  state: r => (isEnabled(r) ? 1 : 0),
  location: r => locationLabel(r).toLowerCase(),
  command: r => commandText(r).toLowerCase(),
};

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
  // 第三次点击：恢复后端原始顺序
  sortKey.value = '';
  sortDir.value = '';
}

const sortedRows = computed<Row[]>(() => {
  if (!sortKey.value || !sortDir.value) return props.rows;
  const get = SORT_VALUE[sortKey.value];
  const dir = sortDir.value === 'asc' ? 1 : -1;
  return [...props.rows].sort((a, b) => {
    const av = get(a);
    const bv = get(b);
    const cmp = typeof av === 'number' && typeof bv === 'number'
      ? av - bv
      : String(av).localeCompare(String(bv), 'zh-CN');
    return cmp * dir;
  });
});

/** 某列当前的排序方向（未排序列为空串） */
function sortState(key: SortKey): SortDir {
  return sortKey.value === key ? sortDir.value : '';
}

/** 无障碍 aria-sort 取值 */
function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  const s = sortState(key);
  return s === 'asc' ? 'ascending' : s === 'desc' ? 'descending' : 'none';
}

/* ==================== 启用 / 禁用 ==================== */

const busyKey = ref('');

async function toggle(row: Row): Promise<void> {
  const hostId = Number(props.hostId);
  if (!Number.isFinite(hostId) || hostId <= 0 || busyKey.value) return;
  const key = rowKey(row);
  const next = !isEnabled(row);
  busyKey.value = key;
  try {
    // 后端返回 HostActionVO（{ success, message }），旧接口声明成 string；两种形态都兼容
    const res: any = await setStartupItemEnabled(hostId, row as StartupItem, next);
    const text = typeof res === 'string' ? res.trim() : String(res?.message ?? '').trim();
    message.success(text || `${nameText(row)} 已${next ? '启用' : '禁用'}`);
    // 写后由父级回读一次真实状态；后续实时变化由后台时间轮的 host-section 推送覆盖
    emit('refresh');
  } catch (e) {
    message.error(String((e as Error)?.message || '').trim() || '操作失败，目标机状态未改变');
  } finally {
    busyKey.value = '';
  }
}

/* ==================== 行右键菜单（对齐参考图） ==================== */

const { menu, open: openMenu, close: closeMenu } = useRowContextMenu<Row>();

const menuItems = computed<ReContextMenuItem[]>(() => {
  const row = menu.row;
  if (!row) return [];
  const on = isEnabled(row);
  const busy = !!busyKey.value && busyKey.value === rowKey(row);
  const dir = locationDir(row);
  return [
    {
      label: on ? '禁用' : '启用',
      icon: on ? 'VideoPause' : 'VideoPlay',
      command: 'toggle',
      disabled: busy,
      title: on ? '不再随登录 / 开机自动启动' : '恢复随登录 / 开机自动启动',
    },
    {
      label: '打开文件位置',
      icon: 'FolderOpened',
      command: 'open-location',
      disabled: !dir,
      title: dir ? `在文件管理中打开 ${dir}` : '无法从命令解析出所在目录',
    },
    {
      label: '复制',
      icon: 'CopyDocument',
      children: [
        { label: '名称', command: 'copy-name', disabled: nameText(row) === '—' },
        { label: '命令', command: 'copy-command', disabled: commandText(row) === '—' },
        { label: '位置', command: 'copy-location' },
      ],
    },
    { separator: true },
    {
      label: '删除',
      icon: 'Delete',
      danger: true,
      command: 'delete',
      disabled: true,
      title: '当前通道未提供删除启动项的能力',
    },
    { separator: true },
    {
      label: '置顶',
      icon: 'Top',
      command: 'pin',
      disabled: true,
      title: '当前通道未提供置顶启动项的能力',
    },
    {
      label: '添加备注',
      icon: 'EditPen',
      command: 'note',
      disabled: true,
      title: '当前通道未提供启动项备注的能力',
    },
  ];
});

function onMenuSelect(command: string): void {
  const row = menu.row;
  closeMenu();
  if (!row) return;
  if (command === 'toggle') {
    void toggle(row);
    return;
  }
  if (command === 'open-location') {
    const dir = locationDir(row);
    if (dir) emit('open-location', dir);
    return;
  }
  const map: Record<string, { text: string; label: string }> = {
    'copy-name': { text: nameText(row), label: '名称' },
    'copy-command': { text: commandText(row), label: '命令' },
    'copy-location': { text: locationLabel(row), label: '位置' },
  };
  const hit = map[command];
  if (!hit) return;
  void (async () => {
    const ok = await copyText(hit.text);
    if (ok) message.success(`${hit.label}已复制`);
    else message.warning(`${hit.label}为空或复制失败`);
  })();
}
</script>

<template>
  <div class="st">
    <!-- 失败横幅：只报告原因；刷新由实时推送驱动，页面没有刷新按钮 -->
    <div v-if="error" class="st-error" role="alert">{{ error }}</div>

    <!-- 五列表格 -->
    <div class="st-table" role="table" aria-label="启动项列表">
      <div class="st-head" role="row">
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('name')"
          tabindex="0"
          @click="toggleSort('name')"
          @keydown.enter.prevent="toggleSort('name')"
          @keydown.space.prevent="toggleSort('name')"
        >名称<i class="caret" :class="`is-${sortState('name') || 'none'}`" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('publisher')"
          tabindex="0"
          @click="toggleSort('publisher')"
          @keydown.enter.prevent="toggleSort('publisher')"
          @keydown.space.prevent="toggleSort('publisher')"
        >发布者<i class="caret" :class="`is-${sortState('publisher') || 'none'}`" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('state')"
          tabindex="0"
          @click="toggleSort('state')"
          @keydown.enter.prevent="toggleSort('state')"
          @keydown.space.prevent="toggleSort('state')"
        >状态<i class="caret" :class="`is-${sortState('state') || 'none'}`" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-loc h-sort"
          :aria-sort="ariaSort('location')"
          tabindex="0"
          @click="toggleSort('location')"
          @keydown.enter.prevent="toggleSort('location')"
          @keydown.space.prevent="toggleSort('location')"
        >位置<i class="caret caret--end" :class="`is-${sortState('location') || 'none'}`" aria-hidden="true" /></span>
        <span
          role="columnheader"
          class="h-sort"
          :aria-sort="ariaSort('command')"
          tabindex="0"
          @click="toggleSort('command')"
          @keydown.enter.prevent="toggleSort('command')"
          @keydown.space.prevent="toggleSort('command')"
        >命令<i class="caret" :class="`is-${sortState('command') || 'none'}`" aria-hidden="true" /></span>
      </div>
      <div class="st-body" role="rowgroup">
        <template v-if="rows.length">
          <div
            v-for="row in sortedRows"
            :key="rowKey(row)"
            class="st-row"
            :class="{ 'is-busy': !!busyKey && busyKey === rowKey(row) }"
            role="row"
            @contextmenu.prevent.stop="openMenu($event, row)"
          >
            <span class="c-name" :title="nameText(row)">
              <ReIcon name="Monitor" :size="14" class="c-ico" />
              <span class="c-name__text">{{ nameText(row) }}</span>
              <span v-if="isFileMissing(row)" class="c-missing" title="命令指向的程序文件在目标机上不存在">文件不存在</span>
            </span>
            <span class="c-pub" :title="publisherText(row)">{{ publisherText(row) }}</span>
            <span class="c-state" :title="statusTip(row)">
              <button
                type="button"
                role="switch"
                class="sw"
                :class="{ 'is-on': isEnabled(row) }"
                :aria-checked="isEnabled(row)"
                :aria-label="`${isEnabled(row) ? '禁用' : '启用'} ${nameText(row)}`"
                :disabled="!!busyKey"
                @click.stop="toggle(row)"
              ><i class="sw-knob" /></button>
              <span class="c-state__text" :class="{ 'is-off': !isEnabled(row) }">{{ isEnabled(row) ? '已启用' : '已禁用' }}</span>
            </span>
            <span class="c-loc" :title="locationLabel(row)">{{ locationLabel(row) }}</span>
            <span class="c-cmd" :title="commandText(row)">{{ commandText(row) }}</span>
          </div>
        </template>
        <div v-else-if="loading" class="st-empty" aria-busy="true">正在读取启动项…</div>
        <div v-else class="st-empty">{{ keyword ? '没有匹配的启动项' : '该主机未上报启动项' }}</div>
      </div>
    </div>

    <!-- 底栏：左计数、右管理员提示（无刷新 / 定时控件：节奏由后台时间轮推送决定） -->
    <footer class="st-foot">
      <span class="st-foot__count">已启用 {{ enabledCount }} / 共 {{ total }} 项</span>
      <span class="st-foot__hint">禁用后可重新启用。更改“所有用户”的启动项需要管理员权限。</span>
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
/* 尺寸 / 颜色按参考图取样：表头 36、行高 27、开关 25×14、12~13px 正文、底栏 27。 */
.st {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  color: var(--text-primary, #1b1c22);
  font-size: 13px;
  line-height: 1.4;
  background: var(--bg-container, #f9f9f9);
}
.st-error {
  margin: 8px 12px 0;
  padding: 6px 10px;
  border: 1px solid var(--status-danger, #c42b1c);
  border-radius: 6px;
  color: var(--status-danger, #c42b1c);
  font-size: 12px;
}

/* 五列表格：名称 / 发布者 / 状态 / 位置 / 命令；窄屏横向滚动不挤压 */
.st-table {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}
.st-head,
.st-row {
  display: grid;
  /* 列宽按参考图实测（内容宽 1820 时列起点 10 / 254 / 499 / 600 / 780）：244 : 245 : 100 : 180 : 1040 */
  grid-template-columns: minmax(150px, 244fr) minmax(140px, 245fr) 100px 180px minmax(220px, 1040fr);
  align-items: center;
  column-gap: 0;
  min-width: 760px;
  padding: 0 10px;
}
.st-head {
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
.st-head > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 100%;
  min-width: 0;
  padding-left: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.st-head > span:hover {
  background: var(--bg-hover, #efefef);
}
/* 表头五列都可点击排序（升 → 降 → 原序），方向指示用原图的细 V 形箭头 */
.h-sort {
  cursor: pointer;
  outline: none;
}
.h-sort:focus-visible {
  outline: 2px solid var(--brand-500, #005a9e);
  outline-offset: -2px;
}
/* 未排序：灰色向下；升序：翻转为向上并高亮；降序：向下并高亮 */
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
.caret--end {
  margin-left: auto;
  margin-right: 20px;
}

.st-row {
  height: 27px;
  white-space: nowrap;
  cursor: default;
}
.st-row:hover {
  background: var(--bg-hover, #f2f2f3);
}
.st-row.is-busy {
  opacity: 0.6;
}
.st-row > span {
  min-width: 0;
}

/* 名称列：14px 图标位 + 名称 + 「文件不存在」徽标 */
.c-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary, #1b1c22);
  overflow: hidden;
}
.c-ico {
  flex: none;
  color: var(--text-secondary, #5b5f6d);
}
.c-name__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.c-missing {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 6px;
  border: 1px solid #dbb370;
  border-radius: 5px;
  background: transparent;
  color: #c27a00;
  font-size: 11px;
  line-height: 1;
}
.c-pub,
.c-loc,
.c-cmd {
  color: var(--text-tertiary, #8e92a0);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 状态列：25×14 开关 + 文案（已启用深色 / 已禁用灰色） */
.c-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.sw {
  position: relative;
  flex: none;
  width: 25px;
  height: 14px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: var(--text-tertiary, #8e92a0);
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.sw.is-on {
  background: #005a9e;
}
.sw:disabled {
  cursor: default;
  opacity: 0.7;
}
.sw-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #f3f3f3;
  transition: transform 0.15s ease;
}
.sw.is-on .sw-knob {
  transform: translateX(10px);
}
.c-state__text {
  min-width: 0;
  color: var(--text-primary, #1b1c22);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.c-state__text.is-off {
  color: var(--text-tertiary, #8e92a0);
}

.st-empty {
  padding: 24px 12px;
  color: var(--text-tertiary, #8e92a0);
  font-size: 12px;
  text-align: center;
}

/* 底栏：左计数、右管理员提示；无刷新 / 定时控件 */
.st-foot {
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
.st-foot__count {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.st-foot__hint {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (prefers-reduced-motion: reduce) {
  .sw,
  .sw-knob {
    transition: none;
  }
}
</style>
