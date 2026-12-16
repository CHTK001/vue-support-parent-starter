/**
 * createApp —— 链式装配应用基础上下文
 *
 * 每一层都是独立异步阶段，按依赖顺序嵌套组合，任一层失败有独立降级策略：
 *   ① loadCrypto        → wasm 加密模块（失败：抛 SystemException，链路中断）
 *   ② loadAppConfig     → app.yaml 加载并合并（失败：默认值，链路继续）
 *   ③ buildStorage      → 带命名空间/加密的 storage（复用 ① 的 crypto）
 *   ④ buildToken        → 令牌管理器（复用 ② 的 token 配置）
 *   ⑤ buildHttp         → 加密/签名拦截器 http（复用 ① crypto + ② http 配置）
 *   ⑥ buildRouter       → 路由 + 权限守卫（复用 ② app.openAuth + ④ token）
 *   ⑦ syncPermissions   → 从 storage 同步用户角色/权限（复用 ③）
 *
 * 职责边界：
 *   - 本函数只做「纯逻辑装配」，不涉及 Vue 实例 / 主题应用
 *   - 主题选择与令牌应用由 @repo/app 的主题安装器（resolveThemeInstaller）负责
 *   - Vue 层（实例创建 / 插件注册 / 挂载）由 @repo/app 的 createApp 负责
 *
 * 用法：
 *   const app = await createApp({ appName: "demo" });
 *   app.crypto.sm3(...);  app.config.app.title;  app.storage.set(...);
 */
import { loadCrypto, DEFAULT_CRYPTO_URL, SystemException, type CryptoModule } from "./crypto";
import { installWasmCryptoBridge } from "./crypto/bridge";
import {
  loadConfig,
  getConfig,
  upgrade,
  restoreUserConfig,
  resolveHttpShowLoading,
  type AppConfig,
  type DeepPartial,
} from "@repo/config";
import {
  browserLocalStorage,
  createStorage,
  type StorageWrapper,
} from "@repo/utils";
import { initScriptCache } from "@repo/utils";
import { syncUserPerm, USER_INFO_KEY } from "./permission";
import { createTokenManager, type TokenManager } from "./token";
import { setupHttpCryptoInterceptor } from "./httpCrypto";
import {
  createHttp,
  setDefaultHttpInstance,
  log,
  getUserInfo,
  setMenuCache,
  setLayoutCache,
  type Http,
} from "@repo/utils";
import { createAppRouter, setRouter, type RemoteRoutesLoader } from "./router";
import { startLoading, doneLoading } from "./progress";
import {
  setApiHttp,
  probeBackend,
  WEATHER_OVERVIEW_PATH,
  LOCATION_RESOLVE_PATH,
  TYPHOON_ACTIVE_PATH,
} from "./api";
import { setAppStorage } from "./storage";
import { initGlobalTimer, destroyGlobalTimer } from "@repo/work";
import { installAntiDebug, uninstallAntiDebug, refreshAntiDebug } from "./security/antiDebug";
import { bindConfigHotReload, onConfigHotReload, loadDefaultSetting, refreshHttpCodecSetting } from "./setting";
import { applyGlobalWatermark } from "./directives/waterMarker";
import {
  initGlobalSocketService,
  closeGlobalSocketService,
  setSocketTokenProvider,
  getGlobalSocketConfig,
} from "./socket";
import { SystemTopics } from "./socket/socketTopics";
import type { RouteConfigsTable } from "./router/types";
import { installErrorMonitor, flushErrorMonitor } from "./monitor";

