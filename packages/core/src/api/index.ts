/**
 * API 封装层（core）
 *
 * 集中封装登录 / 用户信息 / 刷新token / 验证码 / 默认配置 / 远程菜单等接口。
 * 调用方只需调函数，无需关心接口 URL（从 getConfig().url 读取）与实现细节。
 *
 * http 实例由 createApp 构建后通过 setApiHttp 注入（含加密/签名/401 拦截器）。
 */
import { Http, createHttp } from "@repo/utils";
import { getMenuCache, setMenuCache, getLayoutCache, setLayoutCache } from "@repo/utils";
import { getConfig } from "@repo/config";
import { log } from "@repo/utils";
import { resolveRequestBaseUrl } from "../loginEntry";

/**
 * 启动期（挂载前）请求的短超时（毫秒）。
 *
 * <p>首屏遮罩在 {@code mount} 之前没有任何兜底：这些请求一旦吃满应用的全局
 * {@code httpConfig.timeout}（monitor 配的是 30s），整站会一直停在加载动画上。
 * {@code /me}、{@code /v2/setting/default} 这类启动期小接口必须给独立预算，
 * 失败由调用方降级（用户信息仅 warn、设置回落本地 app.yaml），不拖住挂载。</p>
 */
export const BOOT_REQUEST_TIMEOUT = 5000;

/**
 * 启动期菜单请求的超时（毫秒）。
 *
 * <p>比 {@link BOOT_REQUEST_TIMEOUT} 略宽：远程菜单体量大，且失败会回退本地缓存
 * 或静态菜单，留出一次完整的往返时间，避免弱网下把菜单误判成不可用。</p>
 */
export const BOOT_MENU_TIMEOUT = 8000;

/** http 单例（由 createApp 注入） */
let httpInstance: Http | null = null;

/** 注入 http 实例（createApp 构建后调用） */
export function setApiHttp(http: Http): void {
  httpInstance = http;
}

/** 获取 http 实例；未注入时抛错 */
export function getApiHttp(): Http {
  if (!httpInstance) {
    throw new Error("[api] http 未注入，请先调用 setApiHttp()");
  }
  return httpInstance;
}

/**
 * http() —— getApiHttp() 的简写别名，业务侧可写 http().get(url)。
 * 主入口为 getApiHttp()，http() 仅为书写便利，两者行为完全一致。
 */
export function http(): Http {
  return getApiHttp();
}

/**
 * 创建业务模块自己的 Http 客户端（如 device / spider 等独立后端）。
 *
 * 复用框架注入的 axios 实例（保留加密/签名/401/重试拦截器），
 * 仅替换 baseUrl；url 按 normalizeUrl 规则在 http.ts 统一拼接。
 *
 * baseUrl 来自配置：app.yaml 的 httpConfig.moduleBaseUrl[moduleName]，
 * 未配置时回退 httpConfig.baseUrl。调用前需 getApiHttp() 已注入（createApp 之后）。
 */
export function createModuleHttp(moduleName: string): Http {
  const { moduleBaseUrl, baseUrl } = getConfig().http;
  const resolved = moduleBaseUrl?.[moduleName] ?? baseUrl;
  return createHttp({ baseUrl: resolved, instance: getApiHttp().getInstance() });
}

/** 通用返回结构 */
export interface ApiResult<T = unknown> {
  status?: number;
  code?: number;
  msg?: string;
  data?: T;
}

/** 登录返回结构 */
export interface LoginResult {
  bindToken?: string;
  secondFactor?: SecondFactorChallenge;
  userInfo?: Record<string, unknown>;
  accessToken?: string;
  refreshToken?: string;
  expires?: number;
  isRemembered?: boolean;
  roles?: string[];
  perms?: string[];
  avatar?: string;
  username?: string;
  nickname?: string;
  [key: string]: unknown;
}

/** 首次身份校验通过后的短期挑战，不是正式登录态。 */
export interface SecondFactorChallenge {
  challengeToken: string;
  channel: string;
  maskedTarget: string;
  /** Unix 毫秒。 */
  expiresAt: number;
  codeLength: number;
}

