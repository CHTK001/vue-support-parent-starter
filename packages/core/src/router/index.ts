/**
 * 路由创建器 —— 三模式（静态 / 模块 / 远程）统一装配
 *
 * 路由来源由 config.route.mode 决定：
 *   - static：业务路由全部由代码提供（routes 参数），无远程加载
 *   - module：按 config.route.modulePaths 装配本地页面模块路由（路由表由业务侧传入）
 *   - remote：布局/基础路由静态注册，业务路由由 loadRemoteRoutes 动态注册到 layout 下
 *
 * 用法：
 *   const router = createAppRouter({
 *     layoutRoutes: [...登录页/布局/错误页],
 *     routes: [...业务路由],
 *     getAccessToken: () => token.getAccessToken(),
 *     loadRemoteRoutes: async (router) => { ...addRoute 到 layout },
 *     hooks: { onBeforeEach: () => startLoading(), onAfterEach: () => doneLoading() },
 *   });
 *
 * 注意：进度条请用 @repo/core 的引用计数版本 startLoading/doneLoading（见 progress.ts），
 * 勿直接用 nprogress.start/done，避免并发请求下进度条提前隐藏或悬挂。
 */
/// <reference types="vite/client" />
import {
  createRouter,
  createWebHistory,
  createWebHashHistory,
  parseQuery as parseQueryRaw,
  stringifyQuery as stringifyQueryRaw,
  type LocationQuery,
  type LocationQueryRaw,
  type RouteLocationRaw,
  type RouteRecordRaw,
} from "vue-router";
import { getConfig } from "@repo/config";
import {
  setupRouterGuard,
  type TokenProvider,
  type RemoteRoutesLoader,
  type RouterGuardHooks,
} from "./guard";
import type { RouteConfigsTable } from "./types";
import {
  decodeQueryObject,
  encodeQueryObject,
  DEFAULT_QUERY_PLAIN_KEYS,
  log,
} from "@repo/utils";
import {
  hasBaseRoutes,
  buildBaseRoutes,
  resolveThemeBaseRoutes,
  type ThemeBaseComponents,
} from "./themeBridge";

/** 创建路由选项 */
export interface CreateAppRouterOptions {
  /** 布局/基础路由（登录页、Layout、错误页等），始终注册 */
  layoutRoutes?: RouteConfigsTable[];
  /** 本地业务静态路由（static / module 模式使用；remote+mergeLocalMenu 时也注册） */
  routes?: RouteConfigsTable[];
  /** 默认路由（fallback 404 等） */
  fallback?: RouteConfigsTable[];
  /** 路由模式（history / hash），默认 hash */
  mode?: "history" | "hash";
  /** 获取 accessToken 的函数（守卫用） */
  getAccessToken?: TokenProvider;
  /** 动态路由挂载的父路由名（默认 layout） */
  layoutName?: string;
  /** 远程路由加载器（remote 模式：守卫发现目标路由缺失时调用） */
  loadRemoteRoutes?: RemoteRoutesLoader;
  /** 守卫扩展钩子（进度条 / 标题 / 自定义校验） */
  hooks?: RouterGuardHooks;
  /** 路由创建后的额外配置钩子 */
  setup?: (router: ReturnType<typeof createAppRouter>) => void | Promise<void>;
  /**
   * 布局路由解析器：layoutRoutes 未提供时按 themeId 收敛 home/login 骨架。
   * 缺省按 getConfig().other.themeId 从 @repo/theme 动态解析。
   */
  resolveBaseRoutes?: () => Promise<ThemeBaseComponents | undefined>;
}

/** 全局默认路由（404 兜底） */
const defaultFallback: RouteConfigsTable[] = [
  {
    path: "/:pathMatch(.*)*",
    name: "NotFound",
    redirect: "/404",
  },
];

