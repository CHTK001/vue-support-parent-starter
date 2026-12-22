<script setup lang="ts">
/** 主机软件工作台：同一清单切换已装、更新与仓库，右栏保留软件及任务上下文。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessageBox } from 'element-plus';
import { message } from '@repo/core';
import ReButtonGroup from '@repo/ui/re-button-group';
import { getSoftwareDependencies, installSoftwarePkg, listInstalledSoftware, listUpgradableSoftware, searchSoftware, uninstallSoftwarePkg, upgradeSoftwarePkg } from '../../api';
import { getProcessTasks, trackTask } from '@pages/release/src/utils/processTasks';

const props = defineProps<{ hostId: number; hostName: string; platform?: string }>();
interface SoftwarePkg { name: string; summary?: string; version?: string }
interface Upgrade { name: string; candidateVersion?: string; currentVersion?: string }
type Operation = 'install' | 'upgrade' | 'uninstall';
type Mode = 'installed' | 'updates' | 'store';
interface Selection { pkg: SoftwarePkg; kind: 'installed' | 'store' }
interface Submission { id: string; name: string; operation: Operation }
const installed = ref<SoftwarePkg[]>([]), upgrades = ref<Upgrade[]>([]), results = ref<SoftwarePkg[]>([]);
const installedLoading = ref(false), updatesLoading = ref(false), searching = ref(false);
const installedLoaded = ref(false), updatesLoaded = ref(false), searched = ref(false);
const installedError = ref(''), updatesError = ref(''), searchError = ref('');
const mode = ref<Mode>('installed'), localQuery = ref(''), storeQuery = ref(''), submittedQuery = ref('');
const order = ref('name'), descending = ref(false), selected = ref<Selection | null>(null);
const deps = ref<string[]>([]), depsLoading = ref(false), depsError = ref('');
const submitting = ref<Record<string, Operation>>({}), submissions = ref<Submission[]>([]);
const labels: Record<Operation, string> = { install: '安装', upgrade: '升级', uninstall: '卸载' };
let epoch = 0, installedSeq = 0, updatesSeq = 0, searchSeq = 0, detailSeq = 0;
const noHost = computed(() => !props.hostId);
const keyOf = (p: SoftwarePkg) => p.name.toLowerCase();
const installedNames = computed(() => new Set(installed.value.map(keyOf)));
const upgradeMap = computed(() => new Map(upgrades.value.map(p => [p.name.toLowerCase(), p])));
const isInstalled = (p: SoftwarePkg) => installedNames.value.has(keyOf(p));
const upgradeOf = (p: SoftwarePkg) => upgradeMap.value.get(keyOf(p));
const displayName = (p: SoftwarePkg) => props.platform?.toUpperCase() === 'WINDOWS' && p.summary ? p.summary : p.name;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e || '主机未返回结果');
function readableError(text: string): string {
  const broken = text.indexOf(String.fromCharCode(65533));
  return broken < 0 ? text : `${text.slice(0, broken).trim()}（主机原始输出存在编码异常，可展开查看）`;
}
const modes = computed(() => [
  { value: 'installed', label: '已安装', icon: 'Box', count: installedLoaded.value ? installed.value.length : undefined },
  { value: 'updates', label: '可升级', icon: 'Top', count: updatesLoaded.value ? upgrades.value.length : undefined, tone: 'warn' as const },
  { value: 'store', label: '软件仓库', icon: 'Shop', count: searched.value ? results.value.length : undefined },
]);
const updatePackages = computed<SoftwarePkg[]>(() => upgrades.value.map(u => {
  const local = installed.value.find(p => keyOf(p) === u.name.toLowerCase());
  return local || { name: u.name, version: u.currentVersion };
}));
const source = computed(() => mode.value === 'store' ? results.value : mode.value === 'updates' ? updatePackages.value : installed.value);
const rows = computed(() => {
  const q = localQuery.value.trim().toLowerCase();
  const filtered = source.value.filter(p => !q || [p.name, p.summary, p.version].some(v => v?.toLowerCase().includes(q)));
  return [...filtered].sort((a, b) => {
    const av = order.value === 'version' ? a.version || '' : displayName(a), bv = order.value === 'version' ? b.version || '' : displayName(b);
    return av.localeCompare(bv, 'zh', { numeric: true }) * (descending.value ? -1 : 1);
  });
});
const listLoading = computed(() => mode.value === 'store' ? searching.value : mode.value === 'updates' ? updatesLoading.value : installedLoading.value);
const listError = computed(() => mode.value === 'store' ? searchError.value : mode.value === 'updates' ? updatesError.value : installedError.value);
const loaded = computed(() => mode.value === 'store' ? searched.value : mode.value === 'updates' ? updatesLoaded.value : installedLoaded.value);
const listTitle = computed(() => mode.value === 'store' ? '仓库检索结果' : mode.value === 'updates' ? '可用版本更新' : '主机软件清单');
const tasks = getProcessTasks();
const relatedTasks = computed(() => submissions.value.map(s => ({ ...s, task: tasks.find(t => t.taskId === s.id) })));
const selectedTask = computed(() => relatedTasks.value.find(s => s.name === selected.value?.pkg.name));
const pending = (p: SoftwarePkg) => relatedTasks.value.some(s => s.name === p.name && !completed.has(s.id) && !s.task?.finished);
const busy = (p: SoftwarePkg) => !!submitting.value[p.name] || pending(p);
const completed = new Set<string>();

async function loadInstalled(): Promise<void> {
  if (noHost.value) return;
  const seq = ++installedSeq, host = props.hostId, generation = epoch;
  installedLoading.value = true; installedError.value = '';
  try {
    const list = await listInstalledSoftware(host);
    if (generation !== epoch || seq !== installedSeq) return;
    installed.value = Array.isArray(list) ? list : []; installedLoaded.value = true;
    if (selected.value?.kind === 'installed') {
      const fresh = installed.value.find(p => keyOf(p) === keyOf(selected.value!.pkg) && p.version === selected.value!.pkg.version)
        || installed.value.find(p => keyOf(p) === keyOf(selected.value!.pkg));
      if (fresh) selected.value.pkg = fresh;
      else closeDetail();
    }
  } catch (e) {
    if (generation !== epoch || seq !== installedSeq) return;
    const text = errorText(e);
    installedError.value = text.includes('未绑定登录身份') ? `${text}。请先为主机绑定登录身份。` : text;
  } finally { if (generation === epoch && seq === installedSeq) installedLoading.value = false; }
}
async function loadUpdates(): Promise<void> {
  if (noHost.value) return;
  const seq = ++updatesSeq, host = props.hostId, generation = epoch;
  updatesLoading.value = true; updatesError.value = '';
  try {
    const list = await listUpgradableSoftware(host);
    if (generation !== epoch || seq !== updatesSeq) return;
    upgrades.value = Array.isArray(list) ? list : []; updatesLoaded.value = true;
  } catch (e) { if (generation === epoch && seq === updatesSeq) { updatesError.value = errorText(e); upgrades.value = []; updatesLoaded.value = false; } }
  finally { if (generation === epoch && seq === updatesSeq) updatesLoading.value = false; }
}
function refresh(): void { void loadInstalled(); void loadUpdates(); }
async function doSearch(): Promise<void> {
  const query = storeQuery.value.trim();
  if (!query) { message.warning('请输入软件名称'); return; }
  if (noHost.value || searching.value) return;
  const seq = ++searchSeq, host = props.hostId, generation = epoch;
  searching.value = true; searchError.value = ''; submittedQuery.value = query;
  try {
    const list = await searchSoftware(host, query);
    if (generation !== epoch || seq !== searchSeq) return;
    results.value = Array.isArray(list) ? list : []; searched.value = true;
  } catch (e) { if (generation === epoch && seq === searchSeq) searchError.value = errorText(e); }
  finally { if (generation === epoch && seq === searchSeq) searching.value = false; }
}
function retryList(): void { if (mode.value === 'store') void doSearch(); else if (mode.value === 'updates') void loadUpdates(); else void loadInstalled(); }
async function loadDependencies(): Promise<void> {
  if (!selected.value || noHost.value) return;
  const seq = ++detailSeq, host = props.hostId, generation = epoch, name = selected.value.pkg.name;
  depsLoading.value = true; depsError.value = ''; deps.value = [];
  try {
    const list = await getSoftwareDependencies(host, name);
    if (generation !== epoch || seq !== detailSeq) return;
    deps.value = Array.isArray(list) ? list.filter(Boolean) : [];
  } catch (e) { if (generation === epoch && seq === detailSeq) depsError.value = errorText(e); }
  finally { if (generation === epoch && seq === detailSeq) depsLoading.value = false; }
}
function pick(pkg: SoftwarePkg): void { selected.value = { pkg, kind: mode.value === 'store' ? 'store' : 'installed' }; void loadDependencies(); }
function closeDetail(): void { detailSeq++; selected.value = null; deps.value = []; depsError.value = ''; depsLoading.value = false; }
async function operate(operation: Operation, pkg: SoftwarePkg): Promise<void> {
  if (noHost.value || busy(pkg)) return;
  const host = props.hostId, hostName = props.hostName, generation = epoch;
  const target = upgradeOf(pkg)?.candidateVersion || '包管理器提供的新版本';
  submitting.value[pkg.name] = operation;
  try {
    await ElMessageBox.confirm(
      `${labels[operation]}「${displayName(pkg)}」？主机：${hostName}。软件包：${pkg.name}。${operation === 'upgrade' ? `目标版本：${target}。` : ''}${operation === 'uninstall' ? '卸载将影响依赖此软件的服务。' : ''}提交后由主机包管理器执行，进度显示在任务浮层。`,
      `确认${labels[operation]}`, { type: operation === 'uninstall' ? 'warning' : 'info', confirmButtonText: `确认${labels[operation]}`, cancelButtonText: '取消' },
    );
    if (generation !== epoch || host !== props.hostId) return;
    const api = { install: installSoftwarePkg, upgrade: upgradeSoftwarePkg, uninstall: uninstallSoftwarePkg }[operation];
    const id = await api(host, pkg.name);
    if (id) {
      trackTask(id, `${hostName} · ${labels[operation]} ${pkg.name}`, operation);
      if (generation === epoch) submissions.value.unshift({ id, name: pkg.name, operation });
    } else message.warning('主机未返回任务标识，请刷新清单确认执行结果');
  } catch (e) { if (e !== 'cancel' && e !== 'close') message.error(errorText(e)); }
  finally { if (generation === epoch) delete submitting.value[pkg.name]; }
}
async function copyName(): Promise<void> {
  if (!selected.value) return;
  try { await navigator.clipboard.writeText(selected.value.pkg.name); message.success('软件包标识已复制'); }
  catch { message.warning('复制失败，请从软件包标识中手动复制'); }
}
watch(() => relatedTasks.value.filter(s => s.task?.finished).map(s => s.id), ids => {
  const fresh = ids.filter(id => !completed.has(id)); fresh.forEach(id => completed.add(id)); if (fresh.length) refresh();
});
watch(mode, () => { localQuery.value = ''; });
watch(() => props.hostId, () => {
  epoch++; installedSeq++; updatesSeq++; searchSeq++; closeDetail();
  installed.value = []; upgrades.value = []; results.value = []; submissions.value = []; submitting.value = {}; completed.clear();
  installedError.value = ''; updatesError.value = ''; searchError.value = '';
  installedLoaded.value = false; updatesLoaded.value = false; searched.value = false;
  installedLoading.value = false; updatesLoading.value = false; searching.value = false;
  localQuery.value = ''; storeQuery.value = ''; submittedQuery.value = ''; mode.value = 'installed'; refresh();
}, { immediate: true });
onBeforeUnmount(() => { epoch++; detailSeq++; });
</script>

<template>
  <div class="sw package-console">
    <div class="sw-toolbar">
      <ReButtonGroup v-model="mode" :options="modes" ariaLabel="软件清单类型" />
      <span class="sw-context"><ReIcon name="Monitor" :size="14" />{{ hostName }}<small v-if="platform">{{ platform }}</small></span>
      <ReButton layout="square" icon="RefreshRight" :show-text="false" tip="刷新已安装与可升级清单" aria-label="刷新软件清单" :loading="installedLoading || updatesLoading" :disabled="noHost" @click="refresh" />
    </div>
    <div class="sw-workspace">
      <section class="sw-catalog" aria-label="软件清单">
        <div class="sw-pane-head"><ReIcon :name="mode === 'store' ? 'Shop' : mode === 'updates' ? 'Top' : 'Box'" :size="17" /><strong>{{ listTitle }}</strong><span>{{ rows.length }} / {{ source.length }}</span></div>
        <form v-if="mode === 'store'" class="sw-repository-search" @submit.prevent="doSearch"><label><ReIcon name="Search" :size="17" /><input v-model="storeQuery" aria-label="软件仓库关键词" placeholder="软件包名称，例如 git、nginx" :disabled="noHost" /></label><ReButton layout="square" icon="Search" type="primary" :show-text="false" tip="检索主机的软件仓库" aria-label="搜索软件仓库" :loading="searching" :disabled="noHost" @click="doSearch" /></form>
        <div v-if="mode !== 'store' || results.length" class="sw-list-tools"><label class="sw-local-search"><ReIcon name="Search" :size="14" /><input v-model="localQuery" aria-label="筛选当前软件清单" placeholder="名称 / 包标识 / 版本" /><button v-if="localQuery" type="button" aria-label="清空清单筛选" @click="localQuery = ''"><ReIcon name="Close" :size="14" /></button></label><select v-model="order" aria-label="软件排序字段"><option value="name">名称</option><option value="version">版本</option></select><ReButton layout="square" :icon="descending ? 'SortDown' : 'SortUp'" :show-text="false" tip="切换排序方向" aria-label="切换软件排序方向" @click="descending = !descending" /></div>
        <p v-if="mode === 'store' && submittedQuery" class="sw-query-note">仓库检索「{{ submittedQuery }}」<span>{{ results.length }} 个返回结果</span></p>
        <div class="sw-list" :aria-busy="listLoading">
          <div v-if="noHost" class="sw-empty"><ReIcon name="Monitor" :size="32" /><strong>先选择一台主机</strong><span>软件清单及包仓库来自当前主机</span></div>
          <div v-else-if="listLoading" class="sw-empty" role="status"><ReIcon name="Loading" :size="30" /><strong>正在读取{{ mode === 'store' ? '主机仓库' : listTitle }}</strong><span>系统包管理器可能需要一些时间</span></div>
          <div v-else-if="listError" class="sw-empty is-error" role="alert"><ReIcon name="WarningFilled" :size="30" /><strong>暂时无法读取{{ listTitle }}</strong><span>{{ readableError(listError) }}</span><details v-if="readableError(listError) !== listError" class="sw-raw-error"><summary>主机原始错误</summary><pre>{{ listError }}</pre></details><ReButton icon="RefreshRight" @click="retryList">重新读取</ReButton></div>
          <template v-else-if="rows.length"><button v-for="(pkg, index) in rows" :key="`${pkg.name}-${pkg.version}-${index}`" type="button" class="sw-package" :class="{ 'is-picked': selected?.pkg === pkg, 'has-update': !!upgradeOf(pkg) }" :aria-current="selected?.pkg === pkg ? 'true' : undefined" @click="pick(pkg)"><span class="sw-package__icon"><ReIcon :name="upgradeOf(pkg) ? 'Top' : mode === 'store' && !isInstalled(pkg) ? 'Download' : 'Box'" :size="21" /></span><span class="sw-package__text"><strong>{{ displayName(pkg) }}</strong><code v-if="displayName(pkg) !== pkg.name">{{ pkg.name }}</code><small v-else>{{ pkg.summary || '包管理器未提供描述' }}</small><span class="sw-package__versions"><code>{{ pkg.version || '版本未提供' }}</code><template v-if="upgradeOf(pkg)"><ReIcon name="Right" :size="12" /><b>{{ upgradeOf(pkg)?.candidateVersion || '有可用更新' }}</b></template></span></span><span class="sw-package__state" :class="{ 'is-update': !!upgradeOf(pkg) }"><i></i>{{ pending(pkg) ? '任务执行中' : upgradeOf(pkg) ? '可升级' : isInstalled(pkg) ? '已安装' : '仓库包' }}</span><ReIcon class="sw-package__arrow" name="ArrowRight" :size="13" /></button></template>
          <div v-else class="sw-empty"><ReIcon :name="mode === 'store' ? 'Shop' : mode === 'updates' ? 'DocumentChecked' : 'Box'" :size="36" /><strong>{{ localQuery ? '没有匹配的软件' : !loaded && mode === 'store' ? '从主机仓库挑选软件' : mode === 'updates' ? '本次未返回可用更新' : mode === 'store' ? '仓库没有返回匹配结果' : '本次未返回已安装软件' }}</strong><span>{{ localQuery ? '清空筛选，或换一个包名与版本' : mode === 'store' ? '输入软件名称后检索，选中结果即可查看版本和依赖' : mode === 'updates' ? '更新结果以主机包管理器返回为准' : '可以刷新清单，或切换到软件仓库检索' }}</span></div>
        </div>
        <div class="sw-pane-foot"><ReIcon name="Connection" :size="14" /><span>{{ mode === 'store' ? '当前主机的软件源' : '当前主机的包管理器' }}</span><b>{{ rows.length }} 条</b></div>
      </section>
      <aside class="sw-inspector" aria-label="软件详情">
        <template v-if="selected">
          <div class="sw-pane-head"><ReIcon name="Document" :size="16" /><strong>软件档案</strong><ReButton layout="square" icon="CopyDocument" :show-text="false" tip="复制软件包标识" aria-label="复制软件包标识" @click="copyName" /><ReButton layout="square" icon="Close" :show-text="false" tip="关闭软件详情" aria-label="关闭软件详情" @click="closeDetail" /></div>
          <div class="sw-inspector__body">
            <div class="sw-identity"><span class="sw-identity__icon"><ReIcon name="Box" :size="34" /></span><span class="sw-identity__state" :class="{ 'is-update': !!upgradeOf(selected.pkg) }">{{ upgradeOf(selected.pkg) ? '可用更新' : isInstalled(selected.pkg) ? '主机已安装' : '软件仓库' }}</span><h3>{{ displayName(selected.pkg) }}</h3><code>{{ selected.pkg.name }}</code></div>
            <div class="sw-version-flow"><div><span>{{ selected.kind === 'store' ? '仓库版本' : '当前版本' }}</span><strong>{{ selected.pkg.version || '未提供' }}</strong></div><template v-if="upgradeOf(selected.pkg)"><ReIcon name="Right" :size="22" /><div class="is-target"><span>可升级到</span><strong>{{ upgradeOf(selected.pkg)?.candidateVersion || '新版本' }}</strong></div></template><ReIcon v-else name="PriceTag" :size="24" /></div>
            <section class="sw-description"><h4><ReIcon name="Reading" :size="16" />软件描述</h4><p>{{ selected.pkg.summary || '主机包管理器未提供描述信息。' }}</p></section>
            <section class="sw-dependencies"><h4><ReIcon name="Share" :size="16" />依赖关系<span>{{ deps.length || '' }}</span><ReButton layout="square" icon="RefreshRight" :show-text="false" tip="重新读取依赖关系" aria-label="重新读取依赖关系" :loading="depsLoading" @click="loadDependencies" /></h4><p v-if="depsLoading" role="status">正在向主机查询依赖…</p><div v-else-if="depsError" class="sw-deps-error" role="alert"><ReIcon name="WarningFilled" :size="17" /><span>{{ depsError }}</span></div><div v-else-if="deps.length" class="sw-dependency-list"><span v-for="(dep, i) in deps" :key="`${dep}-${i}`"><ReIcon name="Box" :size="13" /><code>{{ dep }}</code></span></div><p v-else>主机未返回额外依赖项；部分包管理器不提供依赖清单。</p></section>
            <div v-if="selectedTask?.task" class="sw-task" :class="{ 'is-error': selectedTask.task.finished && !selectedTask.task.success }" role="status"><div><ReIcon :name="selectedTask.task.finished ? selectedTask.task.success ? 'CircleCheck' : 'WarningFilled' : 'Loading'" :size="18" /><strong>{{ labels[selectedTask.operation] }} · {{ selectedTask.task.finished ? selectedTask.task.success ? '已完成' : '执行失败' : selectedTask.task.currentStep || '任务已提交' }}</strong><b>{{ selectedTask.task.progress }}%</b></div><progress :value="selectedTask.task.progress" max="100" /><p>{{ selectedTask.task.message || '可在任务浮层查看完整步骤与日志' }}</p></div>
          </div>
          <div class="sw-inspector__actions"><span><ReIcon name="Monitor" :size="14" />{{ hostName }}<small>通过主机包管理器执行</small></span><ReButton v-if="selected.kind === 'store' && !isInstalled(selected.pkg)" layout="square" type="primary" icon="Download" :show-text="false" tip="安装此软件" aria-label="安装此软件" :loading="busy(selected.pkg)" :disabled="!installedLoaded || !!installedError" @click="operate('install', selected.pkg)" /><ReButton v-if="upgradeOf(selected.pkg)" layout="square" type="primary" icon="Top" :show-text="false" :tip="`升级到 ${upgradeOf(selected.pkg)?.candidateVersion || '新版本'}`" aria-label="升级此软件" :loading="busy(selected.pkg)" @click="operate('upgrade', selected.pkg)" /><ReButton v-if="isInstalled(selected.pkg) || selected.kind === 'installed'" layout="square" type="danger" icon="Delete" :show-text="false" tip="卸载此软件" aria-label="卸载此软件" :loading="busy(selected.pkg)" @click="operate('uninstall', selected.pkg)" /></div>
        </template>
        <template v-else>
          <div class="sw-pane-head"><ReIcon name="DataBoard" :size="16" /><strong>软件维护概览</strong><span>{{ platform || '当前主机' }}</span></div>
          <div class="sw-inspector__body sw-overview"><div class="sw-overview__subject"><span class="sw-overview__icon"><ReIcon name="Box" :size="42" /></span><small>主机软件资产</small><h3>{{ hostName }}</h3><p>从清单选中一个软件<br />版本、依赖与维护操作会在这里展开</p></div><div class="sw-overview__counts"><button type="button" @click="mode = 'installed'"><ReIcon name="Box" :size="20" /><strong>{{ installedLoaded ? installed.length : '—' }}</strong><span>已安装软件</span></button><button type="button" class="is-update" @click="mode = 'updates'"><ReIcon name="Top" :size="20" /><strong>{{ updatesLoaded ? upgrades.length : '—' }}</strong><span>{{ updatesError ? '更新读取失败' : updatesLoading ? '检查更新中' : '可用更新' }}</span></button></div><div class="sw-workflow"><span><ReIcon name="Search" :size="18" /><b>查找软件</b><small>主机清单或软件仓库</small></span><ReIcon name="Bottom" :size="15" /><span><ReIcon name="Document" :size="18" /><b>核对版本与依赖</b><small>查看包管理器返回信息</small></span><ReIcon name="Bottom" :size="15" /><span><ReIcon name="List" :size="18" /><b>跟踪执行结果</b><small>确认操作后在任务浮层查看</small></span></div></div>
          <div class="sw-pane-foot"><ReIcon name="Pointer" :size="16" /><span>选中清单条目查看软件档案</span></div>
        </template>
      </aside>
    </div>
    <div class="sw-foot"><ReIcon name="InfoFilled" :size="14" /><span>安装、卸载与升级由目标主机执行，权限以当前登录身份为准；任务完成后自动重读软件清单。</span><button v-if="updatesError && mode !== 'updates'" type="button" @click="mode = 'updates'">更新清单读取失败<ReIcon name="ArrowRight" :size="12" /></button></div>
  </div>
</template>

<style scoped>
.sw { display:flex; flex-direction:column; height:100%; min-height:0; min-width:0; gap:var(--space-3); color:var(--text-primary); background:var(--bg-container); container-type:inline-size; }
.sw-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:var(--space-3); flex:none; border-bottom:1px solid var(--border-default); padding:var(--space-3) var(--space-4); }
.sw-context { display:inline-flex; align-items:center; gap:var(--space-2); margin-left:auto; min-width:0; font-size:var(--font-size-caption); color:var(--text-secondary); }.sw-context small { padding:var(--space-1) var(--space-2); border:1px solid var(--border-default); border-radius:var(--radius-sm); font-size:10px; color:var(--text-tertiary); }
.sw-workspace { display:grid; grid-template-columns:minmax(0,1.18fr) minmax(280px,.82fr); gap:var(--space-4); flex:1; min-height:0; margin-inline:var(--space-4); }
.sw-catalog,.sw-inspector { display:flex; flex-direction:column; min-width:0; min-height:0; border:1px solid var(--border-default); border-radius:var(--radius-lg); background:var(--bg-container); overflow:hidden; }.sw-inspector { box-shadow:var(--shadow-sm); }
.sw-pane-head { display:flex; align-items:center; gap:var(--space-2); min-height:52px; padding:var(--space-2) var(--space-3); box-sizing:border-box; background:var(--bg-elevated); border-bottom:1px solid var(--border-default); flex:none; font-size:var(--font-size-small); }.sw-pane-head strong { font-weight:550; flex:1; }.sw-pane-head > span { font-size:var(--font-size-caption); color:var(--text-tertiary); }
.sw-list-tools { display:flex; gap:var(--space-2); align-items:center; padding:var(--space-3); border-bottom:1px solid var(--border-subtle); flex:none; }.sw-local-search,.sw-repository-search label { display:flex; align-items:center; gap:var(--space-2); flex:1; min-width:0; min-height:var(--control-height-md); padding-inline:var(--space-2); border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-container); color:var(--text-tertiary); }.sw-local-search:focus-within,.sw-repository-search label:focus-within { border-color:var(--brand-300); box-shadow:var(--focus-ring); }.sw-local-search input,.sw-repository-search input { width:100%; min-width:0; border:0; outline:0; font:inherit; font-size:var(--font-size-caption); color:var(--text-primary); background:transparent; padding-block:var(--space-2); }.sw-local-search button { display:grid; place-items:center; padding:0; border:0; background:transparent; color:var(--text-tertiary); cursor:pointer; }.sw-list-tools select { width:70px; min-height:var(--control-height-md); border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-elevated); color:var(--text-secondary); font:inherit; font-size:var(--font-size-caption); }
.sw-repository-search { display:flex; align-items:center; gap:var(--space-2); padding:var(--space-3); margin:0; flex:none; background:linear-gradient(110deg,var(--brand-50),var(--bg-container) 65%); border-bottom:1px solid var(--border-subtle); }.sw-query-note { display:flex; flex-wrap:wrap; gap:var(--space-2); margin:0; padding:var(--space-2) var(--space-3); font-size:var(--font-size-caption); color:var(--text-secondary); }.sw-query-note span { margin-left:auto; color:var(--text-tertiary); }
.sw-list { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; scrollbar-gutter:stable; padding:var(--space-2); }.sw-package { display:flex; align-items:center; gap:var(--space-3); width:100%; min-height:96px; box-sizing:border-box; margin-bottom:var(--space-2); padding:var(--space-3); border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-container); text-align:left; font:inherit; color:var(--text-secondary); cursor:pointer; transition:background var(--duration-fast) var(--ease-out),border-color var(--duration-fast) var(--ease-out); }.sw-package:hover { background:var(--bg-hover); border-color:var(--border-default); }.sw-package.has-update { background:linear-gradient(100deg,var(--sev-p2-bg) 0 26%,var(--bg-container) 45%); }.sw-package.is-picked { background:linear-gradient(100deg,var(--brand-100),var(--brand-50) 34%,var(--bg-container) 70%); border-color:var(--brand-300); box-shadow:inset 3px 0 var(--brand-500); }.sw-package__icon { display:grid; place-items:center; width:38px; height:42px; flex:none; border:1px solid var(--border-default); border-radius:var(--radius-md); color:var(--brand-600); background:var(--bg-elevated); }.has-update .sw-package__icon { color:var(--sev-p2-text); background:var(--sev-p2-bg); border-color:var(--sev-p2-border); }.sw-package__text { display:flex; flex-direction:column; gap:var(--space-1); min-width:0; flex:1; }.sw-package__text strong { font-size:var(--font-size-small); font-weight:550; color:var(--text-primary); overflow-wrap:anywhere; }.sw-package__text > code,.sw-package__text > small { display:block; font-family:var(--font-family-mono); font-size:10px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; color:var(--text-tertiary); }.sw-package__text > small { font-family:inherit; }.sw-package__versions { display:flex; align-items:center; flex-wrap:wrap; gap:var(--space-2); font-size:10px; font-variant-numeric:tabular-nums; }.sw-package__versions code { font-family:var(--font-family-mono); }.sw-package__versions b { font-weight:500; color:var(--sev-p2-text); }.sw-package__state { display:inline-flex; align-items:center; gap:var(--space-1); font-size:10px; color:var(--sev-p3-text); white-space:nowrap; }.sw-package__state i { width:5px; height:5px; border-radius:var(--el-radius-full); background:currentColor; }.sw-package__state.is-update { color:var(--sev-p2-text); }.sw-package__arrow { color:var(--text-tertiary); flex:none; }
.sw-empty { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:var(--space-3); min-height:280px; height:100%; box-sizing:border-box; padding:var(--space-5); text-align:center; color:var(--text-tertiary); font-size:var(--font-size-caption); line-height:1.8; }.sw-empty > :first-child { color:var(--brand-500); }.sw-empty strong { font-size:var(--font-size-body); font-weight:550; color:var(--text-primary); }.sw-empty.is-error { color:var(--status-error-text); }.sw-empty.is-error > :first-child { color:inherit; }.sw-empty span { overflow-wrap:anywhere; max-width:420px; }
.sw-pane-foot,.sw-inspector__actions { display:flex; align-items:center; gap:var(--space-2); flex:none; min-height:52px; padding:var(--space-2) var(--space-3); box-sizing:border-box; border-top:1px solid var(--border-default); color:var(--text-tertiary); font-size:var(--font-size-caption); background:var(--bg-container); }.sw-pane-foot b { margin-left:auto; font-weight:400; }.sw-inspector__body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; }
.sw-identity { position:relative; display:flex; flex-wrap:wrap; align-items:center; gap:var(--space-3); padding:var(--space-5); background:linear-gradient(110deg,var(--brand-50),var(--bg-container) 65%); border-bottom:1px solid var(--border-subtle); }.sw-identity__icon { display:grid; place-items:center; width:60px; height:64px; border:1px solid var(--brand-100); border-radius:var(--radius-lg); background:var(--bg-container); color:var(--brand-600); box-shadow:var(--shadow-sm); }.sw-identity__state { margin-left:auto; padding:var(--space-1) var(--space-2); font-size:var(--font-size-caption); color:var(--sev-p3-text); background:var(--sev-p3-bg); border:1px solid var(--sev-p3-border); border-radius:var(--radius-sm); }.sw-identity__state.is-update { color:var(--sev-p2-text); background:var(--sev-p2-bg); border-color:var(--sev-p2-border); }.sw-identity h3 { width:100%; margin:0; font-size:var(--font-size-title); line-height:1.6; overflow-wrap:anywhere; font-weight:600; }.sw-identity > code { width:100%; font-family:var(--font-family-mono); font-size:var(--font-size-caption); color:var(--text-tertiary); overflow-wrap:anywhere; user-select:all; }
.sw-version-flow { display:flex; align-items:center; gap:var(--space-3); margin:var(--space-4); padding:var(--space-4); background:var(--bg-elevated); border:1px solid var(--border-default); border-radius:var(--radius-md); }.sw-version-flow > div { min-width:0; flex:1; }.sw-version-flow span { display:block; margin-bottom:var(--space-2); font-size:var(--font-size-caption); color:var(--text-tertiary); }.sw-version-flow strong { font-family:var(--font-family-mono); font-size:var(--font-size-body); font-weight:550; overflow-wrap:anywhere; }.sw-version-flow > svg { color:var(--text-tertiary); flex:none; }.sw-version-flow .is-target strong { color:var(--sev-p2-text); }
.sw-description,.sw-dependencies { margin:var(--space-4); }.sw-description h4,.sw-dependencies h4 { display:flex; align-items:center; gap:var(--space-2); margin:0 0 var(--space-3); font-size:var(--font-size-small); font-weight:500; }.sw-description p,.sw-dependencies p { margin:0; font-size:var(--font-size-caption); line-height:1.9; color:var(--text-tertiary); overflow-wrap:anywhere; }.sw-dependencies { border-top:1px solid var(--border-subtle); padding-top:var(--space-4); }.sw-dependencies h4 span { flex:1; color:var(--text-tertiary); font-size:var(--font-size-caption); }.sw-dependency-list { display:flex; flex-direction:column; gap:var(--space-2); }.sw-dependency-list > span { display:flex; align-items:center; gap:var(--space-2); padding:var(--space-2) var(--space-3); border:1px solid var(--border-subtle); border-radius:var(--radius-sm); background:var(--bg-elevated); color:var(--text-secondary); }.sw-dependency-list code { font-family:var(--font-family-mono); font-size:var(--font-size-caption); overflow-wrap:anywhere; }.sw-deps-error { display:flex; gap:var(--space-2); align-items:flex-start; color:var(--status-error-text); font-size:var(--font-size-caption); line-height:1.8; }.sw-deps-error svg { flex:none; margin-top:3px; }.sw-inspector__actions > span { display:flex; align-items:center; gap:var(--space-2); flex:1; flex-wrap:wrap; min-width:0; overflow-wrap:anywhere; }.sw-inspector__actions small { flex-basis:100%; font-size:10px; }
.sw-overview__subject { padding:var(--space-5); background:linear-gradient(125deg,var(--brand-100),var(--brand-50) 38%,var(--bg-container) 75%); border-bottom:1px solid var(--border-subtle); }.sw-overview__icon { display:grid; place-items:center; width:74px; height:80px; margin-bottom:var(--space-4); color:var(--brand-600); background:var(--bg-container); border:1px solid var(--brand-100); border-radius:var(--radius-lg); box-shadow:var(--shadow-md); }.sw-overview__subject > small { color:var(--text-tertiary); font-size:var(--font-size-caption); }.sw-overview h3 { margin:var(--space-2) 0; font-size:var(--font-size-title); font-weight:600; overflow-wrap:anywhere; }.sw-overview p { font-size:var(--font-size-caption); line-height:1.9; color:var(--text-tertiary); margin:0; }.sw-overview__counts { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-3); margin:var(--space-4); }.sw-overview__counts button { display:grid; grid-template-columns:auto 1fr; gap:var(--space-2); align-items:center; padding:var(--space-3); border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-elevated); color:var(--brand-600); text-align:left; cursor:pointer; font:inherit; }.sw-overview__counts strong { font-size:var(--font-size-heading); font-weight:550; font-variant-numeric:tabular-nums; }.sw-overview__counts span { grid-column:1/-1; font-size:var(--font-size-caption); color:var(--text-tertiary); }.sw-overview__counts .is-update { color:var(--sev-p2-text); background:var(--sev-p2-bg); border-color:var(--sev-p2-border); }.sw-workflow { display:flex; flex-direction:column; gap:var(--space-2); margin:var(--space-5) var(--space-4); }.sw-workflow > span { display:grid; grid-template-columns:24px 1fr; align-items:center; gap:var(--space-2); font-size:var(--font-size-small); color:var(--text-secondary); }.sw-workflow b { font-weight:500; }.sw-workflow small { grid-column:2; color:var(--text-tertiary); font-size:var(--font-size-caption); }.sw-workflow > svg { margin-left:4px; color:var(--border-default); }
.sw-task { margin:var(--space-4); padding:var(--space-3); border:1px solid var(--brand-100); border-radius:var(--radius-md); background:var(--brand-50); color:var(--brand-600); }.sw-task > div { display:flex; align-items:center; gap:var(--space-2); font-size:var(--font-size-caption); }.sw-task strong { flex:1; font-weight:500; }.sw-task progress { width:100%; height:6px; margin-block:var(--space-3); accent-color:var(--brand-500); }.sw-task p { margin:0; font-size:var(--font-size-caption); line-height:1.7; }.sw-task.is-error { color:var(--status-error-text); background:var(--status-error-bg); border-color:var(--status-error-border); }
.sw-foot { display:flex; gap:var(--space-2); align-items:flex-start; padding:0 var(--space-4) var(--space-3); font-size:var(--font-size-caption); color:var(--text-tertiary); line-height:1.8; flex:none; }.sw-foot > svg { flex:none; margin-top:3px; }.sw-foot > span { flex:1; }.sw-foot button { display:inline-flex; align-items:center; gap:var(--space-1); border:0; background:transparent; color:var(--sev-p2-text); font:inherit; white-space:nowrap; cursor:pointer; }
button:focus-visible,select:focus-visible { outline:2px solid var(--brand-500); outline-offset:-2px; }
.sw-raw-error { width:100%; max-width:420px; text-align:left; font-size:var(--font-size-caption); color:var(--text-tertiary); }.sw-raw-error summary { cursor:pointer; text-align:center; }.sw-raw-error pre { max-height:160px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; font-family:var(--font-family-mono); padding:var(--space-3); border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-elevated); }
@container(max-width:760px) { .sw-workspace { grid-template-columns:minmax(0,1fr) minmax(240px,.85fr); gap:var(--space-3); margin-inline:var(--space-3); }.sw-context { display:none; }.sw-package { gap:var(--space-2); padding:var(--space-2); }.sw-package__icon { display:none; }.sw-package__state { font-size:9px; }.sw-identity { padding:var(--space-4); }.sw-foot { flex-wrap:wrap; } }
@container(max-width:560px) { .sw-workspace { display:flex; flex-direction:column; flex:none; min-height:1000px; }.sw-catalog { height:440px; flex:none; }.sw-inspector { height:560px; flex:none; }.sw-toolbar { padding:var(--space-3); }.sw-package__icon { display:grid; }.sw-version-flow { margin:var(--space-3); }.sw-foot > button { margin-left:var(--space-4); } }
@media(max-width:600px) { .sw { height:auto; min-height:100%; overflow:visible; } }
@media(prefers-reduced-motion:reduce) { .sw-package { transition:none; } }
</style>
