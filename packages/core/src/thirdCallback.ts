/**
 * 三方登录回跳参数启动期快照
 *
 * <p><b>为什么必须在启动期捕获：</b>三方回调由后端 302 到前端
 * {@code origin + pathname}（如 {@code http://host/?redirectParam=...&thirdMsg=...}）。
 * history 模式下初始导航是 {@code /}，路由守卫发现无 token 会
 * {@code return { path: loginPath, replace: true }} —— <b>不携带 query</b>，
 * 等登录组件 onMounted 时 {@code route.query} 与 {@code location.search}
 * 都已被改写清空，参数永远拿不到。因此在模块求值期（ES import 早于
 * createApp / 首次导航）就把参数快照下来，一次性取用。</p>
 *
 * <p>同时兼容 hash 模式：参数可能落在 {@code #/login?xxx} 的 hash query 内，
 * 两处合并解析，先到先得。</p>
 *
 * @since 2026/10/07
 * @author CH
 */

/** 三方回跳参数快照 */
export interface ThirdCallbackParams {
  /** 回调签发的一次性换票凭证（登录成功路径） */
  redirectParam: string;
  /** 回调签发的一次性待绑定凭证（未绑定路径，凭它进绑定页完成账密核验） */
  bindToken: string;
  /** 回调错误提示（失败路径，跨域回跳 flash 必丢，query 才活着） */
  thirdMsg: string;
  /** 登录成功后的跳转目标（可选） */
  redirect: string;
  /** 弹出式 OAuth 流程标识，用于把回调结果交还发起页 */
  oauthPopupId: string;
}

/** 弹出式 OAuth 回调在同源页面间转交的 BroadcastChannel 名称前缀 */
export const THIRD_PARTY_POPUP_CHANNEL_PREFIX = "third-party-oauth:";

/** 弹出式 OAuth 回调从授权页派发给登录表单的同源事件名 */
export const THIRD_PARTY_POPUP_CALLBACK_EVENT = "third-party-oauth-callback";

function emptyParams(): ThirdCallbackParams {
  return { redirectParam: "", bindToken: "", thirdMsg: "", redirect: "", oauthPopupId: "" };
}

function capture(): ThirdCallbackParams {
  if (typeof window === "undefined") {
    return emptyParams();
  }
  const captured = emptyParams();
  try {
    const merged = new URLSearchParams(window.location.search);
    // hash 模式：#/path?a=b 的 query 不在 location.search 里，需单独解析
    const hash = window.location.hash;
    const idx = hash.indexOf("?");
    if (idx >= 0) {
      new URLSearchParams(hash.slice(idx + 1)).forEach((value, key) => {
        if (!merged.has(key)) merged.set(key, value);
      });
    }
    captured.redirectParam = merged.get("redirectParam") || "";
    captured.bindToken = merged.get("bindToken") || "";
    captured.thirdMsg = merged.get("thirdMsg") || "";
    captured.redirect = merged.get("redirect") || "";
    captured.oauthPopupId = merged.get("oauthPopupId") || "";
  } catch {
    // 解析异常按无参数处理，绝不阻断应用启动
  }
  return captured;
}

// 模块求值期立即快照：ES import 链在 main.ts 执行 createApp 之前全部完成，
// 早于路由守卫的任何 replace 改写。
const initialSnapshot = capture();

/**
 * OAuth 弹窗回到应用域后立即把回调交还发起页。
 * 模块求值阶段早于路由守卫，避免 history 跳转或个人中心路由重定向丢失回调参数。
 */
function relayPopupCallback(params: ThirdCallbackParams): boolean {
  if (!params.oauthPopupId || typeof window === "undefined") return false;
  const message = {
    type: THIRD_PARTY_POPUP_CALLBACK_EVENT,
    popupId: params.oauthPopupId,
    callback: {
      redirectParam: params.redirectParam,
      bindToken: params.bindToken,
      thirdMsg: params.thirdMsg,
      redirect: params.redirect,
    },
  };
  let delivered = false;
  try {
    const channel = new BroadcastChannel(`${THIRD_PARTY_POPUP_CHANNEL_PREFIX}${params.oauthPopupId}`);
    channel.postMessage(message);
    channel.close();
    delivered = true;
  } catch {
    // window.opener 作为不支持 BroadcastChannel 浏览器的后备通道。
  }
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(message, window.location.origin);
      delivered = true;
    }
  } catch {
    // OAuth 提供方可能隔离 opener；BroadcastChannel 仍可用。
  }
  if (delivered) {
    window.setTimeout(() => window.close(), 150);
  }
  return delivered;
}

let snapshot: ThirdCallbackParams | null = relayPopupCallback(initialSnapshot) ? null : initialSnapshot;

/**
 * 取出三方回跳参数快照（一次性：首次调用后内部标记为已消费）
 *
 * <p>调用方消费后应自行用 router.replace 剥离 URL 上的残留参数，
 * 避免用户刷新页面时重复提示或重放凭证。</p>
 *
 * @returns 三方回跳参数，无参数时各字段为空串
 */
export function takeThirdCallbackParams(): ThirdCallbackParams {
  const value = snapshot ?? emptyParams();
  snapshot = null;
  return value;
}

/** 三方回跳参数在 location.search 中的键名 */
const THIRD_CALLBACK_SEARCH_KEYS = ["redirectParam", "bindToken", "thirdMsg", "redirect", "oauthPopupId"];

/**
 * 从 location.search 剥离三方回跳参数（不影响路由与历史状态）
 *
 * <p>hash 模式下这些参数落在 {@code location.search}（router 管不到的区域），
 * 消费完成后由调用方调用，避免一次性凭证残留在地址栏与浏览器历史中。</p>
 */
export function clearThirdCallbackSearchParams(): void {
  if (typeof window === "undefined") return;
  const search = window.location.search;
  if (!search || !THIRD_CALLBACK_SEARCH_KEYS.some(key => search.includes(`${key}=`))) return;
  try {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.hash);
  } catch {
    // 剥离失败不阻断主流程
  }
}

/**
 * 预览三方回跳参数（不消费，供测试与调试使用）
 *
 * @returns 三方回跳参数副本
 */
export function peekThirdCallbackParams(): ThirdCallbackParams {
  return { ...(snapshot ?? emptyParams()) };
}
