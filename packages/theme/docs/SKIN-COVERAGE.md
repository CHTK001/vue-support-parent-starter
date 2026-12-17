# Re* 组件与主题皮肤的兼容性分析（2026-12-17）

## 判定口径

皮肤（`html.skin-spring-festival`）只做两件事：① 偏移语义令牌（`--season-*`、`--el-header-*`、`--el-menu-*`、`--vxe-ui-table-*` 等）；② 对少数“不自带令牌消费”的结构补选择器。因此：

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
| `CardDropdown.vue` | 13 | 13 处硬编码但 125 处令牌 → 局部细节；逐项替换即可 |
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

## 复现命令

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
