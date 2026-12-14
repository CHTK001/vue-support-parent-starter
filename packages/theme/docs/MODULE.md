模块：@repo/theme｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/theme｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 待扫描填充 | 未实测 | 待扫端点/入口后填真实功能行 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 待扫描填充 | - | - | @repo/theme | 未实测 | 待扫 `META-INF/extensions` 索引与 `@Spi` 后填 |

## 4. 任务：已完成

- 暂无

## 5. 任务：进行中

- 新增主题皮肤体系 + 春节皮肤（A 雅致克制方向）（2026-12-14 开始；进展：store `themeSkin` 默认 `default`、`useTheme` 落 `html.skin-spring-festival` 类并滤入监听、tokens.css 补 `--season-*`、新增 `skins/spring-festival.scss` 与 `SeasonDeco` 装饰层、ThemeConfig 皮肤段 + 中英字典 + 导入导出均已落盘，编码 `BOM=0/NOT_UTF8=0/FFFD=0`、定向 vue-tsc 触碰文件零新增错误；阻塞/下一步：浏览器明暗两态真机验收待 8848 就绪后跑，删线进 §4 需带截图证据）
- 补齐亮色 `--bg-subtle` 令牌（2026-12-14 开始，阻塞/下一步：已在 tokens.css 亮色块补 `--bg-subtle: #f4f4f5` 与业务页原 fallback 等价，待消费方（filesystem 页 fallback 清零已落盘）过类型检查与浏览器明暗验收后移 §4）
- 顶栏大屏入口与弹出层生产级浏览器验收（2026-12-14 开始；当前阻塞：8082 启动失败/登录链路不稳定、8848 预构建哈希漂移；下一步：8082 单次稳定就绪后重跑 `accept-final.mjs` 并归档截图）
- 顶栏 codec 徽章未同步态核查（2026-12-14 开始；当前阻塞：8848 拉取失败时徽章显示默认 aes 且 tooltip 无未同步说明；下一步：登录态同步成功/失败两态对照后定版）
- 功能矩阵与 SPI 矩阵待扫描填充（原因：文档新建；前置：扫端点/入口与 SPI 索引后逐行填依据）

## 6. 任务：未完成

- 功能矩阵与 SPI 矩阵待扫描填充（原因：模块文档新建；前置：扫端点/入口与 SPI 索引后逐行填依据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/styles/tokens.css`（明暗两套语义令牌唯一来源）、`src/useTheme.ts`（主题模式 + 皮肤同步）、`src/themes/koi/styles/skins/spring-festival.scss`（春节皮肤装饰套件）、`src/themes/koi/layouts/components/SeasonDeco/index.vue`（装饰层挂载）
- 当前有效口径：亮/暗两套中性色成对定义；业务页颜色只能引用 `var(--令牌)`，禁字面色值与 fallback 硬色值；缺令牌先在此补齐再在页面引用。主题皮肤 `themeSkin`（`default`/`spring-festival`）与明暗正交，默认 `default` 零装饰，皮肤只叠装饰套件不改 light/dark/auto 解析；装饰色只经 `--season-*` 令牌
- 易踩坑：`--bg-subtle` 此前仅暗色有定义、亮色靠业务页 fallback 保底（2026-12-14 已补亮色 `#f4f4f5`）；`--el-*` 变量在主题层只经 koi 映射定义，业务页不得依赖其 fallback 兜底；皮肤切换必须同步 `useTheme` 的 `html.skin-*` 类与布局常驻层监听，否则快照/导配置恢复后装饰与 store 不一致
- 最近一次大任务结论：2026-12-14 新增主题皮肤体系（默认 + 春节 A 雅致克制，代码与配置面板已落盘，浏览器明暗两态验收待 8848 就绪）；2026-12-14 补齐亮色 `--bg-subtle`（与 filesystem 页原 fallback 等价，消费方已清零 fallback）
