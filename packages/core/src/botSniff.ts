/**
 * 嗅探（bot 挑战）前端适配。
 *
 * <p>后端 {@code plugin.security.sniff.enabled=true} 且系统配置 {@code CodecSniffOpen} 打开后，
 * 业务请求第一次会被返回 {@code 428} + 一段挑战 JS（{@code application/javascript}），
 * 响应头带 {@code X-Bot-Sniff-Challenge: 1}。本模块负责：</p>
 *
 * <ol>
 *   <li>执行挑战 JS（一个表达式，求值结果是探针 JSON 字符串）；</li>
 *   <li>把探针 JSON 加密成 {@code 随机数.密文hex}，放进 {@code X-Bot-Sniff-Solved} 头；</li>
 *   <li>重放<b>同一个</b>请求一次（复用已加密的请求体，不重复加密/签名）；</li>
 *   <li>从通过后的响应头缓存 ticket，后续请求带上即可直接放行。</li>
 * </ol>
 *
 * <p><b>加密密钥</b>：后端 {@code BotSniffGuard} 用本次挑战的一次性随机数作 codec 密钥
 * （{@code AES-CBC(key=SHA256(随机数))}），因此浏览器无需持有共享密钥；防重放由
 * 随机数一次性消费保证。算法复用 {@code @repo/utils} 的 {@code encodeRequestBody}，
 * 与后端 {@code AesCbcCodec} 逐字节一致。</p>
 */

import type { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { encodeRequestBody } from "@repo/utils";

/** 挑战响应标记头（响应头，axios 会转小写） */
export const SNIFF_CHALLENGE_HEADER = "x-bot-sniff-challenge";

/** 挑战状态码（Precondition Required） */
export const SNIFF_CHALLENGE_STATUS = 428;

/** ticket 请求头（与后端 BotSniffGuard.DEFAULT_TICKET_HEADER 一致） */
export const SNIFF_TICKET_HEADER = "X-Bot-Sniff-Ticket";

/** 挑战解答请求头（与后端 BotSniffGuard.DEFAULT_SOLVED_HEADER 一致） */
export const SNIFF_SOLVED_HEADER = "X-Bot-Sniff-Solved";

/** 已通过挑战的 ticket（内存缓存；登出/换人时清空） */
let ticket = "";

/** 读取当前 ticket */
export function getSniffTicket(): string {
  return ticket;
}

/** 写入 ticket（空值视为清空） */
export function setSniffTicket(value: string | null | undefined): void {
  ticket = String(value ?? "").trim();
}

/** 清空 ticket（登出/会话切换时调用） */
export function clearSniffTicket(): void {
  ticket = "";
}

/** 挑战载荷（后端 {@code BotSniffGuard} 的 {@code d} 字段即探针数据） */
interface SniffPayload {
  /** 一次性随机数 */
  n: string;
  /** 客户端时间戳 */
  t: number;
  /** 浏览器探针 */
  d: Record<string, unknown>;
}

/** 请求侧的重放标记 */
const SNIFF_RETRIED_FIELD = "__sniffRetried";

/** 携带嗅探标记的请求配置 */
interface SniffConfig extends InternalAxiosRequestConfig {
  /** axios 重试计数（>0 表示重放，拦截器不再重复加密/签名） */
  __retryCount?: number;
  /** 本请求是否已自动解答过挑战（防死循环） */
  __sniffRetried?: boolean;
}

/**
 * 给请求挂上 ticket（有才挂）。
 *
 * @param config axios 请求配置
 */
export function attachSniffTicket(config: InternalAxiosRequestConfig): void {
  if (!ticket) {
    return;
  }
  if (!config.headers.has(SNIFF_TICKET_HEADER)) {
    config.headers.set(SNIFF_TICKET_HEADER, ticket);
  }
}

/**
 * 吸收业务响应头里的新 ticket。
 *
 * @param response axios 响应
 */
export function captureSniffTicket(response: AxiosResponse | undefined): void {
  const value = response?.headers?.[SNIFF_TICKET_HEADER.toLowerCase()];
  if (typeof value === "string" && value.trim()) {
    setSniffTicket(value);
  }
}

/**
 * 判断是否是嗅探挑战。
 *
 * <p>口径：状态码 428 且（挑战标记头为 1，或响应体是 JavaScript）。
 * 之所以允许「428 + JS 内容类型」：跨域部署时未暴露的响应头在浏览器里读不到，
 * 只看标记头会把挑战误判成普通错误；而 428 + JS 的组合只有嗅探会产生。</p>
 *
 * @param status   HTTP 状态码
 * @param headers  响应头
 * @param body     响应体（可选，用于内容类型兜底判定）
 * @returns 是挑战返回 true
 */
export function isSniffChallenge(
  status: number | undefined,
  headers: Record<string, unknown> | undefined,
  body?: unknown,
): boolean {
  if (status !== SNIFF_CHALLENGE_STATUS) {
    return false;
  }
  const flag = headers?.[SNIFF_CHALLENGE_HEADER];
  const flagged = typeof flag === "string" ? flag === "1" : flag === 1;
  if (flagged) {
    return true;
  }
  const contentType = headers?.["content-type"];
  if (typeof contentType === "string" && contentType.includes("javascript")) {
    return true;
  }
  // 最后的兜底：内容本身就是挑战表达式
  return bodyToText(body).startsWith("(function");
}

/**
 * 把响应体统一成文本（挑战体可能因调用方设置 responseType 而变成二进制）。
 *
 * @param body 响应体
 * @returns 文本；无法转换返回空串
 */
function bodyToText(body: unknown): string {
  if (typeof body === "string") {
    return body.trim();
  }
  if (body instanceof ArrayBuffer) {
    return new TextDecoder().decode(new Uint8Array(body)).trim();
  }
  if (ArrayBuffer.isView(body)) {
    const view = body as ArrayBufferView;
    return new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)).trim();
  }
  return "";
}

