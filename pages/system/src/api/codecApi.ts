/**
 * Codec 算法管理 API 封装（@pages/system）
 *
 * 全部走 http()：
 *   GET /v2/codec/capabilities
 *   GET /v2/codec/capabilities/{type}
 *   GET /v2/codec/precheck/{type}?key=...
 *
 * 预检只读：对称口令类必须显式传 key，现跑现弃、不落库、不回显。
 */
import { http } from "@repo/utils";
import type { ApiResult } from "./types";

/** 算法能力行（与后端 CodecCapability 同口径） */
export interface CodecCapabilityRow {
  type: string;
  aliases: string[];
  stream: boolean;
  direction: string;
  keyShape: string;
  framePrefix: string;
  randomIv: boolean;
  authenticated: boolean;
  legacyRead: boolean;
  requiresHandshake: boolean;
  requiresProvider: string | null;
  recommended: string;
  note: string;
}

/** 预检结论（后端 CodecPrecheckResult 同口径） */
export interface CodecPrecheckRow {
  type: string;
  status: string;
  errorCode: string | null;
  detail: string;
  available: boolean;
  checkedAtMillis: number;
}

/** 全部算法能力清单 */
export function listCodecCapabilities(): Promise<ApiResult<CodecCapabilityRow[]>> {
  return http()
    .get("/v2/codec/capabilities")
    .then<ApiResult<CodecCapabilityRow[]>>((r) => r.data);
}

/** 单个算法能力行 */
export function getCodecCapability(type: string): Promise<ApiResult<CodecCapabilityRow>> {
  return http()
    .get(`/v2/codec/capabilities/${encodeURIComponent(type)}`)
    .then<ApiResult<CodecCapabilityRow>>((r) => r.data);
}

/**
 * 算法预检（真实构建 + 最小往返）。
 *
 * @param type 类型名或别名
 * @param key  密钥（对称口令类必填；hex 可空）
 */
export function precheckCodec(type: string, key?: string): Promise<ApiResult<CodecPrecheckRow>> {
  const query: Record<string, string> = {};
  if (key != null && key !== "") query.key = key;
  return http()
    .get(`/v2/codec/precheck/${encodeURIComponent(type)}`)
    .query(query)
    .then<ApiResult<CodecPrecheckRow>>((r) => r.data);
}
