# ReRouterTopology 插件

与 ReChart 的 `type="topology"` 共用一个实现。用于多个入口 → 路由分组 → 多个提供商的可展开图形，组件只接收展示快照，不请求业务接口、不判断选路。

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
| `data` | 必填，可为 null | `{ nodes, edges }`；顶层节点 id 全局唯一，edges 引用顶层 id |
| `height` | `100%` | 需有明确可用高度，手机在图内横向滚动 |
| `theme` | `light` | 主题标记；颜色使用 koi 令牌 |
| `motion` | 开启 / 7秒 | `enabled` 开关、`duration` 往返秒数（4–30） |

13 个插槽：`header`、`footer`、`empty`、`column-title`、`node-icon`、`node`、`child`、`node-footer`、`edge`、`edge-label`、`courier`、`packet`、`legend`。
作用域、节点颜色与 SVG 图元约束见 [完整拓扑契约](../docs/TopologyChart/readme.md)。

```text
Codex（蓝）────╮                  ╭─ 提供商 A / 模型
              ├─ 路由分组 / 策略 ─┤
OpenCode（橙）─╯                  ╰─ 提供商 B / 模型
```

每条活动线路使用参考图重绘的棕松鼠，8 帧 SVG 奔跑、停靠叼取与吐出；去程叼来源色，停靠吐出，再叼目标色回程。多个入口分别使用端口与相位，不合并或伪造入口。[12 个动作 SVG、动画和可编辑源稿](./squirrel/readme.md)集中保留；模板 `/template/squirrel` 可逐帧查看与下载。
真实示例集中在 template `/template/charts`，使用本地演示数据，不保留效果图片。
