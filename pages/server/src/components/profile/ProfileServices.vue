<script setup lang="ts">
/**
 * 服务分区 —— Argus 任务管理器「服务」页形态：工具栏 + 栅格行列表 + 右侧详情。
 *
 * <p>顶部工具栏由外壳提供关键词搜索与刷新，「状态快捷筛选（全部 / 运行中 / 已停止）」与
 * 「放大查看」由本分区补在 #tools 插槽里。主列表用与 {@code ProfileProcesses} 同一套自定义栅格行
 * （{@code .svc-head} / {@code .svc-main} 共用 {@code --svc-cols}）：名称 / 显示名称 / PID / 状态 /
 * 启动类型 / 描述（超出省略，hover 用 title 显示全文）。点行在右侧检视栏展开详情，
 * 底部动作条右对齐，启停/重启沿用既有 emit 与 busyKey 约定。</p>
 *
 * <p>「放大查看」走 {@code ProfilePopout}：弹窗里是同一份 {@code rows} 计算的大尺寸视图
 * （更高行、更大字号），不另写一套数据逻辑。加载态用与真实列表同盒形的骨架行
 * （外壳自带的转圈这里隐藏），失败态用带「重试」的横幅（外壳自带的错误块不带重试，这里接管）。
 * 空态沿用外壳的 {@code emptyText}：整机无服务数据 vs 状态筛选无命中。</p>
 *
 * <p>字段来自 {@code ServiceRowVO}：name / displayName / state / startType / pid（long，未运行为 0）。
 * 后端没有的字段（描述、可执行路径）如实显示「—」，不编造。</p>
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { message } from '@repo/core';
import ReContextMenu, { type ReContextMenuItem } from '@repo/ui/re-context-menu';
import ReSegmented from '@repo/ui/re-segmented';
import { fetchHostProfileSection, sectionRows } from '../../api/hostProfile';
import { leadTileOf, numOf } from '../../utils/hostProfileUi';
import { copyText, useRowContextMenu } from './useRowContextMenu';
import ProfilePopout from './ProfilePopout.vue';
import ProfileProcessProperties from './ProfileProcessProperties.vue';
import ProfileSectionShell from './ProfileSectionShell.vue';

interface Props {
  rows: Record<string, any>[]; hostId?: number; keyword?: string; loading?: boolean; error?: string;
  paged?: boolean; page?: number; pageSize?: number; total?: number; truncated?: boolean; busyKey?: string;
}
const props = withDefaults(defineProps<Props>(), { keyword: '', loading: false, error: '', paged: true, page: 1, pageSize: 10, total: 0, truncated: false, busyKey: '' });
const emit = defineEmits<{
  (e: 'search', keyword: string): void; (e: 'commit', keyword: string): void; (e: 'page', delta: number): void; (e: 'refresh'): void;
  (e: 'start', row: Record<string, any>): void; (e: 'stop', row: Record<string, any>): void; (e: 'restart', row: Record<string, any>): void;
}>();

/* ==================== 状态 / 启动类型归一 ==================== */

/** 三态：运行中 / 已停止 / 其它（主机返回了归一词之外的取值） */
type SvcState = 'running' | 'stopped' | 'other';
function stateOf(row: Record<string, any>): SvcState {
  const value = String(row.state || row.status || '').trim();
  if (/^(running|active|started|online|运行中|运行)$/i.test(value)) return 'running';
  return /^(stopped|stop|inactive|dead|已停止|停止)$/i.test(value) ? 'stopped' : 'other';
}
/** 状态展示文案：归一命中给中文，其它如实回显主机原词 */
function stateLabel(row: Record<string, any>): string {
  const s = stateOf(row);
  if (s === 'running') return '运行中';
  if (s === 'stopped') return '已停止';
  return String(row.state || row.status || '').trim() || '未知';
}
const stateIcon = (s: SvcState) => s === 'running' ? 'VideoPlay' : s === 'stopped' ? 'VideoPause' : 'InfoFilled';

