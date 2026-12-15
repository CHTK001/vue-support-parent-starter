<script setup lang="ts">
/**
 * 启动项分区 —— 登录 / 开机时自动运行的程序（对标任务管理器的「启动」页）。
 *
 * <p>数据全部来自目标机的真实来源：Windows 合并「注册表 Run 键 / 启动文件夹 / 带登录或开机
 * 触发器的计划任务」，Linux 取已启用的 systemd 服务与 {@code /etc/init.d} 脚本。组件自己按
 * {@code hostId} 拉数，不依赖父级预取——画像页新增分区时父级还没接线。</p>
 *
 * <p><b>状态三态而不是两态</b>：{@code enabled} 为 {@code null} 表示<b>该来源没有「启用 / 禁用」
 * 这个概念</b>（注册表 Run 项在 StartupApproved 里没有记录、init.d 脚本由 chkconfig 维护），
 * 显示「—」而不是「已禁用」；只有 {@code true} / {@code false} 才是目标机给出的真实状态。</p>
 *
 * @author CH
 * @since 4.0.0.60
 */
import { computed, onMounted, ref, watch } from 'vue';
import { message } from "@repo/core";
import ProfilePopout from './ProfilePopout.vue';
import { fetchStartupItems, setStartupItemEnabled, type StartupItem } from '../../api/hostProfile';
import ReContextMenu, { type ReContextMenuItem } from "@repo/ui/re-context-menu";
import { copyText, useRowContextMenu } from "./useRowContextMenu";

interface Props {
  /** 主机 id（组件自己取数） */
  hostId: number | string;
}

const props = defineProps<Props>();

/** 状态筛选：全部 / 已启用 / 已禁用 */
const FILTER_OPTIONS: { label: string; value: string }[] = [
  { label: '全部', value: 'all' },
  { label: '已启用', value: 'on' },
  { label: '已禁用', value: 'off' },
];

/** 聚合条单元格 */
interface StripCell {
  label: string;
  value: string;
  icon: string;
  sub?: string;
}

/** 启动项原始行（后端顺序即来源顺序） */
const rows = ref<StartupItem[]>([]);
/** 搜索关键字（本地过滤，不打后端） */
const keyword = ref('');
/** 状态筛选 */
const filter = ref('all');
/** 请求在途 */
const loading = ref(false);
/** 首载是否已完成（含失败）：用来区分「还没拉过」与「确实为空」 */
const bootstrapped = ref(false);
/** 失败原因（保留旧行时挂在列表上方，不清空数据） */
const error = ref('');
/** 正在切换的启动项键（行内按钮 loading / 互斥） */
const busyKey = ref('');
/** 放大弹窗 */
const popout = ref(false);

/* ==================== 行右键菜单 ==================== */

const { menu: stMenu, open: openStMenu, close: closeStMenu } = useRowContextMenu<StartupItem>();

/** 菜单项：启用/禁用文案随当前状态翻转，缺字段的复制项直接灰掉 */
const stMenuItems = computed<ReContextMenuItem[]>(() => {
  const row = stMenu.row;
  const enable = row ? toggleToEnabled(row) : false;
  return [
    {
      label: enable ? "启用" : "禁用",
      icon: enable ? "VideoPlay" : "VideoPause",
      disabled: !row || (!!busyKey.value && busyKey.value !== rowKey(row as StartupItem)),
      hint: enable ? "随登录 / 开机自动启动" : "不再自动启动",
      title: row ? toggleTip(row) : undefined,
      command: "toggle",
    },
    { separator: true },
    {
      label: "复制",
      icon: "CopyDocument",
      disabled: !row,
      children: [
        { label: "名称", command: "copy-name", disabled: !row?.name },
        { label: "命令 / 路径", command: "copy-command", disabled: !row?.command },
        { label: "来源", command: "copy-source", disabled: !row?.source },
      ],
    },
    { separator: true },
    { label: "刷新", icon: "Refresh", command: "refresh" },
  ];
});

