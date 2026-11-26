# vue-support-parent-starter

Vue 3 + TypeScript + Vite 前端 monorepo（pnpm workspace + Turbo）。后端生态见 [`../spring-support-parent-starter`](../spring-support-parent-starter)。

## 仓库结构

```
vue-support-parent-starter/
├── apps/       # 可部署应用（宿主壳：组装 @pages/* 模块成完整站点）
├── pages/      # 业务页面模块（按领域切分，可被多个 app 复用，包名 @pages/*）
├── packages/   # 共享包（@repo/app、@repo/theme、@repo/ui、@repo/core、@repo/config …）
├── turbo/      # 构建编排（vite 共享配置 createVite、应用骨架 @repo/app、lint/tsconfig）
├── config/     # 共享工程配置
├── patches/    # pnpm patch
├── public/     # 跨应用共享静态资产（assets/models、loader.js 等）
├── docs/       # 设计与说明文档
├── test/       # 验收探针与 E2E 脚本（按 领域/需求 分目录）
└── scripts/    # 工程脚本
```

### packages 一览

| 包 | 职责 |
|---|---|
| `@repo/app` | 应用骨架：`createContextApp` 装配器（web / wechat-miniapp 双平台）、contributions 接线 |
| `@repo/theme` | koi 主题布局：登录、主布局、主题配置抽屉、home 仪表板、**注册表扩展点** |
| `@repo/ui` | 共享组件库（ReTable / ReSelect / ReDialog / ReChart …） |
| `@repo/core` | 核心逻辑：路由、守卫、http 管线、菜单解析、权限指令 |
| `@repo/config` | 应用配置（app.yaml 加载、类型、localStorage 持久化） |
| `@repo/pinia` | 共享状态（auth、user、router 等 store） |
| `@repo/languages` | i18n 语言包（zh / en 模块化合并） |
| `@repo/utils` | 纯工具（无框架依赖，最底层） |
| `@repo/assets` / `@repo/images` | 静态资产 |
| `@repo/monitor-cards` | 监控卡片贡献契约 |
| `@repo/auth-core` | 认证核心 |
| `@repo/env` | 环境变量与构建标记 |

## 快速开始

```bash
pnpm install

# 启动某个应用（在 apps/<name> 下）
cd apps/vue-support-monitor-starter
pnpm dev        # 开发服务器（端口见各自 vite.config.ts）
pnpm build      # 生产构建
pnpm preview    # 本地预览构建产物
```

## 应用装配模型

所有 PC 应用的入口都是同一行：

```ts
import { createContextApp } from "@repo/app";

createContextApp({ appName: "vue-support-xxx-starter" })
  .widgets([/* home widget 贡献，见下文 */])
  .mount("#app");
```

`createContextApp` 完成：框架装配（vue-router / pinia / i18n / http）→ 主题挂载（koi 布局）→ 路由注册（`registerMenuResolver` 菜单解析 + 各模块路由）→ contributions 依序执行。业务页面不直接写在 app 里，而是放在 `pages/<领域>`，通过包别名 `@pages/<领域>` 引入；app 只负责「把哪些模块装进哪个壳」。

## 扩展点总览

壳（`@repo/theme` / `@repo/core` / `@repo/monitor-cards` / `@repo/web-llm`）只提供注册机制与渲染位置，**不实现任何业务**；业务模块注册进来，壳负责渲染。所有注册表都在 `packages/` 下（宿主与贡献方的共同语言，依赖方向必须低于双方），`pages/*` 只 import 契约、不反向被依赖。