export interface CreateAppOptions {
  /** 应用名，对应 apps/{appName}/app.yaml；缺省 "default" */
  appName?: string;
  /** app.yaml 的完整 URL；缺省自动拼接 apps/{appName}/app.yaml */
  configUrl?: string;
  /** wasm 加密模块 URL；缺省走默认路径 */
  cryptoUrl?: string;
  /** 自定义加密模块加载器（测试或自定义集成时传入） */
  cryptoLoader?: () => Promise<CryptoModule>;
  /** 资源基础路径（部署到子路径时用），缺省 "" */
  baseUrl?: string;
  /** 静态路由表（业务模块传入，如 spider 路由） */
  routes?: RouteConfigsTable[];
  /** 路由创建后的扩展钩子 */
  setupRouter?: (router: ReturnType<typeof createAppRouter>) => void | Promise<void>;
  /** 远程路由加载器（覆盖默认 initAuthRouter） */
  loadRemoteRoutes?: RemoteRoutesLoader;
  /** 路由模式（history / hash），默认 hash */
  routerMode?: "history" | "hash";
  /**
   * 代码级默认配置（优先级最低的一层），透传给 loadConfig。
   *
   * <p>用于让应用在 {@code main.ts} 里声明自身默认，例如分组导航：</p>
   *
   * <pre>{@code
   * await createContextApp({ appName: "xxx", defaults: { menu: { collapseSingleChild: true } } })
   * }</pre>
   *
   * <p>app.example.yaml / app.yaml / app.{env}.yaml / 远程配置 / 环境变量仍会覆盖它。</p>
   */
  defaults?: DeepPartial<AppConfig>;
}

/** createApp 完成后的应用上下文 */
export interface AppContext {
  appName: string;
  /** 加密模块（wasm） */
  crypto: CryptoModule;
  /** 统一配置（app.yaml 合并默认值后的结果） */
  config: AppConfig;
  /** 带命名空间（storageKey）的 storage 实例，用于持久化 */
  storage: StorageWrapper;
  /** 令牌管理器（token 存储 + 定时刷新） */
  token: TokenManager;
  /** 已接入加密/签名拦截器的 http 客户端 */
  http: Http;
  /** 应用路由（含权限守卫） */
  router: ReturnType<typeof createAppRouter>;
  /** 卸载安全防护（反调试等）的函数，应用销毁时调用 */
  disposeSecurity: () => void;
  /** 卸载 Socket 连接（全局实例），应用销毁时调用 */
  disposeSocket: () => void;
  /** wasm 加密不可用且按 `app.cryptoOptional` 降级启动时为 true（加密未启用，仅验收/弱设备） */
  cryptoDegraded?: boolean;
}

/**
 * 链式装配应用基础上下文
 * @throws SystemException 第①步失败时
 */
