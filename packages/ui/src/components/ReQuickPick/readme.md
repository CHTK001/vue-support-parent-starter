# ReQuickPick

快速选择浮层：搜索框 + 分组候选列表 + 键盘导航 + 底部操作行。视觉对齐 VS Code / Winc 的 Quick Pick（SSH 主机选择、分支切换那类），颜色与圆角全走 koi 令牌。

```vue
<script setup lang="ts">
import { ref } from "vue";
import ReQuickPick from "@repo/ui/re-quick-pick";
import type { ReQuickPickAction, ReQuickPickGroup, ReQuickPickItem } from "@repo/ui/re-quick-pick";

const show = ref(false);
const groups: ReQuickPickGroup[] = [
  { id: "recent", label: "最近使用" },
  { id: "hosts", label: "SSH 主机", count: 12 },
];
const items: ReQuickPickItem[] = [
  { id: "h1", group: "recent", label: "lenovo@172.16.9.194", description: "上次 2 小时前", icon: "Monitor" },
  { id: "h2", group: "hosts", label: "cancon.hpccube.com:65023", description: "acp5ayppx5", icon: "Cpu", detail: "CentOS" },
];
const actions: ReQuickPickAction[] = [
  { id: "config", label: "配置 SSH 主机…", icon: "Setting" },
  { id: "browse", label: "浏览 ~/.ssh/config", description: "默认文件", icon: "Document" },
];
</script>

<template>
  <ReQuickPick
    ref="picker"
    v-model:visible="show"
    :anchor="null"
    :groups="groups"
    :items="items"
    :actions="actions"
    placeholder="选择主机…"
    @select="item => console.log(item)"
    @action="action => console.log(action)"
  />
</template>
```

## 显隐与定位

- 传 `anchor`（触发元素或 `{x, y}` 坐标）时，浮层 Teleport 到 body、定位在锚点下方；空间不足自动翻到上方。
- 不传 `anchor` 时按视口居中偏上显示（VS Code `Ctrl+P` 那种）。
- ref 调 `picker.value.open(btnEl)` 打开，或 `v-model:visible` 受控。
- 点浮层外 / Esc / 选中一条 → 自动关闭。
- `open()` 时默认清空上次的搜索词（`resetOnOpen`，传 false 关闭）。

## 参数

| 参数 | 用途 |
| --- | --- |
| `v-model:visible` | 浮层显隐；不绑定时用 ref 的 `open()` / `close()` |
| `anchor` | 触发元素或 `{x, y}` 坐标；不传则居中显示 |
| `items` | 候选条目：`{ id?, label, description?, detail?, icon?, shortcut?, disabled?, active?, group?, visible?, moreable?, data? }` |
| `groups` | 分组定义：`{ id, label, count?, collapsible?, visible? }`；条目按 `item.group` 归组，未归组条目在最前（无标题）；`collapsible` 分组标题可点击收起/展开（Winc 分支面板样式）；未声明的分组用 id 当标题兜底显示 |
| `actions` | 底部操作行：`{ id, label, icon?, description?, disabled? }`；`actionsPlacement="top"` 时改渲染在列表顶部（先给动作再给候选） |
| `actionsPlacement` | `footer`（默认，底部灰条）/ `top`（列表区顶部） |
| `placeholder` / `searchable` / `filterable` | 搜索框文案与行为；`filterable=false` 时搜索词只通过 `search` 事件交给业务自己过滤 |
| `width` / `maxHeight` | 浮层宽度（默认 420）与候选区最大高度（默认 360，内部滚动） |
| `emptyText` | 无命中提示 |
| `resetOnOpen` | 打开时清空上次搜索词（默认 true） |

## 事件

| 事件 | 载荷 |
| --- | --- |
| `select` | 选中的条目（原样回传，含业务 `data` 字段），随后浮层自动关闭 |
| `action` | 底部操作行的一项 |
| `more` | 点击条目行尾的「…」更多（`moreable: true` 才显示），浮层不关闭 |
| `search` | 搜索词变化（去抖由业务决定，这里每次输入都通知） |
| `update:visible` | 浮层显隐变化 |

## 插槽

| 插槽 | 用途 |
| --- | --- |
| `footer` | 底部操作行左侧自定义内容（右侧 `actions` 仍在） |
| `search-extra` | 搜索框右侧自定义内容 |
| `item-extra` | 每条目内容区尾部（detail 右侧），`{ item }` |

## 键盘

↑/↓ 移动高亮（禁用项跳过）、Enter 选中、Esc 关闭、Home/End 跳首末条。鼠标悬停跟随高亮（`mouseenter` 同步 `activeIndex`），点击选中同一条。

## 说明

- `active` 条目左侧显示对勾（当前生效项，如当前分支）；`disabled` 条目可显示但不可选、键盘导航跳过。
- `item.data` 是业务数据透传字段：选中时原样回传，不参与渲染，适合挂主机 ID、分支 SHA 这类不直接显示的信息。
- 层级固定 `z-index: 2991`（与 ReContextMenu 同档），高于 Element Plus 常规弹层，避免被后开的对话框盖住。
