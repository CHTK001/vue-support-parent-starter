/**
 * 后端 codec 开关的前端运行时状态。
 *
 * <p>系统配置页里的 {@code CodecRequestOpen} / {@code CodecResponseOpen} 是后端
 * 全局设置；前端不能再把它们当成“只读的后端配置”。本模块把这两个开关和
 * {@code CodecRequestKey} 收拢成一份运行时状态，供 HTTP 拦截器在每个请求上读取。</p>
 *
 * <p>默认值刻意保持全关：没有拉到设置、或旧后端没有返回这三个字段时，前端行为
 * 与改造前完全一致，不会因为升级前端而突然加密所有请求。</p>
 */
import type { SettingItem } from "./api";
import { clearSniffTicket } from "./botSniff";

export type HttpCodecSyncState = "never" | "syncing" | "synced" | "stale" | "error";

/** 前端 codec 运行时配置 */
export interface HttpCodecRuntime {
  /** 请求体加密开关（后端 CodecRequestOpen） */
  requestOpen: boolean;
  /** 响应体解密开关（后端 CodecResponseOpen） */
  responseOpen: boolean;
  /** 分段传输开关（后端 CodecTraceOpen）：密文按 traceId 分片上传、响应分片拉取 */
  traceOpen: boolean;
  /** 浏览器挑战开关（兼容后端 CodecSniffOpen）：遇到 428 挑战先解答再重放 */
  sniffOpen: boolean;
  /** 请求/响应共用的 codec 密钥（后端 CodecRequestKey） */
  key: string;
  /** codec 类型：只支持 aes（共享密钥）和 keylog（每请求密钥交换） */
  type: "aes" | "keylog";
  /**
   * keylog 服务端长期公钥（后端 CodecServerPublicKey，X.509 SPKI hex）。
   * 仅 type=keylog 时使用：客户端每请求生成临时密钥对，与服务端公钥交换并派生密钥。
   */
  serverPublicKey: string;
  /** 同步状态：never=从未成功拉取，syncing=拉取中，synced=已同步，stale=有旧值但最近一次拉取失败，error=从未成功且拉取失败 */
  syncState: HttpCodecSyncState;
  /** 最近一次成功同步时间（epoch ms），从未成功为 0 */
  lastSyncedAt: number;
  /** 最近一次拉取失败的可读原因；成功后清空 */
  lastSyncError: string;
}

const DEFAULT_RUNTIME: HttpCodecRuntime = {
  requestOpen: false,
  responseOpen: false,
  traceOpen: false,
  sniffOpen: false,
  key: "",
  type: "aes",
  serverPublicKey: "",
  syncState: "never",
  lastSyncedAt: 0,
  lastSyncError: "",
};

let runtime: HttpCodecRuntime = { ...DEFAULT_RUNTIME };
let runtimeVersion = 0;
const runtimeListeners = new Set<(snapshot: Readonly<HttpCodecRuntime>) => void>();

function emitRuntime(): void {
  runtimeVersion += 1;
  const snapshot: Readonly<HttpCodecRuntime> = { ...runtime };
  for (const listener of [...runtimeListeners]) {
    try {
      listener(snapshot);
    } catch {
      // 单个订阅者异常不阻断其它订阅者与本次写入
    }
  }
}

/** 读取当前运行时版本号（单调递增，供 Vue computed/轮询比较变化） */
export function getHttpCodecRuntimeVersion(): number {
  return runtimeVersion;
}

/**
 * 订阅运行时变化（顶栏状态徽标等只读展示用）。
 *
 * @returns 取消订阅函数
 */
export function subscribeHttpCodecRuntime(
  listener: (snapshot: Readonly<HttpCodecRuntime>) => void,
): () => void {
  runtimeListeners.add(listener);
  return () => runtimeListeners.delete(listener);
}

/** 读取当前运行时配置（只读快照，调用方不要直接改对象） */
export function getHttpCodecRuntime(): Readonly<HttpCodecRuntime> {
  return runtime;
}

/** 覆盖运行时配置；缺省字段保持不变。 */
export function setHttpCodecRuntime(patch: Partial<HttpCodecRuntime>): void {
  if (patch.type !== undefined) {
    const type = patch.type.trim().toLowerCase();
    if (type !== "aes" && type !== "keylog") {
      throw new Error("传输加解密类型只支持 keylog 和 aes");
    }
    patch = { ...patch, type };
  }
  const next: HttpCodecRuntime = { ...runtime, ...patch };
  const changed =
    next.requestOpen !== runtime.requestOpen ||
    next.responseOpen !== runtime.responseOpen ||
    next.traceOpen !== runtime.traceOpen ||
    next.sniffOpen !== runtime.sniffOpen ||
    next.key !== runtime.key ||
    next.type !== runtime.type ||
    next.serverPublicKey !== runtime.serverPublicKey ||
    next.syncState !== runtime.syncState ||
    next.lastSyncedAt !== runtime.lastSyncedAt ||
    next.lastSyncError !== runtime.lastSyncError;
  runtime = next;
  if (changed) {
    emitRuntime();
  }
}

/** 标记 codec 拉取开始（已有成功值时保持 synced 语义由调用方决定，这里统一进入 syncing） */
export function markHttpCodecSyncing(): void {
  if (runtime.syncState === "syncing") return;
  setHttpCodecRuntime({ syncState: "syncing" });
}