/** 启动类型：自动 / 手动 / 已禁用，其余如实回显；后端未给显示「—」 */
function startupLabel(row: Record<string, any>): string {
  const value = String(row.startType ?? '').trim();
  if (/^(automatic|auto|enabled|自动|自动启动|开机启动)$/i.test(value)) return '自动';
  if (/^(manual|手动|手动启动)$/i.test(value)) return '手动';
  if (/^(disabled|已禁用|禁用)$/i.test(value)) return '已禁用';
  return value || '—';
}

/** PID 展示文本：未运行（pid<=0 或空）显示「—」 */
function pidText(row: Record<string, any>): string {
  const pid = numOf(row.pid);
  return pid > 0 ? String(pid) : '—';
}
/** 后端没返回的字段一律给占位符「—」，不编造 */
const orDash = (v: unknown) => String(v ?? '').trim() || '—';

/* ==================== 工具栏筛选 + 放大查看 ==================== */

type StatusFilter = 'all' | 'running' | 'stopped';
const statusFilter = ref<StatusFilter>('all');
const popoutOpen = ref(false);
const statusOptions: { label: string; value: StatusFilter }[] = [
  { label: '全部', value: 'all' },
  { label: '运行中', value: 'running' },
  { label: '已停止', value: 'stopped' },
];

/* ==================== 行视图：唯一一份列表计算（主列表与放大弹窗共用） ==================== */

interface SvcView {
  raw: Record<string, any>;
  key: string;
  tile: { brand: string; bg: string; glyph: string; letter: string };
}

const view = computed<SvcView[]>(() => props.rows.map((raw, i) => ({
  raw,
  key: `${raw.name || 'service'}-${i}`,
  tile: leadTileOf('services', raw),
})));

/** 状态筛选后的行（只在本页内过滤，跨页检索交给外壳的关键字 commit） */
const rows = computed<SvcView[]>(() => view.value.filter(v => statusFilter.value === 'all' || stateOf(v.raw) === statusFilter.value));

/* ==================== 选中行 + 右侧详情 ==================== */

const selectedKey = ref<string | null>(null);
const selected = computed<SvcView | null>(() => rows.value.find(v => v.key === selectedKey.value) ?? null);
function toggleRow(key: string): void {
  selectedKey.value = selectedKey.value === key ? null : key;
}
/* 行集合 / 筛选 / 翻页变化后，已离开当前结果的行不能继续显示详情 */
watch([() => props.rows, statusFilter, () => props.page], () => {
  if (selectedKey.value != null && !rows.value.some(v => v.key === selectedKey.value)) selectedKey.value = null;
  invalidateProcess();
});

/* ==================== 动作：沿用既有 emit 与 busyKey 约定 ==================== */

function act(kind: 'start' | 'stop' | 'restart', row: Record<string, any>): void {
  if (kind === 'start') emit('start', row);
  else if (kind === 'stop') emit('stop', row);
  else emit('restart', row);
}
const busy = (kind: string, row: Record<string, any>) => props.busyKey === `service-${kind}-${row.name}`;
const busyAny = (row: Record<string, any>) => busy('start', row) || busy('stop', row) || busy('restart', row);

/* ==================== 行右键菜单 ==================== */

const { menu: svcMenu, open: openSvcMenu, close: closeSvcMenu } = useRowContextMenu<SvcView>();

/** 菜单项：动作按当前服务状态启用/禁用，缺的能力写明原因而不是静默灰掉 */
const svcMenuItems = computed<ReContextMenuItem[]>(() => {
  const row = svcMenu.row;
  const st = row ? stateOf(row.raw) : 'other';
  const busyNow = row ? busyAny(row.raw) : false;
  const noPid = !row || numOf(row.raw.pid) <= 0;
  return [
    { label: '启动', icon: 'VideoPlay', disabled: !row || st === 'running' || busyNow, command: 'start' },
    { label: '停止', icon: 'VideoPause', disabled: !row || st === 'stopped' || busyNow, command: 'stop' },
    { label: '重启', icon: 'RefreshRight', disabled: !row || st !== 'running' || busyNow, command: 'restart' },
    { separator: true },
    { label: '查看详情', icon: 'Document', disabled: !row, command: 'inspect' },
    {
      label: '复制',
      icon: 'CopyDocument',
      disabled: !row,
      children: [
        { label: '服务名', command: 'copy-name' },
        { label: '显示名称', command: 'copy-display' },
        { label: 'PID', command: 'copy-pid', disabled: noPid },
      ],
    },
    { label: '打开文件位置', icon: 'FolderOpened', disabled: true, hint: '远程主机无法在本机打开' },
    { separator: true },
    { label: '刷新', icon: 'Refresh', command: 'refresh' },
  ];
});

