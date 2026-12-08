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
  models?: string[];
}

export interface DecisionApi {
  listDecisionProviders(): Promise<DecisionProvider[]>;
  fetchGlobalDecisionSettings(): Promise<{ decision_provider_id: string }>;
  updateGlobalDecisionSettings(providerId: string): Promise<any>;
}

function decisionData(response: any): any {
  let current = response;
  for (let depth = 0; depth < 4; depth++) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) break;
    const failedCode = current.code !== undefined && current.code !== null && current.code !== '' && current.code !== '00000';
    const failedStatus = typeof current.status === 'number' && (current.status < 200 || current.status >= 300);
    if (current.success === false || current.ok === false || failedCode || failedStatus) {
      throw new Error(current.error || current.msg || current.message || '决策配置请求失败');
    }
    if ('data' in current) current = current.data;
    else break;
  }
  return current;
}

export const decisionApi: DecisionApi = {
  async fetchGlobalDecisionSettings(this: ApiContext) {
    // 决策配置读取会与模型目录快照共享后端锁。194 高负载时真实响应
    // 已观察到超过 15 秒；给纯读请求更宽的预算，避免页面把可用候选误判为
    // 不可用。失败仍由组件显示可重试的明确错误。
    const response = await this._request<any>('/decision-providers/settings/global', { timeout: 30000, noToast: true });
    const data = decisionData(response);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('决策配置响应格式不正确');
    return data;
  },
  async updateGlobalDecisionSettings(this: ApiContext, providerId: string) {
    return decisionData(await this._request('/decision-providers/settings/global', {
      method: 'PUT', data: { decision_provider_id: providerId },
    }));
  },
  async listDecisionProviders(this: ApiContext): Promise<DecisionProvider[]> {
    const res = await this._request<any>(`/decision-providers`, { timeout: 30000, noToast: true });
    const data = decisionData(res);
    if (!Array.isArray(data)) throw new Error('决策供应商目录响应格式不正确');
    return data as DecisionProvider[];
  },
};
