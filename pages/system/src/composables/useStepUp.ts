import { ElMessageBox } from "element-plus";
import { getStepUpStatus, getTotpStatus, requestStepUp, sendStepUpCode } from "../api/systemApi";
import type { StepUpMethod } from "../api/systemApi";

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
 * <p>支持 TOTP / 短信 / 邮箱（由后端按用户偏好选择，偏好不可用时自动回落）；
 * 后端未启用或旧部署没有该能力时返回 `undefined`，调用方按原链路继续。</p>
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
  let data: {
    enabled: boolean;
    ttlSeconds: number;
    preferred: string;
    methods: StepUpMethod[];
  } | undefined;
  try {
    const status = await getStepUpStatus();
    data = status?.data;
  } catch {
    // 旧后端没有 /v2/security/step-up/status：按未启用处理
    cached = null;
    return undefined;
  }
  if (!data?.enabled) {
    cached = null;
    return undefined;
  }

  const methods = (data.methods ?? []) as StepUpMethod[];

  // 旧后端只回 enabled/ttl：按原来的 TOTP 流程兼容
  if (!methods.length) {
    return legacyTotpToken();
  }

  const ready = methods.filter((item) => item.ready);
  if (!ready.length) {
    throw new Error("没有可用的二次验证方式，请先在个人设置中绑定验证器、手机号或邮箱");
  }
  const preferred = data.preferred || "TOTP";
  const chosen = ready.find((item) => item.method === preferred) ?? ready[0];
  const code = await inputCode(chosen);
  return issue(code, chosen.method);
}

async function legacyTotpToken(): Promise<string | undefined> {
  let code = "";
  try {
    const totp = await getTotpStatus();
    if (totp?.data?.enabled) {
      code = await prompt("请输入 6 位动态验证码", /^\d{6}$/, "请输入 6 位数字");
    }
  } catch {
    code = "";
  }
  return issue(code);
}

async function inputCode(chosen: StepUpMethod): Promise<string> {
  if (chosen.method === "TOTP") {
    return prompt("请输入 6 位动态验证码", /^\d{6}$/, "请输入 6 位数字");
  }
  const sent = await sendStepUpCode(chosen.method);
  const target = sent?.data?.maskedTarget ? `（${sent.data.maskedTarget}）` : "";
  if (chosen.method === "SMS") {
    return prompt(`验证码已发送${target}`, /^\d{4,8}$/, "请输入收到的短信验证码");
  }
  return prompt(`验证码已发送${target}`, /^[A-Za-z0-9]{4,12}$/, "请输入收到的邮箱验证码");
}

async function issue(code: string, method?: string): Promise<string | undefined> {
  const res = await requestStepUp(code, method);
  const token = res?.data?.token || undefined;
  if (token) {
    cached = {
      token,
      expireAt: Number(res?.data?.expireAt ?? 0) * 1000,
    };
  }
  return token;
}

async function prompt(message: string, pattern: RegExp, errorMessage: string): Promise<string> {
  const { value } = await ElMessageBox.prompt(message, "二次验证", {
    confirmButtonText: "验证",
    cancelButtonText: "取消",
    inputPattern: pattern,
    inputErrorMessage: errorMessage,
  });
  return String(value ?? "");
}
