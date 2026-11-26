<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { directions, specimens, subjects, type Subject, type Specimen } from './content';
import ObjectDetail from './ObjectDetail.vue';
import MetricStrip from './MetricStrip.vue';

const initial = new URLSearchParams(location.search);
const direction = ref(Math.max(0, directions.findIndex(item => item.id === initial.get('view'))));
const subject = ref<Subject>(subjects.find(item => item.id === initial.get('page'))?.id ?? 'hosts');
const dark = ref(initial.get('theme') === 'dark');
const rail = ref(initial.get('clean') !== '1');
const query = ref('');
const status = ref('全部状态');
const group = ref('全部分组');
const selectedId = ref(specimens[subject.value][0].id);
const filtersOpen = ref(false);
const toolsOpen = ref(false);
const timeRange = ref('最近1小时');
const traceId = ref('');
const notesOpen = ref(false);
const drawerItem = ref<Specimen | null>(null);
const actionDialog = ref<{ name: string; item?: Specimen } | null>(null);
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout>;
const current = computed(() => directions[direction.value]);
const meta = computed(() => subjects.find(item => item.id === subject.value)!);
const rows = computed(() => specimens[subject.value]);
const visible = computed(() => rows.value.filter(item => (status.value === '全部状态' || item.status === status.value) && (group.value === '全部分组' || item.group === group.value) && `${item.name} ${item.subtitle} ${item.message} ${item.id}`.toLowerCase().includes(query.value.toLowerCase()) && (subject.value !== 'logs' || !traceId.value || item.fields.some(field => field.label === 'Trace ID' && field.value.includes(traceId.value)))));
const selected = computed(() => visible.value.find(item => item.id === selectedId.value) ?? visible.value[0]);
const statuses = computed(() => ['全部状态', ...new Set(rows.value.map(item => item.status))]);
const groups = computed(() => ['全部分组', ...new Set(rows.value.map(item => item.group))]);
const lanes = computed(() => [
  { name: subject.value === 'hosts' ? '在线运行' : subject.value === 'tasks' ? '已完成' : '正常记录', tone: 'success', rows: visible.value.filter(item => item.tone === 'success') },
  { name: subject.value === 'hosts' ? '等待检测' : subject.value === 'tasks' ? '执行中 / 已停止' : '警告 / 调试', tone: 'warning', rows: visible.value.filter(item => item.tone === 'warning' || item.tone === 'neutral') },
  { name: subject.value === 'hosts' ? '连接异常' : subject.value === 'tasks' ? '执行失败' : '错误记录', tone: 'danger', rows: visible.value.filter(item => item.tone === 'danger') },
]);
const compareFields = computed(() => rows.value[0].fields.map(field => field.label));
function countGroup(name: string) { return rows.value.filter(item => item.group === name).length; }
function countTone(tone: string) { return rows.value.filter(item => item.tone === tone).length; }
function countStatus(value: string) { return value === '全部状态' ? rows.value.length : rows.value.filter(item => item.status === value).length; }
function showToast(message: string) { toast.value = message; clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.value = '', 2600); }
async function action(name: string, item?: Specimen) {
  if (name.startsWith('复制') && item) {
    const text = name === '复制堆栈' ? item.fields.find(field => field.label === '堆栈')?.value ?? '' : item.message;
    try { await navigator.clipboard.writeText(text); showToast('已复制'); } catch { showToast('浏览器未允许复制，请从完整资料选取文本'); }
    return;
  }
  actionDialog.value = { name, item };
}
function reset() { query.value = ''; traceId.value = ''; status.value = '全部状态'; group.value = '全部分组'; }
watch(subject, () => { reset(); selectedId.value = rows.value[0].id; drawerItem.value = null; });
watch(dark, value => { document.documentElement.classList.toggle('dark', value); document.documentElement.setAttribute('data-vxe-ui-theme', value ? 'dark' : 'light'); }, { immediate: true });
watch([direction, subject, dark, rail], () => {
  const params = new URLSearchParams({ view: current.value.id, page: subject.value, theme: dark.value ? 'dark' : 'light' });
  if (!rail.value) params.set('clean', '1');
  history.replaceState(null, '', `${location.pathname}?${params}`);
});
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { drawerItem.value = null; actionDialog.value = null; notesOpen.value = false; }
  if (event.target instanceof HTMLElement && /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
  if (event.key === '/') { event.preventDefault(); document.querySelector<HTMLInputElement>('.search-box input')?.focus(); }
  if (event.key === 'ArrowRight') direction.value = (direction.value + 1) % 6;
  if (event.key === 'ArrowLeft') direction.value = (direction.value + 5) % 6;
}
window.addEventListener('keydown', keydown);
onBeforeUnmount(() => { window.removeEventListener('keydown', keydown); clearTimeout(toastTimer); });
</script>