/** 标记 codec 拉取成功：记录时刻并清空错误；业务值由 applyHttpCodecSettings 写入 */
export function markHttpCodecSynced(at: number = Date.now()): void {
  setHttpCodecRuntime({ syncState: "synced", lastSyncedAt: at, lastSyncError: "" });
}

/** 标记 codec 拉取失败：有过成功值时为 stale（旧值仍可用），否则为 error（当前只能显示未同步） */
export function markHttpCodecSyncFailed(message: string): void {
  setHttpCodecRuntime({
    syncState: runtime.lastSyncedAt > 0 ? "stale" : "error",
    lastSyncError: message || "codec 配置拉取失败",
  });
}

/** 恢复默认全关状态（登出/测试用）。 */
export function resetHttpCodecRuntime(): void {
  const changed =
    runtime.requestOpen !== DEFAULT_RUNTIME.requestOpen ||
    runtime.responseOpen !== DEFAULT_RUNTIME.responseOpen ||
    runtime.traceOpen !== DEFAULT_RUNTIME.traceOpen ||
    runtime.sniffOpen !== DEFAULT_RUNTIME.sniffOpen ||
    runtime.key !== DEFAULT_RUNTIME.key ||
    runtime.type !== DEFAULT_RUNTIME.type ||
    runtime.serverPublicKey !== DEFAULT_RUNTIME.serverPublicKey ||
    runtime.syncState !== DEFAULT_RUNTIME.syncState ||
    runtime.lastSyncedAt !== DEFAULT_RUNTIME.lastSyncedAt ||
    runtime.lastSyncError !== DEFAULT_RUNTIME.lastSyncError;
  runtime = { ...DEFAULT_RUNTIME };
  if (changed) {
    emitRuntime();
  }
  // 挑战 ticket 与用户会话绑定，登出或换人时一起清除
  clearSniffTicket();
}

const CODEC_TRUE_VALUES = new Set(["true", "1", "on", "yes", "是", "开启"]);
const CODEC_FALSE_VALUES = new Set(["false", "0", "off", "no", "否", "关闭"]);

function asBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  const text = String(value ?? "").trim().toLowerCase();
  // 与 @pages/system 的 settingUtils.isBooleanTruthy 同一套真值表，避免列表与运行时对历史值判定不一致。
  if (CODEC_TRUE_VALUES.has(text)) return true;
  if (CODEC_FALSE_VALUES.has(text) || text === "") return false;
  return undefined;
}

/**
 * 从后端设置列表吸收 codec 开关。
 *
 * <p>兼容两种返回形态：设置名在 {@code sysSettingName}，或已被后端映射成
 * {@code sysSettingCode}。只认七个明确的名字，避免把同组其它配置误当开关。</p>
 */
export function applyHttpCodecSettings(items: readonly SettingItem[] | null | undefined): void {
  if (!Array.isArray(items)) return;
  const patch: Partial<HttpCodecRuntime> = {};
  for (const item of items) {
    const name = String(item?.sysSettingName ?? item?.sysSettingCode ?? "").trim();
    if (!name) continue;
    if (name === "CodecRequestOpen") {
      const value = asBool(item.sysSettingValue);
      if (value !== undefined) patch.requestOpen = value;
    } else if (name === "CodecResponseOpen") {
      const value = asBool(item.sysSettingValue);
      if (value !== undefined) patch.responseOpen = value;
    } else if (name === "CodecTraceOpen") {
      const value = asBool(item.sysSettingValue);
      if (value !== undefined) patch.traceOpen = value;
    } else if (name === "CodecSniffOpen") {
      const value = asBool(item.sysSettingValue);
      if (value !== undefined) patch.sniffOpen = value;
    } else if (name === "CodecRequestKey") {
      const value = String(item.sysSettingValue ?? "").trim();
      // 后端敏感字段可能返回掩码；掩码不能拿来当密钥
      if (value && !/^\*+$/.test(value)) patch.key = value;
    } else if (name === "CodecType") {
      // 不支持的配置交给统一校验拒绝，不能静默沿用旧算法。
      const value = String(item.sysSettingValue ?? "").trim().toLowerCase();
      patch.type = parseCodecType(value || "aes");
    } else if (name === "CodecServerPublicKey") {
      // keylog 服务端长期公钥（X.509 SPKI hex），公钥非敏感可明文下发
      const value = String(item.sysSettingValue ?? "").trim();
      if (value) patch.serverPublicKey = value;
    }
  }
  if (Object.keys(patch).length > 0) {
    setHttpCodecRuntime(patch);
  }
}

function parseCodecType(value: string): HttpCodecRuntime["type"] {
  const type = value.trim().toLowerCase();
  if (type !== "aes" && type !== "keylog") {
    throw new Error("传输加解密类型只支持 keylog 和 aes");
  }
  return type;
}

/**
 * 自动 codec 不处理的路径。
 *
 * <p>登录/登出发生在拿到配置之前；设置接口本身如果被自动加密，会把
 * “刷新设置”变成“先有密钥才能刷新密钥”的循环。显式 {@code .codec(true)}
 * 的请求仍由调用方自行负责。</p>
 */
export function isCodecRequestExcluded(url: string | undefined): boolean {
  const path = String(url ?? "");
  return /\/v2\/user\/(login|logout)(?:[?#]|$)/.test(path)
    || /\/v2\/setting(?:\/|[?#]|$)/.test(path);
}
