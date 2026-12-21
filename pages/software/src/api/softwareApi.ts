/**
 * 软件资源维护 API（@pages/software）。
 *
 * <p>全部走真实后端 `spring-api-support-common-software-starter`（请求前缀 `/ms/software/**`），
 * 不内置 mock；后端未装配或数据为空时，页面按真实空态/失败态展示。</p>
 */
import { getAccessToken, http, unwrapResult } from "@repo/utils";
import type {
  DirectoryProbe,
  LibraryConfigView,
  LocalLibrary,
  PagedData,
  ProviderPageQuery,
  SoftwareSettingView,
  SwDirectory,
  SwJob,
  SwJobState,
  SwJobType,
  SwProvider,
  SwSoftware,
  SwVersion,
} from "../types/software";

const unwrap = <T>(res: unknown): T => unwrapResult<T>(res);

/** 请求体转换：接口类型没有索引签名，直接传入会被 http().data 拒绝 */
const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/* ==================== 提供商 ==================== */

export async function pageProviders(query: ProviderPageQuery): Promise<PagedData<SwProvider>> {
  return unwrap<PagedData<SwProvider>>(
    await http().get("/ms/software/providers/page").query({ ...query }),
  );
}

export async function providerOptions(): Promise<SwProvider[]> {
  return unwrap<SwProvider[]>(await http().get("/ms/software/providers/options"));
}

export async function providerCategories(): Promise<Record<string, number>> {
  return unwrap<Record<string, number>>(await http().get("/ms/software/providers/categories"));
}

/**
 * 读取提供商图标（服务端按官网抓取并缓存）。
 *
 * <p>图标是二进制响应，走原生 fetch（带 Bearer 令牌）转 objectURL；
 * 取不到返回 null，由页面回落首字母图块。调用方负责 `URL.revokeObjectURL`。</p>
 *
 * @param id 提供商主键
 * @returns objectURL 或 null
 */
export async function loadProviderLogo(id: number): Promise<string | null> {
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(`/ms/software/providers/${id}/logo`, {
      method: "GET",
      credentials: "include",
      headers,
    });
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) {
      return null;
    }
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function getProvider(id: number): Promise<SwProvider> {
  return unwrap<SwProvider>(await http().get(`/ms/software/providers/${id}`));
}

export async function createProvider(form: SwProvider): Promise<SwProvider> {
  return unwrap<SwProvider>(await http().post("/ms/software/providers").data(body(form)));
}

export async function updateProvider(id: number, form: SwProvider): Promise<SwProvider> {
  return unwrap<SwProvider>(await http().put(`/ms/software/providers/${id}`).data(body(form)));
}

export async function deleteProvider(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/providers/${id}`));
}

export async function importBuiltinProviders(): Promise<number> {
  return unwrap<number>(await http().post("/ms/software/providers/import-builtin"));
}

export async function checkProvider(id: number, download = false, directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post(`/ms/software/providers/${id}/check`).query({ download, directoryId }),
  );
}

export async function checkAllProviders(download = false, directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post("/ms/software/providers/check-all").query({ download, directoryId }),
  );
}

/* ==================== 软件清单 ==================== */

export interface SoftwarePageQuery {
  keyword?: string;
  platform?: string;
  architecture?: string;
  tag?: string;
  status?: number;
  pageNum: number;
  pageSize: number;
}

export async function pageSoftwares(query: SoftwarePageQuery): Promise<PagedData<SwSoftware>> {
  return unwrap<PagedData<SwSoftware>>(await http().get("/ms/software/softwares/page").query({ ...query }));
}

export async function softwareTags(): Promise<string[]> {
  return unwrap<string[]>(await http().get("/ms/software/softwares/tags"));
}

export async function softwarePlatforms(): Promise<string[]> {
  return unwrap<string[]>(await http().get("/ms/software/softwares/platforms"));
}

export async function softwareArchitectures(): Promise<string[]> {
  return unwrap<string[]>(await http().get("/ms/software/softwares/architectures"));
}

export async function softwareOptions(): Promise<Array<{ id: number; name: string; label: string; platform: string; architecture: string }>> {
  return unwrap(await http().get("/ms/software/softwares/options"));
}

export async function getSoftware(id: number): Promise<SwSoftware> {
  return unwrap<SwSoftware>(await http().get(`/ms/software/softwares/${id}`));
}

export async function updateSoftware(id: number, form: SwSoftware): Promise<SwSoftware> {
  return unwrap<SwSoftware>(await http().put(`/ms/software/softwares/${id}`).data(body(form)));
}

export async function deleteSoftware(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/softwares/${id}`));
}

export async function softwareVersions(id: number): Promise<SwVersion[]> {
  return unwrap<SwVersion[]>(await http().get(`/ms/software/softwares/${id}/versions`));
}

export async function checkSoftware(id: number, download = false, directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post(`/ms/software/softwares/${id}/check`).query({ download, directoryId }),
  );
}

/** 批量检查选中的软件（只作用于请求集合，不扩大到全部提供商） */
export async function checkSoftwaresBatch(softwareIds: number[], download = false, directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post("/ms/software/softwares/check-batch").data(body({ softwareIds, download, directoryId })),
  );
}

/**
 * 下载某软件的最新版本（文件不存在时由后端按直链抓取）。
 *
 * @param id          软件主键
 * @param directoryId 目标目录，省略时用后端默认已启用目录
 * @returns 下载任务
 */
export async function downloadLatestSoftware(id: number, directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post(`/ms/software/softwares/${id}/download-latest`).query({ directoryId }),
  );
}

/* ==================== 版本 ==================== */

