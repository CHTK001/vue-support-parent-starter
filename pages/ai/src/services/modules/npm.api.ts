import type { ApiContext } from "./api-context";

/** 已安装 npm 插件条目（后端 NpmPluginManagerService 台账） */
export interface NpmPluginInfo {
  name: string;
  version?: string;
  description?: string;
  enabled?: boolean;
  installedAt?: string;
}

/** npm 安装/卸载结果 */
export interface NpmPluginOpResult {
  success: boolean;
  version?: string;
  output?: string;
  message?: string;
}

/** npm 插件运行环境状态（后端 NpmPluginHostService.status） */
export interface NpmPluginStatus {
  enabled: boolean;
  running: boolean;
  responsive: boolean;
  nodeCommand?: string;
  nodeAvailable?: boolean;
  nodeVersion?: string;
  installDir?: string;
  installed?: number;
}

export interface NpmApi {
  listNpmPlugins(): Promise<NpmPluginInfo[]>;
  installNpmPlugin(name: string, version?: string): Promise<NpmPluginOpResult>;
  uninstallNpmPlugin(name: string): Promise<NpmPluginOpResult>;
  npmStatus(): Promise<NpmPluginStatus>;
}

/**
 * npm 安装型插件管理 API。
 *
 * 后端：NpmPluginController（/v2/plugins/npm/*），安装/卸载真实执行 npm 命令，
 * 供插件市场「npm 插件」页签与角色设置面板复用。
 */
export const npmApi: NpmApi = {
  async listNpmPlugins(this: ApiContext) {
    return await this._request("/plugins/npm/list");
  },

  async installNpmPlugin(this: ApiContext, name: string, version?: string) {
    return await this._request("/plugins/npm/install", {
      method: "POST",
      data: { name, version: version && version.trim() ? version.trim() : null },
    });
  },

  async uninstallNpmPlugin(this: ApiContext, name: string) {
    return await this._request(`/plugins/npm?name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  },

  async npmStatus(this: ApiContext) {
    return await this._request("/plugins/npm/status");
  },
};
