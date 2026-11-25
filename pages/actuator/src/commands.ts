/**
 * @pages/actuator 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>本包是「单入口 + 11 个端点页签」结构（/actuator 一个路由，页签在页内切换），
 * 因此只列工作台入口；端点页签的直达待页签键稳定后再补 ?tab= 条目。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** Actuator 观测的页面命令 */
export const actuatorCommands: PageCommandsConfig = {
  key: "actuator",
  groupLabel: "Actuator 观测",
  groupLabelKey: "pageCommands.actuator.groupLabel",
  icon: "Monitor",
  matchPaths: ["/actuator"],
  commands: [
    {
      id: "workbench",
      title: "Actuator 观测台",
      titleKey: "pageCommands.actuator.workbench",
      path: "/actuator",
      hint: "健康 / 指标 / 日志 / 线程等 11 个端点页签",
    },
  ],
};

export default actuatorCommands;
