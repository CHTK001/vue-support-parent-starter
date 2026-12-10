import { statusLabels } from './model.js';
export const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export const metric = value => value == null ? '未知' : Number(value).toLocaleString('zh-CN');
export const duration = value => value == null ? '进行中' : `${(value / 1000).toFixed(2)} 秒`;
export const button = (action, label, extra = '', kind = '') => `<button type='button' class='button ${kind}' data-action='${action}' ${extra}>${escapeHtml(label)}</button>`;
export const badge = status => `<span class='badge ${status}'><i></i>${statusLabels[status] || escapeHtml(status)}</span>`;
export const field = (label, name, value, type = 'text', extra = '') => `<label class='field'><span>${escapeHtml(label)}</span><input name='${name}' type='${type}' value='${escapeHtml(value)}' ${extra}></label>`;
export const options = (items, selected) => items.map(item => `<option value='${escapeHtml(item[0])}' ${String(item[0]) === String(selected) ? 'selected' : ''}>${escapeHtml(item[1])}</option>`).join('');
export const empty = (title = '还没有采集器', body = '创建一个流程，从数据源开始。', action = 'create-flow', label = '新建采集器') => `<div class='empty'><span class='empty-symbol'>＋</span><h3>${title}</h3><p>${body}</p>${button(action, label, '', 'primary')}</div>`;
export const panel = (title, content, trailing = '') => `<section class='panel'><div class='panel-head'><h2>${title}</h2>${trailing}</div>${content}</section>`;
export const icon = name => {
  const paths = { flow: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/><path d="M9 6h9v9M6 9v9h9"/>', run: '<circle cx="12" cy="12" r="8"/><path d="m10 8 6 4-6 4z"/>', data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>', search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>', settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>', source: '<path d="M5 4h14v6H5zM5 14h14v6H5zM8 7h1M8 17h1M12 10v4"/>', theme: '<path d="M20 14a8 8 0 0 1-10-10 8 8 0 1 0 10 10Z"/>' };
  return `<svg viewBox='0 0 24 24' class='icon' aria-hidden='true'>${paths[name] || paths.flow}</svg>`;
};

export function graph(state, compact = false) {
  const { model } = state;
  const edgeMarkup = model.edges.map(edge => {
    const source = model.nodes.find(node => node.id === edge.from);
    const target = model.nodes.find(node => node.id === edge.to);
    if (!source || !target) return '';
    const startX = source.x + 140;
    const startY = source.y + 32;
    const endX = target.x;
    const endY = target.y + 32;
    return `<g class='graph-edge ${edge.exceptionFlow === '1' ? 'exception' : ''}' tabindex='0' role='button' aria-label='连线 ${escapeHtml(source.name)} 到 ${escapeHtml(target.name)}' data-edge-id='${edge.id}'><path d='M ${startX} ${startY} C ${startX + 50} ${startY}, ${endX - 50} ${endY}, ${endX} ${endY}' marker-end='url(#arrow)'/>${edge.condition ? `<text x='${(startX + endX) / 2}' y='${(startY + endY) / 2 - 12}'>${escapeHtml(edge.condition)}</text>` : ''}</g>`;
  }).join('');
  const nodeMarkup = model.nodes.map((node, index) => `<g data-node-id='${node.id}' role='button' tabindex='0' aria-label='选择节点 ${escapeHtml(node.name)}' aria-pressed='${node.id === state.nodeId}' class='graph-node ${node.status} ${node.id === state.nodeId ? 'selected' : ''} ${state.cursor === index + 1 ? 'current' : ''}' transform='translate(${node.x},${node.y})'><rect width='140' height='64' rx='8'/><circle cx='18' cy='20' r='4'/><text class='node-name' x='31' y='25'>${escapeHtml(node.name)}</text><text class='node-meta' x='15' y='47'>${escapeHtml(node.shape)} · ${node.cost} ms</text></g>`).join('');
  return `<div class='graph-scroll ${compact ? 'compact' : ''}'><svg class='flow-graph' viewBox='0 0 1100 390' aria-label='采集流程图，可选择节点和连线'><defs><marker id='arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M 0 0 L 10 5 L 0 10 z'/></marker></defs>${edgeMarkup}${nodeMarkup}</svg></div>`;
}
