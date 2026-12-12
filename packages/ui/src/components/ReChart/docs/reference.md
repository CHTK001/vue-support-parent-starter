# ReChart —— 聚合图表组件

统一使用说明见 [README.md](./README.md)，
包含安装、完整参数、事件、插槽、多视图与各组件独立文档。
新页面可使用 `import ReCharts from '@repo/ui/re-charts'`；旧 `ReChart` 入口继续兼容。

聚合图表面板，把「图类型 + 渲染引擎」统一成一句话语法。支持三种渲染后端：

| `type` | 引擎 | 说明 |
|--------|------|------|
| `bar` / `line` | `echarts`（默认） | 柱状 / 折线，建议使用完整 option 明确类目轴 |
| `sankey` | `echarts` 或 `d3` | 桑基/流线图，传 `sankey.nodes` + `sankey.links` |
| `pie` / `scatter` / `gauge` / `custom` | `echarts` | 需直接传完整 `option` |
| `flow` | `@antv/g6`（固定） | 资金流/决策流线图，传 `data` 树结构 |
| `topology` | 自绘 SVG | 链路拓扑：多入口、活动线高亮、四腿跑动的松鼠往返搬运 |
| `context` | 自绘 | 上下文窗口：面积 / 点阵 / 水位三种画法 |
| `atlas` | 自绘 | 关系星图：分组聚簇 + 连线，节点大小 = 权重 |
| `orbit` | 自绘 SVG | 权限轨道：同心弧量表，弧长 = 覆盖率 |
| `integrations` | 自绘 | 集成环：双向旋转的图标轨道 + 中心脉冲，悬停/选中牵出虚线连线 |
| `matrix` | 自绘 | 热力矩阵：行 × 列 的强度分档网格 |
| `race` | echarts（官方 bar-race） | 动态竞速条形：多帧快照逐帧推进，条长插值 + 名次换位 |
| `isometric` | 自绘 SVG | 立体柱图：等距投影的行 × 列柱矩阵，口径切换 + 行列联动高亮 |

> 自绘类型（topology / context / atlas / orbit / integrations / matrix / race / isometric）的配色全部取 koi 令牌
> （`--brand-*` / `--bg-*` / `--text-*` / `--status-*`），亮暗主题自动跟随，不写死色值。
> canvas 不认 `var(--x)`，race 会先用 `normalizeColor` 解析成 sRGB 再交给 ECharts。

## 快速上手

上下文默认分类色来自 `--chart-context-*`：提示词紫、工具蓝、技能灰、记忆橙、
文件绿、工具结果深橙、会话靛蓝、剩余空间中性灰。`contextMode="dots"` 是等尺寸
分类点阵；也可直接用 `type="heatmap" :context-window="snapshot"`，默认使用该点阵配色。
`contextMode="area"` 是浅底面积块，剩余空间固定在右侧并带斜纹。
普通 ECharts 数值热力图仍通过 `type="heatmap" :option="option"` 使用原引擎。
调用方显式传入 `slices[].color` 时仍优先使用该颜色；类别数字只消费接口快照。

拓扑节点可传 `children: TopologyNode[]` 生成可展开的供应商分组，`collapsed`
控制初始收起状态，`badge` / `statusText` 展示策略与实时状态。
`#topology-icon="{ node }"` 插槽可放供应商品牌图标；共享组件不读取供应商接口。
只有 `edges[].active === true` 的线路才播放松鼠与流动虚线，待命线路保持静止。独立插件、13 个插槽与颜色契约见 [ReRouterTopology](./topology/readme.md)。

