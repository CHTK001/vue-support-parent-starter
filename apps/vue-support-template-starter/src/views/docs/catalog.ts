import { demoGroups, DEMO_IMAGES, type DemoNode } from '../../demos'
import { h } from 'vue'
import type { ReThreeContext } from '@repo/ui/re-three'
import { kitComponentNames, localDateTime, parseSlotDraft } from './drafts'
/** 示例在本地运行；不设置业务 URL 或调用外部服务。 */
export const examples = new Map<string, DemoNode>()
export const categories = new Map<string, string>()
/** Public install names kept for backwards compatibility but rendered from one canonical implementation. */
export const compatibilityAliases = new Map<string, string>([
  ['ReCharts', 'ReChart'],
])
/**
 * 相似组件的比较入口。它们不是同一个实现的别名：保留独立契约，
 * 只在文档里明确职责边界，避免调用方因为名称接近而选错组件。
 */
export const componentRelations = new Map<string, Array<{ name: string; reason: string }>>([
  ['ReStat', [
    { name: 'ReStatCard', reason: '单张可插槽指标卡' },
    { name: 'ReStatsCard', reason: '多张指标卡集合，含趋势与点击' },
  ]],
  ['ReStatCard', [
    { name: 'ReStat', reason: '轻量动态数值' },
    { name: 'ReStatsCard', reason: '批量指标卡集合' },
  ]],
  ['ReStatsCard', [
    { name: 'ReStat', reason: '单项数值展示' },
    { name: 'ReStatCard', reason: '单张可插槽指标卡' },
  ]],
  ['ReTab', [{ name: 'ReTabs', reason: '工作区页签与保活面板' }]],
  ['ReTabs', [{ name: 'ReTab', reason: '轻量外观归口（capsule / underline），koi / icon / element 专用布局仍由 ReTab 承载' }]],
  ['ReTags', [{ name: 'ReTabs', reason: '多页签工作区（可关闭、右键菜单、面板常驻）' }]],
  ['ReEmpty', [{ name: 'ReErrorState', reason: '标题、图标和操作插槽空态（type="empty"）' }]],
  ['ReErrorState', [{ name: 'ReEmpty', reason: 'Element Plus / modern / plot 空态' }]],
  ['ReLoading', [{ name: 'ReLoader', reason: '局部遮罩、骨架与替换内容' }]],
  ['ReLoader', [{ name: 'ReLoading', reason: '全屏加载遮罩' }]],
  ['ReChart', [{ name: 'ReRouterTopology', reason: '独立拓扑入口，复用 topology 视图' }]],
  ['ReRouterTopology', [{ name: 'ReChart', reason: '统一图表门面中的 topology 类型' }]],
])
for (const group of demoGroups) for (const item of group.items) {
  if (!examples.has(item.name)) examples.set(item.name, item)
  categories.set(item.name, group.title)
}
/** 覆盖预览参数时保留分组里的说明文字，并保留可编辑的组合示例子节点。 */
const set = (name: string, props: Record<string, unknown>, slot?: string) => {
  const previous = examples.get(name)
  examples.set(name, { name, props, slot, note: previous?.note, children: previous?.children })
}
set('ReButton', { type: 'primary', layout: 'modern', disabled: false, loading: false }, '保存设置')
set('ReButtonGroup', { modelValue: 'day', ariaLabel: '时间粒度', options: [{ value: 'day', label: '日' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }, { value: 'year', label: '年', disabled: true }] })
set('ReInput', { modelValue: '', placeholder: '试着输入一些内容', clearable: true, disabled: false })
set('ReSelect', { modelValue: 'vue', options: [{ label: 'Vue', value: 'vue' }, { label: 'TypeScript', value: 'ts' }, { label: 'Vite', value: 'vite' }], clearable: true, disabled: false })
set('ReTable', {
  data: Array.from({ length: 24 }, (_, i) => ({ id: i + 1, name: `组件示例 ${i + 1}`, status: i % 3 ? '已发布' : '草稿', version: `1.0.${i}` })),
  columns: [{ prop: 'name', label: '名称', minWidth: 160, fixed: 'left' }, { prop: 'status', label: '状态', width: 140 }, { prop: 'version', label: '版本', width: 140 }],
  config: { selection: { enable: false }, pagination: { remember: false } }, layoutTable: { fill: false, minHeight: 0 }, page: 1, pageSize: 5, showIndex: true,
})
/** 文档示例用的 IDE 风格文件树：层级足够深，才能看到吸顶父级逐层累加。 */
function fileTreeNode(id: string, label: string, children?: Array<Record<string, unknown>>): Record<string, unknown> {
  return children ? { id, label, children } : { id, label }
}
const retreeFileTree = [
  fileTreeNode('vue-support', 'vue-support-parent-starter', [
    fileTreeNode('utils-parent', 'utils-support-parent-starter', [
      fileTreeNode('utils-core-parent', 'utils-support-core-parent', [
        fileTreeNode('utils-common', 'utils-support-common-starter', [
          fileTreeNode('src', 'src', [
            fileTreeNode('main', 'main', [
              fileTreeNode('java', 'java / com / chua / common / support', [
                fileTreeNode('collection', 'collection', [
                  fileTreeNode('wrap', 'wrap', [fileTreeNode('list-wrapper', 'ListWrapper.java'), fileTreeNode('map-wrapper', 'MapWrapper.java')]),
                  fileTreeNode('bit-list', 'BitList.java'),
                  fileTreeNode('bounded', 'BoundedCollection.java'),
                  fileTreeNode('bounded-record', 'BoundedRecordList.java'),
                  fileTreeNode('circular', 'CircularArray.java'),
                  fileTreeNode('circular-list', 'CircularArrayList.java'),
                  fileTreeNode('circular-queue', 'CircularArrayQueue.java'),
                ]),
                fileTreeNode('concurrent', 'concurrent', [
                  fileTreeNode('executor-group', 'ExecutorGroup.java'),
                  fileTreeNode('count-down', 'SimpleCountDownLatch.java'),
                  fileTreeNode('scheduler', 'Scheduler.java'),
                ]),
                fileTreeNode('lang', 'lang', [
                  fileTreeNode('string-utils', 'StringUtils.java'),
                  fileTreeNode('date-utils', 'DateUtils.java'),
                ]),
                fileTreeNode('io', 'io', [fileTreeNode('file-utils', 'FileUtils.java'), fileTreeNode('stream-utils', 'StreamUtils.java')]),
              ]),
              fileTreeNode('resources', 'resources', [fileTreeNode('logback', 'logback.xml')]),
            ]),
            fileTreeNode('test', 'test', [fileTreeNode('case', 'CollectionTest.java')]),
          ]),
          fileTreeNode('pom', 'pom.xml'),
        ]),
        fileTreeNode('utils-datasource', 'utils-support-datasource-starter', [fileTreeNode('ds-pom', 'pom.xml'), fileTreeNode('ds-readme', 'README.md')]),
      ]),
      fileTreeNode('utils-native', 'utils-support-native-parent', [fileTreeNode('native-readme', 'README.md')]),
    ]),
    fileTreeNode('packages', 'packages', [
      fileTreeNode('pkg-ui', 'ui / components / ReTree', [fileTreeNode('pkg-tree-vue', 'ReTree.vue'), fileTreeNode('pkg-tree-ts', 'types.ts')]),
      fileTreeNode('pkg-theme', 'theme', [fileTreeNode('pkg-tokens', 'tokens.css')]),
    ]),
    fileTreeNode('apps', 'apps', [fileTreeNode('app-docs', 'vue-support-template-starter', [fileTreeNode('docs-main', 'main.ts')])]),
  ]),
]
set('ReTree', {
  data: retreeFileTree,
  nodeKey: 'id',
  indent: 16,
  defaultExpandAll: true,
  stickyParent: true,
  maxHeight: 360,
  nodeIcon: true,
})
set('ReDialog', { modelValue: false, title: '编辑组件信息', subtitle: 'Koi 窗口壳', width: 560, footerHidden: false, embedded: false }, '这是实际的 ReDialog，可在参数区调整标题、宽度和加载状态；打开 embedded 即在预览舞台内联渲染（embedded 常驻渲染、不看 modelValue）。')
set('ReDrawer', { modelValue: false, title: '组件配置', size: 480, appendToBody: true, footerHidden: false, closeOnClickModal: true }, '这是实际的 ReDrawer，关闭后可再次打开。')
set('ReFloatWindow', { modelValue: false, title: '浮动窗口', width: 480, height: 320 }, '可拖动窗口，点「打开示例」查看浮动层。')
set('ReProgressDialog', { modelValue: false, title: '处理进度', snapshot: { percentage: 64, currentTitle: '处理本地演示数据', currentDescription: '这是本地文档快照，可点击取消关闭。', status: 'RUNNING', cancellable: true }, cancellable: true, cancelText: '取消演示' })
set('ReLoading', { loading: false, text: '正在加载组件…' }, '点击「展示加载」查看实际动画，2 秒后自动结束。')
set('ReQuickPick', {
  placeholder: '搜索或新建分支',
  actionsPlacement: 'top',
  width: 420,
  actions: [
    { id: 'pull', label: '拉取', icon: 'Download' },
    { id: 'push', label: '推送', icon: 'Upload', description: '↑21' },
    { id: 'fetch', label: '获取', icon: 'Refresh' },
    { id: 'new-branch', label: '新建分支', icon: 'Plus' },
    { id: 'new-worktree', label: '新建工作树', icon: 'Share' },
  ],
  groups: [
    { id: 'local', label: '本地', count: 2, collapsible: true },
    { id: 'remote', label: '远程', count: 1, collapsible: true },
    { id: 'tags', label: '标签', count: 18, collapsible: true },
  ],
  items: [
    { id: 'master', group: 'local', label: 'master', active: true, detail: '↑21', moreable: true, icon: 'Share' },
    { id: 'trial', group: 'local', label: 'trial', icon: 'Share' },
    { id: 'origin-main', group: 'remote', label: 'origin/main', icon: 'Connection' },
    { id: 'v1', group: 'tags', label: 'v1.0.0', icon: 'CollectionTag' },
    { id: 'v2', group: 'tags', label: 'v1.1.0', icon: 'CollectionTag' },
  ],
}, '点击「打开示例」在按钮下方展开：顶部动作行 + 可折叠分组 + 键盘 ↑/↓ Enter。')
set('ReLoader', { loading: true, variant: 'rings', mode: 'overlay', text: '正在加载', fullscreen: false, minDuration: 0, delay: 0 }, '加载容器')
set('ReTimeline', { items: [{ id: 1, title: '安装组件', description: '通过 install 接入组件库', time: '09:00' }, { id: 2, title: '准备完成', description: '在页面中使用组件', time: '09:05' }] })
set('ReCountup', { value: 2026, duration: 1200 })
set('ReTab', { modelValue: 'overview', tabs: [{ name: 'overview', label: '概览' }, { name: 'settings', label: '设置' }] })
const tabExampleNodes = examples.get('ReTabs')?.children ?? []
const tabOptions = tabExampleNodes.map((node, index) => ({ name: String(node.props?.name ?? `tab-${index + 1}`), label: String(node.props?.label ?? `页签 ${index + 1}`) }))
set('ReTabs', { modelValue: tabOptions[0]?.name ?? '', tabs: tabOptions, layout: 'el' }, '页签内容随当前选择切换。')
examples.get('ReTabs')!.children = undefined
set('ReTags', {
  items: [
    { name: 'code', label: '代码', icon: 'Document', active: true },
    { name: 'design', label: '设计', icon: 'Brush' },
    { name: 'data', label: '数据', icon: 'Histogram' },
    { name: 'locked', label: '未开放', icon: 'Lock', disabled: true },
  ],
  itemSize: 30,
  iconSize: 15,
  overlap: 10,
  gap: 6,
  shape: 'rounded',
  expandOnHover: true,
  expandDirection: 'auto',
})
set('ReSkeleton', { rows: 4, animated: true, loading: true })
set('ReStateIcon', { active: true, preset: 'check' })
set('RePanelError', { state: 'error', title: '加载失败', message: '检查配置后可以重新尝试。' })
set('ReRemoteSelect', { options: [{ label: '本地选项一', value: 'a' }, { label: '本地选项二', value: 'b' }], modelValue: 'a', placeholder: '选择本地选项' })
set('ReAsync', { loader: async () => ({ default: { render: () => h('p', '异步组件已加载') } }), minHeight: '120px' })
set('ReForm', { modelValue: { name: 'Vue 文档', enabled: true }, fields: [{ prop: 'name', label: '名称', type: 'input' }, { prop: 'enabled', label: '启用', type: 'switch' }], labelWidth: '80px' })
set('ReFilter', { items: [{ prop: 'name', label: '名称', type: 'input' }, { prop: 'status', label: '状态', type: 'select', options: [{ label: '已发布', value: 'published' }, { label: '草稿', value: 'draft' }] }], columns: 2 })
set('ReStat', { title: '在线用户', value: 128 })
set('ReStatCard', { title: 'CPU 使用率', value: '36%', desc: '本地展示数据' })
set('ReStatsCard', { list: [{ title: '节点数', value: 12 }, { title: '任务数', value: 34 }], columns: 2 })
examples.get('ReStat')!.note = '动态数值与趋势展示，适合单项指标。'
examples.get('ReStatCard')!.note = '单张指标卡：自定义标题、数值、说明与图标插槽。'
examples.get('ReStatsCard')!.note = '指标卡列表：支持告警级别、趋势线、进度环和点击事件。'
set('ReIpText', { ip: '10.20.30.40' })
set('ReIcon', { name: 'HomeFilled', size: 32 })
set('ReSegmented', { modelValue: 'vue', options: [{ label: 'Vue', value: 'vue' }, { label: 'React', value: 'react' }, { label: 'Svelte', value: 'svelte' }] })
set('ReCode', {})
set('ReCountdown', { duration: 3600, total: 3600000, layout: 'clock' })
set('ReTypeIt', { strings: ['Vue 组件文档', '参数与预览保持同步'], speed: 70, loop: true })
set('ReTagFilter', { data: [{ title: '技术栈', key: 'stack', options: [{ label: '全部', value: '' }, { label: 'Vue', value: 'vue' }, { label: 'TypeScript', value: 'ts' }] }] })
set('ReFilePicker', { modelValue: false, title: '选择本地示例文件', data: [{ key: '/README.md', name: 'README.md', isDir: false, size: 1024 }, { key: '/example.vue', name: 'example.vue', isDir: false, size: 2048 }] })
set('ReContextMenu', { items: [{ label: '复制', command: 'copy' }, { label: '刷新', command: 'refresh' }] })
set('ReRelationGraph', { nodes: [{ id: 'a', label: 'Vue' }, { id: 'b', label: '组件' }, { id: 'c', label: '页面' }], edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }], height: '340px', layout: 'grid' })
function renderThree({ scene, THREE }: ReThreeContext) {
  const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand-500').trim()
  const geometry = new THREE.TorusKnotGeometry(42, 12, 96, 12)
  const material = new THREE.MeshStandardMaterial({ color: brand, metalness: .15, roughness: .4 })
  scene.add(new THREE.Mesh(geometry, material))
}
set('ReThree', { height: '300px', autoRotate: true, render: renderThree })
/** 示例回调的可复制源码不依赖构建器重命名后的函数闭包。 */
export const exampleFunctionSources: Record<string, Record<string, string>> = {
  ReAsync: { loader: "async () => ({ default: { render: () => h('p', '异步组件已加载') } })" },
  ReThree: { render: `({ scene, THREE }: import('@repo/ui/re-three').ReThreeContext) => {
  const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand-500').trim()
  const geometry = new THREE.TorusKnotGeometry(42, 12, 96, 12)
  const material = new THREE.MeshStandardMaterial({ color: brand, metalness: .15, roughness: .4 })
  scene.add(new THREE.Mesh(geometry, material))
}` },
}
set('ReSplitLayout', { defaultLayout: { type: 'split', direction: 'horizontal', sizes: [50, 50], children: [{ type: 'panel', id: 'left', tabs: [{ id: 'overview', label: '概览', closable: false }], activeTabId: 'overview' }, { type: 'panel', id: 'right', tabs: [{ id: 'settings', label: '配置', closable: false }], activeTabId: 'settings' }] } })
examples.get('ReSplitLayout')!.children = undefined
set('ReRailSplit', { width: 240, min: 160, rightMin: 100 })
set('ReProgress', { progress: .66, showText: true, height: 8 })
set('ReIconSelect', { modelValue: 'HomeFilled' })
examples.set('ReScrollNav', { name: 'ReScrollNav', props: { height: '44px', alwaysShowButtons: true }, children: ['概览', '组件', '参数', '事件', '插槽', '代码', '接入'].map(label => ({ name: 'button', slot: label })) })
set('ReFlowGraph', {
  height: '400px',
  engine: 'baklava',
  showToolbar: false,
  showPalette: false,
  showProperties: false,
  nodeTypes: [
    // 2.5D 内核按类型取三种造型；其它内核只认 type / color，忽略 model。
    { type: 'start', label: '开始', color: 'var(--status-success)', fixed: true, model: 'orb' },
    { type: 'task', label: '处理', color: 'var(--brand-500)', model: 'pillar' },
    { type: 'condition', label: '判断', color: 'var(--status-warning)', model: 'octa' },
    { type: 'end', label: '结束', color: 'var(--status-error)', model: 'prism6' },
  ],
  data: {
    nodes: [
      { id: 'start', type: 'start', label: '开始', x: 150, y: 16 },
      { id: 'load', type: 'task', label: '读取数据', x: 150, y: 100 },
      { id: 'check', type: 'condition', label: '校验通过？', x: 210, y: 184 },
      { id: 'ok', type: 'task', label: '写入结果', x: 20, y: 296 },
      { id: 'fail', type: 'task', label: '记录异常', x: 300, y: 296 },
      // 结构校验要求「每条分支都收束到 end 类型节点」：两个分支各接一个结束节点，
      // 否则示例一跑「结构校验」就报 3 条错误（缺结束节点 + 两条悬空）。
      { id: 'end-ok', type: 'end', label: '结束', x: 20, y: 400 },
      { id: 'end-fail', type: 'end', label: '结束', x: 300, y: 400 },
    ],
    edges: [
      { id: 'edge-start', from: 'start', to: 'load', fromPort: 'bottom', toPort: 'top' },
      { id: 'edge-load', from: 'load', to: 'check', fromPort: 'bottom', toPort: 'top' },
      { id: 'edge-ok', from: 'check', to: 'ok', fromPort: 'bottom', toPort: 'top', label: '通过' },
      { id: 'edge-fail', from: 'check', to: 'fail', fromPort: 'right', toPort: 'top', label: '异常', transfer: false },
      { id: 'edge-ok-end', from: 'ok', to: 'end-ok', fromPort: 'bottom', toPort: 'top' },
      { id: 'edge-fail-end', from: 'fail', to: 'end-fail', fromPort: 'bottom', toPort: 'top' },
    ],
  },
})
set('ReChart', { type: 'bar', height: '300px', categories: ['一月', '二月', '三月', '四月'], series: [{ name: '访问量', data: [120, 200, 150, 180] }] })
examples.set('ReCharts', { ...examples.get('ReChart')!, name: 'ReCharts', note: examples.get('ReCharts')?.note })
set('ReRouterTopology', {
  height: '440px', motion: { enabled: true, duration: 7 },
  layout: { columns: [{ key: 'client', label: '调用方' }, { key: 'router', label: '路由分组' }, { key: 'provider', label: '服务分组' }] },
  data: {
    nodes: [
      { id: 'web', kind: 'client', label: 'Web 客户端', detail: '/chat', status: 'active' },
      { id: 'app', kind: 'client', label: 'App 客户端', detail: '/m', status: 'active' },
      { id: 'router', kind: 'router', label: '路由分组', detail: 'default', status: 'active' },
      {
        id: 'provider', kind: 'provider', label: '服务分组 · OpenAI', detail: '3 个模型 · 点击展开', status: 'active',
        children: [
          { id: 'model-a', kind: 'model', label: '模型 A', detail: '主线路', status: 'active' },
          { id: 'model-b', kind: 'model', label: '模型 B', detail: '备用线路', status: 'idle' },
          { id: 'model-c', kind: 'model', label: '模型 C', detail: '受限线路', status: 'limited' },
        ],
      },
    ],
    edges: [
      { from: 'web', to: 'router', active: true },
      { from: 'app', to: 'router', active: true },
      { from: 'router', to: 'provider', active: true, label: '权重 0.7' },
      { from: 'provider', to: 'model-a', active: true },
      { from: 'provider', to: 'model-b', label: '备用' },
      { from: 'provider', to: 'model-c', label: '限流' },
    ],
  },
})
categories.set('ReRouterTopology', '图表与三维'); categories.set('ReCharts', '图表与三维')
examples.get('ReChart')!.note = '统一图表门面；ReCharts 是同契约的兼容入口。'
examples.get('ReCharts')!.note = '兼容入口：与 ReChart 共用实现和参数，推荐新代码使用 ReChart。'
examples.get('ReTags')!.note = '叠放图标标签组：悬停、聚焦或点击展开，active 显示勾选，disabled 降色；旧 tabs 用法仍可用。'
const images = DEMO_IMAGES
set('ReAlbum', { items: images.map((src, i) => ({ id: i + 1, src, label: `图片 ${i + 1}` })), columns: 2 })
set('ReImageCompare', { leftImage: images[0], rightImage: images[1], leftLabel: '之前', rightLabel: '之后' })
set('ReImageGroup', { srcList: images, columns: 2, lazy: false })
const carouselChildren = examples.get('ReCarousel')?.children ?? []
const carouselItems = carouselChildren.length ? carouselChildren.map((node, index) => node.slot ?? `第 ${index + 1} 页`) : ['组件文档', '即时预览', '可调参数']
set('ReCarousel', { items: carouselItems, interval: 3000, arrow: 'always' })
examples.get('ReCarousel')!.children = undefined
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
requirements.ReCanvasUi = '流体组件依赖浏览器实验性 html-in-canvas 能力（Chrome canvas-draw-element 标志或 Origin Trial）。在支持该能力的独立宿主启用，文档提供 Props 与默认插槽说明。'
requirements.ReAvatar3D = '3D 头像需要宿主提供 modelUrl（GLB 模型）。配置自己的模型资源后即可预览；通用 3D 渲染效果可查看 ReThree。'
/**
 * 浮层组件的「显隐属性名」：文档页的「打开示例」按钮要把这个属性置 true。
 *
 * <p>绝大多数弹层用 `modelValue`；`ReFloatWindow` 用 `visible`（它没有 modelValue 契约），
 * 按名字查表，避免每加一个浮层就要改两处列表。</p>
 */