/** 创建应用路由实例 */
export function createAppRouter(options: CreateAppRouterOptions = {}) {
  const {
    layoutRoutes = [],
    routes = [],
    fallback = defaultFallback,
    mode = "hash",
    resolveBaseRoutes,
  } = options;
  const config = getConfig();
  const routeConfig = config.route;

  // 地址栏查询参数加密（route.queryCrypto，缺省开启）：
  // - parseQuery：解析地址栏时解密，页面读 route.query 永远拿明文；
  // - stringifyQuery：router.push / RouterLink / resolve 生成地址时加密，
  //   地址栏（含分享、新窗口深链）里只出现 enc1~<hex> 密文；
  // - 旧明文链接不带前缀，解密时原样返回，天然兼容。
  const queryCryptoConfig = routeConfig.queryCrypto;
  const queryCryptoEnabled = queryCryptoConfig?.enabled !== false;
  const queryCryptoOptions = {
    key: queryCryptoConfig?.key,
    plainKeys: queryCryptoConfig?.plainKeys?.length
      ? [...DEFAULT_QUERY_PLAIN_KEYS, ...queryCryptoConfig.plainKeys]
      : undefined,
  };

  // 三模式装配（+ all=本地+远程合并）：
  // - remote 且不合并本地菜单时，业务路由交给 loadRemoteRoutes 动态注册
  // all 模式：保留本地业务路由，同时允许远程路由动态注册
  const businessRoutes =
    routeConfig.mode === "remote" && !routeConfig.mergeLocalMenu ? [] : routes;

  // 布局路由：业务已提供则用业务；否则后续按 themeId 收敛（见 ensureBaseRoutes）
  const initialLayoutRoutes = layoutRoutes;

  const router = createRouter({
    // hash 模式必须显式传 base。默认 createWebHashHistory() 会把打开时的 pathname
    // （如 /login）当成 hash base，后续路由就变成 /login#/collect/datasource/list。
    history:
      mode === "hash"
        ? createWebHashHistory(import.meta.env.BASE_URL || "/")
        : createWebHistory(import.meta.env.BASE_URL),
    routes: [...initialLayoutRoutes, ...businessRoutes, ...fallback] as RouteRecordRaw[],
    scrollBehavior: () => ({ left: 0, top: 0 }),
    // 查询参数加解密收口：见上方 queryCryptoEnabled 注释
    ...(queryCryptoEnabled
      ? {
          parseQuery: (search: string): LocationQuery =>
            decodeQueryObject(parseQueryRaw(search), queryCryptoOptions) as LocationQuery,
          stringifyQuery: (query?: LocationQueryRaw): string =>
            stringifyQueryRaw(encodeQueryObject(query ?? {}, queryCryptoOptions)),
        }
      : {}),
  });

  // 字符串 location 的 query 收口：vue-router 对字符串 location 由 parseURL 直接拼
  // fullPath（`path + searchString + hash`，原样保留 query 字符串），**不会调用
  // stringifyQuery**。于是 router.push("/projects?releaseId=5") 会把明文写进地址栏，
  // 绕过上面的地址栏加密。转成 { path, query, hash } 后走对象分支，fullPath 由
  // stringifyQuery 重新生成，业务参数才会被加密；query 在解析回来时仍解密为明文。
  // 不含 query、或 query 出现在 hash 之后的字符串原样返回（与 vue-router 解析一致）。
  if (queryCryptoEnabled) {
    const normalizeQueryLocation = (to: unknown): unknown => {
      if (typeof to === "string") {
        const hashPos = to.indexOf("#");
        const searchPos = to.indexOf("?");
        if (searchPos < 0 || (hashPos >= 0 && searchPos > hashPos)) return to;
        const search = to.slice(searchPos + 1, hashPos < 0 ? undefined : hashPos);
        if (!search) return to;
        return {
          path: to.slice(0, searchPos) || "/",
          query: parseQueryRaw(search),
          hash: hashPos < 0 ? "" : to.slice(hashPos),
        };
      }
      // 对象形态 { path: "/projects?releaseId=5" }：vue-router 只用 path 匹配路由，
      // query 取自 rawLocation.query（undefined），path 内嵌的 query 会被整段丢弃。
      if (to && typeof to === "object" && typeof (to as { path?: unknown }).path === "string") {
        const raw = to as { path: string; query?: LocationQueryRaw; hash?: string };
        const hashPos = raw.path.indexOf("#");
        const searchPos = raw.path.indexOf("?");
        if (searchPos < 0 || (hashPos >= 0 && searchPos > hashPos)) return to;
        const search = raw.path.slice(searchPos + 1, hashPos < 0 ? undefined : hashPos);
        if (!search) return to;
        return {
          ...raw,
          path: raw.path.slice(0, searchPos) || "/",
          query: { ...parseQueryRaw(search), ...(raw.query ?? {}) },
          hash: raw.hash || (hashPos < 0 ? "" : raw.path.slice(hashPos)),
        };
      }
      return to;
    };
    const asRaw = (to: unknown) => normalizeQueryLocation(to) as RouteLocationRaw;
    const pushRaw = router.push.bind(router);
    const replaceRaw = router.replace.bind(router);
    const resolveRaw = router.resolve.bind(router);
    router.push = ((to: RouteLocationRaw) => pushRaw(asRaw(to))) as typeof router.push;
    router.replace = ((to: RouteLocationRaw) => replaceRaw(asRaw(to))) as typeof router.replace;
    router.resolve = ((to: RouteLocationRaw, current?: Parameters<typeof resolveRaw>[1]) =>
      resolveRaw(asRaw(to), current)) as typeof router.resolve;

    // 直写 history 的收口：不少页面为了「不触发宿主按 fullPath 重挂载」故意绕开
    // router，用 history.replaceState 直写 hash query（如日志链路 traceId、设备筛选）。
    // 这类直写不会经过 stringifyQuery，是地址栏明文的最后一个缺口：在工厂层统一
    // 拦截 pushState/replaceState，只改写「# 路由段内的 query」，search 段与路径不动；
    // 白名单参数保持明文，与 stringifyQuery 口径一致。vue-router 自己的导航走
    // history 包裹后的 push/replace 并自带已加密的 fullPath，encodeQueryObject
    // 对 enc1~ 前缀幂等，不会二次加密。原始 wrapped 记在闭包里，页面再次写时
    // 仍能读到明文 query（本拦截只改写入参数，不改 location 的读取面）。
    const encryptHashQueryInUrl = (rawUrl: unknown): string | unknown => {
      if (typeof rawUrl !== "string" || !rawUrl) return rawUrl;
      const hashPos = rawUrl.indexOf("#");
      if (hashPos < 0) return rawUrl;
      const hashPart = rawUrl.slice(hashPos + 1);
      const searchPos = hashPart.indexOf("?");
      if (searchPos < 0) return rawUrl;
      const search = hashPart.slice(searchPos + 1);
      if (!search) return rawUrl;
      const encoded = stringifyQueryRaw(encodeQueryObject(parseQueryRaw(search), queryCryptoOptions));
      if (!encoded || encoded === search) return rawUrl;
      return `${rawUrl.slice(0, hashPos + 1 + searchPos)}?${encoded}`;
    };
    if (typeof window !== "undefined" && window.history) {
      const hist = window.history;
      const pushStateRaw = hist.pushState.bind(hist);
      const replaceStateRaw = hist.replaceState.bind(hist);
      hist.pushState = ((state: unknown, title: string, url?: string | URL | null) =>
        pushStateRaw(state, title, url == null ? url : (encryptHashQueryInUrl(String(url)) as string))) as typeof hist.pushState;
      hist.replaceState = ((state: unknown, title: string, url?: string | URL | null) =>
        replaceStateRaw(state, title, url == null ? url : (encryptHashQueryInUrl(String(url)) as string))) as typeof hist.replaceState;
    }

    // 初始深链明文改写：用户粘贴的明文链接（datasourceId=5）先被 parseQuery 解成
    // 明文停在地址栏，直到下一次导航才会被 stringifyQuery 加密。这里启动时把
    // 当前 hash 里的明文业务参数就地改写为密文（replaceState，不新增历史项、
    // 不触发路由重解析）；已是密文或全在白名单时 encryptHashQueryInUrl 原样返回。
    if (mode === "hash" && typeof window !== "undefined" && window.location.hash) {
      const current = window.location.href;
      const encrypted = encryptHashQueryInUrl(current);
      if (typeof encrypted === "string" && encrypted !== current) {
        try {
          window.history.replaceState(window.history.state, "", encrypted);
        } catch {
          // 地址栏被嵌入环境限制时不阻断启动，明文链接仍可正常解析
        }
      }
    }
  }

  // hash 模式启动归一化：把遗留的 pathname（如 /login、/collect/datasource/list）改回 base，
  // 只保留 # 后面的路由。否则地址栏会长期停留在 /login#/xxx，刷新/分享都会带出不正常路径。
  if (mode === "hash" && typeof window !== "undefined") {
    const basePath = new URL(import.meta.env.BASE_URL || "/", window.location.origin).pathname.replace(/\/$/, "");
    const currentPath = window.location.pathname.replace(/\/$/, "");
    if (currentPath !== basePath && window.location.hash) {
      window.history.replaceState(null, "", `${basePath || "/"}${window.location.search || ""}${window.location.hash}`);
    } else if (currentPath !== basePath && !window.location.hash) {
      window.history.replaceState(null, "", `${basePath || "/"}${window.location.search || ""}${window.location.hash || "#/"}`);
    }
  }

  // 基础路由注册就绪标记：业务应用在初始导航前 await（见 waitForBaseRoutes）
  let baseRoutesReady: Promise<void> | undefined = undefined;
  (router as ReturnType<typeof createAppRouter> & { __baseRoutesReady?: Promise<void> }).__baseRoutesReady = undefined;

  // 守卫：鉴权开关来自 getConfig().app.openAuth，路径来自 config.route
  setupRouterGuard(router, {
    getAccessToken: options.getAccessToken ?? (() => ""),
    layoutName: options.layoutName,
    loadRemoteRoutes: options.loadRemoteRoutes,
    hooks: options.hooks,
  });

  if (options.setup) {
    void options.setup(router);
  }

  // 若业务未提供布局路由，按 themeId 收敛 home/login 骨架
  if (!hasBaseRoutes(initialLayoutRoutes) && (resolveBaseRoutes || config.other.themeId)) {
    const resolver = resolveBaseRoutes ?? (() => resolveThemeBaseRoutes(config.other.themeId));
    baseRoutesReady = resolver().then((components) => {
      if (components) {
        const base = buildBaseRoutes(components);
        base.forEach((route) => {
          if (!router.hasRoute(String(route.name))) {
            router.addRoute(route as RouteRecordRaw);
          }
        });
      }
    }).catch((error) => {
      log.warn(`[router] 基础路由注册失败`, error);
    });
    (router as ReturnType<typeof createAppRouter> & { __baseRoutesReady?: Promise<void> }).__baseRoutesReady = baseRoutesReady;
  }

  return router;
}

