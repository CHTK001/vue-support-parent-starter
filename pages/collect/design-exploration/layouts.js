import { variants, scenes } from './model.js';
import { escapeHtml as esc, metric, duration, button as btn, badge, panel, icon, graph, empty, options } from './ui.js';

export function selectedFlow(state) { return state.model.flows.find(item => item.id === state.flowId) || state.model.flows[0]; }

export function shell(state) {
  const variant = variants.find(item => item.id === state.variant);
  const navigation = [['flows', '采集器', 'flow'], ['runs', '运行记录', 'run'], ['records', '采集结果', 'data'], ['search', '结果检索', 'search'], ['sources', '数据源', 'source'], ['resources', '平台配置', 'settings']];
  return `<header class='preview-bar'><span class='preview-label'><i></i>设计预览 · 模拟数据</span><nav class='variant-switch' aria-label='设计方案'>${variants.map(item => `<button data-variant='${item.id}' aria-pressed='${item.id === state.variant}'><b>${item.id}</b>${item.name}</button>`).join('')}</nav><div class='preview-tools'><label>场景<select id='scene-select' aria-label='预览场景'>${options(scenes, state.scene)}</select></label><button class='icon-button' data-action='theme' aria-label='切换亮暗主题'>${icon('theme')}</button>${btn('about', '方案说明')}</div></header>
  <div class='product-shell variant-${state.variant}'><aside class='product-nav'><div class='brand-mark'>${icon('flow')}<b>采集</b></div><nav aria-label='采集功能'>${navigation.map(([key, label, glyph]) => `<button data-destination='${key}' class='${state.destination === key ? 'active' : ''}'>${icon(glyph)}<span>${label}</span></button>`).join('')}</nav><button class='nav-help' data-action='help'>? <span>操作指南</span></button><span class='nav-version'>Koi</span></aside><main id='workspace' tabindex='-1'><div class='workspace-head'><div><p class='eyebrow'>采集管理 <span>/</span> ${variant.name}</p><h1>${variant.caption}</h1></div><div class='actions'>${btn('refresh', '刷新')}${btn('create-flow', '＋ 新建采集器', '', 'primary')}</div></div>${state.model.flows.length ? renderVariant(state) : empty()}</main></div><footer class='preview-foot'><span>${variant.signature}</span><span>仅浏览器内模拟 · 切换场景可重置</span></footer>`;
}

export function flowList(state) {
  const matched = state.model.flows.filter(flow => (!state.query || `${flow.name}${flow.code}`.includes(state.query)) && (!state.category || flow.category === state.category));
  return `<div class='flow-filters'><label class='search-input'>${icon('search')}<input id='flow-search' placeholder='查找采集器' aria-label='查找采集器' value='${esc(state.query)}'></label><select id='category-filter' aria-label='采集器分类'>${options([['', '全部分类'], ['业务采集', '业务采集'], ['数据服务', '数据服务']], state.category)}</select></div><div class='flow-list'>${matched.map(flow => `<button class='flow-row ${flow.id === state.flowId ? 'selected' : ''}' data-flow-id='${flow.id}' aria-pressed='${flow.id === state.flowId}'><span class='flow-row-title'>${esc(flow.name)}</span><span class='flow-row-meta'>${esc(flow.category)}<span class='status-dot ${flow.status}'></span>${flow.enabled ? '已启用' : '已停用'}</span><span class='recent-dots' aria-label='最近五次运行'>${flow.recent.map(status => `<i class='${status}'></i>`).join('')}</span></button>`).join('') || `<p class='quiet pad'>没有匹配结果，请调整关键词。</p>`}</div>`;
}

function flowHeader(state) {
  const flow = selectedFlow(state);
  return `<div class='flow-heading'><div><div class='line'><span class='eyebrow'>${esc(flow.code)}</span>${badge(flow.status)}</div><h2>${esc(flow.name)}</h2><p>${esc(flow.remark)}</p></div><div class='actions'>${btn('open-graph', '流程设计')}${btn('run', '立即运行', `data-id='${flow.id}'`, 'primary')}${btn('flow-more', '更多', `data-id='${flow.id}'`)}</div></div>`;
}

