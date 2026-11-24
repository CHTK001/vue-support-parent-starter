/**
 * @pages/screen 自注入入口：把本包页面命令包装成 app 级贡献。
 *
 * <p>契约在 theme 的 paletteRegistry（PageCommandsConfig / definePageCommandsContribution）；
 * 本包只在这里完成一次「数据 → 贡献」包装，壳（main.ts）只 import 本默认导出并放进
 * {@code createContextApp().widgets([...])}，不感知 {@code ./commands} 的内部结构。
 * 面板按当前路由前缀过滤展示，命令数据与路径口径见 {@code ./commands}。
 * 壳侧以 @pages/bigscreen 别名引入本文件（tsconfig / vite alias 均映射到 pages/screen）。</p>
 */
import { definePageCommandsContribution } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { screenCommands } from "./commands";

export default definePageCommandsContribution([screenCommands]);
