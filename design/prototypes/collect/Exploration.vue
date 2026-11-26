<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { directions, navigation, specimens, sampleRecords, type Specimen, type Surface } from './content';
import Icon from './Icon.vue';
import CollectorList from './CollectorList.vue';
import Detail from './Detail.vue';
import FlowCanvas from './FlowCanvas.vue';
import Wizard from './Wizard.vue';
import Capacity from './Capacity.vue';
import Settings from './Settings.vue';

const params = new URLSearchParams(location.search);
const direction = ref(Math.max(0, directions.findIndex(item => item.id === params.get('view'))));
const surface = ref<Surface>(navigation.find(item => item.id === params.get('page'))?.id ?? 'collectors');
const dark = ref(params.get('theme') === 'dark');
const clean = ref(params.get('clean') === '1');
const notes = ref(false);
const current = computed(() => directions[direction.value]);
const query = ref('');
const filter = ref('全部采集器');
const category = ref('全部分类');
const selectedId = ref(31);
const selected = computed(() => specimens.find(item => item.id === selectedId.value) ?? specimens[0]);
const rows = computed(() => specimens.filter(item => `${item.name} ${item.code} ${item.source}`.toLowerCase().includes(query.value.trim().toLowerCase()) && (category.value === '全部分类' || item.category === category.value) && (filter.value === '全部采集器' || filter.value === '需要处理' && item.tone === 'danger' || filter.value === '运行中' && item.status === '运行中' || filter.value === '未启用' && !item.enabled)));
const categories = ['全部分类', '业务数据', '公开信息', '未分类'];
const drawer = ref<Specimen | null>(null);
const detailTab = ref('概览');
const dialog = ref<{ title: string; kind: string } | null>(null);
const dialogEl = ref<HTMLDialogElement | null>(null);
const newOpen = ref(false);
const designerItem = ref<Specimen | null>(null);
const toast = ref('');
const resultsQuery = ref('');
const recordView = ref('全部字段');
const runState = ref('全部状态');
const workspaceTab = ref('流程');
const keptViews = ref<string[]>([]);
const kept = computed(() => keptViews.value.includes(current.value.id));
let lastFocus: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function notify(message: string) { toast.value = message; clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.value = '', 3400); }
function markView() {
  if (kept.value) keptViews.value = keptViews.value.filter(id => id !== current.value.id);
  else keptViews.value = [...keptViews.value, current.value.id];
  notify(kept.value ? `已标记「${current.value.name}」，可在对话中选择此方案或提出组合要求。` : '已取消标记。');
}
function select(item: Specimen) { selectedId.value = item.id; }
function openDetail(item: Specimen, tab = '概览') { lastFocus = document.activeElement as HTMLElement | null; detailTab.value = tab; drawer.value = item; nextTick(() => document.querySelector<HTMLButtonElement>('.drawer-close')?.focus()); }
function closeDetail() { drawer.value = null; lastFocus?.focus(); }
function trapDrawerFocus(event: KeyboardEvent) {
  const controls = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not([disabled]),input,select,textarea,[tabindex="0"]'));
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
}
function design(item: Specimen) { designerItem.value = item; }
function run(item: Specimen) { action(`运行「${item.name}」`); }
function action(title: string) {
  dialog.value = { title, kind: title.includes('删除') || title.includes('停用') || title.includes('停止') || title.includes('回滚') ? 'confirm' : 'preview' };
  nextTick(() => dialogEl.value?.showModal());
}
function closeDialog() { dialogEl.value?.close(); dialog.value = null; }
function confirmDialog() { notify('已完成交互预览；没有请求后端，也没有改变线上数据。'); closeDialog(); }
function changeView(index: number) { direction.value = index; drawer.value = null; designerItem.value = null; newOpen.value = false; }
function changeSurface(id: Surface) { surface.value = id; drawer.value = null; query.value = ''; }
function clearFilters() { query.value = ''; filter.value = '全部采集器'; category.value = '全部分类'; }
function countFilter(label: string) { return label === '全部采集器' ? specimens.length : label === '需要处理' ? specimens.filter(i => i.tone === 'danger').length : label === '运行中' ? specimens.filter(i => i.status === '运行中').length : specimens.filter(i => !i.enabled).length; }
function groupRows(group: string) { return rows.value.filter(item => item.category === group); }
function groupCount(group: string) { return specimens.filter(item => item.category === group).length; }
const problemRows = computed(() => rows.value.filter(item => item.tone === 'danger'));
const runningRows = computed(() => rows.value.filter(item => item.status === '运行中'));
const otherRows = computed(() => rows.value.filter(item => item.tone !== 'danger' && item.status !== '运行中'));
const scheduledRows = specimens.filter(item => item.enabled);
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { if (dialog.value) return; drawer.value = null; newOpen.value = false; designerItem.value = null; notes.value = false; }
  if (event.target instanceof HTMLElement && /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
  if (dialog.value || newOpen.value || designerItem.value || drawer.value) return;
  if (event.key === 'ArrowRight') changeView((direction.value + 1) % directions.length);
  if (event.key === 'ArrowLeft') changeView((direction.value + directions.length - 1) % directions.length);
  if (event.key === '/') { event.preventDefault(); document.querySelector<HTMLInputElement>('.search-input input')?.focus(); }
}
watch(dark, value => { document.documentElement.classList.toggle('dark', value); document.documentElement.setAttribute('data-vxe-ui-theme', value ? 'dark' : 'light'); }, { immediate: true });
watch([direction, surface, dark, clean], () => { const search = new URLSearchParams({ view: current.value.id, page: surface.value, theme: dark.value ? 'dark' : 'light' }); if (clean.value) search.set('clean', '1'); history.replaceState(null, '', `${location.pathname}?${search}`); });
window.addEventListener('keydown', keydown);
onBeforeUnmount(() => { window.removeEventListener('keydown', keydown); clearTimeout(toastTimer); });
const resultRows = computed(() => sampleRecords.filter(item => `${item.id} ${item.name}`.includes(resultsQuery.value)));
const runRows = computed(() => specimens.filter(item => item.totalRuns > 0 && (runState.value === '全部状态' || item.status === runState.value)));
const visibleRuns = computed(() => runRows.value.filter(item => `${item.name} ${item.task}`.includes(query.value)));
</script>
<template>
  <div class="design-exploration" :class="[`view-${current.id}`, { clean }]">
    <aside v-if="!clean" class="design-rail" aria-label="设计方案选择">
      <a href="?view=focus" class="design-brand"><span class="brand-mark"><Icon name="layers" :size="21" /></span><span><strong>collect<span class="muted"> / </span>koi</strong><small>采集平台 · 设计探索</small></span></a>
      <div class="rail-label">五种操作方式 <span>← →</span></div>
      <nav class="variant-nav"><button v-for="(item, index) in directions" :key="item.id" :class="{ active: index === direction }" :aria-current="index === direction ? 'page' : undefined" @click="changeView(index)"><span class="variant-index">{{ String(index + 1).padStart(2, '0') }}</span><span><strong>{{ item.name }}</strong><small>{{ item.en }}</small></span><Icon name="chevron" :size="14" /></button></nav>
      <div class="rail-description"><p>{{ current.line }}</p><button class="text-button" @click="notes = true">设计说明与取舍 <Icon name="arrow" :size="14" /></button></div>
      <div class="rail-footer"><div class="theme-toggle"><button :aria-pressed="!dark" :class="{ active: !dark }" @click="dark = false"><Icon name="sun" :size="15" />浅色</button><button :aria-pressed="dark" :class="{ active: dark }" @click="dark = true"><Icon name="moon" :size="15" />深色</button></div><button class="button keep-button" :class="{ primary: kept }" @click="markView"><Icon name="check" :size="15" />{{ kept ? '已标记当前方案' : '标记当前方案' }}</button><button class="text-button" @click="clean = true"><Icon name="expand" :size="14" />查看纯页面</button><p class="prototype-note">独立 UI 图稿 · 示例数据<br />未接业务接口 · koi 系统令牌</p></div>
    </aside>
    <div class="product-shell">
      <header class="app-header"><div class="product-brand"><span class="brand-mark small"><Icon name="layers" :size="19" /></span><strong>数据采集</strong><span class="product-divider" /><span class="muted">采集与调度平台</span></div><div class="header-actions"><span class="environment"><i />设计预览</span><button class="icon-button" :aria-label="dark ? '切换浅色' : '切换深色'" @click="dark = !dark"><Icon :name="dark ? 'sun' : 'moon'" :size="17" /></button><button class="avatar" aria-label="预览用户资料" @click="action('预览用户资料')">陈</button></div></header>
      <nav class="product-nav" aria-label="采集平台导航"><button v-for="nav in navigation" :key="nav.id" :class="{ active: surface === nav.id }" @click="changeSurface(nav.id)"><Icon :name="nav.icon" :size="16" />{{ nav.label }}<span v-if="nav.id === 'capacity'" class="nav-new">拟扩展</span></button><span class="spacer" /><button class="nav-help" @click="action('查看采集操作帮助')">使用帮助 <Icon name="arrow" :size="13" /></button></nav>
      <main class="product-main">
        <template v-if="surface === 'collectors'">
          <header class="page-heading"><div><div class="breadcrumb">数据采集 <Icon name="chevron" :size="12" />采集器</div><h1>{{ current.id === 'ops' ? '运行现场' : current.id === 'guide' ? '让数据开始流动。' : '采集器' }}</h1><p>{{ current.id === 'ops' ? '1 个需要处理，1 个运行中。先关注影响采集的问题。' : current.id === 'guide' ? '连接来源，提取字段，把数据交到正确的地方。' : '管理数据从哪里来、如何处理，以及什么时候运行。' }}</p></div><div class="heading-actions"><button class="button" @click="action('刷新采集器列表')"><Icon name="refresh" :size="15" /><span>刷新</span></button><button class="button primary" @click="newOpen = true"><Icon name="plus" :size="16" />新建采集器</button></div></header>
          <template v-if="current.id === 'guide'"><Wizard @design="design(selected)" @done="notify('已完成图稿中的配置流程；正式保存与试跑将在选定方案后接入真实接口。')" /><div class="section-heading collection-section-heading"><div><h2>已有采集器</h2><p>6 个采集器，按业务分类管理</p></div><button class="text-button" @click="changeSurface('runs')">查看全部运行 <Icon name="arrow" :size="15" /></button></div></template>
          <div class="list-toolbar" :class="{ 'toolbar-space': current.id === 'space' }"><div class="filter-tabs"><button v-for="label in ['全部采集器', '需要处理', '运行中', '未启用']" :key="label" :class="{ active: filter === label }" @click="filter = label">{{ label }}<span :class="{ 'danger-text': label === '需要处理' }">{{ countFilter(label) }}</span></button></div><span class="spacer" /><label class="search-input"><Icon name="search" :size="16" /><input v-model="query" aria-label="搜索采集器" placeholder="搜索名称或编码" /><kbd>/</kbd></label><select v-if="current.id !== 'space'" v-model="category" aria-label="按分类筛选"><option v-for="name in categories" :key="name">{{ name }}</option></select></div>
          <template v-if="current.id === 'focus'"><div class="focus-layout"><section class="panel list-panel"><CollectorList :rows="rows" :selected="selected.id" @select="select" @run="run" @design="design" /><footer class="list-footer"><span>共 {{ rows.length }} 个采集器</span><span>最近状态将由后端批量摘要提供</span></footer></section><aside class="focus-context"><div class="context-label">当前采集器 <button class="icon-button" aria-label="打开完整详情" @click="openDetail(selected)"><Icon name="expand" :size="15" /></button></div><Detail :key="selected.id" :item="selected" @action="action" @run="run" /></aside></div><div class="quiet-runtime"><span><i class="status-dot success" />自动调度 4 个</span><span>本机执行中 1 个</span><span>默认线程 4</span><button class="text-button" @click="changeSurface('capacity')">查看运行容量 <Icon name="arrow" :size="13" /></button></div></template>
          <template v-else-if="current.id === 'guide'">
            <section v-for="group in categories.slice(1)" :key="group" class="guided-group">
              <h3><Icon name="folder" :size="16" />{{ group }}<span>{{ groupRows(group).length }}</span></h3>
              <CollectorList v-if="groupRows(group).length" :rows="groupRows(group)" @select="openDetail($event)" @run="run" @design="design" />
              <p v-else class="panel-note">当前分类没有匹配的采集器</p>
            </section>
          </template>
          <template v-else-if="current.id === 'ops'">
            <div class="ops-layout">
              <section class="ops-queues">
                <div class="incident-panel">
                  <div class="section-heading"><h2><Icon name="warning" />需要处理</h2><span class="badge danger">{{ problemRows.length }} 个异常</span></div>
                  <article v-for="item in problemRows" :key="item.id" class="incident">
                    <div><button class="object-title-button" @click="openDetail(item, '运行')">{{ item.name }}<Icon name="arrow" :size="15" /></button><p>{{ item.error }}</p><small>{{ item.task }} · {{ item.last }}</small></div>
                    <div class="incident-actions"><button class="button" @click="openDetail(item, '运行')">定位失败节点</button><button class="text-button" @click="design(item)">调整请求配置</button></div>
                  </article>
                  <p v-if="!problemRows.length" class="inline-success"><Icon name="check" :size="16" />当前筛选下没有异常</p>
                </div>
                <section class="panel"><div class="panel-heading"><h3><span class="status-dot brand" />正在运行</h3><button class="text-button" @click="changeSurface('runs')">全部运行</button></div><CollectorList :rows="runningRows" @select="openDetail($event, '运行')" @run="run" @design="design" /></section>
                <section class="panel"><div class="panel-heading"><h3>其他采集器</h3><span class="muted">正常 / 未启用</span></div><CollectorList :rows="otherRows" @select="openDetail($event)" @run="run" @design="design" /></section>
              </section>
              <aside class="ops-side">
                <section class="panel"><div class="panel-heading"><h3>运行容量</h3><span class="badge neutral">拟扩展</span></div><div class="capacity-mini"><div v-for="name in ['请求 / 秒', '待处理令牌', '确认写入 / 秒', '请求 P95']" :key="name"><span>{{ name }}</span><strong>—</strong></div></div><p class="panel-note">当前接口尚未提供这些指标。</p><button class="panel-link" @click="changeSurface('capacity')">查看容量改造 <Icon name="arrow" :size="14" /></button></section>
                <section class="panel"><div class="panel-heading"><h3>接下来执行</h3></div><button v-for="item in scheduledRows" :key="item.id" class="next-run-row" @click="openDetail(item, '调度')"><span><strong>{{ item.name }}</strong><small>{{ item.schedule }}</small></span><time>{{ item.next }}</time></button></section>
              </aside>
            </div>
          </template>
          <template v-else-if="current.id === 'space'">
            <div class="workspace-layout">
              <aside class="workspace-directory"><span class="eyebrow">采集分类</span><button v-for="name in categories" :key="name" :class="{ active: category === name }" @click="category = name"><Icon name="folder" :size="15" /><span>{{ name }}</span><small>{{ name === '全部分类' ? 6 : groupCount(name) }}</small></button><button class="text-button manage-category" @click="action('管理采集分类')"><Icon name="plus" :size="14" />管理分类</button></aside>
              <aside class="workspace-list"><span class="eyebrow">{{ rows.length }} 个采集器</span><button v-for="item in rows" :key="item.id" :class="{ active: selected.id === item.id }" @click="select(item)"><span class="status-dot" :class="item.tone" /><span><strong :title="item.name">{{ item.name }}</strong><small>{{ item.schedule }} · {{ item.status }}</small></span><Icon name="chevron" :size="12" /></button><div v-if="!rows.length" class="empty"><strong>没有匹配结果</strong><button class="text-button" @click="clearFilters">清空筛选</button></div></aside>
              <Detail class="workspace-detail" :key="`${selected.id}-${workspaceTab}`" :item="selected" :initial-tab="workspaceTab" @action="action" @run="run" />
            </div>
          </template>
          <template v-else><section class="pipeline-list"><article v-for="item in rows" :key="item.id" class="pipeline-item"><header><button class="object-title-button" @click="openDetail(item)"><span class="status-dot" :class="item.tone" />{{ item.name }}</button><span class="badge neutral">{{ item.category }}</span><span class="spacer" /><span class="status" :class="item.tone"><i />{{ item.status }}</span><button class="button small" :disabled="item.status === '运行中'" @click="run(item)"><Icon name="play" :size="13" />运行</button><button class="text-button" @click="design(item)">编辑流程 <Icon name="arrow" :size="14" /></button></header><div class="pipeline-path"><button class="path-stage source" @click="design(item)"><Icon :name="item.source.includes('数据库') ? 'database' : 'globe'" /><span><small>来源</small><strong>{{ item.source }}</strong></span></button><div class="path-connector"><span /><Icon name="chevron" :size="13" /></div><button class="path-stage process" @click="design(item)"><Icon name="scan" /><span><small>处理</small><strong>提取 · 去重 · 转换</strong></span><em>{{ item.nodes }} 节点</em></button><div class="path-connector"><span /><Icon name="chevron" :size="13" /></div><button class="path-stage output" @click="openDetail(item, '数据')"><Icon name="database" /><span><small>去向</small><strong>{{ item.destination }}</strong></span></button><div class="path-result"><strong>{{ item.records.toLocaleString('zh-CN') }}</strong><small>累计产出</small></div></div><footer><span v-if="item.error" class="danger-text"><Icon name="warning" :size="13" />{{ item.error }}</span><span v-else>最近运行 {{ item.last }} · {{ item.cost }} · 本次产出 {{ item.produced }} 条</span><span class="spacer" /><button class="text-button" @click="openDetail(item, '调度')"><Icon name="clock" :size="13" />{{ item.schedule }}</button></footer></article><div v-if="!rows.length" class="empty"><strong>没有匹配的采集器</strong><button class="button" @click="clearFilters">清空筛选</button></div></section></template>
        </template>
        <template v-else-if="surface === 'runs'">
          <header class="page-heading"><div><div class="breadcrumb">数据采集 <Icon name="chevron" :size="12" />运行记录</div><h1>每次运行，都有迹可循。</h1><p>从运行状态，直接定位节点、日志和本次产出。</p></div><button class="button" @click="action('清理历史运行记录')">清理历史</button></header>
          <section class="panel">
            <div class="list-toolbar"><label class="search-input"><Icon name="search" :size="16" /><input v-model="query" aria-label="搜索运行记录" placeholder="按采集器名称或运行 ID 搜索" /></label><select v-model="runState" aria-label="运行状态"><option>全部状态</option><option>运行中</option><option>需处理</option><option>正常</option><option>已停用</option></select><span class="spacer" /><button class="button small" @click="action('配置自动刷新')"><Icon name="refresh" :size="14" />不自动刷新</button><button class="button small" @click="action('查看流程执行统计')">执行统计</button></div>
            <div class="data-table-wrap"><table class="data-table runs-table"><thead><tr><th>运行状态</th><th>采集器 / 运行 ID</th><th>触发</th><th>开始时间</th><th>耗时</th><th>请求 / 产出</th><th>查看</th></tr></thead><tbody><tr v-for="item in visibleRuns" :key="item.id"><td><span class="status" :class="item.tone"><i />{{ item.status }}</span></td><td><strong>{{ item.name }}</strong><small class="mono">{{ item.task }}</small></td><td>{{ item.trigger }}</td><td>{{ item.last }}</td><td>{{ item.cost }}</td><td>{{ item.requests }} / {{ item.produced.toLocaleString() }}</td><td><div class="row-actions"><button class="text-button" @click="openDetail(item, '运行')">节点与日志</button><button class="text-button" @click="openDetail(item, '数据')">产出</button><button class="icon-button" aria-label="运行更多操作" @click="action('运行操作：回放、质量报告、重新运行、删除')"><Icon name="more" :size="17" /></button></div></td></tr></tbody></table></div>
            <footer class="list-footer"><span>设计样本 · 每个采集器的最近一次运行</span><button class="text-button" @click="action('预览运行记录分页')">共 3,246 次运行 · 第 1 页</button></footer>
          </section>
        </template>
        <template v-else-if="surface === 'results'"><header class="page-heading"><div><div class="breadcrumb">数据采集 <Icon name="chevron" :size="12" />数据结果</div><h1>找到需要的数据。</h1><p>结构化结果与全文检索合并入口，保留按采集器和运行筛选。</p></div><button class="button" @click="action('导出当前筛选结果')"><Icon name="download" :size="15" />导出</button></header><section class="panel"><div class="list-toolbar"><label class="search-input wide"><Icon name="search" :size="17" /><input v-model="resultsQuery" aria-label="全文检索结果" placeholder="搜索业务主键、来源地址或任意字段内容" /></label><select aria-label="结果采集器"><option>商品目录同步</option><option>全部采集器</option></select><button class="button" @click="action('预览结果高级筛选：运行 ID、节点、业务主键、来源地址')"><Icon name="filter" :size="15" />高级筛选</button><span class="spacer" /><select v-model="recordView" aria-label="结果字段视图"><option>全部字段</option><option>精简字段</option></select></div><div class="data-table-wrap"><table class="data-table"><thead><tr><th>业务主键</th><th>商品名称</th><th>价格</th><th v-if="recordView === '全部字段'">来源 / 节点 / 运行</th><th>采集时间</th><th>操作</th></tr></thead><tbody><tr v-for="record in resultRows" :key="record.id"><td class="mono">{{ record.id }}</td><td>{{ record.name }}</td><td>{{ record.price }}</td><td v-if="recordView === '全部字段'"><span>api.example.com/products</span><small>output · {{ specimens[0].taskId }}</small></td><td>{{ record.updated }}</td><td><button class="text-button" @click="action(`查看结果 ${record.id}：固定资料与全部动态字段`)">详情</button></td></tr></tbody></table></div><div v-if="!resultRows.length" class="empty"><strong>没有匹配结果</strong><span>检查关键词或换一个采集器。</span></div><footer class="list-footer"><span>设计样本 · {{ resultRows.length }} 条记录</span><div class="row-actions"><button class="text-button" @click="action('管理结果字段定义')">字段定义</button><button class="text-button" @click="action('重建结果全文索引')">索引维护</button><button class="text-button danger-text" @click="action('清空当前范围的结果')">清空当前范围</button></div></footer></section><p class="page-footnote">选择“全部采集器”时只展示公共固定列，动态字段放在详情中；具体 schema 由字段定义接口提供。</p></template>
        <template v-else-if="surface === 'capacity'"><header class="page-heading"><div><div class="breadcrumb">数据采集 <Icon name="chevron" :size="12" />运行容量</div><h1>看清瓶颈，再提升吞吐。</h1><p>分别观察请求、处理与写入，避免只提高线程数。</p></div><button class="button" @click="changeSurface('settings')">运行参数 <Icon name="arrow" :size="15" /></button></header><Capacity @action="action" /></template>
        <template v-else><header class="page-heading"><div><div class="breadcrumb">数据采集 <Icon name="chevron" :size="12" />资源与设置</div><h1>共用资源，只维护一次。</h1><p>把平台资源和采集器自身配置分清，入口保持可见。</p></div></header><Settings @action="action" /></template>
      </main>
      <footer class="product-footer"><span>koi · 采集与调度</span><span>UI 图稿 · 示例数据 · {{ current.name }}</span></footer>
    </div>
    <button v-if="clean" class="restore-tools button" @click="clean = false"><Icon name="layers" :size="14" />设计方案</button>
    <div v-if="drawer" class="drawer-backdrop" @click.self="closeDetail"><aside class="detail-drawer" role="dialog" aria-modal="true" :aria-label="drawer.name" @keydown.tab="trapDrawerFocus"><button class="drawer-close icon-button" aria-label="关闭采集器详情" @click="closeDetail"><Icon name="close" /></button><Detail :key="`${drawer.id}-${detailTab}`" :item="drawer" :initial-tab="detailTab" @action="action" @run="run" /></aside></div>
    <div v-if="newOpen" class="full-overlay"><header class="editor-header"><button class="button" @click="newOpen = false"><Icon name="back" :size="16" />返回采集器</button><strong>新建采集器</strong><span class="spacer" /><span class="muted">设计图稿</span></header><div class="wizard-overlay-body"><Wizard @design="newOpen = false; design(selected)" @done="newOpen = false; notify('已完成图稿预览，线上数据未改变。')" /></div></div>
    <div v-if="designerItem" class="full-overlay"><header class="editor-header"><button class="button" @click="designerItem = null"><Icon name="back" :size="16" />返回采集器</button><div><strong>{{ designerItem.name }}</strong><small>流程设计 · 图稿交互</small></div><span class="spacer" /><button class="button" @click="action('试运行草稿：不保存采集结果')"><Icon name="play" :size="14" />试跑</button><button class="button primary" @click="action('保存流程草稿')">保存流程</button></header><FlowCanvas :item="designerItem" @action="action" /><footer class="editor-footer">请求头 / Cookie / 变量 / 字段 / 条件连线 / 异常流转 / 子流程 / AI 均保留完整配置入口。<button class="text-button" @click="action('查看流程级参数：超时、请求头、Cookie、变量')">流程参数</button></footer></div>
    <div v-if="notes" class="notes-backdrop" @click.self="notes = false"><section class="design-notes" role="dialog" aria-modal="true" aria-label="方案说明"><button class="notes-close icon-button" aria-label="关闭设计说明" @click="notes = false"><Icon name="close" /></button><span class="eyebrow">{{ String(direction + 1).padStart(2, '0') }} / {{ current.en }}</span><h2>{{ current.name }}</h2><p>{{ current.description }}</p><dl><dt>记忆点</dt><dd>{{ current.signature }}</dd><dt>信息取舍</dt><dd>{{ current.tradeoff }}</dd><dt>排版</dt><dd>{{ current.typography }}</dd><dt>色彩应用</dt><dd>{{ current.emphasis }}</dd><dt>动效</dt><dd>{{ current.motion }}</dd><dt>完整能力</dt><dd>五套方案共用详情、流程、运行、数据、调度、版本、资源与容量页。低频字段集中于完整资料，没有删除业务能力。</dd></dl><p class="field-help">字体、品牌、中性色、状态、圆角、阴影与缓动均来自系统 koi；示例数据仅在 design/prototypes 中。</p></section></div>
    <dialog ref="dialogEl" class="action-dialog" @cancel="dialog = null" @click="(event: MouseEvent) => { if (event.target === dialogEl) closeDialog(); }"><template v-if="dialog"><div class="section-heading"><h2>{{ dialog.title }}</h2><button class="icon-button" aria-label="关闭操作预览" @click="closeDialog"><Icon name="close" /></button></div><p>{{ dialog.kind === 'confirm' ? '正式操作会先展示影响范围，确认后才提交。本图稿用于检查操作路径，取消即可返回。' : '这是独立设计图稿中的操作预览。正式实现将复用现有后端契约，所需新能力按改造说明扩展。' }}</p><div class="callout neutral"><Icon name="layers" /><span>示例数据 · 不请求真实接口 · 不改变线上数据</span></div><div class="dialog-actions"><button class="button" @click="closeDialog">取消</button><button class="button primary" @click="confirmDialog">{{ dialog.kind === 'confirm' ? '确认预览' : '完成预览' }}</button></div></template></dialog>
    <div v-if="toast" class="toast" role="status"><Icon name="check" :size="16" />{{ toast }}</div>
  </div>
</template>