/**
 * 执行挑战 JS，返回探针载荷。
 *
 * <p>挑战体是表达式（IIFE），求值结果即探针 JSON 字符串；解析失败按「无法完成挑战」处理。</p>
 *
 * @param challenge 挑战 JS 文本
 * @returns 探针载荷；执行失败返回 null
 */
export function runChallengeScript(challenge: unknown): SniffPayload | null {
  const js = bodyToText(challenge);
  // 只接受明显的表达式体，拒绝把任意脚本当代码执行
  if (!js || !js.startsWith("(function")) {
    return null;
  }
  try {
    // eslint-disable-next-line no-new-func -- 挑战 JS 由后端下发，求值即协议约定
    const raw = new Function(`return (${js})`)();
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const payload = parsed as SniffPayload;
    if (typeof payload.n !== "string" || !payload.n) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * 把探针载荷加密成解答头值 {@code 随机数.密文hex}。
 *
 * @param payload 探针载荷
 * @returns 解答头值；加密失败返回空串
 */
export function encodeSolvedHeader(payload: SniffPayload): string {
  try {
    const plain = JSON.stringify({ n: payload.n, t: payload.t, d: payload.d ?? {} });
    const cipher = encodeRequestBody(plain, { type: "aes", key: payload.n });
    return cipher ? `${payload.n}.${cipher}` : "";
  } catch {
    return "";
  }
}

/**
 * 处理嗅探挑战：执行挑战 JS → 加密解答 → 重放同一请求。
 *
 * <p>重放带 {@code __retryCount=1}：请求拦截器据此跳过重复签名/加密，直接复用
 * 首次生成的请求体（它与本次重放必须是同一份）。每个请求只自动解答一次，
 * 二次挑战交给调用方按普通错误处理，避免死循环。</p>
 *
 * @param error    axios 错误对象
 * @param instance 发起该请求的 axios 实例
 * @returns 重放请求的 Promise；不是挑战/已重放过/无法解答时返回 null
 */
export function solveAndReplaySniff(error: unknown, instance: AxiosInstance): Promise<AxiosResponse> | null {
  const axiosLike = error as
    | {
        response?: { status?: number; headers?: Record<string, unknown>; data?: unknown };
        config?: SniffConfig;
      }
    | undefined;
  const response = axiosLike?.response;
  const config = axiosLike?.config;
  if (!response || !config) {
    return null;
  }
  if (!isSniffChallenge(response.status, response.headers, response.data)) {
    return null;
  }
  // 每个请求只自动解答一次
  if (config[SNIFF_RETRIED_FIELD]) {
    return null;
  }
  const payload = runChallengeScript(response.data);
  if (!payload) {
    return null;
  }
  const solved = encodeSolvedHeader(payload);
  if (!solved) {
    return null;
  }
  config[SNIFF_RETRIED_FIELD] = true;
  // 复用首次请求体：标记为重试后，请求拦截器不再加密/签名
  config.__retryCount = (config.__retryCount ?? 0) + 1;
  config.headers.set(SNIFF_SOLVED_HEADER, solved);
  return instance.request(config);
}