/** 菜单命令分发 */
function onSvcMenuSelect(command: string): void {
  const target = svcMenu.row;
  closeSvcMenu();
  if (!target) return;
  const raw = target.raw;
  switch (command) {
    case 'start':
    case 'stop':
    case 'restart':
      act(command, raw);
      return;
    case 'inspect':
      toggleRow(target.key);
      return;
    case 'copy-name':
      void doCopy(String(raw.name ?? ''), '服务名');
      return;
    case 'copy-display':
      void doCopy(String(raw.displayName ?? ''), '显示名称');
      return;
    case 'copy-pid':
      void doCopy(String(numOf(raw.pid)), 'PID');
      return;
    case 'refresh':
      emit('refresh');
      return;
  }
}

/** 复制并提示；空值不冒充成功 */
async function doCopy(text: string, label: string): Promise<void> {
  const ok = await copyText(text);
  if (ok) message.success(`${label}已复制`);
  else message.warning(`${label}为空或复制失败`);
}

/* ==================== 关联进程（按 PID 反查，沿用原分区做法） ==================== */

const processVisible = ref(false), processRow = ref<Record<string, any> | null>(null), processLoading = ref(false), processError = ref('');
let processSequence = 0;
async function inspectProcess(row: Record<string, any>): Promise<void> {
  if (!props.hostId || numOf(row.pid) <= 0) return;
  const request = ++processSequence, targetHost = props.hostId, targetPid = numOf(row.pid);
  processLoading.value = true; processError.value = '';
  try {
    const response = await fetchHostProfileSection(targetHost, 'processes', 1, 50, String(targetPid));
    if (request !== processSequence) return;
    const found = sectionRows(response).find(r => numOf(r.pid) === targetPid);
    if (!found) { processError.value = `未查到 PID ${targetPid}，服务进程可能已退出；可刷新服务后重试。`; return; }
    processRow.value = found; processVisible.value = true;
  } catch (e) { if (request === processSequence) processError.value = e instanceof Error ? e.message : '进程读取失败，请重试'; }
  finally { if (request === processSequence) processLoading.value = false; }
}
function invalidateProcess(): void {
  processSequence++; processLoading.value = false; processError.value = ''; processVisible.value = false; processRow.value = null;
}
watch(() => props.hostId, () => { selectedKey.value = null; invalidateProcess(); });
onBeforeUnmount(invalidateProcess);
</script>

