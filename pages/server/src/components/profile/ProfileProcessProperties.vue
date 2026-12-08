<script setup lang="ts">
/** 进程检查面板：保留六类真实数据，按目标进程隔离懒加载结果。 */
import { computed, reactive, ref, useId, watch } from 'vue';
import ReDialog from '@repo/ui/re-dialog';
import {
  fetchNetProcesses, fetchProcessChildren, fetchProcessCwd, fetchProcessDetail, fetchProcessEnv,
  fetchProcessHandles, fetchProcessMemory, fetchProcessModules, fetchProcessStack, fetchProcessThreads,
  fetchProcessToken,
  type NetProcessInfo, type ProcessCredentialInfo, type ProcessDetailInfo, type ProcessHandleInfo,
  type ProcessInfo, type ProcessMappingInfo, type ProcessModuleInfo, type ProcessStackInfo,
  type ThreadInfo,
} from '../../api/hostRuntime';
import { fmt1, fmtMemory, numOf } from '../../utils/hostProfileUi';
import { usageColor } from '../../utils/hostMetricUi';

const props = withDefaults(defineProps<{
  modelValue: boolean; row: Record<string, any> | null; hostId?: number; rows?: Record<string, any>[];
}>(), { row: null, rows: () => [] });
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const visible = computed({ get: () => props.modelValue, set: (value: boolean) => emit('update:modelValue', value) });
type TabKey = 'general' | 'perf' | 'children' | 'net' | 'thread' | 'env' | 'modules' | 'handles' | 'memory' | 'token' | 'stack';
const tabs: { key: TabKey; label: string; icon: string; description: string }[] = [
  { key: 'general', label: '常规', icon: 'Document', description: '身份、启动信息与执行命令' },
  { key: 'perf', label: '性能', icon: 'Odometer', description: '当前资源占用与本页进程对比' },
  { key: 'children', label: '子进程', icon: 'Share', description: '由当前进程直接派生的进程' },
  { key: 'net', label: '网络', icon: 'Connection', description: '监听端口与已建立的连接' },
  { key: 'thread', label: '线程', icon: 'Operation', description: '线程状态与各线程资源用量' },
  { key: 'stack', label: '调用栈', icon: 'Sort', description: '卡死 / 死锁排查：进程当前阻塞在哪个调用上' },
  { key: 'env', label: '环境', icon: 'FolderOpened', description: '工作目录与进程环境变量' },
  { key: 'modules', label: '模块', icon: 'Box', description: '进程已加载的 DLL / 共享库（System Informer）' },
  { key: 'handles', label: '句柄', icon: 'Key', description: '进程持有的句柄 / 文件描述符（System Informer）' },
  { key: 'memory', label: '内存', icon: 'Coin', description: '进程虚拟内存映射与保护属性（System Informer）' },
  { key: 'token', label: '令牌', icon: 'Lock', description: '进程令牌、完整性与特权（System Informer）' },
];
const id = useId();
const tab = ref<TabKey>('general');
const active = computed(() => tabs.find(t => t.key === tab.value)!);
const query = ref('');
const threads = ref<ThreadInfo[]>([]);
const moduleRows = ref<ProcessModuleInfo[]>([]);
const handleRows = ref<ProcessHandleInfo[]>([]);
const mappingRows = ref<ProcessMappingInfo[]>([]);
const credential = ref<ProcessCredentialInfo | null>(null);
const stack = ref<ProcessStackInfo | null>(null);
const netRows = ref<NetProcessInfo[]>([]);
const envRows = ref<{ name: string; value: string }[]>([]);
const childrenRows = ref<ProcessInfo[]>([]);
const cwd = ref('');
const detail = ref<ProcessDetailInfo | null>(null);
const detailLoading = ref(false);
const detailError = ref('');
const loading = reactive<Record<string, boolean>>({});
const loaded = reactive<Record<string, boolean>>({});
const errors = reactive<Record<string, string>>({});
const updated = reactive<Record<string, string>>({});
let generation = 0;
const pid = computed(() => numOf(props.row?.pid));
const idle = computed(() => props.row?.pid != null && pid.value === 0);
const stateText = computed(() => String(props.row?.state ?? '').trim());
const zombie = computed(() => /^z/i.test(stateText.value));
const stateLabel = computed(() => {
  if (idle.value) return '空闲进程';
  if (!stateText.value) return '状态未采集';
  const map: Record<string, string> = { R: '运行', S: '睡眠', D: '不可中断', T: '已停止', Z: '僵尸', I: '空闲' };
  return map[stateText.value.charAt(0).toUpperCase()] ? `${map[stateText.value.charAt(0).toUpperCase()]} · ${stateText.value}` : stateText.value;
});
const cpuPct = computed(() => Math.max(0, Math.min(100, numOf(props.row?.cpu))));
const memMb = computed(() => Math.max(0, numOf(props.row?.memory)));
const threadCount = computed(() => props.row?.threads ?? props.row?.threadCount);
const pageMax = computed(() => ({
  cpu: Math.max(0, ...props.rows.map(r => numOf(r.cpu))),
  mem: Math.max(0, ...props.rows.map(r => numOf(r.memory))),
}));
const cpuVsPage = computed(() => pageMax.value.cpu ? Math.min(100, cpuPct.value / pageMax.value.cpu * 100) : 0);
const memVsPage = computed(() => pageMax.value.mem ? Math.min(100, memMb.value / pageMax.value.mem * 100) : 0);
const myPorts = computed(() => netRows.value.filter(r => numOf(r.pid) === pid.value));
const listening = (r: NetProcessInfo) => /^(LISTEN|LISTENING|UNCONN)$/.test(String(r.state ?? '').toUpperCase());
const listeningCount = computed(() => myPorts.value.filter(listening).length);
const includesQuery = (values: unknown[]) => values.some(v => String(v ?? '').toLowerCase().includes(query.value.trim().toLowerCase()));
const filteredChildren = computed(() => childrenRows.value.filter(r => includesQuery([r.pid, r.name, r.command])));
const filteredThreads = computed(() => threads.value.filter(r => includesQuery([r.tid, r.name, r.state])));
const filteredPorts = computed(() => myPorts.value.filter(r => includesQuery([r.protocol, r.type, r.local, r.localAddr, r.localPort, r.remote, r.remoteAddr, r.remotePort, r.state])));
const filteredEnv = computed(() => envRows.value.filter(r => includesQuery([r.name, r.value])));
const count = (key: TabKey): number | undefined => !loaded[key] ? undefined : key === 'children' ? childrenRows.value.length : key === 'thread' ? threads.value.length : key === 'net' ? myPorts.value.length : key === 'env' ? envRows.value.length : key === 'modules' ? moduleRows.value.length : key === 'handles' ? handleRows.value.length : key === 'memory' ? mappingRows.value.length : key === 'stack' ? (stack.value?.frames?.length ?? 0) : key === 'token' ? (credential.value ? 1 : 0) : undefined;
const countFiltered = computed(() => tab.value === 'children' ? filteredChildren.value.length : tab.value === 'thread' ? filteredThreads.value.length : tab.value === 'net' ? filteredPorts.value.length : tab.value === 'modules' ? filteredModules.value.length : tab.value === 'handles' ? filteredHandles.value.length : tab.value === 'memory' ? filteredMemory.value.length : tab.value === 'stack' ? filteredStack.value.length : tab.value === 'token' ? (credential.value ? 1 : 0) : filteredEnv.value.length);
const emptyText = computed(() => {
  if (query.value.trim()) return '没有匹配的记录，可调整关键字或清空检索。';
  if (idle.value) return '系统空闲进程是处理器空闲时间的统计项，不提供这类运行明细。';
  return tab.value === 'children' ? '当前没有直接子进程；父子关系以主机本次返回的记录为准。' : tab.value === 'net' ? '当前没有可读的监听端口或连接记录。' : tab.value === 'thread' ? '未读到线程明细，进程可能已退出，或当前采集账户没有读取权限。' : tab.value === 'stack' ? '未读到调用栈。Linux 需要 root 读取 /proc/<pid>/task/<tid>/stack；Windows 原生库只支持采集进程自身。' : tab.value === 'modules' ? '未读到模块列表。该能力需要目标主机的监控客户端带 native sysinformer，且读取系统进程通常需提升权限。' : tab.value === 'handles' ? '未读到句柄列表。该能力需要目标主机的监控客户端带 native sysinformer，且读取系统进程通常需提升权限。' : tab.value === 'memory' ? '未读到内存映射。该能力需要目标主机的监控客户端带 native sysinformer，受保护进程可能拒绝读取。' : tab.value === 'token' ? '未读到令牌信息。该能力需要目标主机的监控客户端带 native sysinformer，跨会话或受保护进程通常拒绝读取。' : '未读到环境变量。目标平台可能不提供，或采集账户没有读取权限。';
});
function threadTone(state?: string): string {
  const s = String(state ?? '').toUpperCase();
  return s.startsWith('R') ? 'is-running' : s.startsWith('Z') ? 'is-danger' : /^[DT]/.test(s) ? 'is-warning' : '';
}
function focusTab(event: KeyboardEvent, index: number): void {
  const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
  if (!step && event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + step + tabs.length) % tabs.length;
  tab.value = tabs[next].key;
  document.getElementById(`${id}-${tab.value}`)?.focus();
}
watch([() => props.modelValue, () => props.hostId, () => props.row?.pid], () => {
  generation++;
  threads.value = []; netRows.value = []; envRows.value = []; childrenRows.value = []; cwd.value = '';
  stack.value = null;
  for (const t of tabs) { loaded[t.key] = false; loading[t.key] = false; errors[t.key] = ''; updated[t.key] = ''; }
  tab.value = 'general'; query.value = '';
  void loadDetail();
}, { immediate: true });
watch(tab, key => { query.value = ''; void loadTab(key); });

