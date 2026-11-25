/**
 * @pages/docker 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>单页路由 /docker：容器 / 镜像 / 网络 / 卷 / 镜像库 / 模板是页内页签，
 * 不拆路由；通常从主机资产右键「工作台 → Docker（独立页）」带 hostId 进入，
 * 这里给一条不带上下文的直达入口。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** Docker 管理的页面命令 */
export const dockerCommands: PageCommandsConfig = {
  key: "docker",
  groupLabel: "Docker",
  groupLabelKey: "pageCommands.docker.groupLabel",
  icon: "Box",
  matchPaths: ["/docker"],
  commands: [
    {
      id: "docker",
      title: "Docker 管理",
      titleKey: "pageCommands.docker.docker",
      path: "/docker",
      hint: "容器 / 镜像 / 网络 / 卷 / 镜像库 / 模板",
      icon: "Box",
    },
  ],
};

export default dockerCommands;