```vue
<!-- 折线/柱状（echarts 引擎，传简单数据） -->
<ReChart type="bar" height="320px"
         :option="{ xAxis: { type: 'category', data: ['周一','周二','周三'] },
                    yAxis: { type: 'value' },
                    series: [{ name: '交易量', type: 'bar', data: [120,200,150] }] }" />

<!-- 桑基（echarts 引擎） -->
<ReChart type="sankey" height="320px"
         :sankey="{ nodes:[{name:'A'},{name:'B'},{name:'C'}],
                    links:[{source:'A',target:'B',value:10},{source:'A',target:'C',value:6}] }" />

<!-- 桑基（d3 引擎，通过 engine 切换） -->
<ReChart type="sankey" engine="d3" height="320px" :sankey="sankeyData" />

<!-- 资金流线图（G6，复用官方 fund-flow 示例） -->
<ReChart type="flow" height="480px" :data="flowTree" />

<!-- 关系星图：同 kind 聚成一簇，weight 决定节点直径 -->
<ReChart type="atlas" height="420px" :atlas="{
  groups: [{ key: 'core', label: '管理核心' }, { key: 'biz', label: '业务角色' }],
  nodes: [
    { id: 'r1', label: '超级管理员', detail: 'SUPER_ADMIN', kind: 'core', weight: 91, state: 'active' },
    { id: 'r2', label: '内容管理员', detail: 'CONTENT_ADMIN', kind: 'biz', weight: 42 },
  ],
  edges: [{ from: 'r1', to: 'r2', label: '派生', dashed: true }],
}" />

<!-- 权限轨道：一圈一个维度，弧长 = 覆盖率 -->
<ReChart type="orbit" height="420px" :orbit="{
  center: { label: '内容管理员', detail: 'CONTENT_ADMIN', caption: '03 / 10' },
  rings: [
    { key: 'menu', label: '菜单权限', percent: 46, value: '42 / 91' },
    { key: 'data', label: '数据范围', percent: 75 },
  ],
}" />

<!-- 热力矩阵：values[row][col] 取 0~levels，null = 不适用 -->
<ReChart type="matrix" height="420px" :matrix="{
  rows: [{ key: 'r1', label: '内容管理员', detail: 'CONTENT_ADMIN' }],
  columns: [{ key: 'c1', label: '监控中心' }, { key: 'c2', label: '内容中心' }],
  values: [[2, 4]],
  levels: 4,
  activeColumn: 'c1',
}" />

<!-- 动态竞速条形：items 定条目，frames 是多帧快照（帧里按 id 取数） -->
<ReChart type="race" height="420px" :race="{
  title: '模型调用量',
  items: [
    { id: 'gpt', label: 'GPT-4o' },
    { id: 'claude', label: 'Claude 3.7' },
    { id: 'qwen', label: 'Qwen2.5-72B', color: 'var(--metric-db)' },
  ],
  frames: [
    { label: '2026-01', values: { gpt: 8200, claude: 4200, qwen: 1500 } },
    { label: '2026-02', values: { gpt: 9600, claude: 6100, qwen: 3400 } },
    { label: '2026-03', values: { gpt: 11200, claude: 8900, qwen: 7200 } },
  ],
  top: 10,
  unit: ' 次',
}" />

<!-- 立体柱图：columns × rows 的柱矩阵，metrics 是可切换口径 -->
<ReChart type="isometric" height="360px" :isometric="{
  columns: ['12-01', '12-02', '12-03', '12-04', '12-05', '12-06', '12-07'].map((label) => ({ key: label, label })),
  rows: [
    { key: 'web', label: '网页', meta: '12 人' },
    { key: 'app', label: '应用', meta: '4 人' },
  ],
  metrics: [
    { key: 'total', label: '登录次数', values: [[8, 6, 9, 4, 7, 5, 10], [2, 3, 1, 4, 2, 1, 3]] },
    { key: 'success', label: '成功', values: [[7, 6, 8, 4, 6, 5, 9], [2, 2, 1, 4, 2, 1, 3]] },
  ],
  unit: '次',
}" />

<!-- 集成环：内外两圈反向旋转的图标轨道，悬停 / 选中牵出脉冲虚线 -->
<ReChart type="integrations" height="420px" :integrations="{
  center: { label: 'ReChart', detail: '统一图表入口', caption: '一站式' },
  rings: [
    {
      key: 'inner',
      items: [
        { id: 'figma', label: 'Figma', icon: 'simple-icons:figma' },
        { id: 'notion', label: 'Notion', icon: 'simple-icons:notion' },
        { id: 'slack', label: 'Slack', icon: 'simple-icons:slack' },
        { id: 'jira', label: 'Jira', icon: 'simple-icons:jira' },
      ],
    },
    {
      key: 'outer',
      items: [
        { id: 'github', label: 'GitHub', icon: 'simple-icons:github' },
        { id: 'gitlab', label: 'GitLab', icon: 'simple-icons:gitlab' },
        { id: 'docker', label: 'Docker', icon: 'simple-icons:docker' },
        { id: 'aws', label: 'AWS', icon: 'simple-icons:amazonaws' },
        { id: 'gcp', label: 'GCP', icon: 'simple-icons:googlecloud' },
        { id: 'azure', label: 'Azure', icon: 'simple-icons:microsoftazure' },
      ],
    },
  ],
}" />
```

### 集成环（type="integrations"）

两圈图标轨道围绕中心核反向旋转，悬停或点击节点时整块暂停、节点放大发光并牵出一条
指向中心的流动虚线；被点中的节点会用自身标签接管标题区。只渲染 `rings[0]`（内圈）
与 `rings[1]`（外圈），多余环忽略。

| 字段 | 说明 |
|------|------|
| `center.label` | 中心主标签，必填 |
| `center.detail` / `center.caption` | 中心副标签 / 角标（如版本号、状态文案） |
| `rings[].key` | 环标识，仅作区分（最多取前两环） |
| `rings[].items[].id` | 稳定 id，选中态与 `@select` 都用它 |
| `rings[].items[].label` | 图标下方的提示名（悬停浮层 / 标题切换） |
| `rings[].items[].icon` | Iconify 图标名（如 `simple-icons:github`），同一套用法见 `ReButton` 的 `icon` |
| `rings[].items[].caption` | 可选补充说明，进悬停浮层 |
| `rings[].items[].color` | 可选，hex / rgb / `var(--token)`；不填按序取 koi 令牌 |
| `note` | 可选底部脚注 |

节点没给 `icon` 时退化成标签首字母的字母牌（`monogram`），不会出现空图标位。
系统开启「减少动态效果」时两圈停转、中心不呼吸，但悬停高亮与连线仍然保留。

