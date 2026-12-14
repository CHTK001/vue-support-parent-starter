import type { ApiContext } from "./api-context";

export interface ConfigField {
  key: string;
  label: string;
  type: "text" | "password" | "number" | "select" | "textarea";
  required?: boolean;
  default?: any;
  placeholder?: string;
  showIf?: { field: string; equals: any };
  options?: { label: string; value: any }[];
}

export interface AttachmentTypeInfo {
  id: string;
  label: string;
  icon: string;
  pluginId: string;
}

export interface AttachmentItem {
  id: string;
  name: string;
  description?: string;
  meta?: Record<string, any>;
}

export interface PluginAttachmentList {
  typeId: string;
  items: AttachmentItem[];
}

export interface PluginApi {
  getAttachmentTypes(): Promise<AttachmentTypeInfo[]>;
  getPluginAttachments(pluginId: string): Promise<PluginAttachmentList[]>;
  getPluginData(pluginId: string): Promise<Record<string, any>>;
  setPluginData(pluginId: string, key: string, value: any): Promise<{ success: boolean }>;
  deletePluginData(pluginId: string, key: string): Promise<{ success: boolean }>;
}

/**
 * 「插件运行时」端点现状（2026-12-12）：
 *   GET    /v2/plugins/{pluginId}/data          已实现（PluginsController，按账号覆盖层）
 *   PUT    /v2/plugins/{pluginId}/data/{key}    已实现
 *   DELETE /v2/plugins/{pluginId}/data/{key}    已实现
 *   GET    /v2/plugins/attachment-types         无后端注册表 → 本地返回空
 *   GET    /v2/plugins/{pluginId}/attachments   无后端注册表 → 本地返回空
 *
 * 插件市场页实际用的是 {@code /v2/plugins-config}（配置 CRUD），与这组
 * 「插件注册附件/数据」是两回事。后端插件目录目前只提供清单、开关与
 * 自定义工具注册，不提供附件类型注册表；调用方都写了 try/catch，
 * 本地返回空等价于「没有插件注册附件类型」，不再发注定失败的请求。
 * 若后续新增真实注册表，必须先在后端定义清单字段与端点，再把方法体换回 _request。
 */
export const pluginApi: PluginApi = {
  async getAttachmentTypes(this: ApiContext) {
    return [] as AttachmentTypeInfo[];
  },

  async getPluginAttachments(this: ApiContext, pluginId: string) {
    return [] as PluginAttachmentList[];
  },

  async getPluginData(this: ApiContext, pluginId: string) {
    return (await this._request(`/plugins/${pluginId}/data`)) as Record<string, any>;
  },

  async setPluginData(this: ApiContext, pluginId: string, key: string, value: any) {
    await this._request(`/plugins/${pluginId}/data/${encodeURIComponent(key)}`, {
      method: "PUT",
      data: { value },
    });
    return { success: true };
  },

  async deletePluginData(this: ApiContext, pluginId: string, key: string) {
    await this._request(`/plugins/${pluginId}/data/${encodeURIComponent(key)}`, {
      method: "DELETE",
    });
    return { success: true };
  },
};