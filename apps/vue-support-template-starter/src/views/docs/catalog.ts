import { demoGroups, type DemoNode } from '../../demos'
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
set('ReDrawer', { modelValue: false, title: '组件配置', size: 'min(480px, 92vw)', showFooter: true }, '这是实际的 ReDrawer，关闭后可再次打开。')
set('ReFloatWindow', { modelValue: false, title: '浮动窗口', width: 480, height: 320 }, '可拖动窗口，查看组件交互。')
set('ReProgressDialog', { modelValue: false, title: '处理进度', percentage: 64 }, '正在处理本地演示任务')
set('ReLoading', { loading: false, text: '正在加载组件…' }, '点击「展示加载」查看实际动画，2 秒后自动结束。')
set('ReLoader', { loading: true, variant: 'tech-spin', mode: 'overlay', text: '正在加载', fullscreen: false, minDuration: 0, delay: 0 }, '加载容器')
set('ReTimeline', { data: [{ id: 1, title: '安装组件', description: '通过 install 接入组件库', time: '09:00' }, { id: 2, title: '准备完成', description: '在页面中使用组件', time: '09:05' }] })
set('ReCountup', { value: 2026, duration: 1200 })
set('ReTab', { modelValue: 'overview', tabs: [{ name: 'overview', label: '概览' }, { name: 'settings', label: '设置' }] })
set('ReTabs', { modelValue: 'overview', tabs: [{ name: 'overview', label: '概览' }, { name: 'settings', label: '设置' }] })
set('ReSkeleton', { rows: 4, animated: true })
set('ReStateIcon', { active: true, preset: 'check' })
set('RePanelError', { title: '加载失败', message: '检查配置后可以重新尝试。' })
set('ReRemoteSelect', { data: [{ label: '本地选项一', value: 'a' }, { label: '本地选项二', value: 'b' }], modelValue: 'a', placeholder: '选择本地选项' })
set('ReChart', { type: 'bar', height: '300px', categories: ['一月', '二月', '三月', '四月'], series: [{ name: '访问量', data: [120, 200, 150, 180] }] })
examples.set('ReCharts', { ...examples.get('ReChart')!, name: 'ReCharts' })
set('ReRouterTopology', {
  height: '360px', motion: { enabled: true, duration: 7 },
  data: {
    nodes: [{ id: 'web', kind: 'client', label: 'Web 客户端', status: 'active' }, { id: 'app', kind: 'client', label: 'App 客户端', status: 'active' }, { id: 'router', kind: 'router', label: '路由分组', status: 'active' }, { id: 'provider', kind: 'provider', label: '模型提供商', status: 'active' }],
    edges: [{ source: 'web', target: 'router', active: true }, { source: 'app', target: 'router', active: true }, { source: 'router', target: 'provider', active: true }],
  },
})
categories.set('ReRouterTopology', '图表与三维'); categories.set('ReCharts', '图表与三维')
const images = examples.get('ReAlbum')!.props?.images as string[]
set('ReAlbum', { data: images.map((src, i) => ({ id: i + 1, src, title: `图片 ${i + 1}` })), columns: 2 })
set('ReImageCompare', { leftImage: images[0], rightImage: images[1], leftLabel: '之前', rightLabel: '之后' })
export const requirements: Record<string, string> = {
  ReKit: '这是安装插件，提供 ReFormItem、ReRow、ReCol、ReRadio、ReAvatar 等组件。使用 app.use(ReKit) 安装，再在页面中组合使用。',
  ReElementPicker: '通过 visible 启停页面元素选择，通过 select 事件获取结果。此组件会捕获页面点击，请在独立业务容器中启用，避免影响文档导航。',
}
export function entryPath(name: string) {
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
      else { definitions.push(`const ${key} = ${JSON.stringify(value, null, 2)}`); attributes.push(`:${kebab}="${key}"`) }
    }
  }
  const renderChild = (node: DemoNode): string => `<${node.name}${Object.entries(node.props || {}).map(([k, v]) => ` :${k}='${JSON.stringify(v)}'`).join('')}>${node.children?.map(renderChild).join('') || node.slot || ''}</${node.name}>`
  const content = children?.map(renderChild).join('\n    ') || slot
  const open = `<${name}${attributes.length ? '\n    ' + attributes.join('\n    ') + '\n  ' : ''}`
  const trigger = ['ReDialog', 'ReDrawer', 'ReFloatWindow', 'ReProgressDialog'].includes(name) ? '  <button @click="modelValue = true">打开示例</button>\n' : ''
  return `<script setup>\nimport { ref } from 'vue'\n${imports}\n${definitions.join('\n')}\n</script>\n\n<template>\n${trigger}  ${open}${content ? `>\n    ${content}\n  </${name}>` : ' />'}\n</template>`
}