<template>
  <ProfileSectionShell
    class="pfs--record service-console"
    :class="{ 'is-failed': !!error, 'is-loading': loading && !view.length }"
    :keyword="keyword"
    keyword-placeholder="搜索服务：名称 / 显示名 / 状态"
    :loading="loading"
    :error="''"
    :has-rows="view.length > 0"
    empty-text="该主机没有服务数据"
    unit="个服务"
    :paged="paged"
    :page="page"
    :page-size="pageSize"
    :total="total"
    :truncated="truncated"
    @search="(kw: string) => emit('search', kw)"
    @commit="(kw: string) => emit('commit', kw)"
    @page="(d: number) => emit('page', d)"
    @refresh="emit('refresh')"
  >
    <!-- 工具栏补件：状态快捷筛选 + 放大查看（关键词搜索与刷新由外壳提供） -->
    <template #before-content>
      <!-- 失败态：查询失败原因 + 就地重试（外壳的错误块不带重试，这里接管） -->
      <div v-if="error" class="svc-fail" role="alert">
        <ReIcon name="WarningFilled" :size="16" />
        <span class="svc-fail__text"><b>查询失败：</b>{{ error }}</span>
        <ReButton icon="Refresh" layout="square" :show-text="false" title="重试" tip="重新查询该主机服务" aria-label="重新查询该主机服务" :disabled="loading" @click="emit('refresh')" />
      </div>
      <!-- 加载中：与真实列表同盒形的骨架行（外壳自带的转圈这里不用） -->
      <div v-if="loading && !view.length" class="svc-skeleton" role="status" aria-busy="true" aria-label="正在读取主机服务数据">
        <div v-for="n in 6" :key="n" class="svc-skeleton__row">
          <span class="svc-skeleton__bar" v-for="c in 6" :key="c" :class="`svc-skeleton__bar--${c}`"></span>
        </div>
      </div>
    </template>
    <template #tools>
      <div class="svc-seg"><ReSegmented v-model="statusFilter" :options="statusOptions" aria-label="服务状态快捷筛选" /></div>
      <ProfilePopout v-model="popoutOpen" title="服务 · 放大查看" width="92%" :disabled="!rows.length">
        <div class="svc-popout">
          <div class="svc-head svc-head--popout" aria-hidden="true">
            <span class="svc-head__c">名称</span>
            <span class="svc-head__c">显示名称</span>
            <span class="svc-head__c svc-head__num">PID</span>
            <span class="svc-head__c">状态</span>
            <span class="svc-head__c">启动类型</span>
            <span class="svc-head__c">描述</span>
          </div>
          <div class="svc-list svc-list--popout" role="list" aria-label="服务清单（放大视图）">
            <div v-for="v in rows" :key="v.key" role="listitem" :class="['svc-row', 'svc-row--popout', `is-${stateOf(v.raw)}`]">
              <div class="svc-main" role="button" tabindex="0" :aria-label="`查看服务 ${v.raw.displayName || v.raw.name} 详情`" @keydown.enter.prevent="toggleRow(v.key); popoutOpen = false" @click="toggleRow(v.key); popoutOpen = false">
                <span class="svc-cell svc-name pf-mono pf-ellipsis" :title="v.raw.name || '—'">{{ v.raw.name || '—' }}</span>
                <span class="svc-cell svc-cell__text pf-ellipsis" :title="v.raw.displayName || '—'">{{ v.raw.displayName || '—' }}</span>
                <span class="svc-cell svc-cell__num pf-mono">{{ pidText(v.raw) }}</span>
                <span class="svc-cell svc-state-cell"><span :class="['svc-pill', `is-${stateOf(v.raw)}`]"><ReIcon :name="stateIcon(stateOf(v.raw))" :size="13" />{{ stateLabel(v.raw) }}</span></span>
                <span class="svc-cell svc-cell__text pf-ellipsis" :title="startupLabel(v.raw)">{{ startupLabel(v.raw) }}</span>
                <span class="svc-cell svc-desc pf-ellipsis" :title="orDash(v.raw.description)">{{ orDash(v.raw.description) }}</span>
              </div>
            </div>
          </div>
          <div v-if="!rows.length" class="svc-empty"><ReIcon name="Collection" :size="28" /><span>当前筛选下没有可放大的服务</span></div>
        </div>
      </ProfilePopout>
    </template>

    <!-- 主列表 + 右侧详情：同一栅格布局 -->
    <div class="svc-layout">
      <div class="svc-workspace">
        <div class="svc-head" aria-hidden="true">
          <span class="svc-head__c">名称</span>
          <span class="svc-head__c">显示名称</span>
          <span class="svc-head__c svc-head__num">PID</span>
          <span class="svc-head__c">状态</span>
          <span class="svc-head__c">启动类型</span>
          <span class="svc-head__c">描述</span>
        </div>
        <div class="svc-list" role="list" aria-label="服务清单">
          <div v-for="v in rows" :key="v.key" role="listitem" :class="['svc-row', `is-${stateOf(v.raw)}`, { open: selectedKey === v.key, busy: busyAny(v.raw) }]">
            <div class="svc-main" role="button" tabindex="0" :aria-expanded="selectedKey === v.key" :aria-label="`查看服务 ${v.raw.displayName || v.raw.name} 详情`" @contextmenu.prevent="openSvcMenu($event, v)" @keydown.enter.prevent="toggleRow(v.key)" @keydown.space.prevent="toggleRow(v.key)" @click="toggleRow(v.key)">
              <span class="svc-cell svc-name pf-mono pf-ellipsis" :title="v.raw.name || '—'">{{ v.raw.name || '—' }}</span>
              <span class="svc-cell svc-cell__text pf-ellipsis" :title="v.raw.displayName || '—'">{{ v.raw.displayName || '—' }}</span>
              <span class="svc-cell svc-cell__num pf-mono">{{ pidText(v.raw) }}</span>
              <span class="svc-cell svc-state-cell"><span :class="['svc-pill', `is-${stateOf(v.raw)}`]"><ReIcon :name="stateIcon(stateOf(v.raw))" :size="12" />{{ stateLabel(v.raw) }}</span></span>
              <span class="svc-cell svc-cell__text pf-ellipsis" :title="startupLabel(v.raw)">{{ startupLabel(v.raw) }}</span>
              <span class="svc-cell svc-desc pf-ellipsis" :title="orDash(v.raw.description)">{{ orDash(v.raw.description) }}</span>
            </div>
          </div>
        </div>
        <!-- 筛选空态：本页有数据但状态筛选无命中（整机空态 / 加载 / 失败由上面的骨架与横幅负责） -->
        <div v-if="!rows.length" class="svc-empty">
          <ReIcon name="Search" :size="28" />
          <span>没有符合当前状态筛选的服务</span>
          <small>切换状态到「全部」查看本页全部服务</small>
        </div>
      </div>

      <!-- 右侧详情：点行展开；底部动作条右对齐 -->
      <aside v-if="selected" class="svc-inspector" aria-label="选中服务详情">
        <div class="svc-inspector__head">
          <span v-if="selected.tile.brand" class="svc-tile svc-tile--brand" v-html="selected.tile.brand"></span>
          <span v-else class="svc-tile" :style="{ background: selected.tile.bg }">
            <span v-if="selected.tile.glyph" class="svc-glyph" v-html="selected.tile.glyph"></span>
            <template v-else>{{ selected.tile.letter }}</template>
          </span>
          <div class="svc-inspector__title">
            <small>服务详情</small>
            <strong>{{ selected.raw.displayName || selected.raw.name }}</strong>
            <span class="pf-mono">{{ selected.raw.name || '—' }}</span>
          </div>
          <span :class="['svc-pill', `is-${stateOf(selected.raw)}`]"><ReIcon :name="stateIcon(stateOf(selected.raw))" :size="12" />{{ stateLabel(selected.raw) }}</span>
          <button type="button" class="svc-inspector__close" aria-label="收起服务详情" title="收起详情" @click="selectedKey = null"><ReIcon name="Close" :size="15" /></button>
        </div>
        <dl class="svc-inspector__fields">
          <div><dt>名称</dt><dd class="pf-mono">{{ orDash(selected.raw.name) }}</dd></div>
          <div><dt>显示名称</dt><dd>{{ orDash(selected.raw.displayName) }}</dd></div>
          <div><dt>PID</dt><dd class="pf-mono">{{ pidText(selected.raw) }}</dd></div>
          <div><dt>状态</dt><dd>{{ stateLabel(selected.raw) }}</dd></div>
          <div><dt>启动类型</dt><dd>{{ startupLabel(selected.raw) }}</dd></div>
          <div><dt>描述</dt><dd>{{ orDash(selected.raw.description) }}</dd></div>
          <div class="svc-inspector__wide"><dt>可执行路径</dt><dd class="pf-mono">{{ orDash(selected.raw.path) }}</dd></div>
        </dl>
        <button type="button" class="svc-inspector__process" :disabled="!hostId || numOf(selected.raw.pid) <= 0 || processLoading" :aria-label="numOf(selected.raw.pid) > 0 ? `查看服务进程 PID ${selected.raw.pid}` : '没有运行中的进程'" @click="inspectProcess(selected.raw)">
          <ReIcon :name="numOf(selected.raw.pid) > 0 ? 'Cpu' : 'VideoPause'" :size="15" />
          <span>{{ numOf(selected.raw.pid) > 0 ? `关联进程 PID ${selected.raw.pid}` : '没有运行中的进程' }}</span>
          <ReIcon v-if="numOf(selected.raw.pid) > 0 && hostId" :name="processLoading ? 'Loading' : 'TopRight'" :size="12" />
        </button>
        <div v-if="processError" class="svc-inspector__error" role="status">
          <ReIcon name="Warning" :size="15" /><span>{{ processError }}</span><button type="button" @click="inspectProcess(selected.raw)">重试</button>
        </div>
        <!-- 动作条：右对齐，沿用既有 emit 与 busy 状态 -->
        <div class="svc-inspector__actions">
          <ReButton v-if="stateOf(selected.raw) !== 'running'" layout="square" size="large" type="success" icon="VideoPlay" :show-text="false" tip="启动服务" aria-label="启动服务" :loading="busy('start', selected.raw)" :disabled="!!busyKey" @click="act('start', selected.raw)" />
          <template v-else>
            <ReButton layout="square" size="large" type="primary" icon="RefreshRight" :show-text="false" tip="重启服务" aria-label="重启服务" :loading="busy('restart', selected.raw)" :disabled="!!busyKey" @click="act('restart', selected.raw)" />
            <ReButton layout="square" size="large" type="danger" icon="VideoPause" :show-text="false" tip="停止服务" aria-label="停止服务" :loading="busy('stop', selected.raw)" :disabled="!!busyKey" @click="act('stop', selected.raw)" />
          </template>
        </div>
      </aside>
      <aside v-else class="svc-inspector svc-inspector--empty" aria-label="选中服务详情">
        <div class="svc-inspector__hint">
          <ReIcon name="Pointer" :size="30" /><strong>选择一个服务</strong>
          <span>查看名称、显示名、PID、状态、启动类型与可执行路径</span>
          <small>选中后可在底部启动 / 停止 / 重启</small>
        </div>
      </aside>
    </div>

    <ProfileProcessProperties v-model="processVisible" :row="processRow" :host-id="hostId" />

    <!-- 行右键菜单：与进程页同一套 ReContextMenu，动作按服务状态启用 -->
    <ReContextMenu
      :items="svcMenuItems"
      :visible="svcMenu.visible"
      :x="svcMenu.x"
      :y="svcMenu.y"
      title="服务"
      @select="onSvcMenuSelect"
      @close="closeSvcMenu"
    />
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