| 扩展点 | 契约 / 注册表 | 接线方式 |
|---|---|---|
| 主题配置分区 | `packages/theme/src/themes/koi/layouts/components/ThemeConfig/registry.ts` | `registerThemeConfigSection`（副作用模块 import 即注册） |
| home widget | `packages/theme/src/themes/koi/views/home/registry.ts` | `defineWidgetContribution` → `.widgets([...])` |
| 悬浮组件 | `packages/theme/src/themes/koi/layouts/floatingWidgets.ts` | `registerFloatingWidget` |
| 命令面板业务源 | `packages/theme/src/themes/koi/layouts/components/Header/components/paletteRegistry.ts` | `definePaletteContribution` → `.widgets([...])` |
| 页面命令（F2 按路由展示） | 同上 | `definePageCommandsContribution` → `.widgets([...])` |
| 页面命令权限校验器 | 同上 | `setPageCommandPermissionChecker`（main.ts 直接调） |
| 顶栏告警源 | `packages/theme/src/themes/koi/layouts/components/Header/components/alertSourceRegistry.ts` | `registerHeaderAlertSource`（main.ts 直接调） |
| 监控大屏卡片 | `packages/monitor-cards` | `defineMonitorCardContribution` → `.widgets([...])` |
| 头像框素材 | `packages/theme/src/themes/koi/components/avatarFrameRegistry.ts` | `defineAvatarFrameContribution` → `.widgets([...])` 或 `.use()` |
| 菜单视图模块 | `packages/core/src/router/menu.ts` | `registerMenuViewModules`（模块求值时调用） |
| AI 对话模型 / 远端发送 | `packages/ui/web-llm/src/chatTransport.ts` | `setChatModelResolver` / `setRemoteChatHandler` |
| 远程配置注入白名单 | `packages/config/src/safe-path.ts` | 非注册 API：定义 `/v2/setting/default` 允许写哪些键 |

`.widgets()` 收集的是结构最小的 `AppContribution`（`namespace` + `register()`），在 `mount()` 中**早于主题安装与 `app.mount()`** 按调用顺序各执行一次；单个 `register()` 抛错只 `log.error`，不中断启动（对应 widget 退化为占位卡）。需要「注册即生效、无贡献对象」的扩展点（悬浮组件 / 告警源 / 菜单视图 / webllm）直接调注册函数。

## 注册自定义主题配置分区

主题配置抽屉（koi 布局右侧设置面板）的分区是**注册表驱动**的：主题包只提供注册机制与渲染位置，业务模块在宿主启动时把自定义分区注入。

**1. 在业务模块里写一个分区组件**（建议直接复用 `config-section` 视觉）：

```vue
<!-- pages/foo/src/SettingsSection.vue -->
<script setup lang="ts">
import { getConfig } from "@repo/config";
import ReSwitch from "@repo/ui/re-switch";

const appConfig = getConfig();
</script>

<template>
  <div class="config-section">
    <div class="section-header"><span class="section-title">Foo 设置</span></div>
    <div class="section-card">
      <ReSwitch layout="card" title="启用 Foo" v-model="appConfig.other.foo.enable" />
    </div>
  </div>
</template>
```

**2. 在模块入口（副作用模块）里注册**：

```ts
// pages/foo/src/contribution.ts —— import 即完成注册
import { registerThemeConfigSection } from "@repo/theme/koi/layouts/components/ThemeConfig/registry";
import { getConfig } from "@repo/config";

registerThemeConfigSection({
  id: "foo-settings",            // 全局唯一，建议 <模块>-<功能>
  tab: "advanced",               // appearance | interface | extension | advanced
  order: 20,                     // 排序权重（小在前，缺省 100）
  visible: () => getConfig().other.foo?.enable !== false,  // yaml 决定「允不允许」
  component: () => import("./SettingsSection.vue"),        // 懒加载
});
```

**3. 在 app 的入口 import 该副作用模块**（main.ts / embed.ts / menu.ts 均可）：

```ts
import "@pages/foo/src/contribution";
```

约定：

- **yaml 开 + 模块在场 = 分区出现**。yaml 开关（`other.xxx.enable`）决定允不允许；模块不在场时没人调用注册，分区天然不存在。
- `visible` 在每次渲染分区列表时求值，可读任意响应式配置。
- `component` 支持同步组件 / `{ default }` / 动态 `import()`（Promise 会被包装为异步组件并缓存）。
- 同 id 重复注册以后注册者为准（HMR 安全），返回的注销函数可用于卸载。

## 注册 home widget

首页仪表板的卡片同样是注册表驱动（`packages/theme/src/themes/koi/views/home/registry.ts`，全仓唯一事实来源）。模块贡献一批 widget，宿主 app 用 `.widgets()` 接线：

**1. 在业务模块里定义 widget 清单**：