export const OVERLAY_MODEL_KEY: Record<string, string> = {
  ReDialog: 'modelValue',
  ReDrawer: 'modelValue',
  ReFloatWindow: 'modelValue',
  ReProgressDialog: 'modelValue',
  ReFilePicker: 'modelValue',
}

/** 防止组件内部编辑数组/对象后污染目录里的初始示例。 */export function cloneExample(value: unknown): unknown {
  if (value instanceof Date) return new Date(value.getTime())
  if (Array.isArray(value)) return value.map(cloneExample)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneExample(child)]))
  return value
}
export function entryPath(name: string) {
  if (kitComponentNames.has(name)) return '@repo/ui/re-kit'
  if (name === 'ReCountup') return '@repo/ui/re-countup'
  if (name === 'ReCountdown') return '@repo/ui/re-countdown'
  if (name === 'ReCanvasUi') return '@repo/ui/re-canvas-ui'
  if (name === 'ReAvatar3D') return '@repo/ui/re-avatar3d'
  if (name === 'ReMap3D') return '@repo/ui/re-map3d'
  return '@repo/ui/' + name.replace(/^Re/, 're').replace(/[A-Z]/g, s => '-' + s.toLowerCase())
}
function kebabCase(value: string) {
  return value.replace(/[A-Z]/g, character => `-${character.toLowerCase()}`)
}

