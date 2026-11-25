/**
 * @pages/filesystem 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为真实路由路径，禁止臆造死链。</p>
 *
 * <p>monitor 壳内联挂载本包三条路由（/files、/upload-tasks、/file-collabs）；
 * 协同分享 / 协同编辑（/file-collabs/share|edit/:id）是 standalone 独立窗口，
 * 不作为面板快捷方式。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 文件管理的页面命令 */
export const filesystemCommands: PageCommandsConfig = {
  key: "filesystem",
  groupLabel: "文件管理",
  groupLabelKey: "pageCommands.filesystem.groupLabel",
  icon: "Files",
  matchPaths: ["/files", "/upload-tasks", "/file-collabs"],
  commands: [
    { id: "files", title: "文件资产", titleKey: "pageCommands.filesystem.files", path: "/files", icon: "Files" },
    { id: "upload-tasks", title: "文件管理", titleKey: "pageCommands.filesystem.upload-tasks", path: "/upload-tasks", icon: "Upload" },
    { id: "file-collabs", title: "协同管理", titleKey: "pageCommands.filesystem.file-collabs", path: "/file-collabs", icon: "Share" },
  ],
};

export default filesystemCommands;