```ts
// pages/foo/src/widgets/fooWidgets.ts
import { DataAnalysis } from "@element-plus/icons-vue";
import type { WidgetRegistration } from "@repo/theme/koi/views/home/registry";

export const fooWidgets: WidgetRegistration[] = [
  {
    type: "foo-task-stats",            // 全局唯一，加模块前缀
    title: "Foo 任务概览",
    description: "运行中 / 失败 / 已完成的任务数",
    icon: "DataAnalysis",
    iconComponent: DataAnalysis,       // 直给组件；只给字符串会静默退化成默认图标
    defaultSize: { w: 4, h: 3 },
    category: "common",
    environment: "prod",
    requiredPermission: "user",
    maxCount: 1,
    source: "foo",                     // 必填：随布局持久化；模块未启用时渲染占位卡
    component: () => import("./FooTaskStatsWidget.vue"),
  },
];
```

**2. 宿主 app 接线**：

```ts
import { createContextApp } from "@repo/app";
import { defineWidgetContribution } from "@repo/theme/koi/views/home/registry";
import { fooWidgets } from "@pages/foo/src/widgets/fooWidgets";

createContextApp({ appName: "..." })
  .widgets([defineWidgetContribution(fooWidgets)])
  .mount("#app");
```

约定：`type` 全局唯一加模块前缀；`source` 必填（未启用该模块的 app 读到存档时渲染「由 foo 模块提供」占位卡，而不是丢弃位置）；组件懒加载；同 type 重复注册以最后一次为准。

## 注册悬浮组件（koi 主布局）

常驻布局的可插拔悬浮能力（如 AI 悬浮球）走 `packages/theme/src/themes/koi/layouts/floatingWidgets.ts`：

```ts
import { registerFloatingWidget } from "@repo/theme/koi/layouts/floatingWidgets";
import { getConfig } from "@repo/config";

registerFloatingWidget({
  id: "ai-character",
  order: 10,
  visible: () => getConfig().other.aiChat?.enable !== false,
  component: () => import("@repo/web-llm/ReAiCharacter.vue"),  // 懒加载
});
```

与主题配置分区同一套约定：yaml 决定允不允许、模块在场才注册、懒加载并缓存、可注销。`id` 全局唯一（同 id 覆盖），`order` 缺省 100 升序，`visible` 每次渲染求值，`component` 支持同步 / `{ default }` / 动态 import（Promise 包成异步组件并缓存），返回的注销函数可用于 HMR / 模块卸载。

## 注册命令面板业务源（F2）

顶栏搜索（F2 命令面板）默认只搜壳内静态数据（菜单 / 动作 / 最近访问）。要让它搜到业务数据（主机资产、告警策略…），注册一个**关键字驱动的异步数据源**：

```ts
// apps/<name>/src/palette/monitorPaletteSources.ts —— 只做「业务 API → 面板条目」适配
import type { PaletteSource } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { queryHosts } from "@pages/server/src/api";

const hostSource: PaletteSource = {
  key: "monitor-hosts",            // 注册键，重复注册幂等覆盖
  groupLabel: "主机资产",           // 面板分组标题
  icon: "Cpu",                     // 该组默认图标（ReIcon name）
  query: async (keyword) => {       // 仅在关键字非空时被调用
    const kw = keyword.trim();
    if (!kw) return [];
    const list = await queryHosts({ keyword: kw });
    return (list ?? []).map((h) => ({
      id: `host:${h.id}`,           // 建议带业务域前缀
      title: h.name,
      hint: h.ip,
      path: `/server/host?hostId=${h.id}`,  // 跳转目标（与 action 二选一）
    }));
  },
};
```

宿主接线（走与 widget 同一通道）：

```ts
import { definePaletteContribution } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { monitorPaletteSources } from "./palette/monitorPaletteSources";

createContextApp({ appName: "..." })
  .widgets([definePaletteContribution(monitorPaletteSources)])
  .mount("#app");
```

约定：

- **单源超时 3000ms、每组封顶 20 条**（`PALETTE_SOURCE_TIMEOUT_MS` / `PALETTE_SOURCE_MAX_ITEMS`）：超时或抛错按「该源无结果」处理（抛错会 `console.warn` 留痕带源标识），不影响其它源与面板可用性；截断时面板提示「仅显示前 N 条」。
- 条目 **`path`（跳转）与 `action`（就地执行）二选一**：给了 `action` 就按动作渲染，选中后面板先关闭、约 120ms 后执行；`dangerous: true` 只对带 `action` 的条目生效——执行前先弹确认框，取消则不执行（用于清缓存、批量删除这类不可逆操作）。
- `query` 在关键字为空时不会被调用，别在里面假设 `keyword` 非空。
- `definePaletteContribution` 的 namespace 是 `command-palette-sources`；注册表本身 `registerPaletteSource` 无注销 API（同 key 覆盖即幂等）。

