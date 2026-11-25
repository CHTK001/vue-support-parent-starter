/**
 * @pages/apm 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>本包是「单入口 + 页签」结构（/apm 一个路由，页签经 ?tab= 切换；旧地址
 * /apm/overview 等已重定向到 ?tab=），因此只列工作台入口；详情页
 * （/apm/services/detail、/apm/traces/detail）需要 query 参数，不列为快捷命令。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** APM 观测的页面命令 */
export const apmCommands: PageCommandsConfig = {
  key: "apm",
  groupLabel: "APM 观测",
  groupLabelKey: "pageCommands.apm.groupLabel",
  icon: "DataLine",
  matchPaths: ["/apm"],
  commands: [
    {
      id: "console",
      title: "APM 观测台",
      titleKey: "pageCommands.apm.console",
      path: "/apm",
      hint: "概览 / 服务 / 链路 / 拓扑 / JVM / 剖析",
    },
  ],
};

export default apmCommands;