function details(state) {
  const flow = selectedFlow(state);
  return `<dl class='detail-grid'><div><dt>调度</dt><dd>${flow.enabled ? '每 30 分钟' : '已停用'}</dd></div><div><dt>下次运行</dt><dd>${flow.enabled ? flow.next.slice(11) : '—'}</dd></div><div><dt>并发 / 线程</dt><dd>${flow.concurrency} / ${flow.threads}</dd></div><div><dt>累计产出</dt><dd>${metric(flow.records)} 条</dd></div></dl>`;
}

function runsTable(state, limit = 5) {
  return `<div class='table-scroll'><table><thead><tr><th>运行 / 采集器</th><th>状态</th><th>耗时 / 产出</th><th>操作</th></tr></thead><tbody>${state.model.runs.slice(0, limit).map(run => `<tr><td><b>${esc(run.flowName)}</b><small class='mono'>${run.no}</small></td><td>${badge(run.status)}</td><td>${duration(run.cost)}<small>${metric(run.records)} 条</small></td><td><div class='row-actions'>${btn('replay', '回放', `data-id='${run.id}'`)}${btn('run-detail', '详情', `data-id='${run.id}'`)}</div></td></tr>`).join('')}</tbody></table></div>`;
}

function recordsTable(state, limit = 6) {
  const rows = state.model.records.filter(row => !state.resultQuery || JSON.stringify(row).includes(state.resultQuery));
  return `<div class='table-scroll'><table><thead><tr><th>商品 / 业务主键</th><th>价格</th><th>库存</th><th>来源</th><th>操作</th></tr></thead><tbody>${rows.slice(0, limit).map(row => `<tr><td><b>${esc(row.cells.商品名称)}</b><small class='mono'>${row.key}</small></td><td>¥ ${row.cells.价格}</td><td>${row.cells.库存}</td><td>${row.cells.地区}<small>${row.created.slice(11)}</small></td><td>${btn('record-detail', '查看', `data-id='${row.id}'`)}</td></tr>`).join('') || `<tr><td colspan='5'><div class='empty-small'>没有匹配结果</div></td></tr>`}</tbody></table></div>`;
}

function sourceList(state) {
  return `<div class='resource-list'>${state.model.sources.map(source => `<button class='resource-row' data-resource-id='${source.id}'><span class='resource-icon'>${icon('source')}</span><span><b>${esc(source.name)}</b><small>${source.type} · ${esc(source.host)}</small></span>${badge(source.status)}</button>`).join('')}</div>`;
}

function runtime(state) {
  const running = state.model.runs.filter(item => item.status === 'RUNNING').length;
  return `<div class='runtime-line'><span><i class='status-dot RUNNING'></i>执行实例 online</span><span>运行中 ${running} / 并发上限 8</span><span>默认线程 4</span><span>请求超时 10s</span></div>`;
}

