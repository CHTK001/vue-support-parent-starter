import { ElMessageBox } from "element-plus";
import { getStepUpStatus, getTotpStatus, requestStepUp } from "../api/systemApi";

/**
 * 二次验证令牌缓存：同一登录会话、有效期内复用，避免每次高危操作都弹验证码。
 * 后端把令牌绑定到「当前访问令牌的摘要」，所以不同用户/不同浏览器会话互不通用。
 */
let cached: { token: string; expireAt: number } | null = null;

/** 并发单飞：同一时刻多个页面/操作同时要令牌时只换一次，不重复弹码 */
let inflight: Promise<string | undefined> | null = null;

/**
 * 高危操作二次验证（step-up）——页面统一取令牌入口。
 *
 * <p>后端未启用或旧部署没有该端点时返回 `undefined`，调用方按原链路继续（自动降级）；
 * 启用后：用户已绑定 TOTP 要求输入 6 位码，未绑定则由后端直接签发。
 * 令牌放进 `X-Step-Up-Token` 头重放被 `@RequireStepUp` 保护的请求。</p>
 */
export function useStepUp() {
  async function acquireStepUpToken(): Promise<string | undefined> {
    const now = Date.now();
    if (cached && cached.expireAt > now + 5_000) {
      return cached.token;
    }
    if (inflight) {
      return inflight;
    }
    inflight = requestToken().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return { acquireStepUpToken };
}

async function requestToken(): Promise<string | undefined> {
  let enabled = false;
  try {
    const status = await getStepUpStatus();
    enabled = Boolean(status?.data?.enabled);
  } catch {
    // 旧后端没有 /v2/security/step-up/status：按未启用处理
    cached = null;
    return undefined;
  }
  if (!enabled) {
    cached = null;
    return undefined;
  }
  let totpBound = false;
  try {
    const totp = await getTotpStatus();
    totpBound = Boolean(totp?.data?.enabled);
  } catch {
    totpBound = false;
  }
  let code = "";
  if (totpBound) {
    const { value } = await ElMessageBox.prompt("请输入 6 位动态验证码", "二次验证", {
      confirmButtonText: "验证",
      cancelButtonText: "取消",
      inputPattern: /^\d{6}$/,
      inputErrorMessage: "请输入 6 位数字",
    });
    code = String(value ?? "");
  }
  const res = await requestStepUp(code);
  const token = res?.data?.token || undefined;
  if (token) {
    cached = {
      token,
      expireAt: Number(res?.data?.expireAt ?? 0) * 1000,
    };
  }
  return token;
}
