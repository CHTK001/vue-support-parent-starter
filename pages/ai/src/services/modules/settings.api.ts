import type { ApiContext } from "./api-context";
import type { GlobalSettings } from "@/types/service";
import { createClient, rootHttp } from "@/framework/context";

/**
 * 根路径客户端：Agent 引擎运维接口在 /api/agents/engine（不走 /v2），
 * 且 returned 是 {success, data} 信封，这里保持 unwrap:false 自行取 data。
 */
const engineHttp = createClient(rootHttp, { unwrap: false });

/**
 * merged 读接口的韧性参数。
 *
 * 后端 merged 端点与模型目录快照共用 listLocalModelDetails 的 synchronized 锁：
 * 类路径全量扫描期间（fat jar ~1.1GB、194 分页压力下单次数秒~数十秒）所有
 * merged 读取都会排队。框架默认 60s 超时等于让页面干等到天荒地老 —— 这里收窄
 * 到 15s 并做两次退避重试，把「慢」降级成「稍等后自动重试」。仅用于 GET 语义
 * 的 merged 读取；写接口不套用（避免重试造成重复提交）。
 */
const MERGED_TIMEOUT_MS = 15_000;
const MERGED_RETRY_COUNT = 2;
const MERGED_RETRY_BASE_DELAY_MS = 800;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 分组设置的 ApiResult 信封；仅处理带明确 success 标识的内层响应。 */
function groupSettingsData(body: any): any {
  if (body && typeof body.success === 'boolean' && 'data' in body) {
    if (!body.success) throw new Error(body.error || body.msg || '设置请求失败');
    return body.data;
  }
  return body;
}

/**
 * 带超时与退避重试的 merged 读取。
 *
 * 重试策略：共 1 + MERGED_RETRY_COUNT 次尝试，间隔线性退避。中间尝试传
 * noToast 静默 —— 重试成功时不给用户刷一排失败提示；只有最终仍失败的那次
 * 走框架默认提示管线，调用方自己的 catch 展示不受影响（行为与改造前一致）。
 */