## 注册页面命令（F2 按当前路由展示）

与业务源互补：业务源是**关键字驱动**的异步搜索，页面命令是**路由驱动**的本地快捷方式——站在哪个页面，F2 里先看到那个页面的入口。每个 `pages/xx` 用一份 `src/commands.ts` 声明：

```ts
// pages/monitor/src/commands.ts
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

export const monitorCommands: PageCommandsConfig = {
  key: "monitor",                                  // 惯例 = 包名去掉 @pages/
  groupLabel: "监控管理",
  groupLabelKey: "pageCommands.monitor.groupLabel", // 可选 i18n key，取不到回落 groupLabel
  icon: "Monitor",
  matchPaths: ["/services", "/alarms", "/tshark"], // 生效路由前缀
  commands: [
    { id: "services", title: "服务管理", titleKey: "pageCommands.monitor.services", path: "/services", icon: "Link" },
    { id: "alarms", title: "告警中心", path: "/alarms", keywords: ["alarm", "告警"] },
  ],
};
```

```ts
// pages/monitor/src/install.ts —— 数据 → 贡献的一次包装
import { definePageCommandsContribution } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { monitorCommands } from "./commands";

export default definePageCommandsContribution([monitorCommands]);
```

```ts
// app shell：与 home widget / 业务源共用 .widgets() 通道
import installMonitorCommands from "@pages/monitor/src/install";
createContextApp({ appName: "..." }).widgets([installMonitorCommands]).mount("#app");
```

约定：

- **`matchPaths` 按「全等或 前缀 + `/`」匹配**：`/device` 命中 `/device/events`，不误伤 `/device-assets`。写各包路由树的一级 path 即可覆盖整组页面。
- 条目 **`path` 与 `action` 至少给一个**，都没有的条目被忽略；关键字匹配 `title` / `hint` / `keywords` / `path`。
- **`permission` 由壳注入的校验器过滤**，契约层不依赖鉴权实现：

```ts
// main.ts：把 @repo/core 的 hasPerm 注入为校验器
import { setPageCommandPermissionChecker } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
setPageCommandPermissionChecker((permission) => hasPerm(permission));
// 传 null 撤销校验，全部命令可见
```

  未注入校验器时**不过滤**（声明了 `permission` 的命令也全部可见）；`permission` 支持 `string | string[]`，命中其一即见。
- `titleKey` / `groupLabelKey` 支持 i18n，取不到回落 `title` / `groupLabel` 原文；`dangerous` 语义与业务源一致。
- `definePageCommandsContribution` 的 namespace 是 `page-commands`；同 `key` 幂等覆盖。

## 注册顶栏告警源

`ReAlerts` 封装了顶栏告警角标的全部 UI 与运行机制（挂载、轮询、角标/色调、tooltip 明细、点击跳转）。应用只需实现「取数 + 字段归一化」：

```ts
// apps/<name>/src/alerts/monitorAlertSource.ts
import type { HeaderAlertSnapshot } from "@repo/theme/koi/layouts/components/Header/components/alertSourceRegistry";

export const monitorAlertSource = {
  async load(limit: number): Promise<HeaderAlertSnapshot> {
    const list = await fetchAlarmEvents();
    const open = (Array.isArray(list) ? list : []).filter((e) => !e.handled);
    const items = open
      .sort((a, b) => b.triggerTime - a.triggerTime)
      .slice(0, Math.max(limit, 5))
      .map((e) => ({
        id: e.id,
        message: `${e.monitorName || "—"} · ${e.metricName || "—"}`, // 一行摘要
        time: e.triggerTime,                                          // 毫秒时间戳，解析失败给 0
        severity: e.level === "critical" ? "critical" : "warning",     // critical | warning | info
      }));
    const tone = items.some((i) => i.severity === "critical")
      ? "critical"
      : items.some((i) => i.severity === "warning") ? "warning" : "idle";
    return { count: open.length, tone, items };  // count 用全量，items 只给明细
  },
};
```

```ts
// main.ts —— 注册即生效，无需贡献对象
import { registerHeaderAlertSource } from "@repo/theme/koi/layouts/components/Header/components/alertSourceRegistry";
registerHeaderAlertSource(monitorAlertSource);
```

