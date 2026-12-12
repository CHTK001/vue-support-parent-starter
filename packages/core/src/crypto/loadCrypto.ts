/**
 * 异步加载 Rust wasm 加密模块
 *
 * 通过 fetch 拉取 wasm-bindgen 产物，再以 Blob URL 动态 import 完成初始化。
 * 注意：产物位于共享 public 目录，Vite 禁止从源码 import() public 文件，
 * 故改为 fetch + Blob URL 方式绕过该限制。
 * 加载失败时抛 SystemException（依据失败策略：wasm 失败 → 抛系统异常）。
 */
import type { CryptoModule, CryptoWasmInit } from "./types";
import { getScriptCode } from "@repo/utils";
import { SystemException } from "./SystemException";

export interface LoadCryptoOptions {
  /** wasm 绑定 JS 的路径（默认 /wasm/crypto-wasm.js，由 Vite public 目录提供） */
  url?: string;
  /** 自定义加载器（测试或自定义集成时传入，替换默认加载逻辑） */
  loader?: () => Promise<CryptoModule>;
}

/** 默认 wasm 入口路径 */
// 产物由 rust/crypto-wasm 构建：
//   wasm-pack build --target web --out-name crypto-wasm --out-dir ../../../../public/wasm
// 注意：必须带 --out-name crypto-wasm，否则产物为 crypto_wasm.js（下划线），
// 与本路径及 config.ts 的 wasmUrl 失配，运行时将加载到过期/缺失新函数的模块。

/**
 * 单个 wasm 资源 fetch 的最长等待（毫秒）。
 *
 * <p>wasm 在挂载前加载，且此前没有任何首屏遮罩兜底：网络卡住时 {@code fetch}
 * 会一直 pending，整站停在加载动画上。这里给一次硬预算，超时按加载失败处理
 * （抛出 {@link SystemException}，由调用方决定是否降级）。</p>
 */
const CRYPTO_FETCH_TIMEOUT = 8000;

/** wasm 绑定代码的默认 HTTP 缓存策略：命中浏览器缓存时不再每次冷启动重下 457KB */
const CRYPTO_CACHE_MODE: RequestCache = "default";

/**
 * 命中了升级前的旧版 wasm 模块（接口自检不通过）。
 *
 * <p>与网络错误区分开：只有这种失败才值得绕过 HTTP 缓存重试一次，
 * 网络错误重试只会把失败等待翻倍。</p>
 */
class StaleCryptoModuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaleCryptoModuleError";
  }
}

export interface LoadCryptoFromUrlOptions {
  /**
   * fetch 缓存模式。
   *
   * <ul>
   *   <li>{@code "default"}：沿用浏览器 HTTP 缓存（首屏常态，避免每次冷启动重下 wasm）；</li>
   *   <li>{@code "reload"}：绕过缓存强制刷新（接口自检命中旧模块时使用）。</li>
   * </ul>
   */
  cacheMode?: RequestCache;
}