/**
 * 进程详情：打开属性时取一次，常规与性能页签共用。
 *
 * <p>该端点只有被管主机上的监控客户端带 native sysinformer 时可用。后端在通道不支持时
 * 回错误（不是空对象），这里保留原文做降级提示，列表字段照常展示。</p>
 */
async function loadDetail(): Promise<void> {
  detail.value = null;
  detailError.value = '';
  const hostId = props.hostId;
  if (!visible.value || pid.value <= 0 || hostId == null) return;
  const request = generation;
  detailLoading.value = true;
  try {
    const info = await fetchProcessDetail(pid.value, hostId);
    if (request !== generation) return;
    detail.value = info;
  } catch (error) {
    if (request !== generation) return;
    detailError.value = (error instanceof Error ? error.message : String(error ?? '')) || '进程详情读取失败，可重试。';
  } finally {
    if (request === generation) detailLoading.value = false;
  }
}

/** 字节数：1024 进制换算 */
function fmtBytes(v: unknown): string {
  const raw = Number(v);
  if (!Number.isFinite(raw) || raw < 0) return '—';
  if (raw === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = raw;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  return `${i === 0 ? Math.round(value) : Math.round(value * 10) / 10} ${units[i]}`;
}

/** 运行时长：秒 → 天/时/分/秒，只取两级便于扫读 */
function fmtDuration(sec: unknown): string {
  const raw = Number(sec);
  if (!Number.isFinite(raw) || raw < 0) return '—';
  const n = Math.floor(raw);
  if (n < 60) return `${n} 秒`;
  const d = Math.floor(n / 86400);
  const h = Math.floor((n % 86400) / 3600);
  const m = Math.floor((n % 3600) / 60);
  if (d) return `${d} 天 ${h} 小时`;
  if (h) return `${h} 小时 ${m} 分`;
  return `${m} 分`;
}

/** 毫秒时间戳 → 本地时间 */
function fmtTimeMs(ms?: number | null): string {
  const n = numOf(ms);
  return n > 0 ? new Date(n).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function yesNo(v?: boolean | null): string {
  return v == null ? '—' : v ? '是' : '否';
}

/** 原生侧优先级类名转中文 */
function priorityLabelOf(v?: string | null): string {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  const map: Record<string, string> = {
    idle: '空闲', below_normal: '低于标准', normal: '标准',
    above_normal: '高于标准', high: '高', realtime: '实时',
  };
  return map[raw.toLowerCase()] ?? raw;
}
/** 原生侧状态词（run/sleep/stop/zombie…）转中文，未知值原样展示 */
function statusLabelOf(v?: string | null): string {
  const raw = String(v ?? '').trim();
  if (!raw) return '—';
  const map: Record<string, string> = {
    run: '运行', running: '运行',
    sleep: '睡眠', sleeping: '睡眠', idle: '空闲',
    stop: '已停止', stopped: '已停止', traced: '被跟踪',
    zombie: '僵尸', dead: '已退出', wait: '等待',
    wakekill: '唤醒失败', waking: '唤醒中', park: '挂起',
    lock_blocked: '锁等待',
  };
  return map[raw.toLowerCase()] ?? map[raw.charAt(0).toUpperCase()] ?? raw;
}

/** 线程数：详情端的 0 在 Windows 上无意义（sysinfo 取不到），回落到列表值 */
const threadCountShow = computed(() => {
  const fromDetail = Number(detail.value?.threadCount ?? 0);
  if (Number.isFinite(fromDetail) && fromDetail > 0) return fromDetail;
  const fromRow = Number(threadCount.value ?? NaN);
  return Number.isFinite(fromRow) && fromRow > 0 ? fromRow : '未采集';
});

/** 句柄数：0 同样按「未采集」处理，避免把取不到显示成 0 个 */
const handleCountShow = computed(() => {
  const n = Number(detail.value?.handleCount ?? 0);
  return Number.isFinite(n) && n > 0 ? n : '未采集';
});

/** 当前页签是否正在读取（常规 / 性能读的是进程详情，其余读各自明细） */
const busyTab = computed(() => ['general', 'perf'].includes(tab.value) ? detailLoading.value : !!loading[tab.value]);

/** 刷新当前页签：常规 / 性能重取进程详情，其余走各自明细 */
function refreshTab(): void {
  if (['general', 'perf'].includes(tab.value)) { void loadDetail(); return; }
  void loadTab(tab.value, true);
}

const filteredModules = computed(() => moduleRows.value.filter(r => includesQuery([r.name, r.path, r.company, r.version])));
const filteredHandles = computed(() => handleRows.value.filter(r => includesQuery([r.id, r.kind, r.name, r.access])));
const filteredMemory = computed(() => mappingRows.value.filter(r => includesQuery([r.baseAddress, r.kind, r.protection, r.path])));
const filteredStack = computed(() => (stack.value?.frames ?? []).filter(r => includesQuery([r.address, r.module, r.moduleOffset, r.symbol])));

/** 切换进程或关闭窗口后，旧请求不得覆盖新进程的属性。 */
async function loadTab(key: TabKey, force = false): Promise<void> {
  if (!visible.value || key === 'general' || key === 'perf' || loading[key] || (!force && loaded[key])) return;
  if (pid.value <= 0) { loaded[key] = true; return; }
  const request = generation;
  const targetPid = pid.value;
  const hostId = props.hostId;
  loading[key] = true; errors[key] = '';
  try {
    if (key === 'thread') {
      const rows = await fetchProcessThreads(targetPid, hostId);
      if (request !== generation) return;
      threads.value = rows;
    } else if (key === 'children') {
      const rows = await fetchProcessChildren(targetPid, hostId);
      if (request !== generation) return;
      childrenRows.value = rows;
    } else if (key === 'modules') {
      const rows = await fetchProcessModules(targetPid, hostId);
      if (request !== generation) return;
      moduleRows.value = rows;
    } else if (key === 'handles') {
      const rows = await fetchProcessHandles(targetPid, hostId);
      if (request !== generation) return;
      handleRows.value = rows;
    } else if (key === 'memory') {
      const rows = await fetchProcessMemory(targetPid, hostId);
      if (request !== generation) return;
      mappingRows.value = rows;
    } else if (key === 'token') {
      const info = await fetchProcessToken(targetPid, hostId);
      if (request !== generation) return;
      credential.value = info;
    } else if (key === 'stack') {
      const info = await fetchProcessStack(targetPid, hostId, false);
      if (request !== generation) return;
      stack.value = info;
    } else if (key === 'net') {
      const rows = await fetchNetProcesses(hostId);
      if (request !== generation) return;
      netRows.value = rows;
    } else {
      const [dir, env] = await Promise.allSettled([fetchProcessCwd(targetPid, hostId), fetchProcessEnv(targetPid, hostId)]);
      if (request !== generation) return;
      cwd.value = dir.status === 'fulfilled' ? dir.value || '' : '';
      envRows.value = env.status === 'fulfilled' ? env.value || [] : [];
      if (dir.status === 'rejected' || env.status === 'rejected') errors[key] = '部分环境信息读取失败，可重试。已获取的内容仍可查看。';
    }
    loaded[key] = true;
    updated[key] = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } catch (error) {
    if (request === generation) errors[key] = (error instanceof Error ? error.message : String(error ?? '')) || '读取失败，请检查连接后重试。';
  } finally {
    if (request === generation) loading[key] = false;
  }
}
</script>

<template>
  <ReDialog v-model="visible" title="进程属性" width="1040px" top="6vh" :show-footer="false" destroy-on-close class="process-properties-dialog">
    <div class="pp">
      <aside class="pp-side">
        <div class="pp-identity"><span class="pp-avatar" aria-hidden="true"><ReIcon name="Cpu" :size="25" /></span><strong :title="row?.name">{{ row?.name || '未命名进程' }}</strong><span class="pp-mono">PID {{ row?.pid ?? '—' }}</span><span class="pp-state" :class="{ 'is-danger': zombie }"><i></i>{{ stateLabel }}</span></div>
        <div class="pp-nav" role="tablist" aria-label="进程属性分类" aria-orientation="vertical"><button v-for="(item, index) in tabs" :id="`${id}-${item.key}`" :key="item.key" type="button" role="tab" :aria-selected="tab === item.key" :aria-controls="`${id}-panel`" :tabindex="tab === item.key ? 0 : -1" @click="tab = item.key" @keydown="focusTab($event, index)"><ReIcon :name="item.icon" :size="17" /><span>{{ item.label }}</span><small v-if="count(item.key) != null">{{ count(item.key) }}</small><ReIcon v-else-if="tab === item.key" name="ArrowRight" :size="12" /></button></div>
        <div class="pp-side__foot"><ReIcon name="Monitor" :size="14" /><span>{{ hostId ? `主机 #${hostId}` : '管控机本机' }}<small>属性与数据随目标进程切换</small></span></div>
      </aside>
      <section :id="`${id}-panel`" class="pp-main" role="tabpanel" :aria-labelledby="`${id}-${tab}`" :aria-busy="busyTab" tabindex="0">
        <div class="pp-heading"><div><h2>{{ active.label }}</h2><p>{{ active.description }}</p></div><button v-if="!idle" type="button" class="pp-button" :disabled="busyTab" @click="refreshTab()"><ReIcon name="Refresh" :size="15" />{{ busyTab ? '读取中' : '刷新' }}</button></div>
        <div v-if="errors[tab]" class="pp-alert is-danger" role="alert"><ReIcon name="Warning" :size="17" /><span>{{ errors[tab] }}</span><button type="button" :disabled="loading[tab]" @click="loadTab(tab, true)">重试</button></div>
        <div v-if="tab === 'general'" class="pp-general">
          <div v-if="zombie" class="pp-alert is-warning"><ReIcon name="Warning" :size="18" /><span>该进程已退出，进程表项正等待父进程回收。重启或结束不会产生实际效果，应处理父进程。</span></div>
          <div v-if="detailError" class="pp-alert" role="note"><ReIcon name="InfoFilled" :size="18" /><span>扩展明细不可用：{{ detailError }}</span><button type="button" :disabled="detailLoading" @click="loadDetail()">重试</button></div>
          <div class="pp-keyfacts"><div><span>进程标识</span><strong class="pp-mono">{{ row?.pid ?? '—' }}</strong></div><div><span>父进程 PID</span><strong class="pp-mono">{{ row?.ppid ?? row?.parentPid ?? '—' }}</strong></div><div><span>运行账户</span><strong>{{ row?.user || detail?.user || '未采集' }}</strong></div></div>
          <dl class="pp-details"><div><dt><ReIcon name="Document" :size="15" />进程名称</dt><dd>{{ row?.name || detail?.name || '未采集' }}</dd></div><div><dt><ReIcon name="Clock" :size="15" />启动时间</dt><dd class="pp-mono">{{ row?.startTime || (detail ? fmtTimeMs(detail.startTimeMs) : '未采集') }}</dd></div><div><dt><ReIcon name="Odometer" :size="15" />运行状态</dt><dd>{{ statusLabelOf(detail?.status) !== '—' ? statusLabelOf(detail?.status) : stateLabel }}</dd></div></dl>
          <dl v-if="detail" class="pp-details">
            <div><dt><ReIcon name="Share" :size="15" />运行时长</dt><dd class="pp-mono">{{ fmtDuration(detail.runTimeSec) }}</dd></div>
            <div><dt><ReIcon name="ScaleToOriginal" :size="15" />会话 / 优先级</dt><dd class="pp-mono">{{ detail.sessionId ?? '—' }} / {{ detail.priority ?? '—' }}{{ priorityLabelOf(detail.priorityClass) ? ` · ${priorityLabelOf(detail.priorityClass)}` : '' }}</dd></div>
            <div><dt><ReIcon name="Lock" :size="15" />权限形态</dt><dd>提升 {{ yesNo(detail.elevated) }}<span> · </span>受保护 {{ yesNo(detail.protectedProcess) }}<span> · </span>WOW64 {{ yesNo(detail.wow64) }}</dd></div>
            <div v-if="detail.uid != null || detail.gid != null"><dt><ReIcon name="User" :size="15" />UID / GID</dt><dd class="pp-mono">{{ detail.uid ?? '—' }} / {{ detail.gid ?? '—' }}</dd></div>
          </dl>
          <div class="pp-code-section"><h3><ReIcon name="FolderOpened" :size="16" />可执行路径</h3><pre>{{ row?.path || detail?.exePath || '当前采集通道未返回可执行路径' }}</pre></div>
          <div class="pp-code-section"><h3><ReIcon name="Position" :size="16" />启动命令</h3><pre>{{ detail?.commandLine || row?.command || '当前采集通道未返回命令行' }}</pre></div>
          <div v-if="detail?.cwd" class="pp-code-section"><h3><ReIcon name="Folder" :size="16" />工作目录</h3><pre>{{ detail.cwd }}</pre></div>
          <div v-if="detail?.args?.length" class="pp-code-section"><h3><ReIcon name="Tickets" :size="16" />启动参数</h3><pre>{{ detail.args.join('\n') }}</pre></div>
        </div>
        <div v-else-if="tab === 'perf'" class="pp-performance">
          <div v-if="idle" class="pp-alert"><ReIcon name="InfoFilled" :size="18" /><span>这是系统空闲进程，CPU 数值表示处理器空闲时间，不代表业务负载。</span></div>
          <div class="pp-perf-grid"><article class="pp-perf-card"><h3><ReIcon name="Cpu" :size="17" />{{ idle ? '处理器空闲' : 'CPU 占用' }}</h3><strong class="pp-perf-value" :style="{ color: idle ? 'var(--text-secondary)' : usageColor(row?.cpu == null ? null : cpuPct) }">{{ row?.cpu == null ? '—' : fmt1(cpuPct) }}<small v-if="row?.cpu != null">%</small></strong><div class="pp-track"><i :style="{ transform: `scaleX(${cpuPct / 100})`, background: idle ? 'var(--text-tertiary)' : usageColor(row?.cpu == null ? null : cpuPct) }"></i></div><p>{{ idle ? '系统返回的空闲时间比例' : '整机 CPU 使用率口径，满量程 100%' }}</p><div class="pp-comparison"><span>相对本页最高占用</span><b>{{ fmt1(cpuVsPage) }}%</b></div><div class="pp-track pp-track--thin"><i :style="{ transform: `scaleX(${cpuVsPage / 100})` }"></i></div><p>本页最高 {{ fmt1(pageMax.cpu) }}%</p></article><article class="pp-perf-card"><h3><ReIcon name="Coin" :size="17" />内存占用</h3><strong class="pp-perf-value">{{ row?.memory == null ? '—' : fmtMemory(memMb) }}</strong><div class="pp-track"><i class="pp-fill-memory" :style="{ transform: `scaleX(${memVsPage / 100})` }"></i></div><p>用量按当前进程返回的内存值展示</p><div class="pp-comparison"><span>相对本页最高占用</span><b>{{ fmt1(memVsPage) }}%</b></div><div class="pp-track pp-track--thin"><i class="pp-fill-memory" :style="{ transform: `scaleX(${memVsPage / 100})` }"></i></div><p>本页最高 {{ fmtMemory(pageMax.mem) }}</p></article></div>
          <div class="pp-perf-footer"><div><ReIcon name="Operation" :size="19" /><span>线程数量<strong>{{ threadCountShow }}</strong></span></div><div><ReIcon name="Key" :size="19" /><span>句柄数量<strong>{{ handleCountShow }}</strong></span></div><div><ReIcon name="Odometer" :size="19" /><span>运行状态<strong>{{ statusLabelOf(detail?.status) !== '—' ? statusLabelOf(detail?.status) : stateLabel }}</strong></span></div></div>
          <dl v-if="detail" class="pp-details">
            <div><dt><ReIcon name="Coin" :size="16" />虚拟内存</dt><dd class="pp-mono">{{ fmtBytes(detail.virtualMemory) }}</dd></div>
            <div><dt><ReIcon name="DataLine" :size="16" />私有工作集</dt><dd class="pp-mono">{{ fmtBytes(detail.privateBytes) }}</dd></div>
            <div><dt><ReIcon name="Share" :size="16" />共享内存</dt><dd class="pp-mono">{{ fmtBytes(detail.sharedBytes) }}</dd></div>
            <div><dt><ReIcon name="Bottom" :size="16" />累计读取</dt><dd class="pp-mono">{{ fmtBytes(detail.ioReadBytes) }}<span v-if="detail.ioReadCount != null"> · {{ detail.ioReadCount }} 次</span></dd></div>
            <div><dt><ReIcon name="Top" :size="16" />累计写入</dt><dd class="pp-mono">{{ fmtBytes(detail.ioWrittenBytes) }}<span v-if="detail.ioWriteCount != null"> · {{ detail.ioWriteCount }} 次</span></dd></div>
          </dl>
          <p class="pp-explanation">性能值来自打开属性时的进程记录。刷新进程清单后重新打开，可查看最新快照；本页比较范围为当前加载的 {{ rows.length }} 个进程。</p>
        </div>
        <template v-else>
          <div v-if="tab === 'env'" class="pp-code-section pp-cwd"><h3><ReIcon name="FolderOpened" :size="16" />工作目录</h3><pre>{{ loading.env ? '正在读取工作目录…' : cwd || '目标平台不提供或当前账户无读取权限' }}</pre></div>
          <div class="pp-data-toolbar"><span v-if="tab === 'net'" class="pp-data-summary"><b>{{ listeningCount }}</b> 监听<span>·</span><b>{{ myPorts.length - listeningCount }}</b> 连接</span><span v-else class="pp-data-summary">{{ tab === 'env' ? '环境变量' : tab === 'thread' ? '线程明细' : tab === 'modules' ? '已加载模块' : tab === 'handles' ? '句柄' : tab === 'memory' ? '内存映射' : tab === 'token' ? '令牌' : '直接子进程' }}<b v-if="loaded[tab]">{{ count(tab) }} {{ tab === 'env' ? '项' : '个' }}</b></span><label class="pp-search"><ReIcon name="Search" :size="15" /><input v-model="query" :aria-label="`检索${active.label}`" :placeholder="tab === 'env' ? '查找变量名或值' : tab === 'net' ? '查找地址、协议或状态' : tab === 'modules' ? '查找模块名、路径或厂商' : tab === 'handles' ? '查找句柄、类型或名称' : tab === 'memory' ? '查找基址、类型或路径' : '查找名称或编号'" type="search" /></label></div>
          <div v-if="loading[tab]" class="pp-empty" role="status"><ReIcon name="Loading" :size="30" /><strong>正在读取{{ active.label }}信息</strong><span>从目标主机获取当前记录</span></div>
          <div v-else-if="!countFiltered" class="pp-empty" role="status"><ReIcon :name="errors[tab] ? 'Warning' : query ? 'Search' : active.icon" :size="32" /><strong>{{ errors[tab] ? '暂时无法完整读取' : query ? '没有匹配结果' : `暂无${active.label}记录` }}</strong><span>{{ emptyText }}</span><button v-if="query" type="button" class="pp-button" @click="query = ''">清空检索</button></div>
          <div v-else-if="tab === 'token'" class="pp-token">
            <dl class="pp-details">
              <div><dt>所属用户</dt><dd>{{ credential?.owner || '—' }}</dd></div>
              <div><dt>令牌类型</dt><dd>{{ credential?.tokenType || '—' }}</dd></div>
              <div><dt>模拟级别</dt><dd>{{ credential?.impersonationLevel || '—' }}</dd></div>
              <div><dt>完整性级别</dt><dd>{{ credential?.integrityLevel || '—' }}</dd></div>
              <div><dt>提升</dt><dd>{{ credential?.elevated == null ? '—' : credential.elevated ? '是' : '否' }}</dd></div>
              <div><dt>安全标签</dt><dd>{{ credential?.securityLabel || '—' }}</dd></div>
              <div><dt>seccomp</dt><dd>{{ credential?.seccomp || '—' }}</dd></div>
              <div><dt>no_new_privs</dt><dd>{{ credential?.noNewPrivs == null ? '—' : credential.noNewPrivs ? '是' : '否' }}</dd></div>
            </dl>
            <div class="pp-code-section"><h3>特权</h3><pre>{{ (credential?.privileges || []).join('\n') || '—' }}</pre></div>
            <div v-if="(credential?.groups || []).length" class="pp-code-section"><h3>组</h3><pre>{{ (credential?.groups || []).join('\n') }}</pre></div>
            <div v-if="(credential?.capabilities || []).length" class="pp-code-section"><h3>Capabilities</h3><pre>{{ (credential?.capabilities || []).join('\n') }}</pre></div>
          </div>
          <div v-else-if="tab === 'stack'" class="pp-stack">
            <div v-if="stack?.error" class="pp-alert is-warning" role="note">
              <ReIcon name="Warning" :size="17" />
              <span>{{ stack.error }}</span>
            </div>
            <p class="pp-explanation">
              调用栈最内层在前。{{ stack?.kernel ? '当前为内核态栈（进程阻塞在哪个系统调用）。' : '当前为用户态栈（进程执行到哪个函数）。' }}
            </p>
            <div v-if="filteredStack.length" class="pp-stack-list">
              <div v-for="(frame, index) in filteredStack" :key="index" class="pp-stack-row">
                <span class="pp-stack-row__no">{{ index }}</span>
                <code class="pp-stack-row__sym">{{ frame.symbol || '(未解析符号)' }}</code>
                <span class="pp-stack-row__meta">
                  <span v-if="frame.module">{{ frame.module }}</span>
                  <span v-if="frame.moduleOffset">+{{ frame.moduleOffset }}</span>
                  <span v-if="frame.address" class="pp-stack-row__addr">{{ frame.address }}</span>
                </span>
              </div>
            </div>
            <div v-else-if="!stack?.error" class="pp-empty" role="status">
              <ReIcon name="Sort" :size="30" />
              <strong>没有可解析的栈帧</strong>
              <span>进程可能已退出，或该平台未提供调用栈数据</span>
            </div>
          </div>
          <div v-else class="pp-table-wrap">
            <table v-if="tab === 'children'" class="pp-table"><thead><tr><th>进程 / PID</th><th>CPU</th><th>内存</th><th>命令行</th></tr></thead><tbody><tr v-for="child in filteredChildren" :key="child.pid"><td><strong>{{ child.name || '未命名' }}</strong><small class="pp-mono">PID {{ child.pid }}</small></td><td class="pp-mono">{{ child.cpu != null ? `${fmt1(child.cpu)}%` : '—' }}</td><td class="pp-mono">{{ child.memory != null ? fmtMemory(child.memory) : '—' }}</td><td class="pp-long">{{ child.command || '—' }}</td></tr></tbody></table>
            <table v-else-if="tab === 'thread'" class="pp-table"><thead><tr><th>线程 / TID</th><th>状态</th><th>CPU</th><th>内存</th></tr></thead><tbody><tr v-for="thread in filteredThreads" :key="thread.tid"><td><strong>{{ thread.name || '未命名线程' }}</strong><small class="pp-mono">TID {{ thread.tid }}</small></td><td><span class="pp-state" :class="threadTone(thread.state)">{{ thread.state || '未采集' }}</span></td><td class="pp-mono">{{ thread.cpu != null ? `${fmt1(thread.cpu)}%` : '—' }}</td><td class="pp-mono">{{ thread.memory != null ? fmtMemory(thread.memory) : '—' }}</td></tr></tbody></table>
            <table v-else-if="tab === 'net'" class="pp-table"><thead><tr><th>协议</th><th>本地地址</th><th>远端地址</th><th>状态</th></tr></thead><tbody><tr v-for="(port, index) in filteredPorts" :key="index"><td class="pp-mono">{{ (port.protocol || port.type || '—').toUpperCase() }}</td><td class="pp-long">{{ port.local || `${port.localAddr || ''}:${port.localPort ?? ''}` }}</td><td class="pp-long">{{ port.remote || (port.remoteAddr ? `${port.remoteAddr}:${port.remotePort ?? ''}` : '—') }}</td><td><span class="pp-state" :class="{ 'is-running': listening(port) }">{{ port.state || '未采集' }}</span></td></tr></tbody></table>
            <table v-else-if="tab === 'modules'" class="pp-table"><thead><tr><th>模块 / 路径</th><th>基址</th><th>大小</th><th>版本</th><th>厂商</th></tr></thead><tbody><tr v-for="m in filteredModules" :key="m.name + (m.baseAddress || '')"><td><strong>{{ m.name || '未命名模块' }}</strong><small class="pp-long">{{ m.path || '—' }}</small></td><td class="pp-mono">{{ m.baseAddress || '—' }}</td><td class="pp-mono">{{ m.size != null ? m.size : '—' }}</td><td class="pp-mono">{{ m.version || '—' }}</td><td>{{ m.company || '—' }}</td></tr></tbody></table>
            <table v-else-if="tab === 'handles'" class="pp-table"><thead><tr><th>句柄</th><th>类型</th><th>名称 / 路径</th><th>访问权限</th></tr></thead><tbody><tr v-for="h in filteredHandles" :key="h.id + (h.kind || '')"><td class="pp-mono">{{ h.id }}</td><td>{{ h.kind || '—' }}</td><td class="pp-long">{{ h.name || '—' }}</td><td class="pp-mono">{{ h.access || '—' }}</td></tr></tbody></table>
            <table v-else-if="tab === 'memory'" class="pp-table"><thead><tr><th>基址</th><th>大小</th><th>权限</th><th>类型</th><th>映射文件</th></tr></thead><tbody><tr v-for="m in filteredMemory" :key="m.baseAddress + (m.path || '')"><td class="pp-mono">{{ m.baseAddress || '—' }}</td><td class="pp-mono">{{ m.size != null ? m.size : '—' }}</td><td class="pp-mono">{{ m.protection || '—' }}</td><td>{{ m.kind || '—' }}</td><td class="pp-long">{{ m.path || '—' }}</td></tr></tbody></table>
            <table v-else class="pp-table pp-table--env"><thead><tr><th>变量名</th><th>值</th></tr></thead><tbody><tr v-for="env in filteredEnv" :key="env.name"><td class="pp-mono">{{ env.name }}</td><td class="pp-long">{{ env.value }}</td></tr></tbody></table>
          </div>
          <p v-if="tab === 'env'" class="pp-explanation">环境信息由目标平台与采集账户权限决定。POSIX 读取 /proc/&lt;pid&gt;/environ 通常需要同用户或 root；Windows 读取其他进程环境通常需要调试权限。</p>
          <div class="pp-data-foot"><span>{{ query ? `匹配 ${countFiltered} 条` : '按主机返回的记录展示' }}</span><span v-if="updated[tab]">读取于 {{ updated[tab] }}</span></div>
        </template>
      </section>
    </div>
  </ReDialog>
</template>

<style scoped>
.pp { display: grid; grid-template-columns: 204px minmax(0, 1fr); height: min(650px, 76vh); color: var(--text-primary); background: var(--bg-container); overflow: hidden; }
.pp-side { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--bg-elevated); border-right: 1px solid var(--border-default); }
.pp-identity { display: flex; align-items: flex-start; flex-direction: column; gap: var(--space-2); padding: var(--space-5); border-bottom: 1px solid var(--border-subtle); }
.pp-avatar { display: grid; place-items: center; width: 46px; height: 46px; margin-bottom: var(--space-2); color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-100); border-radius: var(--radius-lg); }
.pp-identity > strong { max-width: 100%; font-size: var(--font-size-body); overflow-wrap: anywhere; }.pp-identity > .pp-mono { font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pp-state { display: inline-flex; align-items: center; gap: var(--space-1); padding: var(--space-1) var(--space-2); border-radius: var(--radius-sm); color: var(--text-secondary); background: var(--bg-fill); font-size: var(--font-size-caption); line-height: 1.4; overflow-wrap: anywhere; }.pp-state > i { width: 5px; height: 5px; border-radius: var(--el-radius-full); background: currentColor; }.pp-state.is-running { color: var(--sev-p3-text); background: var(--sev-p3-bg); }.pp-state.is-warning { color: var(--sev-p2-text); background: var(--sev-p2-bg); }.pp-state.is-danger { color: var(--status-error-text); background: var(--status-error-bg); }
.pp-nav { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-3); overflow: auto; }.pp-nav button { display: flex; align-items: center; gap: var(--space-3); min-height: 42px; padding: var(--space-2) var(--space-3); border: 1px solid transparent; border-radius: var(--radius-md); color: var(--text-secondary); background: transparent; font: inherit; font-size: var(--font-size-small); text-align: left; cursor: pointer; }.pp-nav button > span { flex: 1; }.pp-nav small { font-size: var(--font-size-caption); font-variant-numeric: tabular-nums; }.pp-nav button:hover { background: var(--bg-hover); }.pp-nav button[aria-selected=true] { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-100); font-weight: 600; }
.pp-side__foot { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-4) var(--space-5); margin-top: auto; font-size: var(--font-size-caption); color: var(--text-tertiary); line-height: 1.6; }.pp-side__foot small { display: block; font-size: inherit; }
.pp-main { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; min-height: 0; padding: var(--space-6); overflow: auto; }.pp-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }.pp-heading h2 { margin: 0; font-size: var(--font-size-heading); font-weight: 600; letter-spacing: -.025em; }.pp-heading p { margin: var(--space-1) 0 0; font-size: var(--font-size-small); color: var(--text-tertiary); line-height: 1.6; }
.pp-button { display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2); flex: none; min-height: var(--control-height-sm); padding: var(--space-1) var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-md); font: inherit; font-size: var(--font-size-caption); color: var(--text-secondary); background: var(--bg-container); cursor: pointer; }.pp-button:hover { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-300); }button:disabled { opacity: .55; cursor: wait; }button:focus-visible, input:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; box-shadow: var(--focus-ring); }
.pp-general, .pp-performance { display: flex; flex-direction: column; gap: var(--space-5); }.pp-keyfacts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-elevated); }.pp-keyfacts > div { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; padding: var(--space-4); }.pp-keyfacts > div + div { border-left: 1px solid var(--border-default); }.pp-keyfacts span { color: var(--text-tertiary); font-size: var(--font-size-caption); }.pp-keyfacts strong { font-size: var(--font-size-body); font-weight: 600; overflow-wrap: anywhere; }
.pp-details { margin: 0; display: flex; flex-direction: column; }.pp-details > div { display: grid; grid-template-columns: 125px 1fr; gap: var(--space-3); padding-block: var(--space-3); border-bottom: 1px solid var(--border-subtle); font-size: var(--font-size-small); }.pp-details dt { display: flex; align-items: center; gap: var(--space-2); color: var(--text-tertiary); }.pp-details dd { margin: 0; overflow-wrap: anywhere; }
.pp-code-section h3 { display: flex; align-items: center; gap: var(--space-2); margin: 0 0 var(--space-2); font-size: var(--font-size-small); font-weight: 500; color: var(--text-secondary); }.pp-code-section pre { margin: 0; padding: var(--space-3) var(--space-4); color: var(--text-secondary); background: var(--bg-fill); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); font-size: var(--font-size-caption); line-height: 1.9; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--font-family-mono); }
.pp-mono { font-family: var(--font-family-mono); font-variant-numeric: tabular-nums; }.pp-alert { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-md); color: var(--text-secondary); background: var(--bg-fill); font-size: var(--font-size-small); line-height: 1.7; }.pp-alert > :first-child { flex: none; margin-top: 3px; }.pp-alert > span { flex: 1; overflow-wrap: anywhere; }.pp-alert.is-warning { color: var(--sev-p2-text); background: var(--sev-p2-bg); border-color: var(--sev-p2-border); }.pp-alert.is-danger { color: var(--status-error-text); background: var(--status-error-bg); border-color: var(--status-error-border); }.pp-alert button { border: 0; padding: var(--space-1); border-radius: var(--radius-sm); font: inherit; color: inherit; background: transparent; cursor: pointer; text-decoration: underline; }
.pp-perf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }.pp-perf-card { min-width: 0; padding: var(--space-5); border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-elevated); }.pp-perf-card h3 { display: flex; align-items: center; gap: var(--space-2); margin: 0 0 var(--space-5); color: var(--text-secondary); font-size: var(--font-size-small); font-weight: 500; }.pp-perf-value { display: block; margin-bottom: var(--space-4); font-size: clamp(var(--font-size-title), 3vw, 32px); font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -.035em; }.pp-perf-value small { margin-left: var(--space-1); font-size: var(--font-size-body); }.pp-perf-card p { font-size: var(--font-size-caption); color: var(--text-tertiary); line-height: 1.7; margin: var(--space-2) 0 0; }.pp-track { height: 8px; background: var(--border-default); border-radius: var(--el-radius-full); overflow: hidden; }.pp-track i { display: block; height: 100%; transform-origin: left; background: var(--metric-cpu); border-radius: inherit; transition: transform var(--duration-metric) var(--ease-out), background var(--duration-metric) var(--ease-out); }.pp-track i.pp-fill-memory { background: var(--metric-mem); }.pp-track--thin { height: 4px; }.pp-comparison { display: flex; justify-content: space-between; flex-wrap: wrap; gap: var(--space-1); margin: var(--space-5) 0 var(--space-2); color: var(--text-secondary); font-size: var(--font-size-caption); }.pp-comparison b { font-variant-numeric: tabular-nums; font-weight: 500; }
.pp-perf-footer { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-block: 1px solid var(--border-default); }.pp-perf-footer > div + div { border-left: 1px solid var(--border-subtle); padding-left: var(--space-3); }
.pp-stack { display: flex; flex-direction: column; gap: var(--space-3); min-height: 0; overflow: auto; }
.pp-stack-list { display: flex; flex-direction: column; border: 1px solid var(--border-default); border-radius: var(--radius-md); overflow: hidden; }
.pp-stack-row { display: grid; grid-template-columns: 40px minmax(0, 1.2fr) minmax(0, 1fr); gap: var(--space-3); align-items: baseline; padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border-subtle); font-size: var(--font-size-caption); }
.pp-stack-row:last-child { border-bottom: 0; }
.pp-stack-row:hover { background: var(--bg-hover); }
.pp-stack-row__no { color: var(--text-tertiary); font-family: var(--font-family-mono); font-variant-numeric: tabular-nums; }
.pp-stack-row__sym { color: var(--text-primary); font-family: var(--font-family-mono); overflow-wrap: anywhere; }
.pp-stack-row__meta { display: flex; gap: var(--space-2); color: var(--text-tertiary); font-family: var(--font-family-mono); font-size: var(--font-size-caption); overflow-wrap: anywhere; }
.pp-stack-row__addr { color: var(--text-tertiary); opacity: .75; }.pp-perf-footer > div { display: flex; align-items: center; gap: var(--space-3); padding-block: var(--space-4); color: var(--text-tertiary); font-size: var(--font-size-caption); }.pp-perf-footer strong { display: block; margin-top: var(--space-1); color: var(--text-primary); font-size: var(--font-size-body); font-weight: 500; }.pp-explanation { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.8; }
.pp-data-toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: var(--space-3); }.pp-data-summary { display: flex; align-items: center; gap: var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-caption); }.pp-data-summary b { font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; }.pp-search { display: flex; align-items: center; gap: var(--space-2); width: 218px; max-width: 100%; min-height: var(--control-height-sm); padding-inline: var(--space-2); border: 1px solid var(--border-default); border-radius: var(--radius-md); color: var(--text-tertiary); background: var(--bg-container); box-sizing: border-box; }.pp-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: var(--font-size-caption); }.pp-search input::placeholder { color: var(--text-tertiary); }
.pp-table-wrap { overflow: auto; min-height: 0; flex: 1; border: 1px solid var(--border-default); border-radius: var(--radius-md); }.pp-table { width: 100%; border-collapse: separate; border-spacing: 0; text-align: left; font-size: var(--font-size-caption); }.pp-table th { position: sticky; top: 0; z-index: 1; color: var(--text-tertiary); background: var(--bg-elevated); font-weight: 500; white-space: nowrap; }.pp-table td, .pp-table th { padding: var(--space-3); border-bottom: 1px solid var(--border-subtle); vertical-align: top; line-height: 1.6; }.pp-table tr:last-child td { border-bottom: 0; }.pp-table tbody tr:hover { background: var(--bg-hover); }.pp-table td > strong { display: block; max-width: 220px; overflow-wrap: anywhere; font-weight: 500; }.pp-table td > small { display: block; color: var(--text-tertiary); font-size: inherit; }.pp-long { max-width: 260px; min-width: 100px; overflow-wrap: anywhere; font-family: var(--font-family-mono); }.pp-table--env td:first-child { min-width: 110px; max-width: 180px; overflow-wrap: anywhere; }
.pp-empty { display: flex; align-items: center; justify-content: center; flex-direction: column; gap: var(--space-3); flex: 1; min-height: 180px; text-align: center; color: var(--text-tertiary); padding: var(--space-5); border: 1px dashed var(--border-default); border-radius: var(--radius-lg); background: var(--bg-elevated); }.pp-empty strong { font-size: var(--font-size-body); color: var(--text-secondary); font-weight: 500; }.pp-empty > span { max-width: 390px; font-size: var(--font-size-small); line-height: 1.8; }.pp-data-foot { display: flex; justify-content: space-between; flex-wrap: wrap; gap: var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-caption); }
@media (max-width: 768px) { .pp { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); height: calc(100dvh - 180px); }.pp-side { border-right: 0; border-bottom: 1px solid var(--border-default); }.pp-identity { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; padding: var(--space-3) var(--space-4); gap: var(--space-1) var(--space-3); border: 0; }.pp-avatar { grid-row: span 2; width: 36px; height: 36px; margin: 0; }.pp-identity > strong { grid-column: 2; font-size: var(--font-size-small); }.pp-identity > .pp-mono { grid-column: 2; }.pp-identity > .pp-state { grid-column: 3; grid-row: 1 / 3; }.pp-nav { flex-direction: row; padding: var(--space-2); gap: var(--space-1); }.pp-nav button { flex: none; gap: var(--space-1); padding: var(--space-2); min-height: 38px; }.pp-nav button > svg, .pp-nav button > .re-icon { display: none; }.pp-side__foot { display: none; }.pp-main { padding: var(--space-4); }.pp-keyfacts > div { padding: var(--space-3); }.pp-perf-card { padding: var(--space-4); }.pp-perf-footer { grid-template-columns: minmax(0, 1fr); }.pp-perf-footer > div { padding-block: var(--space-2); }.pp-perf-footer > div + div { border-left: 0; border-top: 1px solid var(--border-subtle); padding-left: 0; } }
@media (max-width: 460px) { .pp-perf-grid { grid-template-columns: 1fr; }.pp-search { width: 100%; }.pp-details > div { grid-template-columns: 100px 1fr; }.pp-keyfacts { grid-template-columns: 1fr 1fr; }.pp-keyfacts > div:last-child { grid-column: span 2; border-left: 0; border-top: 1px solid var(--border-default); }.pp-table td, .pp-table th { padding: var(--space-2); } }
@media (prefers-reduced-motion: reduce) { .pp-track i { transition: none; } }
</style>