约定：`count` 是角标数字（0 隐藏）；`tone` 任一 critical → `critical`，否则任一 warning → `warning`，否则 `idle`；`items` 建议按时间倒序，组件内截前 5 条展示；`limit` 来自 `app.yaml` 的 `other.toolbar.items[].options.limit`（默认 50）。**注册后 alerts 条目无需在 `app.yaml` 的 `other.toolbar.items` 声明即出现在顶栏**；未注册的应用不受影响，`ReAlerts` 回落内置 APM 告警源。

## 注册监控大屏卡片

卡片契约与注册表在 `@repo/monitor-cards`（宿主与贡献方的共同语言，故必须低于双方——放 `@pages/system` 会让 `@pages/actuator` 为注册一张卡片反向依赖整个系统管理包）。**元数据与组件加载器写在同一条注册项里**，避免「目录一份、加载器一份」的双写漂移：

```ts
// pages/foo/src/monitor/fooCards.ts
import { markRaw } from "vue";
import { DataAnalysis } from "@element-plus/icons-vue";
import type { MonitorCardRegistration } from "@repo/monitor-cards";

export const fooCards: MonitorCardRegistration[] = [{
  type: "foo-stats",              // 全局唯一
  title: "Foo 任务概览",
  description: "运行中 / 失败 / 已完成的任务数",
  icon: "DataAnalysis",
  iconComponent: markRaw(DataAnalysis), // 与 home widget 同理：只给字符串会退化默认图标；markRaw 免去组件被做成响应式代理
  category: "actuator",           // page | actuator | apm | custom
  defaultSize: { w: 4, h: 4 },    // 新增时默认尺寸（网格单位）
  maxCount: 1,                    // 最多添加几份，0 或负数 = 不限
  source: "foo",                  // 随卡片持久化；未注册该 type 的应用渲染「由 foo 模块提供」占位卡
  component: () => import("../cards/FooStatsCard.vue"),
}];
```

```ts
// pages/foo/src/index.ts
import { defineMonitorCardContribution } from "@repo/monitor-cards";
export const fooContribution = defineMonitorCardContribution(fooCards);

// app shell
createContextApp({ appName: "..." }).widgets([fooContribution]).mount("#app");
```

约定：

- `type` 必填（缺了当场 `console.error` 并忽略）；普通卡片 `component` 必填，**`pageBlock: true` 的页面区块由页面插槽渲染、免 component**。
- `category` 是开放的字符串枚举，新领域可直接加值，宿主不硬编码白名单。
- 同 `type` 重复注册以最后一次为准（DEV 打印覆盖警告，带来源对比）。
- 卡片组件只读 `config` 与 `title`，**不写持久化数据**——落盘、迁移、清洗都在宿主侧完成。
- 面板与 `maxCount` 过滤必须基于响应式目录 `monitorCardCatalog`，不要用模块求值期的静态数组（各 `pages` 模块是在 `mount()` 期间注册的，晚于该模块求值）。

## 注册头像框素材

头像框注册表在 `packages/theme/src/themes/koi/components/avatarFrameRegistry.ts`，`defineAvatarFrameContribution` 同时具备两种形态：Vue `Plugin`（`.use()`）与 `AppContribution`（`namespace` + `register`，走 `.widgets()`），二选一即可：

```ts
// pages/xx/src/install.ts
import { defineAvatarFrameContribution } from "@repo/theme/koi/components/avatarFrameRegistry";

export default defineAvatarFrameContribution([{
  key: "xx:constellation:aries",   // 必须含命名空间 <模块>:<系列>:<名称>
  name: "白羊座",
  category: "constellation",
  frameId: 301,                    // 必须是后端已提供的正整数 ID
  apertureRatio: 0.5,              // 0.5 ~ 0.85
  image: new URL("./assets/aries.apng", import.meta.url).href,
  poster: new URL("./assets/aries.png", import.meta.url).href,
  compactImage: new URL("./assets/aries-compact.apng", import.meta.url).href,
  compactPoster: new URL("./assets/aries-compact.png", import.meta.url).href,
}]);
```

```ts
createContextApp().widgets([installXx]).mount("#app"); // 或 .use(installXx)
```

