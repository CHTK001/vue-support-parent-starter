/**
 * @pages/system 自注入入口：装配本包页面命令与头像框视觉资源。
 *
 * <p>契约在 theme 的 paletteRegistry（PageCommandsConfig / definePageCommandsContribution）；
 * 本包只在这里完成一次「数据 → 贡献」包装，壳（main.ts）只 import 本默认导出并放进
 * {@code createContextApp().widgets([...])}，不感知 {@code ./commands} 的内部结构。
 * 面板按当前路由前缀过滤展示，命令数据与路径口径见 {@code ./commands}。</p>
 */
import { definePageCommandsContribution } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";
import { systemCommands } from "./commands";
import installSystemAvatarFrames from "./avatar-frames/install";

const commands = definePageCommandsContribution([systemCommands]);

/** 保留原命令贡献，同时装配本页面包的头像框素材。 */
export default {
  namespace: "system-install",
  register(): void {
    commands.register();
    installSystemAvatarFrames.register();
  },
};

export { installSystemAvatarFrames };