/** 验证码返回结构 */
export interface CaptchaResult {
  verifyCodeKey?: string;
  verifyCodeBase64?: string;
  verifyCodeUlid?: string;
  [key: string]: unknown;
}

/** 系统配置项（默认配置接口返回） */
export interface SettingItem {
  sysSettingId?: number;
  sysSettingName?: string;
  sysSettingValue?: string;
  sysSettingGroup?: string;
  [key: string]: unknown;
}

/**
 * 登录（.codec(true)：按后端 codec 协议加密密码；未配置 requestCodec 时自动退化为明文，不影响其它应用）
 *
 * <p>登录页可能配了多个入口（平台 / 租户独立站点，app.yaml {@code loginConfig.types}）。
 * 选中入口后，登录请求必须发往该入口的地址 —— 否则验证码与令牌会签在另一个站点上，
 * 后续业务请求带着这个令牌打到别处只会 401。</p>
 *
 * <p>{@code captchaToken} 是第三方人机验证通过后的一次性凭证（阿里云 captchaVerifyParam /
 * 极验四项 JSON / 腾讯 ticket+randstr JSON / Turnstile token），按 {@code X-Captcha-Token} 头提交；
 * 未接入第三方验证或未传时不带该头，后端按「未启用」放行。</p>
 */
export function login(data: Record<string, unknown>, captchaToken?: string) {
  return loginHttp()
    .post(getConfig().url.login)
    .data(data)
    .codec(true)
    .headers(captchaHeaders(captchaToken))
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 人机验证凭证请求头名（与后端 plugin.captcha.third-party.header-name 默认值一致） */
const CAPTCHA_TOKEN_HEADER = "X-Captcha-Token";

/**
 * 人机验证凭证请求头：没有凭证时返回空对象，不污染普通登录请求。
 *
 * @param token 一次性凭证
 * @returns 请求头
 */
function captchaHeaders(token?: string): Record<string, string> {
  return token ? { [CAPTCHA_TOKEN_HEADER]: token } : {};
}

/**
 * 登录用的 Http 实例：选中了非默认入口时，复用默认实例的 axios 管线（保留加密/签名拦截器），
 * 只替换 baseUrl。
 *
 * <p>与 {@link createModuleHttp} 同一做法，区别是地址来自登录入口而不是模块配置。</p>
 */
function loginHttp(): Http {
  const entry = entryBaseUrl();
  if (!entry) return getApiHttp();
  return createHttp({ baseUrl: entry, instance: getApiHttp().getInstance() });
}

/** 登录入口地址：与全局 httpConfig.baseUrl 相同时返回 undefined（沿用默认管线）。
 *
 * <p>返回 undefined 而不是空串：Http 的 baseUrl 语义里 undefined = 读全局配置， * 空串 = 不发任何前缀（绝对同源根），两者对带子路径部署的应用差别很大。</p>
 */
function entryBaseUrl(): string | undefined {
  const entry = resolveRequestBaseUrl();
  const global = String(getConfig().http.baseUrl ?? "")
    .trim()
    .replace(/\/+$/, "");
  return !entry || entry === global ? undefined : entry;
}

/** 登出 */
export function logout(data?: Record<string, unknown>) {
  return getApiHttp().delete(getConfig().url.logout).data(data ?? {}).then<ApiResult<LoginResult>>((r) => r.data);
}

/** 当前用户信息（loading=false 时不触发顶部进度条，供头像框等静默刷新使用） */
export function getMe(loading = true) {
  return getApiHttp()
    .get(getConfig().url.me)
    .loading(loading)
    // 启动期（整页刷新恢复登录态）也走这里：短超时 + 不重试，避免遮罩被全局超时拖住
    .timeout(BOOT_REQUEST_TIMEOUT)
    .retry(false)
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 刷新 token */
export function refreshToken(data?: Record<string, unknown>) {
  return getApiHttp().post(getConfig().url.refreshToken).data(data ?? {}).then<ApiResult<LoginResult>>((r) => r.data);
}

/** 获取验证码（必须与登录同源：验证码在 A 站签发、登录提交到 B 站会被判无效） */
export function getCaptcha() {
  return loginHttp().get(getConfig().url.captcha).then<ApiResult<CaptchaResult>>((r) => r.data);
}

/** 获取默认配置（登录页/首页拉取后端配置合并到 getConfig） */
export function getDefaultSetting() {
  return getApiHttp()
    .get(getConfig().url.setting)
    .timeout(3000)
    .retry(false)
    .then<ApiResult<SettingItem[]>>((r) => r.data);
}

/** 服务端验证码有效期与重发策略（秒）。 */
export interface VerifyCodeSentResult {
  maskedTarget: string;
  expireSeconds: number;
  intervalSeconds: number;
  codeLength: number;
}

/** 发送短信验证码（body: { phone, bizType }）；captchaToken 为第三方人机验证一次性凭证 */
export function sendSmsCode(data: Record<string, unknown>, captchaToken?: string) {
  return loginHttp()
    .post(getConfig().url.smsSend)
    .data(data)
    .retry(false)
    .headers(captchaHeaders(captchaToken))
    .then<ApiResult<VerifyCodeSentResult>>((r) => r.data);
}

/** 短信验证码登录（body: { phone, code }）；captchaToken 为第三方人机验证一次性凭证 */
export function smsLogin(data: Record<string, unknown>, captchaToken?: string) {
  return loginHttp()
    .post(getConfig().url.smsLogin)
    .data(data)
    .retry(false)
    .headers(captchaHeaders(captchaToken))
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 发送邮箱验证码（body: { email, bizType }）；captchaToken 为第三方人机验证一次性凭证 */
export function sendEmailCode(data: Record<string, unknown>, captchaToken?: string) {
  return loginHttp()
    .post(getConfig().url.emailSend)
    .data(data)
    .headers(captchaHeaders(captchaToken))
    .then<ApiResult<unknown>>((r) => r.data);
}

/** 邮箱验证码登录（body: { email, code }）；captchaToken 为第三方人机验证一次性凭证 */
export function emailLogin(data: Record<string,unknown>, captchaToken?: string) {
  return loginHttp()
    .post(getConfig().url.emailLogin)
    .data(data)
    .headers(captchaHeaders(captchaToken))
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 投递目标由服务端挑战确定，调用方只能提供挑战凭证。 */
export function sendSecondFactorCode(challengeToken: string) {
  return loginHttp().post("/v2/user/login/second-factor/send")
    .data({ challengeToken }).retry(false)
    .then<ApiResult<VerifyCodeSentResult>>((r) => r.data);
}

/** 验证成功后才返回正式令牌；一次性操作禁止自动重试。 */
export function completeSecondFactor(challengeToken: string, code: string) {
  return loginHttp().post("/v2/user/login/second-factor/complete")
    .data({ challengeToken, code }).retry(false)
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 已开启的三方登录来源（登录页与绑定面板共用同一配置源，未登录可调） */
export function getThirdPartyProviders() {
  return loginHttp()
    .get("/v2/setting/sso/providers")
    .timeout(3000)
    .retry(false)
    .then<ApiResult<string[]>>((r) => r.data);
}

/** 三方登录取授权 URL（body: { loginType, thirdType, loginCode, callback }） */
export function thirdLoginCode(data: Record<string, unknown>) {
  return loginHttp()
    .post("/v2/user/third/login/code")
    .data(data)
    .then<ApiResult<string>>((r) => r.data);
}

/** 三方绑定取授权 URL（body 同上，需登录） */
export function thirdBindCode(data: Record<string, unknown>) {
  return getApiHttp()
    .post("/v2/user/third/bind/code")
    .data(data)
    .then<ApiResult<string>>((r) => r.data);
}

/** 当前用户三方绑定情况（需登录，返回小写 loginType 列表） */
export function thirdBindInfo() {
  return getApiHttp()
    .post("/v2/user/third/bind/info")
    .then<ApiResult<string[]>>((r) => r.data);
}

/** 三方解绑（body: { loginType }，需登录） */
export function thirdUnbind(data: Record<string, unknown>) {
  return getApiHttp()
    .post("/v2/user/third/unbind")
    .data(data)
    .then<ApiResult<boolean>>((r) => r.data);
}

/** 三方登录换票（body: { redirectParam }）：用回调回跳携带的一次性加密凭证换取登录态，免 @TokenForIgnore */
export function thirdLoginExchange(data: Record<string, unknown>) {
  return loginHttp()
    .post("/v2/user/third/login/exchange")
    .data(data)
    .retry(false)
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 三方待绑定身份（绑定页回显用） */
export interface ThirdBindPendingInfo {
  /** 第三方平台登录类型（小写平台名，如 gitee/github） */
  thirdPartyType: string;
  /** 三方用户名 */
  username: string;
  /** 三方昵称 */
  nickname: string;
  /** 三方头像 */
  avatar: string;
  /** 三方邮箱 */
  email: string;
}

/** 三方待绑定身份查询（body: { bindToken }）：回调未绑定时回显三方身份，免 @TokenForIgnore */
export function thirdBindPending(data: Record<string, unknown>) {
  return loginHttp()
    .post("/v2/user/third/bind/pending")
    .data(data)
    .then<ApiResult<ThirdBindPendingInfo>>((r) => r.data);
}

/** 三方绑定完成（body: { bindToken, username, password }）：核验本地账密完成绑定并签发登录态 */
export function thirdBindComplete(data: Record<string, unknown>) {
  return loginHttp()
    .post("/v2/user/third/bind/complete")
    .data(data)
    .retry(false)
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/** 微信小程序扫码登录码（后端直接返回 data URL，前端不再自行编码） */
export interface WechatMiniQrCode {
  /** 本次扫码场景值：轮询与换票都用它 */
  scene: string;
  /** 小程序码图片（data:image/png;base64,...） */
  image: string;
  /** 小程序落地页，空串表示首页 */
  page?: string;
  /** 打开的小程序版本：release / trial / develop */
  envVersion?: string;
  /** 有效期（秒） */
  expireSeconds: number;
}

/** 取小程序登录码（服务端调微信 wxa/getwxacodeunlimit，未配置凭据时回错误文案） */
export function wechatMiniQrCode() {
  return loginHttp()
    .get("/v2/user/third/wechat_mini/qrcode")
    .timeout(8000)
    .retry(false)
    .then<ApiResult<WechatMiniQrCode>>((r) => r.data);
}

/** 轮询小程序扫码状态：WAITING / CONFIRMED / EXPIRED */
export function wechatMiniQrState(scene: string) {
  return loginHttp()
    .get("/v2/user/third/wechat_mini/qrcode/state")
    .query({ scene })
    .timeout(5000)
    .retry(false)
    .then<ApiResult<{ scene?: string; status?: string }>>((r) => r.data);
}

/** 小程序扫码换票：scene 一次性使用，成功后返回系统登录结果（后端按 @RequestParam 取参） */
export function wechatMiniQrExchange(scene: string) {
  return loginHttp()
    .post("/v2/user/third/wechat_mini/qrcode/exchange")
    .query({ scene })
    .timeout(15000)
    .retry(false)
    .then<ApiResult<LoginResult>>((r) => r.data);
}

/**
 * 获取远程菜单（并发去重 + 网络优先 + 缓存兜底）
 *
 * 策略：
 *   1. 每次应用初始化都请求 `/v2/user/menu`，避免菜单结构或角色授权调整后长期命中旧缓存；
 *   2. 同一批并发调用复用进行中的请求，避免登录/导航重复拉取；
 *   3. 请求成功且返回非空数组时写回用户级缓存；请求失败时回退最近一次成功缓存；
 *   4. 确认无菜单的 `[]` 不写缓存，角色后续被授权菜单时下次启动即可生效。
 * 登出 / 强制重登时由 clearAuthCache() 静默清除缓存，避免跨账号串数据。
 */
let menuRequestPromise: Promise<ApiResult<unknown[]>> | null = null;

export function getMenu(params?: Record<string, unknown>): Promise<ApiResult<unknown[]>> {
  if (menuRequestPromise) {
    return menuRequestPromise;
  }
  menuRequestPromise = (async () => {
    try {
      const req = getApiHttp()
        .get(getConfig().url.menu)
        // 远程菜单在路由守卫/启动期灌入时调用，同样不能吃满全局 30s
        .timeout(BOOT_MENU_TIMEOUT)
        .retry(false);
      if (params) {
        req.query(params);
      }
      const res = await req.then<ApiResult<unknown[]>>((r) => r.data);
      const ok = (res as unknown as { success?: boolean; ok?: boolean })?.success;
      if (ok !== false && Array.isArray(res?.data) && res.data.length > 0) {
        setMenuCache(res.data);
      }
      return res;
    } catch (error) {
      const cached = getMenuCache();
      if (cached) {
        log.warn("[api] 远程菜单请求失败，已回退本地缓存", error);
        return { data: cached };
      }
      throw error;
    } finally {
      // promise 只用于「同一批并发请求」去重，settle 后必须释放；
      menuRequestPromise = null;
    }
  })();
  return menuRequestPromise;
}

/** 用户布局结构（对应后端 UserLayout） */
export interface UserLayoutData {
  grid?: string;
  layout?: string;
  theme?: string;
  color?: string;
  component?: string;
  preference?: string;
  [key: string]: unknown;
}

/**
 * 把 UserLayoutData 归一化为本地缓存形状（{ widgets, grid }）。
 *
 * 后端接口返回的是 UserLayoutData（layout 为 JSON 字符串），
 * 而 useHomeLayout 读取缓存时使用 normalize() 期望 { widgets, grid } 结构，
 * 若直接把 UserLayoutData 原样写入缓存，刷新后布局会被解析为空 → 组件丢失。
 *
 * 供 @repo/core 内部（getLayout / saveLayout 写回缓存）与
 * @repo/theme 的 useHomeLayout（fromUserLayout 解析）共用，避免重复的 JSON.parse。
 */
export function toLayoutCacheShape(
  data: UserLayoutData | null | undefined,
): Record<string, unknown> | null {
  if (!data) return null;
  if (typeof data.layout === "string" && data.layout.trim()) {
    try {
      const parsed = JSON.parse(data.layout) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

/**
 * 获取当前用户布局（cache-aside：先读 storage 缓存，没有再请求并写回）
 */
export async function getLayout(options?: { fresh?: boolean }) {
  // 整行合并保存前必须取服务器原始行，工作台缓存只有 widgets/grid。
  const cached = options?.fresh ? null : getLayoutCache();
  if (cached) {
    return { data: cached };
  }
  const res = await getApiHttp()
    .get(getConfig().url.layout)
    .then<ApiResult<UserLayoutData>>((r) => r.data);
  if (Http.isSuccessful(res) && res?.data) {
    const shape = toLayoutCacheShape(res.data);
    if (shape) {
      setLayoutCache(shape as never);
    }
  }
  return res;
}

/** 保存当前用户布局（成功后同步写回缓存） */
export function saveLayout(data: UserLayoutData) {
  return getApiHttp()
    .put(getConfig().url.layout)
    .data(data)
    .then<ApiResult<UserLayoutData>>((response) => {
      const result = response.data as ApiResult<UserLayoutData>;
      if (Http.isSuccessful(result) && result?.data) {
        const shape = toLayoutCacheShape(result.data);
        if (shape) {
          setLayoutCache(shape as never);
        }
      }
      return result;
    });
}

export * from "./stationMessage";
export * from "./backendProbe";
export * from "./capability";
export * from "./exchangeRate";
export * from "./weather";
export * from "./typhoon";
export * from "./holiday";
export * from "./apmAlerts";