export async function createApp(options: CreateAppOptions = {}): Promise<AppContext> {
  const baseUrl = options.baseUrl ?? "";
  const appName = options.appName ?? "default";

  // ①② 并行发起：wasm 加密模块的下载/编译与配置拉取互不依赖；
  // 用户配置恢复还依赖 wasm 加密桥，须等两支就绪后再读取加密 storage。
  log.info("createApp", "①② loadCrypto ‖ loadConfig...");
  const cryptoTask = loadCrypto({
    url: options.cryptoUrl,
    loader: options.cryptoLoader,
  });
  const configTask = loadConfig({
    appName,
    baseUrl,
    configUrl: options.configUrl,
    defaults: options.defaults,
  });
  // ⑥ 的远程路由加载器（动态 import @repo/pinia）同样提前并行预取，
  // 不再等整个装配链走到 ⑥ 步才发起模块请求。
  const remoteLoaderTask = options.loadRemoteRoutes
    ? Promise.resolve(options.loadRemoteRoutes)
    : getRemoteRouteLoader();
  // 任一支先失败时，另一支的 rejection 也要有人接住，避免 unhandled rejection；
  // 下方按支结算，配置失败仍抛首个原因，与原串行版本的中断语义一致。
  cryptoTask.catch(() => {});
  configTask.catch(() => {});
  const [cryptoResult, configResult] = await Promise.allSettled([cryptoTask, configTask]);
  if (configResult.status === "rejected") {
    throw configResult.reason;
  }
  const config = configResult.value;
  // app.cryptoOptional=true（默认 false）时允许 wasm 不可用仍启动：仅供验收/弱设备环境，
  // 降级为「关闭存储加密与请求加密/签名」，页面角标提示加密未启用。
  let crypto: CryptoModule;
  let cryptoDegraded = false;
  if (cryptoResult.status === "fulfilled") {
    crypto = cryptoResult.value;
    // 把 wasm 加密实现注入 utils 的加密桥：此后 codec/aes/queryCrypto 等模块
    // 的加解密全部走 wasm（必须在 buildStorage 之前，storage 首次加密就会用到）。
    // 同时把 wasm 脚本 URL 交给桥：离线 Worker 需要独立加载同一份算法。
    installWasmCryptoBridge(crypto, options.cryptoUrl ?? DEFAULT_CRYPTO_URL);
  } else if (config.app?.cryptoOptional === true) {
    log.warn("createApp", "wasm 加密不可用，按 app.cryptoOptional 降级启动（加密未启用）");
    crypto = createUnavailableCrypto(cryptoResult.reason);
    cryptoDegraded = true;
    disableEncryption(config);
    showCryptoDegradedNotice();
  } else {
    throw cryptoResult.reason;
  }
  // 配置就绪后固定脚本缓存库名：wasm 与配置并行启动时，首次取脚本可能先落到默认库；
  // 这里切到应用真实 systemCode，后续主线与离线 Worker 共用同一脚本库。
  initScriptCache(config.app?.systemCode);
  await restoreUserConfig();

  log.info("createApp", "③ buildStorage...");
  const storage = buildStorage(crypto, config);
  setAppStorage(storage);

  log.info("createApp", "④ createTokenManager...");
  const token = createTokenManager(storage, config.token);
  token.start();

  log.info("createApp", "⑤ buildHttp...");
  const http = buildHttp(crypto, config);
  setApiHttp(http);
  setDefaultHttpInstance(http.getInstance());

  log.info("createApp", "⑥ createAppRouter...");
  const remoteLoader = await remoteLoaderTask;
  /**
   * 路由级进度条闸门。
   *
   * <p>顶部条只服务「切换菜单 / 打开页面」这一件事：路由守卫开始时点亮、导航结束收起。
   * HTTP 请求默认不再驱动它（http.showLoading 缺省 false），筛选/刷新/轮询这类静默请求
   * 由页面自己的加载动画承担，避免顶栏被反复拉满。</p>
   *
   * <p>用布尔闸门而不是直接 start/done：重定向、导航取消、onError 可能让钩子多触发一次，
   * 裸调会与在途的 `.loading(true)` 请求共用引用计数，把计数减穿（表现为请求没完顶栏就没了）。
   * 闸门保证「一次导航只占一个计数」。</p>
   */
  let routeLoading = false;
  const router = createAppRouter({
    routes: options.routes,
    mode: options.routerMode ?? "hash",
    getAccessToken: () => token.getAccessToken(),
    loadRemoteRoutes: remoteLoader,
    setup: options.setupRouter,
    hooks: {
      onBeforeEach: () => {
        if (routeLoading) return;
        routeLoading = true;
        startLoading();
      },
      onAfterEach: () => {
        if (!routeLoading) return;
        routeLoading = false;
        doneLoading();
      },
      onError: () => {
        if (!routeLoading) return;
        routeLoading = false;
        doneLoading();
      },
    },
  });
  setRouter(router);

  log.info("createApp", "⑦ syncUserPerm...");
  syncUserPerm(storage.get(USER_INFO_KEY));

  log.info("createApp", "⑧ installAntiDebug...");
  const disposeSecurity = installAntiDebug();

  // ⑧.1 全局异常监控（由 config.monitor.enable 控制，Worker 去重/批量缓冲，reportUrl 上报服务端）
  const disposeMonitor = installErrorMonitor();

  log.info("createApp", "⑨ bindConfigHotReload...");
  bindConfigHotReload();
  // ⑩ 启动期配置补拉：默认设置（内部 3s 超时）与 codec 运行时（内部 5s 超时）
  // 互相独立，并行发起把原本两段串行等待压成「最慢一个」；两者失败都只降级
  // （回落本地 app.yaml / 保持当前 codec 状态），不会中断装配，也不会拖住挂载。
  //
  // ⑩.1 已登录会话的整页刷新也要恢复 codec 运行时：CodecRequestOpen/type/公钥
  // 只在登录成功与配置版本热更新两条路径上应用，整页刷新后模块态归零，
  // 已开启的请求加密会静默退化为明文；这里按当前登录态补拉一次（未登录时内部直接跳过）。
  const bootSettingTasks: Promise<unknown>[] = [refreshHttpCodecSetting()];
  if (config.config?.enable !== false && config.url?.setting) {
    log.info("createApp", "⑩ loadDefaultSetting...");
    bootSettingTasks.push(loadDefaultSetting());
  }
  await Promise.allSettled(bootSettingTasks);
  setSocketTokenProvider(() => token.getAccessToken());
  /** 当前生效的 socket 连接配置签名：仅配置真正变化时才重建连接 */
  const socketConfigSignature = (): string => {
    try {
      const resolved = getGlobalSocketConfig();
      const s = getConfig().socket || {};
      return JSON.stringify({
        enable: s.enable,
        protocol: resolved.protocol,
        urls: resolved.urls,
        context: resolved.context,
        path: s.path,
        transports: s.transports,
      });
    } catch {
      return "";
    }
  };
  let lastSocketSignature = socketConfigSignature();
  const disposeSocket = initGlobalSocket(() => config.socket.enable);
  const disposeHotReload = onConfigHotReload(() => {
    refreshAntiDebug();
    applyGlobalWatermark();
    // 后端 Setting 变更 socket 字段后重建连接（enable/protocol/urls 变化均生效）。
    // 登录等配置热重载会连续触发多次而 socket 字段并未变化——若无条件重建，
    // 旧实例被 close 后视图侧的订阅全部失效，新实例还要重连，期间实时数据断流。
    const signature = socketConfigSignature();
    if (signature === lastSocketSignature) {
      return;
    }
    lastSocketSignature = signature;
    initGlobalSocket(() => config.socket.enable);
  });

  // ⑩ 全局定时器：系统启动注册一个，后续组件统一通过 getGlobalTimer() 复用
  // （Worker 独立线程每秒推送，不受主线程 setInterval 节流影响）
  initGlobalTimer(config.other?.timer?.zones ?? []);

  // ⑪ 顶栏天气/台风：启动期预热后台能力探测（HEAD），组件挂载时直接复用探测结果，
  // 不必串行等待「探测 → 取数」两次往返
  warmHeaderCapabilityProbes(config);

  return {
    appName,
    crypto,
    config,
    storage,
    token,
    http,
    router,
    cryptoDegraded,
    disposeSecurity: () => {
      disposeSecurity();
      disposeMonitor();
      disposeHotReload();
      disposeSocket();
      destroyGlobalTimer();
    },
    disposeSocket,
  };
}

