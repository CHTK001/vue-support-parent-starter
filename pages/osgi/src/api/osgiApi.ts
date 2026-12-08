/**
 * OSGi 插件管理接口。
 *
 * 端点由 spring-support-osgi-starter 提供，路径挂在后端的 `/osgi/**` 下，
 * 响应会经过统一 ReturnResult 信封，这里在传输层剥壳后返回业务数据。
 *
 * 认证与采集侧一致：带框架 accessToken，401 清登录态并回登录页。
 */
import { getConfig } from "@repo/config";
import { getRouter } from "@repo/core";
import { clearAllAuthData, getAccessToken } from "@repo/utils";
import type {
  OsgiActionStatItem,
  OsgiAction,
  OsgiBatchResult,
  OsgiBundle,
  OsgiBundleDetail,
  OsgiJar,
  OsgiJarDeleteResult,
  OsgiRecycleItem,
  OsgiService,
  OsgiSnapshot,
  OsgiStatSamplePoint,
  OsgiStats,
} from "../types/osgi";

/** OSGi 接口错误，携带 HTTP 状态供页面区分「未开启端点」与业务失败 */
export class OsgiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "OsgiError";
    this.status = status;
  }
}

/**
 * 接口基址：与采集侧同口径。
 *
 * 显式 undefined/null 才回退 `/collect/api`，空串表示同源根路径。
 */
function base(): string {
  const configured = getConfig().http?.baseUrl;
  return (configured === undefined || configured === null ? "/collect/api" : configured).replace(/\/+$/, "");
}

/** 统一请求头：登录态交给框架，不在这里维护第二份令牌 */
function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/** 令牌失效时清态并回登录页，语义与采集侧传输层一致 */
function handleSessionExpired(): void {
  const loginPath = getConfig().route?.loginPath || "/login";
  const router = getRouter();
  clearAllAuthData();
  if (router.currentRoute.value.path !== loginPath) {
    void router.replace(loginPath);
  }
}

/**
 * 把非 2xx 响应转成可展示的错误。
 *
 * @param response 响应
 * @return 错误对象
 */
async function toError(response: Response): Promise<OsgiError> {
  const payload = (await response.json().catch(() => null)) as
    | { msg?: string; message?: string; error?: string }
    | null;
  const message = payload?.msg || payload?.message || payload?.error || `请求失败（HTTP ${response.status}）`;
  return new OsgiError(message, response.status);
}

/** 统一响应信封（后端 ResponseAdvice 会把原始返回值再包一层） */
interface Envelope {
  code?: string | number;
  msg?: string;
  data?: unknown;
  ok?: boolean;
  success?: boolean;
}

/** 成功业务码 */
const SUCCESS_CODES: unknown[] = ["00000", "200", 0, "0"];

/**
 * 剥掉统一响应信封，返回业务数据。
 *
 * 后端控制器虽然直接返回 List/Map，但 ResponseAdvice 会统一包成
 * `{code,msg,data,ok,success}`；前端不能假设拿到的是原始数组。
 *
 * @param value 响应体
 * @return 业务数据
 */
function unwrap(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const env = value as Envelope;
  const enveloped = env.code !== undefined || env.ok !== undefined || env.success !== undefined;
  if (!enveloped) {
    return value;
  }
  if (env.ok === false || env.success === false) {
    throw new OsgiError(env.msg || "请求失败");
  }
  if (env.code !== undefined && !SUCCESS_CODES.includes(env.code)) {
    throw new OsgiError(env.msg || "请求失败");
  }
  return env.data;
}

/**
 * 发 JSON 请求。
 *
 * @param method HTTP 方法
 * @param path   相对路径
 * @return 解析后的响应体
 */
async function request<T>(method: string, path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base() + path, { method, headers: authHeaders(), credentials: "same-origin" });
  } catch {
    throw new OsgiError("无法连接后端服务，请确认已启动");
  }
  if (response.status === 401) {
    handleSessionExpired();
    throw new OsgiError("请先登录", 401);
  }
  if (!response.ok) {
    throw await toError(response);
  }
  return unwrap(await response.json()) as T;
}

/**
 * 发送 JSON 请求体（POST），复用统一的信封剥壳与错误处理。
 *
 * @param path 相对路径
 * @param body 请求体（序列化为 JSON）
 * @return 业务数据
 */
async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base() + path, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
  } catch {
    throw new OsgiError("无法连接后端服务，请确认已启动");
  }
  if (response.status === 401) {
    handleSessionExpired();
    throw new OsgiError("请先登录", 401);
  }
  if (!response.ok) {
    throw await toError(response);
  }
  return unwrap(await response.json()) as T;
}

/** 上传进度回调：percent ∈ [0,100] */
export type UploadProgress = (percent: number) => void;

