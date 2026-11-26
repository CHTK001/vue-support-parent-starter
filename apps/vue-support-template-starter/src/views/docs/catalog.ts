import { demoGroups, type DemoNode } from '../../demos'
import { h } from 'vue'
/** 示例在本地运行；不设置业务 URL 或调用外部服务。 */
export const examples = new Map<string, DemoNode>()
export const categories = new Map<string, string>()
for (const group of demoGroups) for (const item of group.items) {
  if (!examples.has(item.name)) examples.set(item.name, item)
  categories.set(item.name, group.title)
}
const set = (name: string, props: Record<string, unknown>, slot?: string) => examples.set(name, { name, props, slot })
set('ReButton', { type: 'primary', layout: 'modern', disabled: false, loading: false }, '保存设置')
set('ReInput', { modelValue: '', placeholder: '试着输入一些内容', clearable: true, disabled: false })
set('ReSelect', { modelValue: 'vue', options: [{ label: 'Vue', value: 'vue' }, { label: 'TypeScript', value: 'ts' }, { label: 'Vite', value: 'vite' }], clearable: true, disabled: false })
set('ReTable', {
  data: Array.from({ length: 24 }, (_, i) => ({ id: i + 1, name: `组件示例 ${i + 1}`, status: i % 3 ? '已发布' : '草稿', version: `1.0.${i}` })),
  columns: [{ prop: 'name', label: '名称', minWidth: 160, fixed: 'left' }, { prop: 'status', label: '状态', width: 140 }, { prop: 'version', label: '版本', width: 140 }],
  config: { selection: { enable: false } }, layoutTable: { fill: false, minHeight: 0 }, pageSize: 5, showIndex: true,
})
set('ReDialog', { modelValue: false, title: '编辑组件信息', layout: 'modern', width: 'min(560px, 92vw)', showFooter: true }, '这是实际的 ReDialog，可在参数区调整标题、宽度和加载状态。')
set('ReDrawer', { modelValue: false, title: '组件配置', size: 'min(480px, 92vw)', showFooter: true, showClose: true, closeOnClickModal: true }, '这是实际的 ReDrawer，关闭后可再次打开。')
set('ReFloatWindow', { modelValue: false, title: '浮动窗口', width: 480, height: 320 }, '可拖动窗口，查看组件交互。')
set('ReProgressDialog', { modelValue: false, title: '处理进度', percentage: 64 }, '正在处理本地演示任务')
set('ReLoading', { loading: false, text: '正在加载组件…' }, '点击「展示加载」查看实际动画，2 秒后自动结束。')
set('ReLoader', { loading: true, variant: 'rings', mode: 'overlay', text: '正在加载', fullscreen: false, minDuration: 0, delay: 0 }, '加载容器')
set('ReTimeline', { data: [{ id: 1, title: '安装组件', description: '通过 install 接入组件库', time: '09:00' }, { id: 2, title: '准备完成', description: '在页面中使用组件', time: '09:05' }] })
set('ReCountup', { value: 2026, duration: 1200 })
set('ReTab', { modelValue: 'overview', tabs: [{ name: 'overview', label: '概览' }, { name: 'settings', label: '设置' }] })
set('ReTabs', { modelValue: 'overview', tabs: [{ name: 'overview', label: '概览' }, { name: 'settings', label: '设置' }] })
set('ReSkeleton', { rows: 4, animated: true })
set('ReStateIcon', { active: true, preset: 'check' })
set('RePanelError', { state: 'error', title: '加载失败', message: '检查配置后可以重新尝试。' })
set('ReRemoteSelect', { options: [{ label: '本地选项一', value: 'a' }, { label: '本地选项二', value: 'b' }], modelValue: 'a', placeholder: '选择本地选项' })
set('ReAsync', { loader: async () => ({ default: { render: () => h('p', '异步组件已加载') } }), minHeight: '120px' })
set('ReForm', { modelValue: { name: 'Vue 文档', enabled: true }, fields: [{ prop: 'name', label: '名称', type: 'input' }, { prop: 'enabled', label: '启用', type: 'switch' }], labelWidth: '80px' })
set('ReFilter', { items: [{ prop: 'name', label: '名称', type: 'input' }, { prop: 'status', label: '状态', type: 'select', options: [{ label: '已发布', value: 'published' }, { label: '草稿', value: 'draft' }] }], columns: 2 })
set('ReStat', { title: '在线用户', value: 128 })
set('ReStatCard', { title: 'CPU 使用率', value: '36%', desc: '本地展示数据' })
set('ReStatsCard', { list: [{ title: '节点数', value: 12 }, { title: '任务数', value: 34 }], columns: 2 })
set('ReIpText', { ip: '10.20.30.40' })
set('ReIcon', { name: 'HomeFilled', size: 32 })
set('ReCode', {})
set('ReCountdown', { duration: 3600, total: 3600000, layout: 'clock' })
set('ReTypeIt', { strings: ['Vue 组件文档', '参数与预览保持同步'], speed: 70, loop: true })
set('ReTagFilter', { data: [{ title: '技术栈', key: 'stack', options: [{ label: '全部', value: '' }, { label: 'Vue', value: 'vue' }, { label: 'TypeScript', value: 'ts' }] }] })
set('ReFilePicker', { modelValue: false, title: '选择本地示例文件', data: [{ key: '/README.md', name: 'README.md', isDir: false, size: 1024 }, { key: '/example.vue', name: 'example.vue', isDir: false, size: 2048 }] })
set('ReProcessTask', { tasks: [{ taskId: 'docs-demo', title: '本地演示任务', operation: 'install', phase: 'running', currentStep: '安装依赖', progress: 64, logs: ['准备完成', '正在安装依赖…'], finished: false, success: false, message: '' }] })
set('ReContextMenu', { items: [{ label: '复制', command: 'copy' }, { label: '刷新', command: 'refresh' }] })
set('ReRelationGraph', { nodes: [{ id: 'a', label: 'Vue' }, { id: 'b', label: '组件' }, { id: 'c', label: '页面' }], edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }], height: '340px', layout: 'grid' })
set('ReThree', { height: '300px', autoRotate: true })
set('ReSplitLayout', { defaultLayout: { type: 'split', direction: 'horizontal', sizes: [50, 50], children: [{ type: 'panel', id: 'left', tabs: [{ id: 'overview', label: '概览', closable: false }], activeTabId: 'overview' }, { type: 'panel', id: 'right', tabs: [{ id: 'settings', label: '配置', closable: false }], activeTabId: 'settings' }] } })
set('ReRailSplit', { width: 240, min: 160, rightMin: 100 })
set('ReFlowGraph', { height: '320px', data: { nodes: [{ id: 'start', type: 'start', x: 60, y: 80, label: '开始' }, { id: 'finish', type: 'end', x: 240, y: 80, label: '完成' }], edges: [{ source: 'start', target: 'finish' }] } })
set('ReChart', { type: 'bar', height: '300px', categories: ['一月', '二月', '三月', '四月'], series: [{ name: '访问量', data: [120, 200, 150, 180] }] })
examples.set('ReCharts', { ...examples.get('ReChart')!, name: 'ReCharts' })
set('ReRouterTopology', {
  height: '360px', motion: { enabled: true, duration: 7 },
  data: {
    nodes: [{ id: 'web', kind: 'client', label: 'Web 客户端', status: 'active' }, { id: 'app', kind: 'client', label: 'App 客户端', status: 'active' }, { id: 'router', kind: 'router', label: '路由分组', status: 'active' }, { id: 'provider', kind: 'provider', label: '模型提供商', status: 'active' }],
    edges: [{ from: 'web', to: 'router', active: true }, { from: 'app', to: 'router', active: true }, { from: 'router', to: 'provider', active: true }],
  },
})
categories.set('ReRouterTopology', '图表与三维'); categories.set('ReCharts', '图表与三维')
const images = examples.get('ReAlbum')!.props?.images as string[]
set('ReAlbum', { data: images.map((src, i) => ({ id: i + 1, src, title: `图片 ${i + 1}` })), columns: 2 })
set('ReImageCompare', { leftImage: images[0], rightImage: images[1], leftLabel: '之前', rightLabel: '之后' })
set('ReImageGroup', { srcList: images, columns: 2, lazy: false })
set('ReCarousel', { items: images, height: '220px', interval: 3000 })
for (const name of ['ReForm', 'ReTabs', 'ReCarousel']) { const item = examples.get(name)!; delete item.children }
export const requirements: Record<string, string> = {
  ReKit: '这是安装插件，提供 ReFormItem、ReRow、ReCol、ReRadio、ReAvatar 等组件。使用 app.use(ReKit) 安装，再在页面中组合使用。',
  ReElementPicker: '通过 visible 启停页面元素选择，通过 select 事件获取结果。此组件会捕获页面点击，请在独立业务容器中启用，避免影响文档导航。',
}
for (const group of demoGroups.filter(group => group.key === 'ai')) for (const item of group.items) requirements[item.name] = `${item.note}。请先按下方 API 接入宿主提供的服务，再使用代码在业务页面预览。`
requirements.ReAvatarCrop = '头像裁剪包含上传动作，必填 action 需由宿主提供。裁剪外观可查看 ReCropper；上传成功后的头像状态由业务页面处理。'
requirements.ReUpload = '上传组件需要宿主提供 action、鉴权和响应处理。文档展示公开 API；实际上传应在配置好接口的业务页面执行。'
requirements.ReUploadChunk = '分片上传需要真实 baseUrl、分片合并与鉴权契约。请在接入说明中查看参数，在宿主配置服务后运行。'
requirements.ReStationMessage = '站内信入口依赖宿主消息服务和登录态。请接入真实服务后预览未读数与消息操作。'
requirements.ReCommand = '命令面板需要模型目录、命令服务与宿主注入。配置服务后在业务壳中使用；文档保留全部公开参数与插槽。'
export function entryPath(name: string) {
  if (name === 'ReCountup') return '@repo/ui/re-countup'
  if (name === 'ReCountdown') return '@repo/ui/re-countdown'
  if (name === 'ReCanvasUi') return '@repo/ui/re-canvas-ui'
  return '@repo/ui/' + name.replace(/^Re/, 're').replace(/[A-Z]/g, s => '-' + s.toLowerCase())
}
/** 代码与预览共用参数，避免示例代码与效果脱节。 */
export function exampleCode(name: string, values: Record<string, unknown>, slot: string, children?: DemoNode[]) {
  if (name === 'ReKit') return "import ReKit from '@repo/ui/re-kit'\napp.use(ReKit)\n// 模板中使用 <ReAvatar>Re</ReAvatar> 等组件"
  const imports = name === 'ReRouterTopology' ? "import { ReRouterTopology } from '@repo/ui/re-chart'" : `import ${name} from '${entryPath(name)}'`
  const definitions: string[] = [], attributes: string[] = []
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    const model = key === 'modelValue' ? 'v-model' : key === 'currentPage' || key === 'pageSize' ? `v-model:${key.replace(/[A-Z]/g, s => '-' + s.toLowerCase())}` : ''
    if (model) { definitions.push(`const ${key} = ref(${JSON.stringify(value)})`); attributes.push(`${model}="${key}"`) }
    else {
      const kebab = key.replace(/[A-Z]/g, s => '-' + s.toLowerCase())
      if (typeof value === 'string') attributes.push(`${kebab}="${value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`)
      else if (typeof value === 'function') { definitions.push(`const ${key} = async () => ({ default: { render: () => h('p', '异步组件已加载') } })`); attributes.push(`:${kebab}="${key}"`) }
      else { definitions.push(`const ${key} = ${JSON.stringify(value, null, 2)}`); attributes.push(`:${kebab}="${key}"`) }
    }
  }
  const renderChild = (node: DemoNode): string => `<${node.name}${Object.entries(node.props || {}).map(([k, v]) => ` :${k}='${JSON.stringify(v)}'`).join('')}>${node.children?.map(renderChild).join('') || node.slot || ''}</${node.name}>`
  const content = children?.map(renderChild).join('\n    ') || slot
  const open = `<${name}${attributes.length ? '\n    ' + attributes.join('\n    ') + '\n  ' : ''}`
  const trigger = ['ReDialog', 'ReDrawer', 'ReFloatWindow', 'ReProgressDialog', 'ReFilePicker'].includes(name) ? '  <button @click="modelValue = true">打开示例</button>\n' : ''
  return `<script setup>\nimport { ref, h } from 'vue'\n${imports}\n${definitions.join('\n')}\n</script>\n\n<template>\n${trigger}  ${open}${content ? `>\n    ${content}\n  </${name}>` : ' />'}\n</template>`
}