/** 反调试热更新：配置变更（setConfig）后调用，按需安装/卸载 */
export function refreshSecurity(): void {
  refreshAntiDebug();
}

/**
 * 预热顶栏天气/台风的后台能力探测（HEAD）。
 *
 * 探测结果由 probeBackend 按路径缓存 10 分钟，组件挂载时直接命中；
 * 这里只提前发起，失败不影响启动（探测内部已吞掉异常并回落三方）。
 */
function warmHeaderCapabilityProbes(config: AppConfig): void {
  const other = config.other;
  // 声明的 items 白名单优先：没列出的条目根本不会渲染，更不该为它发探测
  const declared = Array.isArray(other?.toolbar?.items) ? other.toolbar.items : [];
  const listed = (key: string): boolean =>
    declared.length === 0 ||
    declared.some((item) => String(item?.key ?? "") === key && item?.visible !== false);
  if (other?.toolbar?.weather && other?.weather?.enable !== false && listed("weather")) {
    void probeBackend(WEATHER_OVERVIEW_PATH);
    void probeBackend(LOCATION_RESOLVE_PATH);
  }
  if (other?.toolbar?.typhoon && listed("typhoon")) {
    // 详情接口与列表同属一个后台控制器，探测列表即可
    void probeBackend(TYPHOON_ACTIVE_PATH);
  }
}

