/**
 * @pages/server 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳经 {@code createServerHostRoutes()} 挂「主机管理」分组：
 * /assets、/host-control、/acme、/release、/host-files 进侧边栏；
 * /terminal、/host-accounts、/sessions、/exec、/snippets、/maintenance 是
 * 分组内隐藏路由（从主机资产右键 / 页签进入）；/projects 与 /host/:id 是
 * 顶层隐藏路由。matchPaths 里的 /host 只命中 /host/:id 详情页，
 * 不会误伤 /host-control、/host-accounts（前缀匹配按「前缀 + /」判定）。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 主机管理的页面命令 */
export const serverCommands: PageCommandsConfig = {
  key: "server",
  groupLabel: "主机管理",
  groupLabelKey: "pageCommands.server.groupLabel",
  icon: "Monitor",
  matchPaths: [
    "/services",
    "/discovery",
    "/assets",
    "/host-control",
    "/terminal",
    "/acme",
    "/host-accounts",
    "/sessions",
    "/exec",
    "/snippets",
    "/maintenance",
    "/release",
    "/host-files",
    "/projects",
    "/host",
  ],
  commands: [
    { id: "services", title: "服务管理", titleKey: "pageCommands.server.services", path: "/services", icon: "Link" },
    { id: "discovery", title: "服务发现", titleKey: "pageCommands.server.discovery", path: "/discovery", icon: "Connection" },
    { id: "assets", title: "主机资产", titleKey: "pageCommands.server.assets", path: "/assets", icon: "Cpu" },
    { id: "host-control", title: "控制管理", titleKey: "pageCommands.server.host-control", path: "/host-control", icon: "Position" },
    { id: "terminal", title: "远程控制", titleKey: "pageCommands.server.terminal", path: "/terminal", icon: "Position" },
    { id: "acme", title: "安全证书", titleKey: "pageCommands.server.acme", path: "/acme", icon: "Key" },
    { id: "host-accounts", title: "主机账号", titleKey: "pageCommands.server.host-accounts", path: "/host-accounts", icon: "User" },
    { id: "sessions", title: "会话审计", titleKey: "pageCommands.server.sessions", path: "/sessions", icon: "Document" },
    { id: "exec", title: "批量作业", titleKey: "pageCommands.server.exec", path: "/exec", icon: "Promotion" },
    { id: "snippets", title: "片段管理", titleKey: "pageCommands.server.snippets", path: "/snippets", icon: "DocumentCopy" },
    { id: "maintenance", title: "维护计划", titleKey: "pageCommands.server.maintenance", path: "/maintenance", icon: "Clock" },
    { id: "release", title: "发布管理", titleKey: "pageCommands.server.release", path: "/release", icon: "Box" },
    { id: "host-files", title: "主机文件", titleKey: "pageCommands.server.host-files", path: "/host-files", icon: "FolderOpened" },
    { id: "projects", title: "项目管理", titleKey: "pageCommands.server.projects", path: "/projects", icon: "Folder" },
  ],
};

export default serverCommands;
