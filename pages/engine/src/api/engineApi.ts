/**
 * 能力门户 API（@pages/engine）
 *
 * 对应后端只读端点 `/v2/engine/**`（spring-support-common-starter 的
 * `EngineCatalogController`）：门户 SPI 目录 + 幂等执行验证。
 *
 * POST 一律把参数放 URL 查询串（后端用 @RequestParam 接收，无请求体）。
 */
import { http } from "@repo/utils";

/** 单个 SPI 实现 */
export interface EngineImplementation {
  name: string;
  type: string;
  capabilities: string[];
}

/** 一个门户的目录 */
export interface EnginePortal {
  portal: string;
  title: string;
  interfaceName: string;
  implementations: EngineImplementation[];
}

/** 幂等验证场景 */
export type IdempotentVerifyMode = "success" | "duplicate" | "failure" | "timeout";

/** 幂等提供者模式 */
export type IdempotentProviderMode = "memory" | "lock" | "kv";

/** 幂等验证结果 */
export interface IdempotentVerifyResult {
  provider: string;
  mode: string;
  status: "SUCCEEDED" | "DUPLICATE" | "FAILED" | "TIMEOUT" | "SUPERSEDED" | "UNKNOWN" | string;
  processed: boolean;
  attempts: number;
  elapsedMillis: number;
  value: string | null;
  message: string | null;
  actionRuns: number;
  tokenFencing: boolean;
  providerType: string;
}

/** 读取门户目录 */
export function loadEngineCatalog() {
  return http()
    .get("/v2/engine/catalog")
    .then<{ code: string; data: EnginePortal[]; message?: string }>((response) => response.data);
}

/** 跑一次幂等验证 */
export function verifyIdempotent(provider: IdempotentProviderMode, mode: IdempotentVerifyMode) {
  const query = `provider=${encodeURIComponent(provider)}&mode=${encodeURIComponent(mode)}`;
  return http()
    .post(`/v2/engine/idempotent/verify?${query}`)
    .then<{ code: string; data: IdempotentVerifyResult; message?: string }>((response) => response.data);
}