/* ===== 外壳内布局：左列表 + 右检视栏 ===== */
.service-console { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
/* 外壳 .pfs--record .pfs-body > :first-child 已给 flex:1，这里只管这一层内部的双栏 */
.svc-layout { display: flex; align-items: stretch; gap: var(--space-4); min-height: 0; }
/* 加载 / 失败由本分区自己接管：隐藏外壳自带的转圈；首载骨架期间也隐藏外壳空态，避免「先闪空态再出骨架」 */
.service-console.is-loading :deep(.pf-loading),
.service-console.is-loading :deep(.pf-empty) { display: none; }
.service-console.is-failed :deep(.pf-empty) { display: none; }
.svc-workspace { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: auto; }
.svc-inspector { flex: 0 0 clamp(280px, 30%, 400px); }

/* ===== 失败态：查询失败原因 + 就地重试 ===== */
.svc-fail { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); padding: var(--space-3) var(--space-4); border: 1px solid var(--status-error-border); border-radius: var(--radius-md); background: var(--status-error-bg); color: var(--status-error-text); font-size: var(--font-size-small); flex-shrink: 0; }
.svc-fail__text { flex: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.7; }
.svc-fail__text b { font-weight: 600; }

/* ===== 加载骨架：与真实列表同盒形（表头 1 行 + 6 行栅格），流光在减少动态效果下静止 ===== */
.svc-skeleton { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--space-3); flex-shrink: 0; }
.svc-skeleton__row { display: grid; grid-template-columns: minmax(108px, 150px) minmax(120px, 1fr) 58px 84px 72px minmax(130px, 1.35fr); gap: var(--space-3); align-items: center; padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border-subtle); }
.svc-skeleton__bar { display: block; height: 12px; border-radius: var(--radius-sm); background: linear-gradient(90deg, var(--bg-fill) 25%, var(--bg-elevated) 37%, var(--bg-fill) 63%); background-size: 400% 100%; animation: svc-skeleton-shine 1.4s ease-in-out infinite; }
.svc-skeleton__bar--1 { width: 68%; }
.svc-skeleton__bar--2 { width: 84%; }
.svc-skeleton__bar--3 { width: 46%; justify-self: end; }
.svc-skeleton__bar--4 { width: 72%; }
.svc-skeleton__bar--5 { width: 60%; }
.svc-skeleton__bar--6 { width: 90%; }
@keyframes svc-skeleton-shine { 0% { background-position: 100% 0; } 100% { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .svc-skeleton__bar { animation: none; } }

/* ===== 栅格：表头与行共用 --svc-cols，改列宽必须两处同步（做法同 .proc-head / .proc-main） ===== */
.svc-workspace,
.svc-head,
.svc-main { --svc-cols: minmax(108px, 150px) minmax(120px, 1fr) 58px 84px 72px minmax(130px, 1.35fr); }
.svc-head,
.svc-main { display: grid; grid-template-columns: var(--svc-cols); gap: var(--space-3); align-items: center; }

/* 表头 */
.svc-head { padding: var(--space-1) var(--space-3) var(--space-2); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.svc-head__c { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.svc-head__num { text-align: right; }

/* 行 */
.svc-list { display: flex; flex-direction: column; gap: 2px; }
.svc-row { border-radius: var(--radius-md); transition: background var(--duration-fast) var(--ease-out); }
.svc-row:hover,
.svc-row.open { background: var(--brand-50); }
.svc-row.open { box-shadow: inset 2px 0 0 var(--brand-500); }
.svc-row.busy .svc-main { opacity: .6; }
.svc-main { padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border-subtle); cursor: pointer; }
.svc-main:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; border-radius: var(--radius-sm); }

/* 单元格：超出省略（描述全文由 title 提供） */
.svc-cell { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-small); color: var(--text-primary); }
.svc-cell__text { color: var(--text-secondary); }
.svc-cell__num { text-align: right; font-variant-numeric: tabular-nums; }
.svc-name { font-weight: 550; }
.svc-desc { color: var(--text-tertiary); }