### 动态竞速条形（type="race"）

数据是**多帧快照**，不是单帧：每条只需要一个稳定 `id`，帧里按 `id` 给数值（缺项按 0）。

| 字段 | 说明 |
|------|------|
| `items[].id` | 稳定 id，颜色与名次跟着它走 |
| `items[].label` | 轴标签（条左端的名字） |
| `items[].color` | 可选，hex / rgb / `var(--token)`；不填按序取 koi 令牌 |
| `items[].detail` | 可选，悬停提示里的补充说明 |
| `frames[].label` | 帧标签（年份 / 期数），显示在左上角 |
| `frames[].values` | `id → 数值` |
| `top` | 显示前 N 名，默认 10 |
| `duration` / `hold` | 单帧动画 ms（默认 900）/ 帧末停留 ms（默认 300） |
| `loop` | 播完是否回第一帧重播，默认 `true` |
| `valueFormat` / `unit` | 读数的格式化函数 / 单位后缀 |

名次换位交给 ECharts 官方的 `series.realtimeSort`：数据**保持 items 原始顺序**，
只由 `yAxis.max` 控制露出前 N 名；自己先排好序再喂进去会让换位动画变成瞬移。

门面参数 `raceChrome`（默认 `true`）渲染自带头部（帧标签 + 播放/暂停 + 帧计数 + 进度条）；
宿主已有抬头时置 `false`。内部 RaceChart 暴露 `seek(frame)` / `play()` / `pause()` / `isPlaying()`，
这些方法目前不由 ReChart / ReCharts 门面 ref 透传；公共入口使用自带播放控件。
点条时抛 `@select="{ type: 'race', id, label, value }"`。
系统开启「减少动态效果」时自动不插值，直接跳帧。

## 引擎切换

- 默认 `engine="echarts"`，传 `engine="d3"` 走 d3-sankey；
- `type="flow"` 固定走 G6（`@antv/g6` 官方「资金流向图」实现），此时 `engine` 被忽略；
- 可选开 `engine-selector`，渲染一个前台引擎切换条。

## 流线图（type="flow"）数据模型

树结构，节点字段对应官方示例：

```ts
{
  id: 'root',
  name: '资金中心',
  label: '100000000',        // 金额
  currency: '元',
  variableValue: 0.35,       // 涨跌值 (0~1) → 百分比
  variableUp: true,          // 涨/跌 → 三角朝向
  status: 'G',               // B/R/Y/G/DI → 涨跌配色
  rate: 0.62,                // 进度条比例
  children: [
    { id:'c1', name:'地产', label:'35000000', currency:'元',
      variableValue:-0.12, variableUp:false, status:'R', rate:0.3 }
  ]
}
```

## 异步加载

ECharts 是同步轻量路径；d3 与 G6 引擎经 `ReAsync` 异步按需 `import()`（源码见
`engines/D3Chart.vue` / `flow/ReChartFlow.vue`），带统一 loading 骨架与错误重试，
可在 `#loading` / `#error` 插槽中自定义。

## 组件目录

```text
components/ReChart/
├── index.ts                 # 主题化导出 + 类型再导出
├── ReChart.vue              # 聚合面板（echarts 同步；d3/g6 走 ReAsync）
├── types.ts                 # 通用 props / 各数据结构的契约类型
├── contract.ts              # 形状校验 + 公共几何 / 配色
├── TopologyChart.vue        # 内置：链路拓扑
├── ContextWindowChart.vue   # 内置：上下文窗口
├── AtlasChart.vue           # 内置：关系星图
├── OrbitChart.vue           # 内置：权限轨道
├── IntegrationsChart.vue    # 内置：集成环（双向旋转轨道 + 中心脉冲）
├── MatrixChart.vue          # 内置：热力矩阵
├── RaceChart.vue            # 内置：动态竞速条形（官方 realtimeSort）
├── TreemapChart.vue         # 内置：矩形树图（可下钻 / 面包屑返回）
├── IsometricChart.vue       # 内置：立体柱图（等距投影 + 口径切换）
├── MultiplesChart.vue       # 内置：小多图（指标行 sparkline + 对比）
├── engines/
│   ├── echarts.ts           # 通用 type → EChartsOption 构建
│   └── D3Chart.vue          # d3-sankey 渲染引擎
└── flow/
    ├── ReChartFlow.vue      # G6 流线图组件
    └── treeNode.ts          # 复刻官方 fund-flow 自定义节点（tree-node）
```

## 事件

- `@ready="{ engine, instance }"`（echarts 引擎就绪）
- `@click` / `@mouseover` / `@mouseout`（echarts 引擎转发）
- `@select="{ type, id?, rowKey?, columnKey? }"`（星图节点 / 轨道环 / 矩阵行·列·单元格 / 竞速条目 / 集成环节点）

## 安装与验证

组件已注册到 `install.ts`（`ReChart` / `ReCharts`），两条子路径共享实现。
安装示例、完整契约与验证范围见 [统一图表使用说明](./README.md)。
按需局部导入即可使用；全局安装用 `await installUi(app, { components: ['ReCharts'] })`。