function safeIdentifier(value: string) {
  return `preview${value.replace(/[^A-Za-z0-9_$]/g, '_').replace(/^[0-9]/, '_$&')}`
}

function serializeValue(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'new Date(NaN)' : `new Date(${JSON.stringify(localDateTime(value))})`
  if (Array.isArray(value)) return `[${value.map(serializeValue).join(', ')}]`
  if (value && typeof value === 'object') {
    return `{ ${Object.entries(value).map(([key, entry]) => `${JSON.stringify(key)}: ${serializeValue(entry)}`).join(', ')} }`
  }
  return JSON.stringify(value)?.replaceAll('<', '\\u003c') ?? 'undefined'
}

function escapeTemplateText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('{', '&#123;').replaceAll('}', '&#125;')
}

function renderChild(node: DemoNode, imports: Set<string>, definitions: Map<string, string>): string {
  if (!node || typeof node.name !== 'string' || !/^(?:[A-Z][A-Za-z0-9]*|div|span|p|button|label|input)$/.test(node.name)) {
    return escapeTemplateText(node?.slot || '')
  }
  if (/^[A-Z]/.test(node.name)) imports.add(node.name)
  const props = Object.entries(node.props || {}).map(([key, value]) => {
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(key) || /^on/i.test(key)) return ''
    const identifier = safeIdentifier(`${node.name}_${key}_${definitions.size}`)
    const model = key === 'modelValue'
    definitions.set(identifier, `const ${identifier} = ${model ? `ref(${serializeValue(value)})` : serializeValue(value)}`)
    if (model) return ` v-model="${identifier}"`
    return ` :${kebabCase(key)}="${identifier}"`
  }).join('')
  if (node.name === 'input') return `<input${props} />`
  const content = node.children?.map(child => renderChild(child, imports, definitions)).join('\n') || escapeTemplateText(node.slot || '')
  return `<${node.name}${props}>${content}</${node.name}>`
}