/* 状态 pill（运行中 / 已停止 / 其它） */
.svc-state-cell { display: flex; align-items: center; min-width: 0; }
.svc-pill { display: inline-flex; align-items: center; gap: var(--space-1); max-width: 100%; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-default); border-radius: var(--radius-sm); font-size: var(--font-size-caption); white-space: nowrap; color: var(--text-secondary); background: var(--bg-fill); }
.svc-pill.is-running { color: var(--sev-p3-text); background: var(--sev-p3-bg); border-color: var(--sev-p3-border); }
.svc-pill.is-stopped { color: var(--sev-p2-text); background: var(--sev-p2-bg); border-color: var(--sev-p2-border); }
.svc-pill.is-other { color: var(--text-tertiary); }

/* 筛选空态（整机空态 / 加载 / 失败由外壳负责） */
.svc-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-2); min-height: 160px; padding: var(--space-4); text-align: center; color: var(--text-tertiary); }
.svc-empty span { font-size: var(--font-size-small); }
.svc-empty small { font-size: var(--font-size-caption); }

/* 工具栏分段控件：不撑破单行工具条 */
.svc-seg { flex: 0 1 auto; min-width: 0; }

/* ===== 右侧检视栏 ===== */
.svc-inspector { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: auto; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-elevated); }
.svc-inspector--empty { align-items: center; justify-content: center; }
.svc-inspector__hint { display: flex; flex-direction: column; align-items: center; gap: var(--space-2); padding: var(--space-5); text-align: center; color: var(--text-tertiary); }
.svc-inspector__hint strong { font-size: var(--font-size-body); color: var(--text-secondary); }
.svc-inspector__hint span,
.svc-inspector__hint small { font-size: var(--font-size-caption); line-height: 1.7; }
.svc-inspector__head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-4); border-bottom: 1px solid var(--border-subtle); }
.svc-inspector__title { flex: 1; min-width: 0; }
.svc-inspector__title small { display: block; font-size: var(--font-size-caption); color: var(--text-tertiary); }
.svc-inspector__title strong { display: block; margin-top: var(--space-1); font-size: var(--font-size-title); font-weight: 600; overflow-wrap: anywhere; }
.svc-inspector__title > span { display: block; margin-top: var(--space-1); font-size: var(--font-size-caption); color: var(--text-tertiary); overflow-wrap: anywhere; }
.svc-inspector__close { display: grid; place-items: center; width: 24px; height: 24px; flex: none; padding: 0; border: 0; border-radius: var(--radius-sm); color: var(--text-tertiary); background: transparent; cursor: pointer; }
.svc-inspector__close:hover { color: var(--text-primary); background: var(--bg-hover); }