注册**整体原子**：任一注册项非法（`key` 缺命名空间、`name`/`category` 为空、`apertureRatio` 越界、`frameId` 非正整数、URL 用 `javascript:`/`data:`/`blob:`、`compactAt` 越界、`matchFiles` 重名）则整批抛错，不会部分生效；返回的注销函数只移除本次注册的项。它只扩充**素材图鉴**，不增加服务端可佩戴目录、也不改 `acquire` 流程。完整字段与约束见 [`pages/system/src/avatar-frames/README.md`](pages/system/src/avatar-frames/README.md)。

## 注册菜单视图模块

后端菜单的 `component` 字段（形如 `views/system/user/index.vue`）要落到本地页面，由各 `pages` 模块把映射注册进路由解析器（懒加载，不预载全部页面）：

```ts
// pages/system/src/index.ts
import { registerMenuViewModules } from "@repo/core";

registerMenuViewModules({
  "views/system/user/index.vue": () => import("./views/UserManage.vue"),
});
```

约定：key 必须与后端菜单 `component` **逐字符一致**（含 `views/` 前缀与 `.vue` 后缀）；值是一个 `() => import(...)` 懒加载 loader；注册在模块求值时完成即可（`createMenuRouteResolver` 解析时合并查找）。加载失败由 `wrapPageLoader` 回退兜底页并 `log.warn`，不会白屏。

## 远程配置注入白名单

`/v2/setting/default` 下发的配置**不能写任意键**——`packages/config/src/safe-path.ts` 定义了远程可注入范围，`safeSetDotted` 先整条路径校验再写（不合格一个字节都不写）、只认自有属性、禁 `__proto__` / `prototype` / `constructor`：

- **顶层键白名单（14 项）**：`app` / `env` / `i18n` / `layout` / `login` / `menu` / `message` / `monitor` / `other` / `permission` / `route` / `socket` / `system` / `upload`。
- **路径前缀白名单（三棵子树）**：`security.baiduJs`（反爬脚本下发）、`security.watermark`（水印）、`security.dynamicFont`（动态字体加密）——`security` 整体不可远程注入，只有这三个子树是「管理员在后台配置、前端按下发值注入」的产品功能。
- **不在白名单**：`token` / `http` / `crypto` / `storage` / `url` / `config` 等。要改这些请改本地 `app.yaml` 或环境变量。

另有一层**部署侧只读锁**（`packages/config/src/config.ts`）：`setConfig`（运行时公开写回）拒绝 `config` / `token` / `http` / `storage` / `crypto` / `url` / `route` / `permission` / `system` / `monitor` / `apm` 共 11 个顶层键，以及 `other.capabilities` / `other.loaderConfig`；用户配置抽屉里只有 `other` / `menu` / `message` / `login` 可调。

## AI 对话模块（webllm）架构

AI 对话能力由三部分组成，依赖方向严格单向：

```
pages/ai ──▶ @repo/theme（注册表 API，只读消费）
pages/ai ──▶ @repo/web-llm（webllm 供应商 / 悬浮球 / 注入点）
@repo/web-llm ✗→ pages/ai（不反向依赖业务包，靠注入点解耦）
```

- **`@repo/web-llm`**（`packages/ui/web-llm`）：前端写死的本地推理提供商。导出 webllm 供应商模板、内置 MLC 模型清单、`useWebLLM` 引擎（Web Worker）、悬浮球组件 `ReAiCharacter`，以及两个注入点 `setChatModelResolver` / `setRemoteChatHandler`。
- **`pages/ai`**：`src/koi/contribution.ts` 是装配入口——注入 Worker 地址、模型解析器（读 localStorage 选中模型）与远端发送实现（POST 后端 `/v2/v1/chat/completions`），并注册「AI 对话」配置分区与悬浮球。
- **模型与凭据的唯一真相源是模型管理**（`/api/providers`）。当前选中的对话模型持久化在 localStorage（`ai-chat-selected-model`）；会话分发按模型 `platform`：`webllm` 走浏览器本地推理，其余走后端 ChatClient。

### 两个注入点

`@repo/web-llm` 不反向依赖任何业务包，靠这两个注入点解耦（`packages/ui/web-llm/src/chatTransport.ts`）：