/**
 * 初始化全局 Socket 连接（读取 config.socket）。
 *
 * enable=false 时关闭已有连接并返回空操作；enable=true 时按配置协议
 * 创建连接，并订阅配置热重载主题（system:config:update/version），
 * 收到版本号后调用 upgrade() 触发配置重新拉取。
 *
 * @param shouldEnable 是否启用（每次调用重新评估，默认读 config.socket.enable）
 * @returns 卸载函数
 */
function initGlobalSocket(shouldEnable?: () => boolean): () => void {
  const enabled = shouldEnable?.() ?? getConfig().socket.enable;

  if (!enabled) {
    closeGlobalSocketService();
    return () => closeGlobalSocketService();
  }

  const globalConfig = getGlobalSocketConfig();
  if (!globalConfig.urls.length) {
    log.warn("[createApp] socket.enable=true 但未解析到可用地址，跳过连接");
    return () => closeGlobalSocketService();
  }

  const service = initGlobalSocketService({
    protocol: globalConfig.protocol,
    urls: globalConfig.urls,
    context: globalConfig.context,
    path: getConfig().socket.path,
    query: getConfig().socket.query,
    autoConnect: getConfig().socket.autoConnect,
    reconnection: getConfig().socket.reconnection,
    reconnectionAttempts: getConfig().socket.reconnectionAttempts,
    reconnectionDelay: getConfig().socket.reconnectionDelay,
    heartbeatInterval: getConfig().socket.heartbeatInterval,
    transports: getConfig().socket.transports,
  });

  // 配置热重载联动：收到后端 socket 推送的版本号 → upgrade() 触发重新拉取
  const applyVersion = (data: unknown): void => {
    const record = (data ?? {}) as { version?: unknown; data?: unknown };
    const nested = (record.data ?? {}) as { version?: unknown };
    const version =
      typeof record.version === "string"
        ? record.version
        : typeof nested.version === "string"
          ? nested.version
          : undefined;
    if (version) {
      upgrade(version);
    }
  };
  service.on(SystemTopics.CONFIG.UPDATE, applyVersion);
  service.on(SystemTopics.CONFIG.VERSION, applyVersion);

  return () => closeGlobalSocketService();
}

export { installAntiDebug, uninstallAntiDebug, refreshAntiDebug } from "./security/antiDebug";

/**
 * 解析当前登录 userId（未登录 / 解析失败 → "anonymous"）
 *
 * 直接读 localStorage 原始 key "userInfo"（与 @repo/config.getStorageKey 内部实现一致），
 * 不反向依赖 @repo/utils 避免循环。
 */
function resolveUserId(): string {
  if (typeof window === "undefined") return "anonymous";
  try {
    const data = getUserInfo() as { userId?: string | number } | null;
    if (!data) return "anonymous";
    const id = data?.userId;
    if (id === undefined || id === null || id === "") return "anonymous";
    return String(id);
  } catch {
    return "anonymous";
  }
}

/**
 * wasm 不可用时的占位实现：任何加解密调用都显式抛错，避免静默返回明文。
 *
 * <p>仅在 {@code app.cryptoOptional=true} 的降级模式下使用，且此时所有加密开关已被
 * {@link disableEncryption} 关闭（存储加密 / 请求加密 / 签名 / codec），正常路径不会调用到它。</p>
 */
