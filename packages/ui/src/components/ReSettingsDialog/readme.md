# ReSettingsDialog / ReSettingRow

设置面板：左侧「搜索 + 图标导航」，右侧「面包屑 + 分组卡片 + 设置行」。视觉对齐 VS Code / Winc 的设置窗口，颜色与间距全部走 koi 令牌。

```vue
<script setup lang="ts">
import { ref } from "vue";
import ReSettingsDialog from "@repo/ui/re-settings-dialog";
import type { ReSettingsSection } from "@repo/ui/re-settings-dialog";

const open = ref(false);
const page = ref("general");
const sections = ref<ReSettingsSection[]>([
  {
    id: "general",
    label: "通用",
    icon: "Setting",
    groups: [
      {
        title: "启动",
        rows: [
          { id: "restore", label: "恢复上次的目录", description: "启动时重新打开上次的目录和标签页", control: "switch", value: true },
          { id: "newFile", label: "启动时新建文件", control: "switch", value: false },
        ],
      },
      {
        title: "保存与退出",
        rows: [
          { id: "autoSave", label: "自动保存", description: "切换标签页、终端或应用时保存修改", control: "select", value: "idle", options: [{ value: "idle", label: "停止输入 1 秒后" }], resettable: true },
        ],
      },
    ],
  },
]);

function onRow({ sectionId, rowId, value }: { sectionId: string; rowId: string; value: boolean | string | number }) {
  const row = sections.value.find(s => s.id === sectionId)?.groups.flatMap(g => g.rows).find(r => r.id === rowId);
  if (row) row.value = value;
}
</script>

<template>
  <ReSettingsDialog
    v-model="open"
    v-model:active="page"
    :sections="sections"
    title="设置"
    @update:row="onRow"
  />
</template>
```

## ReSettingsDialog

| 参数 | 用途 |
| --- | --- |
| `v-model` | 显隐 |
| `v-model:active` | 当前分区 id（缺省取第一个分区） |
| `sections` | 分区数组：`{ id, label, icon?, title?, groups: [{ title, description?, rows }] }` |
| `title` | 弹窗标题，同时作为面包屑首段（默认「设置」） |
| `width` | 弹窗宽度（默认 880） |
| `bodyHeight` | 正文高度（默认 520，仍受 68vh 视口上限约束） |
| `searchable` / `searchPlaceholder` | 左侧搜索框（默认开启） |
| `emptyText` | 搜索无命中时的提示 |

事件：`update:row`（`{ sectionId, rowId, value }`）、`reset-row`（`{ sectionId, rowId }`）、`update:active`。

值由组件本地草稿即时反映，同时通过事件上报给宿主持久化：没接事件时界面照样能切换；`sections` 整体变化（重新拉取配置）时草稿清空，以新数据为准。

插槽：`#row`（`{ row, section, update, reset }`，整行接管）、`#nav-extra`（导航底部）、`#footer`（传给 ReDialog，传了才渲染底栏）。

搜索按「分区名 / 行标题 / 行说明 / 行提示」过滤：分区命中时保留其全部行，否则只留有命中的行；导航里只显示仍有命中的分区。

## ReSettingRow

| 参数 | 用途 |
| --- | --- |
| `label` / `description` / `tip` | 标题、说明、问号提示 |
| `control` | `switch` / `select` / `text` / `number` / `slot` |
| `v-model` | 控件值 |
| `options` | select 候选 |
| `placeholder` / `clearable` | text / select 细节 |
| `min` / `max` / `step` | number 细节 |
| `disabled` | 禁用控件与恢复默认 |
| `resettable` / `resetText` / `danger` | 「恢复默认」入口（点击 emit `reset`） |

插槽：`#control`（`{ value, update }`，放任意控件，优先级高于 `control`）、`#label`、`#description`。

事件：`update:modelValue`、`reset`。

## 说明

- 设置值不会改写传入的 `sections`；点击先落本地草稿（界面即时生效），同时上报 `update:row` / `reset-row` 供宿主写库。`sections` 整体替换时草稿重置。
- 行样式用 `--text-*` / `--bg-*` / `--border-subtle` / `--radius-md` 等 koi 令牌，明暗主题自动跟随。
- 弹窗正文的内边距由组件自己接管（`padding: 0`），设置面板的留白由 `.re-settings` 负责；嵌入其它宽度时不要在外层再叠 padding。
