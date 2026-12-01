# ReRouterTopology 插件

与 ReChart 的 `type="topology"` 共用一个实现。通用的列式分组拓扑，可用于服务、设备、任务或路由。组件只接收 `{ nodes, edges }` 展示快照，不请求业务接口、不判断选路。

```ts
import { routerTopologyPlugin } from '@repo/ui/re-chart'
app.use(routerTopologyPlugin)
// 或 await installUi(app, { components: ['ReRouterTopology'] })
```

```vue
<ReRouterTopology :data="topology" :motion="{ enabled: true, duration: 7 }" height="380px">
  <template #node-icon="{ node }"><MyBrandIcon :name="node.label" /></template>
  <template #footer="{ data }">{{ data?.nodes.length }} 个节点</template>
</ReRouterTopology>
```

局部引入：`import { ReRouterTopology } from '@repo/ui/re-chart'`，适合被其他应用嵌入的业务组件，不依赖宿主预先安装。

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `data` | 必填，可为 null | `{ nodes, edges }`；所有节点 id 全局唯一，edges 可引用任意层子节点 |
| `height` | `100%` | 需有明确可用高度，手机在图内横向滚动 |
| `theme` | `light` | 主题标记；颜色使用 koi 令牌 |
| `motion` | 开启 / 7秒 | `TopologyMotionOptions`；开关、周期、松鼠/数据包缩放、奔跑节奏，见下表 |
| `layout` | 自动分列 | `columns: [{ key, label }]` 指定 kind 的列序与标题；组内节点始终纵向单列排列 |
| `collapsedIds` | 组件内管理 | 使用 `v-model:collapsed-ids` 外部控制折叠；否则按节点 `collapsed` 初始值管理 |

分组标题本身显示为可点击卡片；展开后的子节点各自是一张缩进卡片，纵向单列排列，连线从侧边直接接入。分组左侧的层级线连接标题卡片与子卡片，端口按对端垂直位置排列，避免边的数组顺序造成交叉。收起后只留分组卡片，指向隐藏节点的边自动转接可见祖先，组内边隐藏；再次展开时恢复原始端点。嵌套分组同样支持，数据刷新不会丢失仍存在节点的折叠状态。子节点默认继承分组颜色，可通过 `color` 覆盖。

```vue
<ReRouterTopology v-model:collapsed-ids="collapsed" :data="graph"
  :layout="{ columns: [{ key: 'source', label: '来源' }, { key: 'service', label: '服务' }] }"
  @collapse-change="({ node, collapsed }) => onFold(node.id, collapsed)">
  <template #header="{ expandAll, collapseAll }">
    <button @click="expandAll">全部展开</button>
    <button @click="collapseAll">全部收起</button>
  </template>
</ReRouterTopology>
```

事件：`update:collapsedIds(ids)`、`collapse-change({ node, collapsed })`。`header/footer` 插槽提供 `expandAll/collapseAll`；组件实例也暴露这两个方法和 `toggleNode(node)`。自定义 `node` 插槽仍可调用原来的 `toggle`。

## 松鼠与数据包配置

```vue
<ReRouterTopology :data="graph" :motion="{
  enabled: true,
  duration: 7,
  courierScale: 1,
  packetScale: 1.8,
  runDuration: 0.6,
}" />
<!-- ReChart 门面使用相同配置：:topology-motion="motion" -->
```

| motion 字段 | 默认 | 范围与说明 |
| --- | --- | --- |
| `enabled` | true | 显示活动线路上的搬运动画 |
| `duration` | 7 | 4–30 秒，一次完整往返 |
| `courierScale` | 1 | 0.5–2，松鼠与叼取物整体倍率；路径和端点保持原坐标 |
| `packetScale` | 1.8 | 0.5–3，以嘴部 x=27,y=-1.5 为锚点的独立倍率；默认物件由 7×5 放大为 12.6×9 |
| `runDuration` | 0.6 | 0.3–2 秒，八帧奔跑循环；不改变往返/吐出/叼取时间比例 |

配置支持运行时响应更新。超出范围取边界，NaN/Infinity 回退默认值。`packet` 插槽自定义 SVG 也自动获得缩放及来源/目标色，作用域增加 `scale`；`courier` 可替换形象，增加 `scale/runDuration`。自定义图元需要自行使用作用域 `color` 或 currentColor。

公共入口是 `ReRouterTopology`、`routerTopologyPlugin`、`installUi` 或 `ReChart type="topology"`。内部按职责拆分：`TopologyChart.vue`（布局/折叠/端点）、`TopologyNodeItem.vue`（递归节点）、`TopologyCourier.vue`（路径/转身/叼吐时间线）、`SquirrelFrames.vue`（八帧动作）、`TopologyPacket.vue`（默认数据包）。内部文件不需要宿主逐个注册。

13 个插槽：`header`、`footer`、`empty`、`column-title`、`node-icon`、`node`、`child`、`node-footer`、`edge`、`edge-label`、`courier`、`packet`、`legend`。
作用域、节点颜色与 SVG 图元约束见 [完整拓扑契约](../docs/TopologyChart/readme.md)。

```text
Codex（蓝）────╮                  ╭─ 提供商 A / 模型
              ├─ 路由分组 / 策略 ─┤
OpenCode（橙）─╯                  ╰─ 提供商 B / 模型
```

每条活动线路使用参考图重绘的棕松鼠，8 帧 SVG 奔跑、停靠叼取与吐出；去程叼来源色，停靠吐出，再叼目标色回程。多个入口分别使用端口与相位，不合并或伪造入口。[12 个动作 SVG、动画和可编辑源稿](./squirrel/readme.md)集中保留；模板 `/template/squirrel` 可逐帧查看与下载。
真实示例集中在 template `/template/charts`，使用本地演示数据，不保留效果图片。
