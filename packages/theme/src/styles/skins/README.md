# 主题皮肤目录约定（2026-12-17 定版）

一个皮肤 = **一个独立目录 + 一份入口样式 + 自己的资源目录**；默认皮肤除外（它不写任何文件、不挂任何装饰类）。

## 目录结构

```
packages/theme/src/styles/skins/
├─ README.md                      本文件（约定与新增步骤）
├─ <skin-id>/                     一个皮肤一个目录（<skin-id> 与 store 值、html 类名同值）
│  ├─ index.scss                  皮肤全部样式（唯一入口）
│  ├─ assets/                     皮肤自有资源（SVG/图片/字体），组件用 ?raw 内联以继承 CSS 变量
│  └─ README.md                   该皮肤的设计口径与资源说明
└─ ...                            默认皮肤没有目录（themeSkin=default 时不写 html 类、零装饰）
```

当前已实现：`spring-festival/`（春节）、`pixel/`（MC 像素世界）。两个皮肤是同级互斥选项。

## 挂载与生效

1. store：`themeSkin: "<skin-id>"`（`packages/pinia/src/modules/global.ts`）。
2. 运行时：`useTheme.applyTheme` 给 `<html>` 加 `skin-<skin-id>` 类；`default` 不加任何皮肤类。
3. 样式：该皮肤的 `index.scss` 必须以 `html.skin-<skin-id>` 作用域包裹全部规则；未激活时零生效。
4. koi 转发：`themes/koi/styles/skins/<skin-id>.scss` 只允许写一行 `@use "../../../../styles/skins/<skin-id>";`，**禁止复刻第二份**。
5. 注册表：`packages/theme/src/useTheme.ts` 的 `THEME_SKINS` 增加 `{ id, style, labelKey, icon }`；面板选项、导入校验、html 类生成都由它派生（新增皮肤只改这一处 + 落一个目录）。
6. 文案：`packages/languages/src/modules/{zh,en}.ts` 的 `themeConfig.themeSkinTabs.<labelKey>`。
7. 资源：美术放该目录 `assets/`，组件用 `import x from ".../assets/x.svg?raw"` 内联（外链图片拿不到宿主 CSS 变量）；组件若需要新装饰，优先读皮肤令牌而不是写死颜色。

## 新增皮肤检查清单

- [ ] `skins/<id>/index.scss` 全部规则在 `html.skin-<id>` 下；默认皮肤视觉零变化（未激活时 grep 编译产物确认无新增选择器命中）。
- [ ] 颜色只用 `--season-*`（或本皮肤自己的令牌），不写 hex；`tokens.css` 里没有的语义先在明暗两套补令牌。
- [ ] 明暗两态都验证：`html.skin-<id>.dark` 有对应偏移。
- [ ] `prefers-reduced-motion: reduce` 下动画关闭、过渡关闭。
- [ ] 装饰层 `pointer-events: none` + `aria-hidden`，且切后台暂停（`visibilitychange` → `.is-deco-paused`）。
- [ ] `THEME_SKINS` 注册 + 中英文案；导入导出往返后 `themeSkin` 仍合法。
- [ ] 面板联动：皮肤激活时，与皮肤冲突的配置段（如品牌色、登录页样式）隐藏或锁定。

## 失败教训（勿重复）

- 皮肤挂载点选错会**盖住页签栏**：装饰层必须挂在 `.route-viewport`（内容区），不要挂 `.main-wrapper`。
- 只改 `--el-header-bg-color` 不够：顶栏底色实际读 `--koi-surface-header`，两者都要写。
- 只改 EP 表格变量不够：业务表是 vxe，必须写 `[data-vxe-ui-theme="light|dark"]` 同等特异性。
- 弹层 teleport 到 body，但皮肤选择器仍要能命中：用 `html.skin-<id>` 前缀 + `popper-class` 白名单。