function renderVariant(state) {
  const flow = selectedFlow(state);
  const commonGraph = `<div class='graph-card'>${graph(state, state.variant !== 'D')}<div class='graph-toolbar'>${btn('open-graph', '打开流程设计')}${btn('export-png', '导出 PNG')}${btn('replay', '运行回放')}</div></div>`;
  if (state.variant === 'B') return `${runtime(state)}<div class='split-stack'><section class='panel run-board'><div class='panel-head'><h2>运行泳道</h2>${btn('run-filter', '全部状态')}</div><div class='run-lanes'>${['RUNNING', 'FAILURE', 'SUCCESS'].map(status => `<div class='run-lane'><div class='lane-head'>${badge(status)}<b>${state.model.runs.filter(item => item.status === status).length}</b></div>${state.model.runs.filter(item => item.status === status).slice(0, 3).map(item => `<button class='run-card' data-action='run-detail' data-id='${item.id}'><b>${esc(item.flowName)}</b><small>${item.no} · ${duration(item.cost)}</small><span>${metric(item.records)} 条结果</span></button>`).join('')}</div>`).join('')}</div></section>${panel('诊断台', `${runsTable(state, 4)}`, `${btn('stats', '质量统计')}${btn('clear-history', '清理历史')}`)}</div>`;
  if (state.variant === 'C') return `<div class='resource-layout'><section class='panel source-panel'><div class='panel-head'><h2>数据源目录</h2>${btn('create-source', '新建数据源', '', 'primary')}</div>${sourceList(state)}${btn('source-manager', '打开数据源管理')}</section><section class='resource-center'><div class='chain'><div class='chain-node'>${icon('source')}<b>业务主库</b><small>3 张表 · 12ms</small></div><span>→</span><div class='chain-node active'>${icon('flow')}<b>${esc(flow.name)}</b><small>${flow.nodes} 节点 · ${flow.edges} 连线</small></div><span>→</span><div class='chain-node'>${icon('data')}<b>商品结果入湖</b><small>数据库 · 已连接</small></div></div>${panel('资源关系', `${commonGraph}`)}</section></div>`;
  if (state.variant === 'D') return `<div class='canvas-layout'><section class='panel canvas-panel'><div class='canvas-top'><div><span class='eyebrow'>${esc(flow.code)}</span><h2>${esc(flow.name)}</h2></div><div class='actions'>${btn('save-draft', '保存草稿', '', 'primary')}${btn('validate', '校验')}${btn('dry-run', '试运行')}${btn('run', '运行')}</div></div>${graph(state)}<div class='canvas-bottom'><span>节点 ${flow.nodes} · 连线 ${flow.edges} · 版本 v12 · ${state.dirty ? '有未保存改动' : '已保存'}</span><div>${btn('add-node', '添加节点')}${btn('auto-layout', '自动排列')}${btn('versions', '版本历史')}</div></div></section><aside class='property-panel'>${state.nodeId ? `<div class='property-head'><span class='eyebrow'>节点属性</span><h2>${esc(state.model.nodes.find(node => node.id === state.nodeId)?.name || '节点')}</h2></div>${fieldRows(state)}${btn('save-node', '保存节点', '', 'primary')}` : `<div class='property-empty'>选择一个节点查看属性。<p>节点参数、抽取字段与输出变量将在这里编辑。</p></div>`}${panel('运行回放', `<div class='replay-strip'><span class='play-head'></span>${state.model.nodes.map((node, index) => `<button data-action='replay-step' data-index='${index + 1}' class='replay-step ${state.cursor === index + 1 ? 'active' : ''}'><i class='${node.status}'></i>${index + 1}</button>`).join('')}</div><div class='actions replay-actions'>${btn('replay-play', state.playing ? '暂停' : '播放')}${btn('replay-step', '单步')}${btn('replay-reset', '重置')}</div>`)}</aside></div>`;
  if (state.variant === 'E') return `<div class='analysis-layout'><section class='panel result-panel'><div class='analysis-search'><label class='search-input'>${icon('search')}<input id='result-search' placeholder='搜索主键、URL、结果内容' aria-label='搜索结果' value='${esc(state.resultQuery)}'></label>${btn('rebuild-index', '重建索引')}${btn('export-records', '导出 CSV')}</div><div class='result-summary'><span>匹配结果 <b>${state.model.records.length}</b></span><span>来源流程 <b>2</b></span><span>最近更新 <b>13:30</b></span></div>${recordsTable(state, 9)}</section><aside class='analysis-side'>${panel('来源流程', `${flowHeader(state)}${details(state)}`)}${panel('任务质量', `<div class='quality-row'><span>质量评分</span><strong>${state.model.runs[0]?.quality == null ? '未知' : `${state.model.runs[0].quality} / 100`}</strong></div><div class='quality-row'><span>新增 / 重复</span><strong>${state.model.runs[0]?.newRecords == null ? '未知' : `${state.model.runs[0].newRecords} / ${state.model.runs[0].duplicates}`}</strong></div>${btn('quality', '查看质量详情')}`)}</aside></div>`;
  return `<div class='workbench-layout'><section class='panel flow-directory'><div class='panel-head'><h2>采集器</h2><span class='quiet'>${state.model.flows.length} 条</span></div>${flowList(state)}${btn('config', '全局配置')}</section><section class='panel workbench-main'>${flowHeader(state)}${details(state)}${commonGraph}</section><aside class='workbench-side'>${panel('最近运行', runsTable(state, 4), btn('goto-runs', '查看全部'))}${panel('结果预览', recordsTable(state, 3), btn('goto-records', '查看结果'))}</aside></div>`;
}

function fieldRows(state) {
  const node = state.model.nodes.find(item => item.id === state.nodeId);
  return `<div class='property-fields'><label class='field'><span>节点名称</span><input data-node-field='name' value='${esc(node.name)}'></label>${Object.entries(node.params).slice(0, 4).map(([key, value]) => `<label class='field'><span>${esc(key)}</span><input data-node-field='${esc(key)}' value='${esc(value)}'></label>`).join('')}<div class='field-note'>节点类型：${esc(node.shape)} · 输出字段 ${node.fields.length || 0} 个</div></div>`;
}