function createUnavailableCrypto(cause: unknown): CryptoModule {
  const reason = cause instanceof Error ? cause.message : String(cause);
  return new Proxy({} as CryptoModule, {
    get(_target, prop) {
      if (prop === "then" || typeof prop !== "string") return undefined;
      return () => {
        throw new Error(`加密不可用（wasm 未加载）：${prop}；原因：${reason}`);
      };
    },
  });
}

/** 降级模式下关闭全部加密相关开关：存储加密、请求加密、签名、codec 与离线落盘加密 */
function disableEncryption(config: AppConfig): void {
  if (config.storage) config.storage.encode = false;
  if (config.http) {
    config.http.encrypt = false;
    config.http.sign = false;
    config.http.requestCodec = undefined;
    if (config.http.offline) config.http.offline.encrypt = false;
  }
}

/** 降级提示角标：只提示一次，可手动关闭；不依赖任何 UI 框架，避免降级路径再引入依赖 */
function showCryptoDegradedNotice(): void {
  if (typeof document === "undefined" || document.getElementById("crypto-degraded-notice")) return;
  const el = document.createElement("div");
  el.id = "crypto-degraded-notice";
  el.setAttribute("role", "status");
  el.textContent = "加密未启用（wasm 不可用，当前为验收/降级模式）";
  el.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483000;padding:8px 12px;border-radius:8px;" +
    "font:12px/1.5 system-ui,sans-serif;background:#fdf6ec;color:#8a6d3b;border:1px solid #f0d9a8;" +
    "box-shadow:0 2px 8px rgba(0,0,0,.12);cursor:pointer";
  el.title = "点击关闭";
  el.addEventListener("click", () => el.remove());
  const attach = () => document.body?.appendChild(el);
  if (document.body) attach();
  else document.addEventListener("DOMContentLoaded", attach, { once: true });
}

/** ④ storage：命名空间前缀；加解密由 StorageWrapper 内部实时从 config.storage 读取（见 @repo/utils storage.ts） */
function buildStorage(_crypto: CryptoModule, config: AppConfig): StorageWrapper {
  return createStorage(browserLocalStorage, {
    prefix: config.storage.prefix || config.app.systemCode || "system",
    noPrefixKeys: config.storage.noPrefixKeys,
    userScopeKeys: config.storage.userScopeKeys,
    resolveUserId,
  });
}

/** ⑥ HTTP 客户端：加密/签名拦截器，用户始终操作标准 axios 请求对象 */
function buildHttp(crypto: CryptoModule, config: AppConfig): Http {
  const httpInstance = setupHttpCryptoInterceptor({
    crypto,
    encrypt: config.http.encrypt,
    sign: config.http.sign,
    signSecret: config.http.signSecret,
    // 归一化：yaml 里可能写成 { enable: false }，直接透传会让「非空对象」恒为真，
    // 关不掉顶部条。缺省（含未配置）按 false 处理：请求默认静默。
    showLoading: resolveHttpShowLoading(config.http.showLoading),
    retryCount: config.http.retryCount,
    retryDelay: config.http.retryDelay,
    requestCodec: config.http.requestCodec,
  });
  return createHttp({ instance: httpInstance });
}

/**
 * 默认远程路由加载器：动态导入 @repo/pinia 的 initAuthRouter
 * 使用运行时 import 避免 @repo/core 静态依赖 @repo/pinia 导致的循环导入。
 */
async function getRemoteRouteLoader() {
  try {
    // @ts-ignore 运行时动态加载，避免 @repo/core 静态依赖 @repo/pinia 导致循环导入
    const mod = await import("@repo/pinia");
    return (mod as any).initAuthRouter as ((router: any) => Promise<void>) | undefined;
  } catch {
    return undefined;
  }
}