/* 服务图标磁贴（做法同 .proc-tile） */
.svc-tile { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: var(--radius-md); color: var(--text-primary); }
.svc-tile--brand :deep(svg),
.svc-tile--brand :deep(img) { width: 100%; height: 100%; object-fit: contain; }
.svc-glyph { display: grid; place-items: center; color: var(--text-primary); }
.svc-glyph :deep(svg) { width: 18px; height: 18px; }

/* 字段清单 */
.svc-inspector__fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); margin: 0; padding: var(--space-4); }
.svc-inspector__fields > div { min-width: 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-container); }
.svc-inspector__wide { grid-column: 1 / -1; }
.svc-inspector__fields dt { margin-bottom: var(--space-1); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.svc-inspector__fields dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); line-height: 1.6; overflow-wrap: anywhere; }

/* 关联进程入口 */
.svc-inspector__process { display: flex; align-items: center; gap: var(--space-2); margin: 0 var(--space-4); padding: var(--space-2) var(--space-3); border: 1px dashed var(--border-default); border-radius: var(--radius-md); background: transparent; color: var(--text-secondary); font: inherit; font-size: var(--font-size-small); text-align: left; cursor: pointer; }
.svc-inspector__process:not(:disabled):hover { border-color: var(--brand-300); color: var(--brand-600); background: var(--brand-50); }
.svc-inspector__process:disabled { opacity: .55; cursor: not-allowed; }
.svc-inspector__error { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-3) var(--space-4) 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--sev-p2-border); border-radius: var(--radius-md); background: var(--sev-p2-bg); color: var(--sev-p2-text); font-size: var(--font-size-caption); }
.svc-inspector__error span { flex: 1; }
.svc-inspector__error button { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }

