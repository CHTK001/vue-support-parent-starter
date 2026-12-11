/**
 * @pages/task 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>任务派发是独立域能力（已并入 spring-support-asynctask-starter，
 * monitor 壳不装配本包）；path 用本包 canonical 路由。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 任务派发的页面命令 */
export const taskCommands: PageCommandsConfig = {
  key: "task",
  groupLabel: "任务派发",
  groupLabelKey: "pageCommands.task.groupLabel",
  icon: "Promotion",
  matchPaths: ["/task"],
  commands: [
    {
      id: "dispatch",
      title: "任务派发",
      titleKey: "pageCommands.task.dispatch",
      path: "/task/dispatch",
      icon: "Promotion",
    },
  ],
};

export default taskCommands;