/**
 * 上传 jar（multipart），由后端落盘后安装/升级。
 *
 * <p>用 XHR 而非 fetch：浏览器侧的上传进度事件只有 XHR 提供，
 * fetch 的流式请求体（duplex: "half"）在部分浏览器/代理链路上不可用。</p>
 *
 * @param path       接口路径
 * @param file       插件 jar
 * @param onProgress 上传进度回调（可选；仅在浏览器能计算总长时触发）
 * @return 操作结果
 */
async function upload<T>(path: string, file: File, onProgress?: UploadProgress): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const headers = authHeaders();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", base() + path);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }
    if (onProgress) {
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
    }
    // 不手动设置 Content-Type：交给浏览器带 boundary
    xhr.onerror = () => reject(new OsgiError("上传失败，无法连接后端服务"));
    xhr.onload = () => {
      if (xhr.status === 401) {
        handleSessionExpired();
        reject(new OsgiError("请先登录", 401));
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        // responseType 为 json 时读 responseText 会抛 InvalidStateError（错误处理自身崩溃、
        // Promise 永不 reject，页面 catch/finally 全部失效）；改读已解析的 xhr.response。
        // 后端错误包裹会把真实原因放在 data.error（外层 msg 仍可能是「操作成功」），
        // 因此优先取 data.error，再退回顶层 error/msg/message。
        const raw: unknown = xhr.response;
        const payload = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
        const data = payload?.data;
        const dataError =
          data && typeof data === "object" ? ((data as Record<string, unknown>).error as string | undefined) : undefined;
        const message = (dataError || payload?.error || payload?.msg || payload?.message) as string | undefined;
        reject(new OsgiError(message || `请求失败（HTTP ${xhr.status}）`, xhr.status));
        return;
      }
      try {
        resolve(unwrap(xhr.response) as T);
      } catch (error) {
        reject(error);
      }
    };
    xhr.send(form);
  });
}

/** 全部已安装 bundle */
export const listBundles = () => request<OsgiBundle[]>("GET", "/osgi/bundles");

/**
 * 安装插件：同位置的已有 bundle 会自动转成原地升级。
 *
 * @param file       插件 jar
 * @param start      安装后是否立即启动
 * @param onProgress 上传进度回调（可选）
 */
export const installBundle = (file: File, start = true, onProgress?: UploadProgress) =>
  upload<OsgiBundle>(`/osgi/bundles/install?start=${start}`, file, onProgress);

/**
 * 升级插件：按符号名原地更新。
 *
 * @param symbolicName bundle 符号名
 * @param file         新版本 jar
 * @param onProgress   上传进度回调（可选）
 */
export const updateBundle = (symbolicName: string, file: File, onProgress?: UploadProgress) =>
  upload<OsgiBundle>(`/osgi/bundles/${encodeURIComponent(symbolicName)}/update`, file, onProgress);

/** 启动 bundle */
export const startBundle = (symbolicName: string) =>
  request<OsgiBundle>("POST", `/osgi/bundles/${encodeURIComponent(symbolicName)}/start`);

/** 停止 bundle */
export const stopBundle = (symbolicName: string) =>
  request<OsgiBundle>("POST", `/osgi/bundles/${encodeURIComponent(symbolicName)}/stop`);

/** 卸载 bundle */
export const uninstallBundle = (symbolicName: string) =>
  request<OsgiAction>("POST", `/osgi/bundles/${encodeURIComponent(symbolicName)}/uninstall`);

/** 部署目录 jar 清单（含「是否仍在框架中」） */
export const listJars = () => request<OsgiJar[]>("GET", "/osgi/jars");

/**
 * 把部署目录里已有的 jar 直接装进框架（不重新上传）。
 *
 * <p>覆盖「从回收站恢复」「卸载后残留」「手工放进目录」三类文件，
 * 免去把同一份文件再从本机选一次的麻烦。</p>
 *
 * @param fileName   部署目录中的文件名
 * @param start      安装后是否立即启动
 */
export const installJarFromDeployDir = (fileName: string, start = true) =>
  request<OsgiBundle>(
    "POST",
    `/osgi/jars/${encodeURIComponent(fileName)}/install?start=${start}`,
  );

/**
 * 删除部署目录中的 jar。
 *
 * <p>只允许删除已不在框架中的文件：bundle 还在时后端会拒绝（409/500），
 * 因为运行时状态与磁盘状态必须一起推进。</p>
 *
 * @param fileName 部署目录中的文件名
 */
export const deleteJar = (fileName: string) =>
  request<OsgiJarDeleteResult>("POST", `/osgi/jars/${encodeURIComponent(fileName)}/delete`);

/** 回收站清单（删除时移入部署目录 .recycle 的 jar） */
export const listRecycleJars = () => request<OsgiRecycleItem[]>("GET", "/osgi/jars/recycle");

/**
 * 从回收站恢复 jar 到部署目录。
 *
 * @param fileName 回收站中的文件名
 */