<template>
  <div class="exploration" :class="{ 'rail-hidden': !rail }">
    <aside v-if="rail" class="design-rail" aria-label="设计预览控制">
      <div class="rail-brand"><span class="koi-mark" aria-hidden="true">k</span><div><strong>koi<span> / </span>design</strong><small>页面设计探索 · 06 DIRECTIONS</small></div></div>
      <div class="rail-section-label">挑选一个真实页面类型</div>
      <div class="subject-switch"><button v-for="page in subjects" :key="page.id" :aria-pressed="subject === page.id" @click="subject = page.id"><span>{{ page.id === 'hosts' ? '▤' : page.id === 'tasks' ? '⑂' : '≡' }}</span>{{ page.name }}</button></div>
      <div class="rail-section-label">切换构图 <span>← →</span></div>
      <nav class="direction-nav" aria-label="六套设计"><button v-for="(variant, index) in directions" :key="variant.id" :class="{ active: index === direction }" :aria-current="index === direction ? 'page' : undefined" @click="direction = index"><span class="direction-number">{{ String(index + 1).padStart(2, '0') }}</span><span><strong>{{ variant.name }}</strong><small>{{ variant.en }}</small></span><span class="nav-arrow">↗</span></button></nav>
      <div class="rail-bottom"><p>{{ current.tagline }}</p><button class="rationale-button" @click="notesOpen = true">看设计说明 <span>↗</span></button><div class="theme-switch"><button :aria-pressed="!dark" @click="dark = false">☼ 浅色</button><button :aria-pressed="dark" @click="dark = true">◐ 深色</button></div><small class="prototype-label">独立设计稿 · 示例数据<br />{{ meta.source }}</small><button class="quiet-button" @click="rail = false">收起预览工具 · 查看纯页面 ↗</button></div>
    </aside>
    <main class="design-stage" :class="`view-${current.id}`" :aria-label="`${current.name} · ${meta.name}`">
      <div class="work-surface">
        <aside v-if="current.id === 'atelier'" class="taxonomy">
          <div class="taxonomy-identity"><span class="taxonomy-icon">▤</span><strong>{{ meta.name }}</strong><small>{{ meta.en }}</small></div>
          <button class="taxonomy-all" :class="{ active: group === '全部分组' }" @click="group = '全部分组'"><span>全部{{ subject === 'hosts' ? '资产' : subject === 'tasks' ? '任务' : '日志' }}</span><b>{{ rows.length }}</b></button>
          <div class="section-label">{{ subject === 'hosts' ? '资产分组' : subject === 'tasks' ? '触发方式' : '应用' }}</div>
          <button v-for="name in groups.slice(1)" :key="name" class="taxonomy-group" :class="{ active: group === name }" @click="group = name"><span class="folder-icon">⌑</span><span>{{ name }}</span><small>{{ countGroup(name) }}</small></button>
          <div class="taxonomy-summary"><div class="segmented-health"><i v-for="item in rows" :key="item.id" :class="`tone-${item.tone}`"></i></div><p>{{ countTone('success') }} 正常 <span> / {{ rows.length }} 个对象</span></p><small>状态来自当前设计样本</small></div>
        </aside>
        <div class="workspace">
          <div class="utility-row">
            <label class="search-box"><span aria-hidden="true">⌕</span><input v-model="query" :placeholder="subject === 'hosts' ? '搜索名称、编码或地址' : subject === 'tasks' ? '搜索采集器、运行 ID' : '搜索消息、Logger、Trace ID'" aria-label="搜索设计样本" /><kbd>/</kbd></label>
            <div class="filter-anchor"><button class="filter-button" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen"><span aria-hidden="true">☷</span> 筛选 <b v-if="status !== '全部状态' || group !== '全部分组'">●</b></button><div v-if="filtersOpen" class="filter-popover"><label>状态<select v-model="status"><option v-for="value in statuses" :key="value">{{ value }}</option></select></label><label>{{ subject === 'logs' ? '应用' : '分组 / 触发' }}<select v-model="group"><option v-for="value in groups" :key="value">{{ value }}</option></select></label><template v-if="subject === 'logs'"><label>实例<select><option>全部实例</option><option>instance-194</option></select></label><label>Trace ID<input v-model="traceId" placeholder="输入链路标识" /></label></template><button @click="reset">清空筛选</button></div></div>
            <span class="utility-spacer"></span><span class="results-count">{{ visible.length }} 个{{ subject === 'hosts' ? '资产' : subject === 'tasks' ? '运行' : '记录' }}</span>
            <button class="icon-button refresh-button" aria-label="刷新设计预览" @click="showToast('设计样本已重新显示')">↻</button><div class="tools-anchor"><button class="icon-button" aria-label="更多页面操作" :aria-expanded="toolsOpen" @click="toolsOpen = !toolsOpen">⋯</button><div v-if="toolsOpen" class="tools-menu"><button v-for="name in subject === 'hosts' ? ['导入主机', '导出主机', '批量启用', '批量停用', '移动分组', '添加分组'] : subject === 'tasks' ? ['自动刷新', '清理历史任务', '批量删除'] : ['复制检索链接', '自定义时间范围']" :key="name" @click="toolsOpen = false; action(name)">{{ name }}</button><p>当前样本 {{ rows.length }} 项<span v-if="subject === 'hosts'"> · 在线 {{ countStatus('在线') }} / 离线 {{ countStatus('离线') }} / 未知 {{ countStatus('待检测') }}</span></p></div></div><button class="primary main-action" @click="action(subject === 'hosts' ? '新增主机' : subject === 'tasks' ? '执行统计' : '保存检索条件')"><span aria-hidden="true">{{ subject === 'hosts' ? '+' : subject === 'tasks' ? '↗' : '⌑' }}</span>{{ subject === 'hosts' ? '新增主机' : subject === 'tasks' ? '执行统计' : '保存检索' }}</button>
          </div>
          <div v-if="subject === 'logs'" class="time-filters"><span>时间范围</span><button v-for="range in ['最近15分钟', '最近1小时', '最近3小时', '最近6小时', '最近24小时', '近7天', '今天', '自定义']" :key="range" :class="{ chosen: range === timeRange }" @click="timeRange = range; range === '自定义' ? action('自定义时间范围') : showToast(`已切换到${range}，样本均在该时间范围内`)">{{ range }}</button><button @click="showToast('设计预览链接可直接从地址栏复制')">复制链接 ↗</button></div>

          <div v-if="!visible.length" class="empty-results"><span>⌕</span><h2>没有符合条件的记录</h2><p>换一个名称，或清空筛选后再看。</p><button @click="reset">清空筛选</button></div>

          <div v-else-if="current.id === 'atelier'" class="atelier-layout">
            <section class="object-index" aria-label="对象列表"><div class="index-caption"><span>最近{{ subject === 'hosts' ? '检测' : subject === 'tasks' ? '执行' : '记录' }}</span><span>↓</span></div><button v-for="item in visible" :key="item.id" class="index-item" :class="{ selected: item.id === selected?.id }" @click="selectedId = item.id"><div><span class="small-symbol" :class="`tone-${item.tone}`">{{ subject === 'hosts' ? '▤' : subject === 'tasks' ? '⑂' : '≡' }}</span><span class="status" :class="`tone-${item.tone}`"><i></i>{{ item.status }}</span><time>{{ item.time }}</time></div><strong>{{ item.name }}</strong><small class="mono">{{ item.subtitle }}</small><MetricStrip :item="item" /><p v-if="subject === 'logs'">{{ item.message }}</p></button><div class="index-end">已显示全部 {{ visible.length }} 项</div></section>
            <ObjectDetail v-if="selected" :item="selected" @action="action" />
          </div>

          <div v-else-if="current.id === 'matrix'" class="matrix-layout">
            <div class="matrix-context"><span class="small-symbol">▦</span><span>{{ meta.name }}<small> / 全部记录</small></span><span class="quiet mono">{{ subject === 'logs' ? 'TIME ↓' : 'NAME ↑' }}</span></div>
            <div class="matrix-scroll"><table class="data-matrix"><thead><tr><th>{{ subject === 'hosts' ? '主机 / 地址' : subject === 'tasks' ? '采集器 / 运行 ID' : '应用 / Logger' }}</th><th>状态</th><th>{{ subject === 'logs' ? '消息' : '指标' }}</th><th>{{ subject === 'hosts' ? '分组' : subject === 'tasks' ? '触发' : '实例' }}</th><th>时间</th><th></th></tr></thead><tbody><tr v-for="item in visible" :key="item.id" :class="{ selected: item.id === selected?.id }" @click="selectedId = item.id"><td><button class="table-object" @click.stop="selectedId = item.id"><strong>{{ item.name }}</strong><small class="mono">{{ item.subtitle }}</small></button></td><td><span class="status" :class="`tone-${item.tone}`"><i></i>{{ item.status }}</span></td><td><MetricStrip v-if="item.metrics.length" :item="item" /><p v-else class="matrix-message">{{ item.message }}</p></td><td class="quiet">{{ subject === 'logs' ? 'instance-194' : item.group }}</td><td class="mono quiet">{{ item.time }}</td><td><button class="icon-button" :aria-label="`展开 ${item.name}`" @click.stop="drawerItem = item">↗</button></td></tr></tbody></table></div>
            <div v-if="selected" class="matrix-inspector"><div class="inspector-heading"><span class="status" :class="`tone-${selected.tone}`"><i></i>{{ selected.status }}</span><strong>{{ selected.name }}</strong><span class="mono quiet">{{ selected.id }}</span><button class="text-button" @click="drawerItem = selected">展开完整资料 ↗</button></div><p class="inspector-message">{{ selected.message }}</p><div class="inspector-fields"><div v-for="field in selected.fields.slice(0, 6)" :key="field.label"><small>{{ field.label }}</small><span>{{ field.value }}</span></div></div><div class="object-actions"><button v-for="name in selected.actions" :key="name" :class="{ 'danger-text': name === '删除' }" @click="action(name, selected)">{{ name }}</button></div></div>
          </div>

          <div v-else-if="current.id === 'lanes'" class="lanes-layout"><section v-for="lane in lanes" :key="lane.name" class="lane" :class="`tone-${lane.tone}`"><div class="lane-heading"><i></i><h2>{{ lane.name }}</h2><span>{{ lane.rows.length }}</span></div><div class="lane-body"><button v-for="item in lane.rows" :key="item.id" class="lane-item" @click="drawerItem = item"><div class="lane-item-meta"><span class="mono">{{ item.id }}</span><span>↗</span></div><h3>{{ item.name }}</h3><p class="mono item-subtitle">{{ item.subtitle }}</p><MetricStrip :item="item" /><p class="lane-message">{{ item.message }}</p><div class="lane-item-foot"><span>{{ item.group }}</span><time>{{ item.time }}</time></div></button><div v-if="!lane.rows.length" class="lane-empty">当前分组没有记录</div></div></section></div>

          <div v-else-if="current.id === 'timeline'" class="timeline-layout"><section class="timeline-feed"><div class="timeline-date"><span>11.25</span><div>星期三<small>2026 · {{ meta.name }}</small></div><span class="quiet">{{ visible.length }} 条记录</span></div><div v-for="item in visible" :key="item.id" class="timeline-event" :class="`tone-${item.tone}`"><time>{{ item.time }}</time><div class="timeline-spine"><i></i></div><button class="timeline-content" @click="drawerItem = item"><div><span class="status" :class="`tone-${item.tone}`"><i></i>{{ item.status }}</span><span class="quiet">{{ item.group }}</span><span class="event-arrow">↗</span></div><h3>{{ item.name }}</h3><p>{{ item.message }}</p><div class="timeline-meta"><span class="mono">{{ item.id }}</span><span v-for="metric in item.metrics" :key="metric.label">{{ metric.label }} <b>{{ metric.value }}</b></span></div></button></div></section><aside class="timeline-side"><span class="section-label">记录分布</span><div class="time-histogram" aria-label="六条示例记录的时间分布"><i v-for="item in rows" :key="item.id" :class="`tone-${item.tone}`"></i></div><div class="histogram-axis"><span>14:26</span><span>14:32</span></div><h3>沿着时间<br />找到发生的事。</h3><p>同一条时间线，保留状态、上下文和下一步操作。</p><div class="section-label">按状态查看</div><button v-for="value in statuses" :key="value" class="timeline-filter" :class="{ active: status === value }" @click="status = value"><span>{{ value }}</span><b>{{ countStatus(value) }}</b></button></aside></div>

          <div v-else-if="current.id === 'gallery' && selected" class="gallery-layout"><section class="focus-object"><div class="focus-identity"><span class="mono">{{ selected.id }}</span><span class="status" :class="`tone-${selected.tone}`"><i></i>{{ selected.status }}</span></div><div class="focus-intro"><div><span class="section-label">{{ meta.en }}</span><h2>{{ selected.name }}</h2><p class="mono">{{ selected.subtitle }}</p><div class="tagline"><span v-for="tag in selected.tags" :key="tag" class="tag">{{ tag }}</span></div></div><div class="object-glyph" aria-hidden="true"><span v-for="n in 3" :key="n"><i></i><i></i><b></b></span></div></div><MetricStrip :item="selected" large /><div class="focus-reading"><span class="context-dot" :class="`tone-${selected.tone}`"></span><p>{{ selected.message }}</p></div><div class="object-actions"><button v-for="(name, index) in selected.actions" :key="name" :class="{ primary: index === 0, 'danger-text': name === '删除' }" @click="action(name, selected)">{{ name }}<span v-if="index === 0">↗</span></button></div><div class="focus-fields"><div v-for="field in selected.fields.slice(0, 4)" :key="field.label"><small>{{ field.label }}</small><span>{{ field.value }}</span></div></div><button class="text-button" @click="drawerItem = selected">展开完整资料 · {{ selected.fields.length }} 项 ↗</button></section><section class="gallery-catalog"><div class="index-caption"><span>对象目录</span><span>{{ visible.length }}</span></div><button v-for="item in visible" :key="item.id" class="catalog-item" :class="{ selected: item.id === selected.id }" @click="selectedId = item.id"><span class="small-symbol" :class="`tone-${item.tone}`">{{ subject === 'hosts' ? '▤' : subject === 'tasks' ? '⑂' : '≡' }}</span><div><strong>{{ item.name }}</strong><small class="mono">{{ item.subtitle }}</small></div><span class="catalog-dot" :class="`tone-${item.tone}`"></span></button><p class="catalog-note">点选目录中的对象，<br />在左侧看清每一项细节。</p></section></div>

          <div v-else-if="current.id === 'compare'" class="compare-layout"><div class="compare-intro"><span class="small-symbol">▥</span><strong>并排查看{{ meta.name }}</strong><span class="quiet">沿字段逐项对照</span><span class="mono quiet">← 横向滚动 →</span></div><div class="compare-scroll"><table class="compare-table"><thead><tr><th><span class="section-label">字段 / 对象</span><span class="compare-label-large">看清<br />每一处差异。</span></th><th v-for="item in visible" :key="item.id" :class="{ selected: item.id === selected?.id }"><button @click="selectedId = item.id"><span class="status" :class="`tone-${item.tone}`"><i></i>{{ item.status }}</span><h3>{{ item.name }}</h3><small class="mono">{{ item.subtitle }}</small></button></th></tr></thead><tbody><tr v-for="(metric, index) in rows[0].metrics" :key="metric.label" class="compare-metric"><th>{{ metric.label }}</th><td v-for="item in visible" :key="item.id" :class="{ selected: item.id === selected?.id }"><strong>{{ item.metrics[index]?.value }}</strong><div v-if="item.metrics[index]?.percent !== undefined" class="metric-track"><i :style="{ transform: `scaleX(${(item.metrics[index]?.percent ?? 0) / 100})` }"></i></div></td></tr><tr v-for="(label, index) in compareFields" :key="label"><th>{{ label }}</th><td v-for="item in visible" :key="item.id" :class="{ selected: item.id === selected?.id }">{{ item.fields[index]?.value }}</td></tr><tr><th>操作</th><td v-for="item in visible" :key="item.id"><button class="text-button" @click="drawerItem = item">查看详情与操作 ↗</button></td></tr></tbody></table></div></div>
        </div>
      </div>
      <div class="stage-caption"><span>{{ String(direction + 1).padStart(2, '0') }} / {{ current.en }} <b>{{ current.structure }}</b></span><span>koi tokens · {{ dark ? 'DARK' : 'LIGHT' }} · 设计样本</span></div>
    </main>
    <button v-if="!rail" class="restore-rail" @click="rail = true">☷ {{ current.name }} · 预览工具</button>
    <Transition name="toast"><div v-if="toast" class="toast-message" role="status">✓ {{ toast }}</div></Transition>
    <div v-if="drawerItem" class="overlay" @click.self="drawerItem = null"><section class="detail-drawer" role="dialog" aria-modal="true" :aria-label="`${drawerItem.name}完整资料`"><button class="close-button" aria-label="关闭详情" autofocus @click="drawerItem = null">×</button><ObjectDetail :item="drawerItem" @action="action" /></section></div>
    <div v-if="notesOpen" class="overlay" @click.self="notesOpen = false"><section class="notes-dialog" role="dialog" aria-modal="true" aria-label="设计说明"><button class="close-button" aria-label="关闭设计说明" @click="notesOpen = false">×</button><span class="section-label">DIRECTION {{ String(direction + 1).padStart(2, '0') }} / {{ current.en }}</span><h2>{{ current.name }}</h2><p>{{ current.description }}</p><dl><div><dt>标志性构图</dt><dd>{{ current.signature }}</dd></div><div><dt>颜色的角色</dt><dd>{{ current.emphasis }}</dd></div><div><dt>字体层级</dt><dd>{{ current.type }}，沿用 KoiFont</dd></div><div><dt>动效</dt><dd>{{ current.motion }}，尊重减少动态偏好</dd></div><div><dt>信息重组</dt><dd>{{ current.change }}</dd></div></dl><p class="notes-foot">三类页面的原有字段、操作都保留在详情入口。此处仅含设计样本；选定方案后再接入业务页面的真实数据与逻辑。</p><button class="primary" @click="notesOpen = false">回到设计</button></section></div>
    <div v-if="actionDialog" class="overlay action-overlay" @click.self="actionDialog = null"><section class="action-dialog" role="dialog" aria-modal="true" :aria-label="actionDialog.name"><button class="close-button" aria-label="关闭操作预览" @click="actionDialog = null">×</button><span class="section-label">交互位置预览</span><h2>{{ actionDialog.name }}{{ actionDialog.item ? ` · ${actionDialog.item.name}` : '' }}</h2><template v-if="actionDialog.name === '删除'"><p>确认删除这个对象？正式页面将在此沿用原有后端删除契约。</p><div class="dialog-actions"><button autofocus @click="actionDialog = null">取消</button><button class="danger-text" @click="actionDialog = null; showToast('仅为设计确认框，未删除任何数据')">确认删除</button></div></template><template v-else><p>此处展示「{{ actionDialog.name }}」的入口位置与操作层级。当前为独立设计原型，不连接服务器、不写入业务数据。</p><div v-if="actionDialog.name === '新增主机' || actionDialog.name === '编辑'" class="prototype-form"><label>主机名称<input :value="actionDialog.item?.name ?? ''" placeholder="输入主机名称" /></label><label>连接地址<input :value="actionDialog.item?.subtitle ?? ''" placeholder="输入 IP 或域名" /></label></div><button class="primary" autofocus @click="actionDialog = null">返回页面</button></template></section></div>
  </div>
</template>
