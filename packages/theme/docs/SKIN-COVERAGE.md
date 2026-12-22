# Re* 组件与主题皮肤的兼容性分析（2026-12-21）

## 判定口径

皮肤按 `themeSkin` 独立作用域工作：春节皮肤使用 `html.skin-spring-festival` 偏移春节令牌并补少数结构选择器；Pixel 皮肤使用 `html.skin-pixel` 消费 `--pixel-*` 令牌和本地字体。两个皮肤同级互斥，因此：

- 组件样式**只用 `var(--令牌)`** → 换肤**自动生效**，无需改组件；
- 组件里**写死 hex/rgb** → 换肤**不生效**，需要把颜色下沉到令牌（首选）或在皮肤层补覆盖（次选）。

## 结论（当前实测统计）

扫 `packages/ui/src/components` 全部 `.vue`/`.css`：

| 指标 | 数值 |
|---|---|
| 含 ≥3 处硬编码色值的文件 | **19** |
| 其中“非 fallback”的硬编码色（`var(--x, #hex)` 之外） | **248 处** |
| 绝大多数组件 | 纯令牌消费，天然跟随皮肤 |

**判定：Re* 里支持主题皮肤是可行的**——因为 koi 令牌链路已经打通（`tokens.css` → `--season-*` 偏移 → 组件 `var(--...)`）。真正需要处理的只是上表 19 个文件，且多为图表/游戏/角色这类“自带美术调色板”的组件。

皮肤已额外覆盖的 Re/EP 结构（不依赖组件自身改造）：

- `ReButton` 自绘布局：`.rs-btn--primary/--plain/语义色`
- `ReTag` / `ReTags stack`：`.el-tag`、`.re-tags-stack__item`
- `ReTable`（vxe）：`--vxe-ui-table-*` + 表头金线/当前行左竖条
- 分页、弹窗/抽屉标题、`::selection`、链接色

## 硬编码 Top（按“非 fallback”计数）

| 文件 | 硬编码 | 说明 / 建议 |
|---|---|---|
| `ReChat.vue` | 65 | 聊天气泡自带一套配色；建议把气泡底色/文字色提为 `--rm-chat-*` 令牌（含明暗两套），皮肤只偏移令牌 |
| `ReClineCharacter.vue` | 34 | 角色插画专用色板，属“美术资源”性质；皮肤**不建议**改（改了会破坏角色辨识） |
| `RaceChart.vue` | 25 | 图表系列色；建议走 `--chart-*`，皮肤只偏移系列首色 |
| `ScEchartsExample.vue` | 24 | 示例页，非产品组件；不动 |
| `G6Graph.vue` | 15 | 图节点配色；建议节点色取令牌，背景保持中性 |
| `RePageVariantDock.vue` | 14 | 版式变体坞；建议随 `--bg-container/--border-*` |
| `ReSelect/layouts/Modern.vue`（2026-12-18 由 CardDropdown.vue 合并而来） | 13 | 13 处硬编码但 125 处令牌 → 局部细节；逐项替换即可 |
| `Modern.vue`（各组件共用布局） | 8 | 多为阴影/描边；建议补 `--rm-shadow-*` 令牌 |
| `ReTable.vue` | 7（12 fallback） | 剩余为 Edge/滚动条细节；vxe 变量已由皮肤覆盖，优先不动 |
| `DinoGame.vue` / `WindowsLayout.vue` / `re-kit.css` | 5~6 | 彩蛋/壳层；按需处理 |

## 处理原则（新增/整改组件时照此执行）

1. **新增组件**：颜色一律 `var(--令牌)`，禁止字面量；需要新语义时先在 `tokens.css` 的明暗两套里加令牌。
2. **图表组件**：系列色取 `--chart-*`（已有），Canvas 场景运行时 `getComputedStyle` 读取（不能直引变量）。
3. **美术型组件**（角色、游戏、3D）：保留自有色板，不纳入换肤；在组件文档里注明「不随皮肤」。
4. **皮肤层只补结构**：不给自带色板的组件写覆盖，避免“皮肤一开就花”。

## 皮肤侧的已知盲区（需继续补）

- `el-popover/el-dropdown` 已按「头部来源弹层白名单 + 通用变量」覆盖；**业务页自建 popper（未加 `koi-*` 类）**只能吃到通用 `.el-popper` 变量，若其内部仍有硬编码则不透传。
- `ReChat` 这类自有配色组件，皮肤下仍保持原色（按原则 3，属设计取舍）。

## 大红皮肤对 ReXxx 的适配结论（2026-12-17）

- **能自动跟随的（占绝大多数）**：皮肤在 `html.skin-spring-festival` 内覆盖 `--el-color-primary` 全阶（light-1~9 / dark-2 / rgb）与 `--brand-*`（50/100/300/400/500/600 + `--brand-gradient`）。这两套变量是运行时由 `applyPrimaryColorVars` 写成 `html` 内联样式的，内联优先级高于样式表，皮肤只能用 `!important` 覆盖（只在皮肤激活期生效，切回默认即失效）。因此凡是读 EP 变量或 koi 令牌的 Re* 都自动变红：`ReButton`（el/modern/square）、`ReSwitch`、`ReSegmented`、`ReTag/ReTags`、`ReTable`（含 vxe 通过 `--vxe-ui-*` 另行覆盖）、`ReTabs/ReTab`、`ReDialog/ReDrawer` 标题线、`ReInput/ReSelect` 聚焦与选中项、`RePagination`。
- **按设计不跟随的（美术/数据语义型）**：`ReChart` 系列（系列色走 `--chart-*`，红化会破坏同屏可区分性）、`ReFlowGraph` 节点类型色、`ThreeModels`（three 材质色）、`ReQrcode`（深墨 + 纯白，反色会扫不出）、`ReSignature` 笔迹色（取 canvas CSS `color`）。这些组件的配色是数据/画布语义，不属于皮肤换装范围；需要变时由宿主显式传色。
- **仍需逐页补的**：上文统计的 19 文件 / 248 处非 fallback 硬编码，皮肤只能覆盖到「读令牌」的部分；页面私设色值不会因皮肤变红，改动这些页面时按「先下沉令牌」处理。
- **硬约束**：春节规则使用 `--season-*`、`--season-chrome*` 与 `--season-on-chrome*` 令牌；Pixel 规则使用 `--pixel-*` 明暗令牌。皮肤文件不得把局部颜色复制为页面私有变量。

## Pixel 皮肤适配结论（2026-12-21）

- `html.skin-pixel` 独立覆盖字体、方角、硬边阴影和像素纹理；资源位于 `src/styles/skins/pixel/assets/`，不复用春节装饰资源。
- `SeasonDeco` 与 `season-density-*` 只属于春节皮肤。Pixel 不挂载灯笼、对联、横批、窗花或烟花，也不显示春节装饰密度控件。
- Pixel 的浅色/暗色值统一由 `tokens.css` 的 `--pixel-*` 明暗令牌提供。



```powershell
# 统计含 ≥3 处硬编码的文件与总数
$r='D:\ch\project\vue-support-parent-starter\packages\ui\src\components'
Get-ChildItem $r -Recurse -Include *.vue,*.css -File | ForEach-Object {
  $t=[IO.File]::ReadAllText($_.FullName)
  $total=[regex]::Matches($t,'#[0-9a-fA-F]{3,8}\b').Count
  $fb=[regex]::Matches($t,'var\(\s*--[^,)]+,\s*#[0-9a-fA-F]{3,8}').Count
  [pscustomobject]@{File=$_.Name; Hard=$total-$fb}
} | Where-Object Hard -ge 3 | Sort-Object Hard -Descending
```
