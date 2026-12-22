# 春节皮肤（spring-festival）独立资产与样式目录

当前视觉方向是 **春节大红国潮**：保留大红骨架、灯笼、对联、窗花与烟花的圆润装饰语言。MC 像素风属于同级独立的 `pixel` 皮肤，不在本目录覆盖春节样式。

本目录是**春节皮肤的完整归属地**：样式与装饰资源都只在这里，不再散落到 koi 主题目录或组件内联。

```
spring-festival/
├─ index.scss            皮肤全部样式（令牌偏移、顶栏、标签、页签、菜单、按钮、头像、装饰层、无障碍收口）
├─ assets/               春节装饰资源（SVG，由 SeasonDeco 组件以 ?raw 内联注入）
│  ├─ lantern-fu.svg     左灯笼（福）
│  ├─ lantern-chun.svg   右灯笼（春）
│  └─ blossom.svg        梅枝
└─ README.md             本文件
```

## 为什么不把 SVG 直接当 `<img src>` 用

装饰色必须跟随主题令牌（`--season-accent` / `--season-gold` / `--season-blossom`，明暗两套不同）。
外链图片（`<img>`、`background-image`）拿不到宿主 CSS 变量，颜色会被写死。
因此组件用 `import svg from "./assets/x.svg?raw"` 把文件内容内联进 DOM：
**文件仍在资源目录里可单独替换/替换美术，渲染时又能继承令牌**。

## 改动约定

- 新增装饰美术：只往 `assets/` 加文件 + 在 `SeasonDeco/index.vue` 里 `?raw` 引用；不要写回内联模板字符串。
- 新增/调整皮肤样式：只改本目录 `index.scss`；koi 只保留一层 `@use` 转发（`themes/koi/styles/skins/spring-festival.scss`），禁止在 koi 里复刻第二份。
- 颜色只用 `--season-*` 令牌；默认皮肤（`html` 无 `skin-spring-festival`）必须零生效。
- MC 像素规则不属于本皮肤；请修改 `skins/pixel/`，并保持 `html.skin-spring-festival` 与 `html.skin-pixel` 互斥。
- 皮肤注册表在 `packages/theme/src/useTheme.ts` 的 `THEME_SKINS`，`style` 字段指向本目录 `index.scss`。