/** 菜单命令分发 */
function onStMenuSelect(command: string): void {
  const target = stMenu.row;
  closeStMenu();
  if (!target) return;
  if (command === "toggle") {
    toggle(target);
    return;
  }
  if (command === "refresh") {
    void load();
    return;
  }
  const map: Record<string, { text: string; label: string }> = {
    "copy-name": { text: String(target.name ?? ""), label: "名称" },
    "copy-command": { text: String(target.command ?? ""), label: "命令 / 路径" },
    "copy-source": { text: String(target.source ?? ""), label: "来源" },
  };
  const hit = map[command];
  if (!hit) return;
  void (async () => {
    const ok = await copyText(hit.text);
    if (ok) message.success(`${hit.label}已复制`);
    else message.warning(`${hit.label}为空或复制失败`);
  })();
}

const hostIdNum = computed(() => {
  const value = Number(props.hostId);
  return Number.isFinite(value) && value > 0 ? value : 0;
});

/** 行的稳定键：同名项可能同时出现在注册表与计划任务里，必须带上来源与位置 */
function rowKey(row: StartupItem): string {
  return `${row.source || ''}|${row.location || ''}|${row.name || ''}`;
}

/** 按状态 + 关键字过滤后的行 */
const filtered = computed<StartupItem[]>(() => {
  const kw = keyword.value.trim().toLowerCase();
  return rows.value.filter(row => {
    if (filter.value === 'on' && row.enabled !== true) return false;
    if (filter.value === 'off' && row.enabled !== false) return false;
    if (!kw) return true;
    return [row.name, row.command, row.source, row.location]
      .some(value => String(value ?? '').toLowerCase().includes(kw));
  });
});

/** 聚合条数字（全部来自真实行，失败时不显示 0） */
const strip = computed<StripCell[]>(() => {
  const total = rows.value.length;
  const on = rows.value.filter(row => row.enabled === true).length;
  const off = rows.value.filter(row => row.enabled === false).length;
  const unknown = total - on - off;
  return [
    { label: '启动项', value: bootstrapped.value && !error.value ? `${total} 项` : '—', icon: 'Collection',
      sub: total ? '注册表 / 启动文件夹 / 计划任务 / 服务' : '' },
    { label: '已启用', value: bootstrapped.value && !error.value ? `${on} 项` : '—', icon: 'VideoPlay' },
    { label: '已禁用', value: bootstrapped.value && !error.value ? `${off} 项` : '—', icon: 'VideoPause' },
    { label: '状态未知', value: bootstrapped.value && !error.value ? `${unknown} 项` : '—', icon: 'QuestionFilled',
      sub: unknown ? '该来源没有启用状态记录' : '' },
  ];
});

/** 状态展示文案 */
function statusText(row: StartupItem): string {
  if (row.enabled === true) return '已启用';
  if (row.enabled === false) return '已禁用';
  return '—';
}

/** 状态语义色 */
function statusTone(row: StartupItem): 'ok' | 'mute' | 'warn' {
  if (row.enabled === true) return 'ok';
  if (row.enabled === false) return 'warn';
  return 'mute';
}

/** 状态文案的悬浮说明（null 时说明「为什么是 —」） */
function statusTip(row: StartupItem): string {
  if (row.enabled === true) return '随登录 / 开机自动启动';
  if (row.enabled === false) return '已被停用，不会随登录 / 开机启动';
  return '目标机没有该启动项的启用状态记录（该来源本身不记录启用位）';
}

/** 作用域展示文案 */
function scopeText(row: StartupItem): string {
  const scope = String(row.scope ?? '').toLowerCase();
  if (scope === 'user') return '当前用户';
  if (scope === 'system') return '系统';
  return '—';
}

/** 空串 / null 统一显示占位，不编造内容 */
function display(value: unknown): string {
  const text = value == null ? '' : String(value).trim();
  return text || '—';
}

/** 行内按钮：是否处于「禁用」方向（true 已启用或状态未知 → 提供禁用；false → 提供启用） */
function toggleToEnabled(row: StartupItem): boolean {
  return row.enabled === false;
}

