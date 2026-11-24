/**
 * @pages/cdp 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，按 matchPaths 匹配当前路由展示。</p>
 *
 * <p>本包无独立路由：CDP 工作台 UI（浏览器式外壳 + 客户端通道）由调试中心
 * （@pages/debug 的 /debug 页）引用，因此没有可直达的页面命令。
 * 保留统一形态的空配置占位，后续若拆出独立路由再补条目。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** CDP 工作台的页面命令（暂无直达页面，空占位） */
export const cdpCommands: PageCommandsConfig = {
  key: "cdp",
  groupLabel: "CDP 工作台",
  matchPaths: [],
  commands: [],
};

export default cdpCommands;