/** 带时长上限的 fetch：超时主动 abort，避免 wasm 卡死拖住整个挂载链路 */
async function fetchCryptoAsset(url: string, cacheMode: RequestCache): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CRYPTO_FETCH_TIMEOUT);
  try {
    return await fetch(url, { cache: cacheMode, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ⚠️ 必须带应用 base 前缀：共享 public 目录（根 public）由 createVite 的
 * `publicDir: SHARED_PUBLIC_DIR` 挂在 **base 之下**，所以产物实际地址是 `<base>wasm/...`。
 * 例如 vue-support-system-starter 的 base 被硬编码为 "/system/"（见 createVite.ts），
 * 正确路径是 /system/wasm/crypto-wasm.js，写死 "/wasm/..." 会 404 →
 * 抛「加载 wasm 加密模块失败」→ 整页空白。
 * base 为 "/" 时结果与原先完全一致（/wasm/crypto-wasm.js）。
 */
function resolveBaseUrl(): string {
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  return (env?.BASE_URL ?? "/").replace(/\/+$/, "");
}

export const DEFAULT_CRYPTO_URL = `${resolveBaseUrl()}/wasm/crypto-wasm.js`;

/**
 * 通过 fetch + Blob URL 加载并初始化 wasm-bindgen 产物。
 * 产物导出结构：default（__wbg_init）为异步初始化入口，initSync 为同步初始化入口。
 * @param url 产物 JS 的 URL（部署到子路径时相对当前 origin 请求）
 */
export async function loadCryptoFromUrl(
  url: string,
  options: LoadCryptoFromUrlOptions = {},
): Promise<CryptoModule> {
  const cacheMode = options.cacheMode ?? CRYPTO_CACHE_MODE;
  // 脚本本体优先走 IndexedDB 缓存（scripts 表），省掉重复下载/解析 wasm 胶水；
  // 浏览器 HTTP 缓存仍管 wasm 二进制那条线，两者互不替代。
  const code = await getScriptCode(url, {
    forceRefresh: cacheMode === "reload",
    allowStale: true,
    timeout: CRYPTO_FETCH_TIMEOUT,
  });
  // wasm-bindgen 产物内部通过 new URL('<name>_bg.wasm', import.meta.url) 定位 wasm 文件，
  // Blob URL 场景下 import.meta.url 不可用，需把 wasm 的实际 URL 显式传给 init。
  const wasmUrl = url.replace(/\.js$/, "_bg.wasm");

  let mod: CryptoModule & CryptoWasmInit;
  let blobError: unknown;
  try {
    const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      mod = (await import(/* @vite-ignore */ blobUrl)) as CryptoModule & CryptoWasmInit;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  } catch (error) {
    blobError = error;
    // 部分自动化浏览器（如 Obscura）不支持 Blob URL 动态 import：同源脚本可直接 import，
    // 且其 import.meta.url 就在同目录，wasm 路径可由产物自解析，不必再传 wasmUrl。
    // 仅在 Blob 路径失败时兜底，正常浏览器不走这里（保持既有权重）。
    try {
      const directUrl = new URL(url, location.href).href;
      mod = (await import(/* @vite-ignore */ directUrl)) as CryptoModule & CryptoWasmInit;
    } catch (directError) {
      const describe = (e: unknown) =>
        e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      throw new Error(
        `Blob import 失败（${describe(blobError)}）；同源直连 import 亦失败（${describe(directError)}）`,
      );
    }
  }

  // 初始化 wasm（wasm-bindgen 产物需先调用 init / initSync）；两条加载路径共用同一份初始化
  const init = (mod as unknown as { default?: CryptoWasmInit["init"] }).default;
  if (typeof init === "function") {
    // 以对象形式传参，避免 wasm-bindgen 的 deprecated 参数警告
    await init({ module_or_path: wasmUrl });
  } else if (typeof mod.initSync === "function") {
    const wasmRes = await fetchCryptoAsset(wasmUrl, cacheMode);
    mod.initSync(await wasmRes.arrayBuffer());
  } else {
    throw new Error("加载到的模块缺少 init 入口");
  }
  return mod;
}

/** wasm 模块必须具备的方法名（接口自检，缺失即视为过期/非预期模块） */
const REQUIRED_CRYPTO_METHODS = [
  "aesEncrypt",
  "aesDecrypt",
  "aesVariantEncrypt",
  "aesVariantDecrypt",
  "sm2GenerateKeyPair",
  "sm2Encrypt",
  "sm2Decrypt",
  "sm3",
  "md5",
  // wasm 下沉新增的敏感算法入口（缺失即视为加载到过期/非预期模块）
  "generateNonce",
  "signRequest",
  "encryptBody",
  "decodeBody",
  // codec / keylog 协议下沉入口（2026-11-20 前端加解密全面 wasm 化）
  "sha256Hex",
  "codecAesEncryptHex",
  "codecAesDecryptHex",
  "aesEcbEncrypt",
  "aesEcbDecrypt",
  "x25519KeyPair",
  "x25519SharedSecret",
  "hkdfSha256",
  "aesGcmEncrypt",
  "aesGcmDecrypt",
  "keylogEncryptFrame",
  "keylogDecryptFrame",
] as const;

/**
 * 接口自检：校验 TS 接口的真实方法名（camelCase），避免加载到非预期模块后静默失败。
 *
 * @throws StaleCryptoModuleError 缺方法（通常是浏览器命中了升级前的旧缓存）
 */
function assertCryptoModule(mod: CryptoModule, url: string): void {
  const missing = REQUIRED_CRYPTO_METHODS.filter((m) => typeof mod[m] !== "function");
  if (missing.length > 0) {
    throw new StaleCryptoModuleError(
      `加载到的模块不是合法的加密模块: ${url}（缺少方法: ${missing.join(", ")}）`,
    );
  }
}

/**
 * 加载并初始化加密模块
 * @throws SystemException 加载或初始化失败时
 */
export async function loadCrypto(options: LoadCryptoOptions = {}): Promise<CryptoModule> {
  if (options.loader) {
    try {
      const mod = await options.loader();
      assertCryptoModule(mod, "custom loader");
      return mod;
    } catch (e) {
      throw new SystemException("自定义加密模块加载失败", e);
    }
  }

  const url = options.url ?? DEFAULT_CRYPTO_URL;
  const load = async (cacheMode: RequestCache): Promise<CryptoModule> => {
    const mod = await loadCryptoFromUrl(url, { cacheMode });
    assertCryptoModule(mod, url);
    return mod;
  };
  try {
    try {
      // 首选浏览器 HTTP 缓存：wasm 的 JS + 457KB 二进制不再每次冷启动重下
      return await load(CRYPTO_CACHE_MODE);
    } catch (error) {
      // 只有「命中旧版模块」才绕过缓存强刷一次；网络/初始化失败重试只会翻倍等待
      if (!(error instanceof StaleCryptoModuleError)) throw error;
      return await load("reload");
    }
  } catch (e) {
    throw new SystemException(`加载 wasm 加密模块失败: ${url}`, e);
  }
}
