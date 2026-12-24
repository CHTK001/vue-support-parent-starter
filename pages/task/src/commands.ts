/**
 * @pages/task 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>任务派发页（/task/dispatch）已于 2026-12-18 退役，本包保留异步任务监控
 * （/task/async，接 /v2/asynctask）与 Lazy 聚合（/task/lazy，接 /v2/task/lazy）；
 * 后端 /v2/taskdistribution 仅剩机器端点，无页面入口。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 任务中心的页面命令 */
export const taskCommands: PageCommandsConfig = {
  key: "task",
  groupLabel: "任务中心",
  icon: "Position",
  matchPaths: ["/task"],
  commands: [
    {
      id: "async",
      title: "异步任务",
      path: "/task/async",
      icon: "DataLine",
    },
    {
      id: "lazy",
      title: "Lazy 聚合",
      path: "/task/lazy",
      icon: "SetUp",
    },
  ],
};

export default taskCommands;
