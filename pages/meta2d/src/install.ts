/**
 * @pages/meta2d 自注入入口：把本包页面命令包装成 app 级贡献。
 *
 * <p>契约在 theme 的 paletteRegistry（PageCommandsConfig / definePageCommandsContribution）；
 * 本包只在这里完成一次「数据 → 贡献」包装，壳（main.ts）只 import 本默认导出并放进
 * {@code createContextApp().widgets([...])}，不感知 {@code ./commands} 的内部结构。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { definePageCommandsContribution } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { meta2dCommands } from "./commands";

export default definePageCommandsContribution([meta2dCommands]);
