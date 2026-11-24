/**
 * @pages/room 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。</p>
 *
 * <p><strong>本包不持有独立路由</strong>：P2P 房间工作台是「服务管理」页里的一个
 * 工作区页签（ROOM 协议节点随服务管理页进入，见 monitor 宿主路由注释
 * 「P2P 房间工作台不占菜单也不占路由」），没有可直达的 canonical 路径，
 * 因此不声明任何命令 —— 站在服务管理页时，F2 由 @pages/monitor 的命令接管。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** P2P 房间的页面命令（无独立路由，留空） */
export const roomCommands: PageCommandsConfig = {
  key: "room",
  groupLabel: "P2P 房间",
  icon: "Connection",
  matchPaths: [],
  commands: [],
};

export default roomCommands;