/** Props、事件、插槽从同一份文档草稿序列化为可复制的 Vue 单文件组件。 */
export function exampleCode(
  name: string,
  values: Record<string, unknown>,
  slots: Record<string, string>,
  events: Array<{ name: string }>,
  functionSources: Record<string, string>,
) {
  if (name === 'ReKit') return [
    "import { createApp } from 'vue'",
    "import ReKit from '@repo/ui/re-kit'",
    'import App from \'./App.vue\'',
    '',
    'createApp(App).use(ReKit).mount(\'#app\')',
  ].join('\n')

  const importedComponents = new Set<string>([name])
  const definitions = new Map<string, string>()
  const attributes: string[] = []
  const updateEvents = new Map(events.map(event => [event.name, event.name.startsWith('update:') ? event.name.slice('update:'.length) : '']))
  const modelKeys = new Set<string>()

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    const identifier = safeIdentifier(key)
    if (typeof value === 'function') {
      definitions.set(identifier, `const ${identifier} = ${functionSources[key]?.trim() || exampleFunctionSources[name]?.[key] || value.toString()}`)
    } else {
      definitions.set(identifier, `const ${identifier} = ${serializeValue(value)}`)
    }

    const hasUpdate = updateEvents.has(`update:${key}`) || (key === 'modelValue' && events.length === 0)
    if (hasUpdate) {
      definitions.set(identifier, `const ${identifier} = ref(${typeof value === 'function' ? 'undefined' : serializeValue(value)})`)
      modelKeys.add(key)
      attributes.push(`v-model${key === 'modelValue' ? '' : `:${kebabCase(key)}`}="${identifier}"`)
    } else {
      attributes.push(`:${kebabCase(key)}="${identifier}"`)
    }
  }

  // 函数型参数可能没有示例值；参数栏里编辑的源码草稿仍需进入生成结果。
  for (const [key, source] of Object.entries(functionSources)) {
    if (values[key] !== undefined || !source.trim()) continue
    const identifier = safeIdentifier(key)
    definitions.set(identifier, `const ${identifier} = ${source}`)
    attributes.push(`:${kebabCase(key)}="${identifier}"`)
  }

  const listeners: string[] = []
  for (const event of events) {
    const modelKey = updateEvents.get(event.name)
    if (modelKey && modelKeys.has(modelKey)) continue
    const handler = safeIdentifier(`on_${event.name}`)
    const closeKey = OVERLAY_MODEL_KEY[name]
    const closeOverlay = Boolean(closeKey) && ['confirm', 'ok', 'cancel', 'close'].includes(event.name) && modelKeys.has(closeKey)
    if (!definitions.has(handler)) definitions.set(handler, `function ${handler}(...args: unknown[]) {\n${closeOverlay ? `  ${safeIdentifier(closeKey)}.value = false\n` : ''}  console.log(${JSON.stringify(event.name)}, ...args)\n}`)
    listeners.push(`@${event.name}="${handler}"`)
  }

  const childImportNames = new Set<string>()
  const childDefinitions = new Map<string, string>()
  let defaultContent = ''
  const defaultDraft = slots.default || ''
  const parsedSlot = parseSlotDraft(defaultDraft)
  defaultContent = parsedSlot.children ? parsedSlot.children.map(node => renderChild(node, childImportNames, childDefinitions)).join('\n    ') : escapeTemplateText(defaultDraft)

  function scopedTemplate(slotName: string, text: string, tag = 'span') {
    const identifier = safeIdentifier(`slot_${slotName}`)
    definitions.set(identifier, `const ${identifier} = ${serializeValue(text)}`)
    definitions.set('previewSlotText', `function previewSlotText(text: string, scope: unknown = {}): string {
  return text.replace(/{{\\s*([\\w.]+)\\s*}}/g, (_match, path: string) => {
    const value = path.split('.').reduce<unknown>((current, key) => current !== null && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, key) ? (current as Record<string, unknown>)[key] : undefined, scope)
    return value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  })
}`)
    return `  <template #${slotName}="slotScope"><${tag}>{{ previewSlotText(${identifier}, slotScope) }}</${tag}></template>`
  }

  const slotTemplates = Object.entries(slots)
    .filter(([slotName, value]) => slotName !== 'default' && /^[A-Za-z][\w-]*$/.test(slotName) && Boolean(value.trim()))
    .map(([slotName, text]) => {
      const tag = name === 'ReRouterTopology' && ['courier', 'packet', 'edge-label'].includes(slotName) ? 'text' : 'span'
      return scopedTemplate(slotName, text, tag)
    })
  if (name === 'ReTabs' && parsedSlot.children === undefined) {
    defaultContent = ''
    if (slots.default) slotTemplates.unshift(scopedTemplate('default', slots.default, 'p'))
  } else if (name === 'ReCarousel' && parsedSlot.children === undefined) {
    defaultContent = ''
    if (slots.default) slotTemplates.unshift(scopedTemplate('default', slots.default))
  }
  // 显式空数组表示空插槽，不能丢掉后又露出组件自己的 fallback。
  if (parsedSlot.children?.length === 0) slotTemplates.unshift('  <template #default></template>')
  const hasDefaultSlot = Boolean(defaultContent)
  const componentAttrs = [...attributes, ...listeners]
  let element = `<${name}${componentAttrs.length ? `\n  ${componentAttrs.join('\n  ')}\n` : ''}${hasDefaultSlot || slotTemplates.length ? `>\n  ${hasDefaultSlot ? `  ${defaultContent}\n` : ''}${slotTemplates.length ? `${slotTemplates.join('\n')}\n` : ''}</${name}>` : ' />'}`
  const wrappers: string[] = []
  const needsOverlayTrigger = OVERLAY_MODEL_KEY[name]
  const overlayKey = needsOverlayTrigger ? OVERLAY_MODEL_KEY[name] : ''
  if (needsOverlayTrigger && overlayKey && modelKeys.has(overlayKey)) {
    importedComponents.add('ReButton')
    wrappers.push(`  <ReButton @click="${safeIdentifier(overlayKey)} = true">打开示例</ReButton>`)
  }

  if (name === 'ReContextMenu') {
    importedComponents.add('ReButton')
    definitions.set('previewMenu', 'const previewMenu = ref()')
    wrappers.unshift('  <ReButton @click="previewMenu?.open?.($event.clientX, $event.clientY)">打开右键菜单</ReButton>')
    element = element.replace(`<${name}`, `<${name} ref="previewMenu"`)
  }

  // ReQuickPick 靠 ref 调 open(anchor) 打开：用按钮当锚点，避免文档页一进来就弹浮层
  if (name === 'ReQuickPick') {
    importedComponents.add('ReButton')
    definitions.set('quickPickRef', 'const quickPickRef = ref()')
    wrappers.unshift('  <ReButton @click="quickPickRef?.open?.($event.currentTarget)">打开快速选择</ReButton>')
    element = element.replace(`<${name}`, `<${name} ref="quickPickRef"`)
  }

  for (const childName of childImportNames) importedComponents.add(childName)
  const imports = [...importedComponents].map(componentName => {
    if (componentName === 'ReRouterTopology') return "import { ReRouterTopology } from '@repo/ui/re-chart'"
    if (componentName === 'ReKit') return "import ReKit from '@repo/ui/re-kit'"
    const exported = kitComponentNames.has(componentName)
      ? `{ ${componentName} }`
      : componentName
    return `import ${exported} from '${entryPath(componentName)}'`
  })

  if (name === 'ReRailSplit') element = `<div style="display: flex; height: 160px">\n  <div :style="{ width: ${safeIdentifier('width')} + 'px' }">左侧内容</div>\n  ${element}\n  <div>右侧内容</div>\n</div>`
  if (name === 'ReSplitLayout') element = `<div style="height: 240px">\n  ${element}\n</div>`
  if (name === 'ReCarousel') element = `<div style="width: 100%; height: 220px">\n  ${element}\n</div>`

  const hasRefs = [...definitions.values(), ...childDefinitions.values()].some(definition => definition.startsWith('const ') && /ref\(/.test(definition))
  const body = [...definitions.values(), ...childDefinitions.values()].join('\n\n')
  const vueHelpers = [hasRefs ? 'ref' : '', /\bh\s*\(/.test(body) ? 'h' : ''].filter(Boolean)
  const vueImport = vueHelpers.length ? `import { ${vueHelpers.join(', ')} } from 'vue'\n` : ''
  return `<script setup lang="ts">\n${vueImport}${imports.join('\n')}\n\n${body}\n</script>\n\n<template>\n${[...wrappers, `  ${element}`].join('\n')}\n</template>`
}
