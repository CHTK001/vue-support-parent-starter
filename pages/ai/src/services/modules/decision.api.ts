import type { ApiContext } from "./api-context";

/**
 * 决策模型 API（后端 DecisionProviderController，/v2/decision-providers）。
 *
 * 决策模型是「System one / decisions」协议的独立供应商，与对话模型分属两套接口；
 * 配置写入 session.decision_provider_id，由后端按用户覆盖/全局默认读取并挂到 Agent 上。
 */

/** 决策供应商条目（后端 DecisionClientRegistry.candidates() 行结构） */
export interface DecisionProvider {
  /** 供应商标识，写入配置字段 session.decision_provider_id */
  provider_id?: string;
  name?: string;
  platform?: string;
  /** 决策模型名（渠道 extra.decision_model），可能未配置 */
  model?: string | null;
}

export interface DecisionApi {
  listDecisionProviders(): Promise<DecisionProvider[]>;
  fetchGlobalDecisionSettings(): Promise<{ decision_provider_id: string }>;
  updateGlobalDecisionSettings(providerId: string): Promise<any>;
}

export const decisionApi: DecisionApi = {
  async fetchGlobalDecisionSettings(this: ApiContext) {
    const response = await this._request<any>('/decision-providers/settings/global');
    return response?.data ?? response;
  },
  async updateGlobalDecisionSettings(this: ApiContext, providerId: string) {
    return await this._request('/decision-providers/settings/global', {
      method: 'PUT', data: { decision_provider_id: providerId },
    });
  },
  async listDecisionProviders(this: ApiContext): Promise<DecisionProvider[]> {
    const res = await this._request<any>(`/decision-providers`);
    // 兼容两种形态：拦截器已解包的数组 / 仍带 ReturnResult 外壳的 { data: [...] }
    if (Array.isArray(res)) {
      return res as DecisionProvider[];
    }
    const data = res?.data ?? res?.items;
    return Array.isArray(data) ? (data as DecisionProvider[]) : [];
  },
};