```ts
/** 当前对话目标模型（platform 用于分发：webllm=本地推理，其余=后端） */
interface ChatModelTarget {
  platform: string;    // webllm / onnx / openai / …
  modelId: string;
  providerId?: string;
}
type ChatModelResolver = () => ChatModelTarget | null;   // 无可用模型返回 null

interface RemoteChatRequest { modelId: string; messages: ChatMessage[] }
type RemoteChatHandler = (req: RemoteChatRequest) => Promise<string>;

setChatModelResolver(resolver: ChatModelResolver | null): void;  // 传 null 恢复默认
setRemoteChatHandler(handler: RemoteChatHandler | null): void;   // 传 null 恢复默认
```

```ts
// 业务模块启动期注入（pages/ai/src/koi/contribution.ts 的真实形态）
import { setChatModelResolver, setRemoteChatHandler } from "@repo/web-llm";

setChatModelResolver(readSelectedModel);   // 读持久化的选中模型；未选返回 null

setRemoteChatHandler(async ({ modelId, messages }) => {
  // pages/ai 的 http baseURL 已含 /v2，这里只拼相对 /v1/...，最终落到 /v2/v1/chat/completions
  const { data } = await http().post("/v1/chat/completions").data({ model: modelId, messages });
  return data?.choices?.[0]?.message?.content ?? "";
});
```

约定：

- **resolver 返回 null 时调用方回退默认 webllm 模型**，别用抛错表示「没选模型」。
- 默认远端端点是 `DEFAULT_REMOTE_CHAT_ENDPOINT = "/v1/chat/completions"`，`defaultRemoteChat` 走统一 `http()` 管线（自动带 Bearer）并取 `data.choices[0].message.content`；注入自己的 handler 可绕过该端点，但**必须自己处理鉴权与错误**。
- 端点路径是**相对**的：`pages/ai` 的 baseURL 已含 `/v2`，写绝对 `/v1/...` 会落到 dev 代理不转发的裸 `/v1`（dev 代理只转发 `/v2` 与 `/api`）。
- 两个注入点都是「全局单值」：后注入覆盖先注入，传 `null` 撤销并恢复默认行为；读取用 `getChatModelResolver()` / `getRemoteChatHandler()`。

旧配置字段（`aiChatMode` / `aiChatApiKey` / `aiChatMaxTokens` 等）已在 `@repo/config` 标记 `@deprecated`，仅为兼容已发布的 app.yaml 保留；`app.example.yaml` 中已注明。

## 应用清单

| 应用 | 定位 | 主要组装模块 |
|---|---|---|
| `vue-support-ai-starter` | AI 控制台独立应用壳 | `@pages/ai`（+ cdp / channel / filesystem） |
| `vue-support-ai-miniapp-starter` | AI 控制台微信小程序端（uni-app） | 复用 `@pages/ai` 服务层 |
| `vue-support-system-starter` | 系统管理平台 | system / tenant / task / job / ai / actuator / apm … |
| `vue-support-monitor-starter` | 监控运维平台（最大宿主） | monitor / apm / actuator / cdp / channel / datasource / device / docker / tunnel / room … |
| `vue-support-collect-scheduler-starter` | 采集调度平台 | collect / datasource / job / osgi |
| `vue-support-device-starter` | 设备接入平台 | device（视频 flv/hls、地图 leaflet、3D） |
| `vue-support-eduai-starter` | 教育 AI 平台 | eduai / collect（tiptap 富文本） |
| `vue-support-filestorage-starter` | 文件存储平台 | filesystem |
| `vue-support-hotspot-starter` | 热点分析平台 | hotsport（关系图 relation-graph、echarts） |
| `vue-support-video-starter` | 视频平台 | 自含 views（hls.js） |
| `vue-support-geo-starter` | 地理空间数据下载工具 | 自含 views（Leaflet） |
| `vue-support-software-starter` | 预留占位（暂无源码） | — |

各应用详情见 `apps/<name>/README.md`。

## 约定与红线

- **模块边界**：渠道管理属于后端 `spring-support-account-starter`；前端只调 account 的渠道 API，不依赖 ai 侧实现细节。
- **小程序**：唯一入口 `createContextApp`，`platform: "wechat-miniapp"`；流式只能经 `ctx.sse`；UI 用 `wot-design-uni`（easycom），不与 `@repo/ui` 互搬。
- **提交**：只提交自己的文件，`git commit` 必须带显式 pathspec。
- **验收**：改动页面的关键控件必须真点验证；写入类操作验证后必须还原数据。