/* 动作条：右对齐 */
.svc-inspector__actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); margin-top: auto; padding: var(--space-4); border-top: 1px solid var(--border-subtle); }

/* ===== 放大弹窗：同一份列表的大尺寸视图（更高行、更大字号） ===== */
.svc-popout { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; max-height: 74vh; overflow: auto; }
.svc-head--popout { padding: var(--space-1) var(--space-4) var(--space-2); font-size: var(--font-size-small); }
.svc-list--popout { gap: 4px; }
.svc-head--popout,
.svc-row--popout .svc-main { --svc-cols: minmax(130px, 180px) minmax(150px, 1fr) 78px 104px 88px minmax(180px, 1.6fr); gap: var(--space-4); }
.svc-row--popout .svc-main { padding: var(--space-3) var(--space-4); }
.svc-row--popout .svc-cell { font-size: var(--font-size-body); }
.svc-row--popout .svc-pill { font-size: var(--font-size-small); }

/* ===== 窄屏：改为上下排布，右栏移到列表上方 ===== */
@media (max-width: 980px) {
  .svc-layout { flex-direction: column; }
  .svc-inspector { flex: 0 0 auto; max-height: 380px; order: -1; }
}
@media (max-width: 720px) {
  .svc-workspace,
  .svc-head,
  .svc-main { --svc-cols: minmax(96px, 1fr) 56px 78px minmax(96px, 1.2fr); }
  .svc-head > .svc-head__c:nth-child(2),
  .svc-main > .svc-cell:nth-child(2),
  .svc-head > .svc-head__c:nth-child(5),
  .svc-main > .svc-cell:nth-child(5) { display: none; }
}
@media (prefers-reduced-motion: reduce) { .svc-row { transition: none; } }
</style>