export interface VersionPageQuery {
  keyword?: string;
  platform?: string;
  architecture?: string;
  downloaded?: number;
  softwareId?: number;
  pageNum: number;
  pageSize: number;
}

export async function pageVersions(query: VersionPageQuery): Promise<PagedData<SwVersion>> {
  return unwrap<PagedData<SwVersion>>(await http().get("/ms/software/versions/page").query({ ...query }));
}

export async function downloadVersions(versionIds: number[], directoryId?: number): Promise<SwJob> {
  return unwrap<SwJob>(
    await http().post("/ms/software/versions/download").data(body({ versionIds, directoryId })),
  );
}

export async function deleteVersionFile(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/versions/${id}/file`));
}

export async function deleteVersion(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/versions/${id}`));
}

/** 批量删除已下载文件（只清落盘文件，保留版本记录），返回实际清理行数 */
export async function deleteVersionFilesBatch(versionIds: number[]): Promise<number> {
  return unwrap<number>(
    await http().post("/ms/software/versions/batch-delete-files").data(body({ versionIds })),
  );
}

/** 批量删除版本记录，返回实际删除行数 */
export async function deleteVersionsBatch(versionIds: number[]): Promise<number> {
  return unwrap<number>(
    await http().post("/ms/software/versions/batch-delete").data(body({ versionIds })),
  );
}

/* ==================== 目录 ==================== */

export async function listDirectories(): Promise<SwDirectory[]> {
  return unwrap<SwDirectory[]>(await http().get("/ms/software/directories"));
}

export async function getDirectory(id: number): Promise<SwDirectory> {
  return unwrap<SwDirectory>(await http().get(`/ms/software/directories/${id}`));
}

export async function createDirectory(form: SwDirectory): Promise<SwDirectory> {
  return unwrap<SwDirectory>(await http().post("/ms/software/directories").data(body(form)));
}

export async function updateDirectory(id: number, form: SwDirectory): Promise<SwDirectory> {
  return unwrap<SwDirectory>(await http().put(`/ms/software/directories/${id}`).data(body(form)));
}

export async function deleteDirectory(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/directories/${id}`));
}

export async function probeDirectory(id: number): Promise<DirectoryProbe> {
  return unwrap<DirectoryProbe>(await http().get(`/ms/software/directories/${id}/probe`));
}

export async function scanDirectory(id: number): Promise<SwJob> {
  return unwrap<SwJob>(await http().post(`/ms/software/directories/${id}/scan`));
}

export async function scanAllDirectories(): Promise<SwJob> {
  return unwrap<SwJob>(await http().post("/ms/software/directories/scan-all"));
}

/* ==================== 任务 ==================== */

export interface JobPageQuery {
  type?: SwJobType | "";
  state?: SwJobState | "";
  pageNum: number;
  pageSize: number;
}

export async function pageJobs(query: JobPageQuery): Promise<PagedData<SwJob>> {
  return unwrap<PagedData<SwJob>>(await http().get("/ms/software/jobs/page").query({ ...query }));
}

export async function getJob(id: number): Promise<SwJob> {
  return unwrap<SwJob>(await http().get(`/ms/software/jobs/${id}`));
}

export async function cancelJob(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().post(`/ms/software/jobs/${id}/cancel`));
}

/** 重试已结束的任务（按原参数重放并串链），返回新任务 */
export async function retryJob(id: number): Promise<SwJob> {
  return unwrap<SwJob>(await http().post(`/ms/software/jobs/${id}/retry`));
}

export async function deleteJob(id: number): Promise<boolean> {
  return unwrap<boolean>(await http().delete(`/ms/software/jobs/${id}`));
}

/* ==================== 配置 ==================== */

export async function getSettings(): Promise<SoftwareSettingView> {
  return unwrap<SoftwareSettingView>(await http().get("/ms/software/settings"));
}

export async function saveSettings(values: Record<string, string>): Promise<SoftwareSettingView> {
  return unwrap<SoftwareSettingView>(await http().put("/ms/software/settings").data(body(values)));
}

/* ==================== 动态库 ==================== */

export async function libraryConfig(): Promise<LibraryConfigView> {
  return unwrap<LibraryConfigView>(await http().get("/ms/software/libraries"));
}

/** 保存动态库目录：空串 = 自动指向当前操作系统 lib */
export async function saveLibraryDir(dir: string): Promise<LibraryConfigView> {
  return unwrap<LibraryConfigView>(await http().put("/ms/software/libraries").data(body({ dir })));
}

/** 扫描本机动态库（生效的库目录下的 .dll/.so/.dylib，可关键字过滤） */
export async function scanLibraries(keyword?: string): Promise<LocalLibrary[]> {
  return unwrap<LocalLibrary[]>(await http().get("/ms/software/libraries/local").query({ keyword }));
}

/** 列出可下载的在线动态库（category=library 的已启用提供商） */
export async function onlineLibraries(keyword?: string): Promise<SwProvider[]> {
  return unwrap<SwProvider[]>(await http().get("/ms/software/libraries/online").query({ keyword }));
}

/** 列出一个在线动态库提供商的版本清单（先「检查更新」生成，含下载状态） */
export async function libraryVersions(providerId: number): Promise<SwVersion[]> {
  return unwrap<SwVersion[]>(await http().get(`/ms/software/libraries/${providerId}/versions`));
}

/** 下载动态库版本到配置的库目录（默认当前操作系统 lib） */
export async function downloadLibraries(versionIds: number[]): Promise<SwJob> {
  return unwrap<SwJob>(await http().post("/ms/software/libraries/download").data(body({ versionIds })));
}
