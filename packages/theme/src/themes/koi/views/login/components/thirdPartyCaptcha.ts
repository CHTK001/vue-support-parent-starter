import type { ThirdPartyCaptchaConfig } from "@repo/config";

/** 支持的服务商别名 */
export type ThirdPartyCaptchaProvider = "aliyun" | "geetest" | "tencent" | "turnstile";

/** 解析结果 */
export interface ResolvedThirdPartyCaptcha {
  /** 服务商别名；未配置或配错时为空串 */
  provider: ThirdPartyCaptchaProvider | "";
  /** 公开参数是否齐全（齐全才渲染 widget，并替换本地滑块） */
  ready: boolean;
}

/** 各服务商必需的前端公开参数 */
const REQUIRED: Record<ThirdPartyCaptchaProvider, (keyof ThirdPartyCaptchaConfig)[]> = {
  aliyun: ["sceneId", "prefix"],
  geetest: ["captchaId"],
  tencent: ["appId"],
  turnstile: ["siteKey"],
};

/**
 * 解析第三方人机验证配置。
 *
 * <p>只做「该不该在登录页替换本地滑块」这一个判断：provider 合法且对应公开参数齐全才 ready。
 * 公开参数缺失时回落本地滑块/拼图，不渲染半残的 widget（半残 widget 只会让用户卡在登录页）。</p>
 *
 * @param config app.yaml login.thirdPartyCaptcha
 * @returns 服务商与是否可渲染
 */
export function resolveThirdPartyCaptcha(config?: ThirdPartyCaptchaConfig): ResolvedThirdPartyCaptcha {
  const raw = String(config?.provider || "").trim().toLowerCase();
  if (!raw || !(raw in REQUIRED)) {
    return { provider: "", ready: false };
  }
  const provider = raw as ThirdPartyCaptchaProvider;
  const ready = REQUIRED[provider].every((key) => String(config?.[key] ?? "").trim() !== "");
  return { provider, ready };
}
