/**
 * update-provider 后端 API 封装
 *
 * 契约与 WebServerMain 一一对应（均为同源 /api 前缀，返回原始 JSON）。
 */
import { http } from "./http";

/** 运行状态（GET /api/status） */
export interface UpdateStatus {
  dir: string;
  manifestFile: string;
  softwareCount: number;
  installedCount: number;
  httpSpi: string;
  settings: UpdateSettings;
}

/** 系统配置（update-settings.json） */
export interface UpdateSettings {
  connectTimeoutSeconds?: number | null;
  requestTimeoutSeconds?: number | null;
  downloadTimeoutSeconds?: number | null;
  maxRetries?: number | null;
  retryDelayMs?: number | null;
  searchLimit?: number | null;
  maxResolvedPages?: number | null;
  userAgent?: string | null;
  proxyHost?: string | null;
  proxyPort?: number | null;
  searchEngineFallback?: boolean;
  autoCheckEnabled?: boolean;
  autoCheckIntervalMinutes?: number | null;
}

/** 清单中的软件记录 */
export interface SoftwareRecord {
  name: string;
  localVersion?: string;
  latestVersion?: string;
  status?: string;
  error?: string;
  downloadedFile?: string;
  packageFile?: string;
  officialSite?: string;
  releasePage?: string;
  downloadUrl?: string;
  sha256?: string;
}

/** 清单（GET /api/software） */
export interface SoftwareManifest {
  software: SoftwareRecord[];
  activeVersions?: Record<string, string>;
}

/** 单软件详情（GET /api/software/detail） */
export interface SoftwareDetail {
  record?: SoftwareRecord;
  activeVersion?: string;
  localVersions?: unknown[];
}

/** 检索命中项（GET /api/search） */
export interface SearchEntry {
  name: string;
  source?: string;
  localVersion?: string;
  latestVersion?: string;
  status?: string;
  officialSite?: string;
  githubRepo?: string;
}

/** 可选版本（GET /api/versions） */
export interface VersionInfo {
  version: string;
  prerelease?: boolean;
  publishedAt?: string;
  source?: string;
  downloadUrl?: string;
}

export interface VersionCatalog {
  versions: VersionInfo[];
  total?: number;
  providerName?: string;
  notes?: string[];
}

/** 下载结果（POST /api/download） */
export interface DownloadResult {
  name?: string;
  version?: string;
  latestVersion?: string;
  status?: string;
  downloadedFile?: string;
  error?: string;
}

/** 提供商配置（GET/POST/DELETE /api/providers） */
export interface ProviderConfig {
  name: string;
  builtin?: boolean;
  aliases?: string[];
  officialSite?: string;
  releasePage?: string;
  githubRepo?: string;
  format?: string;
  downloadUrl?: string;
  note?: string;
}

export interface ProviderDeleteResult {
  message: string;
  removed: boolean;
}

/** 已安装软件（GET /api/installed） */
export interface InstalledApp {
  displayName: string;
  version?: string;
  installedVersion?: string;
  latestVersion?: string;
  status?: string;
  matchedType?: string;
  publisher?: string;
}

/** 已安装分页（GET /api/installed/page） */
export interface InstalledPage {
  items: InstalledApp[];
  total: number;
  page: number;
  pages: number;
}

export interface InstalledSyncResult {
  synced: number;
  manifestFile: string;
}

/** 异步任务 */
export interface Job {
  id: string;
  type: string;
  title: string;
  state: "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED" | string;
  progress: number;
  done: number;
  total: number;
  message?: string;
  error?: string;
  logs?: string[];
  result?: unknown;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface JobCancelResult {
  message: string;
  cancelled: boolean;
}

/** 定时检查配置（GET/POST /api/schedule） */
export interface ScheduleInfo {
  enabled: boolean;
  intervalMinutes: number;
  lastAutoCheckAt?: string;
  lastAutoCheckSummary?: string;
  nextCheckAt?: string;
}

/** 目录初始化结果（POST /api/init） */
export interface InitResult {
  configs: unknown[];
  configFile: string;
}

// ---------- 查询类 ----------

export const getStatus = () => http.get<unknown, UpdateStatus>("/status");

export const getSoftware = () => http.get<unknown, SoftwareManifest>("/software");

export const getSoftwareDetail = (name: string) =>
  http.get<unknown, SoftwareDetail>("/software/detail", { params: { name } });

export const searchSoftware = (pattern: string) =>
  http.get<unknown, SearchEntry[]>("/search", { params: { pattern, dir: 1 } });

export const getVersions = (name: string, limit = 100) =>
  http.get<unknown, VersionCatalog>("/versions", { params: { name, limit } });

export const getProviders = () => http.get<unknown, ProviderConfig[]>("/providers");

export const getInstalled = () => http.get<unknown, InstalledApp[]>("/installed");

export interface InstalledPageQuery {
  page: number;
  size: number;
  q?: string;
  status?: string;
  matched?: string;
}

export const getInstalledPage = (params: InstalledPageQuery) =>
  http.get<unknown, InstalledPage>("/installed/page", { params });

/** 批量取软件图标：显示名 → dataURL；解析失败的名称不在结果里（前端字母占位） */
export const getInstalledIcons = (names: string[]) =>
  http.get<unknown, Record<string, string>>("/installed/icons", {
    params: { names: names.join("|") },
  });

export const getJobs = () => http.get<unknown, Job[]>("/jobs");

export const getJob = (id: string) =>
  http.get<unknown, Job>("/jobs/get", { params: { id } });

export const getSchedule = () => http.get<unknown, ScheduleInfo>("/schedule");

// ---------- 命令类 ----------

export const downloadSoftware = (data: {
  name: string;
  version?: string | null;
  dryRun?: boolean;
}) => http.post<unknown, DownloadResult>("/download", data);

export const initDir = (data: { online: boolean; rename?: Record<string, string> }) =>
  http.post<unknown, InitResult>("/init", data);

export const saveProvider = (data: Record<string, unknown>) =>
  http.post<unknown, unknown>("/providers", data);

export const deleteProvider = (name: string) =>
  http.delete<unknown, ProviderDeleteResult>("/providers", { params: { name } });

export const syncInstalled = () =>
  http.post<unknown, InstalledSyncResult>("/installed/sync");

export interface JobCreateBody {
  type: "check" | "update" | "download" | "installed-check";
  only?: string;
  dryRun?: boolean;
  name?: string;
  version?: string;
}

export const createJob = (data: JobCreateBody) =>
  http.post<unknown, Job>("/jobs/create", data);

export const cancelJob = (id: string) =>
  http.post<unknown, JobCancelResult>("/jobs/cancel", null, { params: { id } });

export const saveSchedule = (data: { enabled: boolean; intervalMinutes: number }) =>
  http.post<unknown, ScheduleInfo>("/schedule", data);

export const saveSettings = (data: UpdateSettings) =>
  http.post<unknown, unknown>("/settings", data);