export const restoreRecycleJar = (fileName: string) =>
  request<{ fileName: string; restored: boolean }>(
    "POST",
    `/osgi/jars/recycle/${encodeURIComponent(fileName)}/restore`
  );

/**
 * 彻底删除回收站中的 jar（连同元数据，不可恢复）。
 *
 * @param fileName 回收站中的文件名
 */
export const purgeRecycleJar = (fileName: string) =>
  request<OsgiJarDeleteResult>("DELETE", `/osgi/jars/recycle/${encodeURIComponent(fileName)}`);

/**
 * 把后端文件接口的响应体保存为本地下载（浏览器侧触发保存）。
 *
 * @param path     接口路径
 * @param filename 保存到本地的文件名
 */
async function saveAsDownload(path: string, filename: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(base() + path, {
      headers: authHeaders(),
      credentials: "same-origin",
    });
  } catch {
    throw new OsgiError("下载失败，无法连接后端服务");
  }
  if (response.status === 401) {
    handleSessionExpired();
    throw new OsgiError("请先登录", 401);
  }
  if (!response.ok) {
    throw await toError(response);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * 下载 bundle 对应的本地 jar。
 *
 * <p>文件名带版本号：同符号名插件升级前后都能下载，不带版本会互相覆盖。</p>
 *
 * @param symbolicName bundle 符号名
 * @param version      bundle 版本，拼进下载文件名
 */
export function downloadBundle(symbolicName: string, version?: string): Promise<void> {
  return saveAsDownload(
    `/osgi/bundles/${encodeURIComponent(symbolicName)}/download`,
    version ? `${symbolicName}-${version}.jar` : `${symbolicName}.jar`,
  );
}

/**
 * 下载部署目录中的 jar 文件（按文件名）。
 *
 * <p>与按符号名的 bundle 下载互补：bundle 卸载后符号名入口失效，而文件还在
 * 部署目录里——删除前备份、事后取回都走这里。</p>
 *
 * @param fileName 部署目录中的文件名
 */
export function downloadJarFile(fileName: string): Promise<void> {
  return saveAsDownload(`/osgi/jars/${encodeURIComponent(fileName)}/download`, fileName);
}

/** 框架统计（bundle 总数、持有服务引用数、自动启动失败数、已注册服务类型） */
export const listStats = () => request<OsgiStats>("GET", "/osgi/stats");

/** 服务注册表中的全部服务登记（按 ranking 降序） */
export const listServices = () => request<OsgiService[]>("GET", "/osgi/services");

/** 容器侧桥接快照（框架版本、定义数、验收拒绝记录） */
export const getSnapshot = () => request<OsgiSnapshot>("GET", "/osgi/snapshot");

/**
 * 框架体征历史采样（时间升序）。
 *
 * <p>后端周期采样框架读数的内存环形缓冲，供趋势图绘制；
 * 采样未开启（plugin.osgi.stats.enabled=false）或宿主刚重启时为空数组。</p>
 */
export const listStatsHistory = () => request<OsgiStatSamplePoint[]>("GET", "/osgi/stats/history");

/** 插件操作统计（按总次数降序；暂无插件操作时为空数组） */
export const listActionStats = () => request<OsgiActionStatItem[]>("GET", "/osgi/stats/actions");

/**
 * 批量启动 bundle（服务端逐项执行，返回逐项结果与汇总计数）。
 *
 * @param symbolicNames bundle 符号名清单
 */
export const batchStartBundles = (symbolicNames: string[]) =>
  postJson<OsgiBatchResult>("/osgi/bundles/batch-start", symbolicNames);

/**
 * 批量停止 bundle。
 *
 * @param symbolicNames bundle 符号名清单
 */
export const batchStopBundles = (symbolicNames: string[]) =>
  postJson<OsgiBatchResult>("/osgi/bundles/batch-stop", symbolicNames);

/**
 * 批量卸载 bundle（不可逆；jar 文件仍保留在部署目录）。
 *
 * @param symbolicNames bundle 符号名清单
 */
export const batchUninstallBundles = (symbolicNames: string[]) =>
  postJson<OsgiBatchResult>("/osgi/bundles/batch-uninstall", symbolicNames);

/**
 * 刷新框架装配（FrameworkWiring.refreshBundles）。
 *
 * @param wait 是否等待刷新完成事件（后端最多等 30 秒）
 */
export const refreshFramework = (wait = true) =>
  request<{ initiated?: boolean; completed?: boolean; note?: string }>(
    "POST",
    `/osgi/framework/refresh?wait=${wait}`,
  );

/**
 * 读取单个 bundle 详情（基本信息 + Manifest 头 + 已注册服务类型）。
 *
 * @param symbolicName bundle 符号名
 */
export const getBundleDetail = (symbolicName: string) =>
  request<OsgiBundleDetail>("GET", `/osgi/bundles/${encodeURIComponent(symbolicName)}`);