async function requestMergedWithRetry(ctx: ApiContext, endpoint: string): Promise<any> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= MERGED_RETRY_COUNT; attempt++) {
    if (attempt > 0) {
      await delay(MERGED_RETRY_BASE_DELAY_MS * attempt);
    }
    try {
      return await ctx._request(endpoint, {
        timeout: MERGED_TIMEOUT_MS,
        ...(attempt < MERGED_RETRY_COUNT ? { noToast: true } : {}),
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export interface SettingsApi {
  fetchSettings(): Promise<GlobalSettings>;
  updateSettings(data: any): Promise<GlobalSettings>;
  fetchGroupSettings(group: string): Promise<any>;
  updateGroupSettings(group: string, data: any): Promise<any>;
  /**
   * 取当前登录用户在该分组的「全局默认 + 本人覆盖」合并视图。
   *
   * 每项含 field / value / defaultValue / overridden：overridden=false 表示该值继承自全局默认。
   */
  fetchMergedGroupSettings(group: string): Promise<any>;
  /**
   * 写入当前登录用户自己的覆盖（只影响本人，不改全局默认）。
   *
   * 值传 null 表示撤销该字段的本人覆盖（即「重置」，回落到继承值）。
   */
  updateUserGroupOverrides(group: string, data: any): Promise<any>;
  /**
   * 读取全局设置（管理员专属）：含 ragVectorStorage / ragVectorStorageConfig（敏感字段已掩码）。
   */
  fetchGlobalSettings(): Promise<any>;
  /**
   * 更新全局设置（管理员专属）：DTO 部分更新，null 字段不覆盖；向量库配置走
   * 后端描述器校验（未知 SPI/未知字段拒绝、敏感字段留空保留原值）。
   */
  updateGlobalSettings(data: any): Promise<any>;
  fetchWorkspaceBaseDir(): Promise<{ workspaceBaseDir: string | null }>;
  updateWorkspaceBaseDir(workspaceBaseDir: string | null): Promise<{ success: boolean }>;
  queryPlugins(config?: any, lang?: string): Promise<any>;
  updateGlobalToolStatus(pluginId: string, enabled: boolean): Promise<{ success: boolean }>;
  addCustomTool(name: string, path: string): Promise<{ success: boolean; message?: string; count?: number }>;
  reloadPlugin(pluginId: string): Promise<{ success: boolean }>;
  fetchToolDisplays(lang?: string): Promise<Record<string, any>>;
  /**
   * 查询 Agent 引擎解析结果与 opencode 可用性（管理员运维面，根路径 /api/agents/engine）。
   *
   * 返回 selected / requested / effective / degraded / fallback / reason / preparing /
   * autoInstall / opencode{installed,binary,serverReady,preparing,degraded,reason,baseUrl}。
   */
  fetchAgentEngineStatus(): Promise<any>;
  /**
   * 手动触发一次 opencode 的下载 + 启动（管理员专属，后台执行，立即返回）。
   */
  prepareAgentEngine(): Promise<any>;

  // ==================== 告警规则（/v2/alerts，管理员专属） ====================
  /** 查询所有告警规则（针对 AppKey 用量 / 费用 / 异常的阈值告警） */
  fetchAlertRules(): Promise<any[]>;
  /** 新建告警规则 */
  createAlertRule(data: any): Promise<any>;
  /** 更新告警规则（alertId 走路径，后端按主键覆盖） */
  updateAlertRule(alertId: number | string, data: any): Promise<any>;
  /** 删除告警规则（后端逻辑删除） */
  deleteAlertRule(alertId: number | string): Promise<void>;
  /** 切换告警启用状态 */
  toggleAlertRule(alertId: number | string, enabled: boolean): Promise<any>;
}

export const settingsApi: SettingsApi = {
  async fetchSettings(this: ApiContext) {
    return await this._request("/settings");
  },

  async updateSettings(this: ApiContext, data: any) {
    return await this._request("/settings", { method: "PUT", data });
  },

  async fetchGroupSettings(this: ApiContext, group: string) {
    return groupSettingsData(await this._request(`/settings/${group}`));
  },

  async updateGroupSettings(this: ApiContext, group: string, data: any) {
    return groupSettingsData(await this._request(`/settings/${group}`, { method: "PUT", data }));
  },

  async fetchMergedGroupSettings(this: ApiContext, group: string) {
    // merged 是纯读接口：超时收窄 + 退避重试，缓解后端模型目录扫描持锁期间的排队挂起
    return await requestMergedWithRetry(this, `/settings/${group}/merged`);
  },

  async updateUserGroupOverrides(this: ApiContext, group: string, data: any) {
    return await this._request(`/settings/${group}/overrides`, { method: "PUT", data });
  },

  async fetchGlobalSettings(this: ApiContext) {
    return await this._request("/global-settings");
  },

  async updateGlobalSettings(this: ApiContext, data: any) {
    return await this._request("/global-settings", { method: "PUT", data });
  },

  async fetchWorkspaceBaseDir(this: ApiContext) {
    return await this._request("/settings/workspace-base-dir");
  },

  async updateWorkspaceBaseDir(this: ApiContext, workspaceBaseDir: string | null) {
    return await this._request("/settings/workspace-base-dir", {
      method: "PUT",
      data: { workspaceBaseDir },
    });
  },

  async queryPlugins(this: ApiContext, config?: any, lang?: string) {
    try {
      return await this._request("/plugins/query", {
        method: "POST",
        data: { config, ...(lang ? { lang } : {}) },
      });
    } catch (e) {
      // 后端插件接口暂未提供，返回空列表避免报错
      return { plugins: [] };
    }
  },

  async updateGlobalToolStatus(this: ApiContext, pluginId: string, enabled: boolean) {
    return await this._request("/plugins/global", {
      method: "PUT",
      data: { pluginId, enabled },
    });
  },

  async addCustomTool(this: ApiContext, name: string, path: string) {
    return await this._request("/plugins/custom", {
      method: "POST",
      data: { name, path },
    });
  },

  async reloadPlugin(this: ApiContext, pluginId: string) {
    return await this._request(`/plugins/reload/${pluginId}`, {
      method: "POST",
    });
  },

  async fetchToolDisplays(this: ApiContext, lang?: string) {
    return await this._request("/plugins/tool-displays", {
      params: lang ? { lang } : undefined,
    });
  },

  /**
   * 引擎运维接口不在 /v2 下（{@code ApiAgentEngineController} 基路径 /api/agents/engine），
   * 这里走根路径客户端；后端回 {@code {success, data}} 信封，就地取出 data。
   */
  async fetchAgentEngineStatus(this: ApiContext) {
    const body: any = await engineHttp.get("/api/agents/engine");
    return body?.data ?? body;
  },

  async prepareAgentEngine(this: ApiContext) {
    const body: any = await engineHttp.post("/api/agents/engine/prepare");
    return body?.data ?? body;
  },

  // ==================== 告警规则（/v2/alerts，管理员专属） ====================
  // 后端 AiAlertController 直接返回裸 List/DTO（无 ReturnResult 信封）；
  // _request 的 unwrapBody 对 {code,data} 信封取 data、对裸数组原样返回，两种形态都兼容。
  async fetchAlertRules(this: ApiContext) {
    return await this._request<any[]>("/alerts");
  },

  async createAlertRule(this: ApiContext, data: any) {
    return await this._request("/alerts", { method: "POST", data });
  },

  async updateAlertRule(this: ApiContext, alertId: number | string, data: any) {
    return await this._request(`/alerts/${alertId}`, { method: "PUT", data });
  },

  async deleteAlertRule(this: ApiContext, alertId: number | string) {
    return await this._request(`/alerts/${alertId}`, { method: "DELETE" });
  },

  async toggleAlertRule(this: ApiContext, alertId: number | string, enabled: boolean) {
    return await this._request(`/alerts/${alertId}/toggle`, {
      method: "PUT",
      params: { enabled },
    });
  },
};