/**
 * 等待基础路由注册完成。
 * 业务应用在调用 router.use / 初始导航前 await 此方法，避免
 * 基础路由未注册时被 404 兜底命中而陷入重定向循环。
 *
 * 若此前注册未成功（如主题框架尚未加载导致组件缺失），会在此
 * 重新解析并注册（幂等，已注册的路由会被跳过）。
 */
export async function waitForBaseRoutes(
  router: ReturnType<typeof createAppRouter>,
): Promise<void> {
  const r = router as ReturnType<typeof createAppRouter> & { __baseRoutesReady?: Promise<void> };
  if (r.__baseRoutesReady) {
    await r.__baseRoutesReady;
  }
  // 仍未注册（主题框架后来才加载）时兜底补注册
  if (!hasBaseRoutes(router.getRoutes().map((x) => x as unknown as RouteConfigsTable))) {
    const config = getConfig();
    const resolver = () => resolveThemeBaseRoutes(config.other.themeId);
    try {
      const components = await resolver();
      if (components) {
        const base = buildBaseRoutes(components);
        base.forEach((route) => {
          if (!router.hasRoute(String(route.name))) {
            router.addRoute(route as RouteRecordRaw);
          }
        });
      }
    } catch (error) {
      log.warn(`[router] 基础路由补注册失败`, error);
    }
  }
}

/** 类型工具：把业务路由标记为 RouteConfigsTable[] */
export function defineRoutes(routes: RouteConfigsTable[]): RouteConfigsTable[] {
  return routes;
}

export * from "./types";
export * from "./guard";
export * from "./access";
export * from "./dynamic";
export * from "./themeBridge";
export * from "./menu";
export * from "./menuSeed";
export * from "./inject";
