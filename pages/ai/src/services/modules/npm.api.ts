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
 * 补齐第二层统一响应解包。
 *
 * 本模块端点的响应体是「全局包装 {code,data} → 业务 ApiResult {success,data}」
 * 双层结构，框架 unwrapBody 只剥外层，_request 拿到的仍是带 data 字段的包装
 * 对象；这里再取一次 data。前提：本模块四个端点的业务载荷（清单数组、
 * {success,...}、{enabled,...}）自身均无 data 字段，不会误剥业务数据。
 */
function unwrapInner<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "data" in payload &&
    payload.data !== null &&
    typeof payload.data === "object"
  ) {
    return (payload as { data: unknown }).data as T;
  }
  return payload as T;
}

/**
 * npm 安装型插件管理 API。
 *
 * 后端：NpmPluginController（/v2/plugins/npm/*），安装/卸载真实执行 npm 命令，
 * 供插件市场「npm 插件」页签与角色设置面板复用。
 */
export const npmApi: NpmApi = {
  async listNpmPlugins(this: ApiContext) {
    return unwrapInner<NpmPluginInfo[]>(await this._request("/plugins/npm/list"));
  },

  async installNpmPlugin(this: ApiContext, name: string, version?: string) {
    return unwrapInner<NpmPluginOpResult>(
      await this._request("/plugins/npm/install", {
        method: "POST",
        data: { name, version: version && version.trim() ? version.trim() : null },
      }),
    );
  },

  async uninstallNpmPlugin(this: ApiContext, name: string) {
    return unwrapInner<NpmPluginOpResult>(
      await this._request(`/plugins/npm?name=${encodeURIComponent(name)}`, {
        method: "DELETE",
      }),
    );
  },

  async npmStatus(this: ApiContext) {
    return unwrapInner<NpmPluginStatus>(await this._request("/plugins/npm/status"));
  },
};