/** 行内按钮的提示语 */
function toggleTip(row: StartupItem): string {
  if (row.enabled === false) return '启用（恢复随登录 / 开机自动启动）';
  if (row.enabled === null) return '禁用（该来源没有启用状态记录，将写入停用记录）';
  return '禁用（不再随登录 / 开机自动启动）';
}

/** 拉取启动项：失败保留旧数据，错误挂在列表上方 */
async function load(): Promise<void> {
  if (!hostIdNum.value) {
    error.value = '缺少主机标识，无法读取启动项';
    bootstrapped.value = true;
    return;
  }
  loading.value = true;
  try {
    const data = await fetchStartupItems(hostIdNum.value);
    rows.value = Array.isArray(data) ? data : [];
    error.value = '';
  } catch (e) {
    // 失败原因可能是网络层（没有 message），给可读回退而不是 undefined
    error.value = String((e as Error)?.message || '').trim() || '网络异常或服务暂不可用';
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

/** 启用 / 禁用：成功后重新拉取，以后端回读的真实状态为准 */
async function toggle(row: StartupItem): Promise<void> {
  const key = rowKey(row);
  if (!hostIdNum.value || busyKey.value) return;
  const next = toggleToEnabled(row);
  busyKey.value = key;
  try {
    const text = await setStartupItemEnabled(hostIdNum.value, row, next);
    message.success(String(text || '').trim() || `${row.name} 已${next ? '启用' : '禁用'}`);
    await load();
  } catch (e) {
    message.error(String((e as Error)?.message || '').trim() || '操作失败，目标机状态未改变');
  } finally {
    busyKey.value = '';
  }
}

onMounted(load);
watch(() => props.hostId, () => { bootstrapped.value = false; void load(); });
</script>

<template>
  <div class="st">
    <!-- 聚合条：先看数字（取不到真实值时显示 —，不显示 0） -->
    <div class="pf-strip">
      <div v-for="item in strip" :key="item.label" class="pf-stat">
        <span class="pf-stat-l"><ReIcon :name="item.icon" :size="13" />{{ item.label }}</span>
        <span class="pf-stat-v">{{ item.value }}</span>
        <span v-if="item.sub" class="pf-stat-s">{{ item.sub }}</span>
      </div>
    </div>

    <!-- 工具条：搜索 + 状态筛选 + 刷新 + 放大 -->
    <div class="st-bar">
      <span class="st-count">
        <ReIcon name="Collection" :size="14" />
        共 {{ filtered.length }} 项<template v-if="keyword.trim()">（已按关键字过滤）</template>
      </span>
      <div class="st-tools">
        <ReInput
          v-model="keyword"
          class="st-search"
          placeholder="名称 / 命令 / 来源 / 位置"
          clearable
          aria-label="搜索启动项"
        />
        <ReSegmented v-model="filter" :options="FILTER_OPTIONS" aria-label="启动项状态筛选" />
        <ReButton
          icon="Refresh"
          layout="square"
          :disabled="loading"
          :title="loading ? '刷新中…' : '刷新'"
          tip="刷新"
          aria-label="刷新启动项"
          @click="load()"
        />
        <ProfilePopout
          v-model="popout"
          title="启动项"
          width="1180px"
          tip="放大查看启动项"
          :disabled="!filtered.length"
        >
          <div class="st-pop">
            <div class="st-grid st-grid--pop">
              <div class="st-head" role="row">
                <span role="columnheader">名称</span>
                <span role="columnheader">发布者</span>
                <span role="columnheader">状态</span>
                <span role="columnheader">来源</span>
                <span role="columnheader">命令</span>
                <span role="columnheader">操作</span>
              </div>
              <div v-for="row in filtered" :key="`pop-${rowKey(row)}`" class="st-row" role="row">
                <span class="st-name" :title="display(row.name)">{{ display(row.name) }}</span>
                <span class="st-publisher" title="发布者：通道未提供">—</span>
                <span :class="['st-state', `is-${statusTone(row)}`]" :title="statusTip(row)">{{ statusText(row) }}</span>
                <span class="st-src">{{ display(row.source) }}</span>
                <span class="st-cmd" :title="display(row.command)">{{ display(row.command) }}</span>
                <span class="st-ops">
                  <ReButton
                    layout="square"
                    :type="toggleToEnabled(row) ? 'success' : 'danger'"
                    :icon="toggleToEnabled(row) ? 'VideoPlay' : 'VideoPause'"
                    :tip="toggleTip(row)"
                    :aria-label="`${toggleToEnabled(row) ? '启用' : '禁用'} ${row.name}`"
                    :loading="busyKey === rowKey(row)"
                    :disabled="!!busyKey && busyKey !== rowKey(row)"
                    @click="toggle(row)"
                  />
                </span>
              </div>
            </div>
            <p class="st-pop__note">
              <ReIcon name="InfoFilled" :size="14" />
              数据来自目标机真实来源；注册表与启动文件夹项的启用状态取 StartupApproved 记录，没有记录时显示「—」。
            </p>
          </div>
        </ProfilePopout>
      </div>
    </div>

    <!-- 首载骨架 -->
    <div v-if="loading && !rows.length" class="st-skeleton" role="status" aria-busy="true">
      <div v-for="n in 6" :key="n" class="st-skeleton__row">
        <i /><i /><i /><i />
      </div>
      <p class="st-skeleton__hint">正在读取目标机启动项…</p>
    </div>

    <!-- 首载失败：真实原因 + 重试 -->
    <div v-else-if="error && !rows.length" class="pf-error">
      <b class="pf-error-title"><ReIcon name="Warning" :size="16" />读取启动项失败</b>
      <span class="pf-error-text">{{ error }}</span>
      <div class="st-error-actions">
        <ReButton icon="Refresh" :loading="loading" @click="load()">重试</ReButton>
      </div>
    </div>

    <template v-else>
      <!-- 刷新失败但手上还有旧数据：错误挂在上方，数据继续显示 -->
      <div v-if="error" class="pf-error">
        <b class="pf-error-title"><ReIcon name="Warning" :size="16" />刷新失败</b>
        <span class="pf-error-text">{{ error }}（下方为上次成功读取的数据）</span>
      </div>

      <div v-if="!filtered.length" class="pf-empty">
        <ReIcon :name="keyword.trim() || filter !== 'all' ? 'Search' : 'Collection'" :size="28" />
        <span>
          {{ rows.length
            ? (keyword.trim() || filter !== 'all' ? '当前筛选条件未命中任何启动项' : '该主机没有可见的启动项')
            : '该主机未上报启动项' }}
        </span>
        <small>{{ rows.length ? '调整筛选或清空关键字后重试' : '可刷新重试，或检查该主机的采集通道' }}</small>
      </div>

      <div v-else class="st-grid" role="table" aria-label="启动项列表">
        <div class="st-head" role="row">
          <span role="columnheader">名称</span>
          <span role="columnheader">发布者</span>
          <span role="columnheader">状态</span>
          <span role="columnheader">来源</span>
          <span role="columnheader">命令</span>
          <span role="columnheader">操作</span>
        </div>
        <div v-for="row in filtered" :key="rowKey(row)" class="st-row" role="row" @contextmenu.prevent="openStMenu($event, row)">
          <span class="st-name" :title="display(row.name)">{{ display(row.name) }}</span>
          <span class="st-publisher" title="发布者：通道未提供">—</span>
          <span :class="['st-state', `is-${statusTone(row)}`]" :title="statusTip(row)">{{ statusText(row) }}</span>
          <span class="st-src">{{ display(row.source) }}</span>
          <span class="st-cmd" :title="display(row.command)">{{ display(row.command) }}</span>
          <span class="st-ops">
            <ReButton
              layout="square"
              :type="toggleToEnabled(row) ? 'success' : 'danger'"
              :icon="toggleToEnabled(row) ? 'VideoPlay' : 'VideoPause'"
              :tip="toggleTip(row)"
              :aria-label="`${toggleToEnabled(row) ? '启用' : '禁用'} ${row.name}`"
              :loading="busyKey === rowKey(row)"
              :disabled="!!busyKey && busyKey !== rowKey(row)"
              @click="toggle(row)"
            />
          </span>
        </div>
      </div>
    </template>

    <!-- 行右键菜单：启用 / 禁用 + 复制来源信息 -->
    <ReContextMenu
      :items="stMenuItems"
      :visible="stMenu.visible"
      :x="stMenu.x"
      :y="stMenu.y"
      title="启动项"
      @select="onStMenuSelect"
      @close="closeStMenu"
    />
  </div>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.st {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}
.st-bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: nowrap;
  flex-shrink: 0;
  margin-bottom: var(--space-2);
}
.st-count {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}
.st-tools {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: nowrap;
  margin-left: auto;
}
.st-search {
  width: 220px;
  flex-shrink: 0;
}

/* 列表：表头 + 行共用同一套列宽，窄屏横向滚动而不是挤成一团 */
.st-grid {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}
.st-head,
.st-row {
  display: grid;
  grid-template-columns: minmax(160px, 360px) minmax(100px, 280px) 96px minmax(100px, 280px) minmax(240px, 1fr) 64px;
  align-items: center;
  column-gap: 0;
  min-width: 720px;
  padding: 0 10px;
}
.st-head {
  position: sticky;
  top: 0;
  z-index: 1;
  min-height: 34px;
  border-bottom: 1px solid var(--border-default);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-tertiary);
}
.st-head > span:last-child,
.st-ops {
  justify-self: end;
}
.st-row {
  height: 30px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
  transition: background-color var(--duration-fast) var(--ease-out);
}
.st-publisher {
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.st-row:last-child {
  border-bottom: 0;
}
.st-row:hover {
  background: var(--bg-hover);
}
.st-name {
  font-weight: 500;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.st-cmd {
  font-family: var(--font-family-mono);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.st-src,
.st-scope {
  overflow-wrap: anywhere;
}
.st-state {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.st-state.is-ok {
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
  border-color: var(--sev-p3-border);
}
.st-state.is-warn {
  color: var(--sev-p2-text);
  background: var(--sev-p2-bg);
  border-color: var(--sev-p2-border);
}
.st-state.is-mute {
  color: var(--text-tertiary);
}

/* 首载骨架：与真实行同一套几何，只用独立类名区分 */
.st-skeleton {
  flex: 1 1 auto;
  min-height: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}
.st-skeleton__row {
  display: grid;
  grid-template-columns: 1.1fr 2fr 130px 84px;
  gap: var(--space-3);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--border-subtle);
}
.st-skeleton__row i {
  display: block;
  height: 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  animation: st-pulse 1.4s var(--ease-out) infinite;
}
.st-skeleton__row i:nth-child(2) {
  animation-delay: 0.12s;
}
.st-skeleton__row i:nth-child(3) {
  animation-delay: 0.24s;
}
.st-skeleton__row i:nth-child(4) {
  animation-delay: 0.36s;
}
.st-skeleton__hint {
  margin: var(--space-3) 0 0;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
@keyframes st-pulse {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 1;
  }
}
.st-error-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

/* 放大弹窗 */
.st-pop {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  max-height: 70vh;
}
.st-grid--pop {
  max-height: none;
}
.st-pop__note {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  font-size: var(--font-size-caption);
  line-height: 1.8;
  color: var(--text-tertiary);
}
.st-pop__note > :first-child {
  flex: none;
  margin-top: 3px;
}

@media (max-width: 900px) {
  .st-bar {
    flex-wrap: wrap;
  }
  .st-tools {
    flex-wrap: wrap;
    margin-left: 0;
  }
  .st-search {
    width: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .st-skeleton__row i {
    animation: none;
  }
  .st-row {
    transition: none;
  }
}
</style>
