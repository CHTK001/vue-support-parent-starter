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
  /** 软件目录（可编辑，保存后后端热切换，无需重启进程） */
  softwareDir?: string | null;
  /** 已安装软件更新的临时下载目录；留空 = 软件目录/.tmp */
  tempDir?: string | null;
  /** 是否按本地软件名和版本统一重命名安装包文件 */
  packageRenameEnabled?: boolean;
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

/**
 * 分类 / 平台 / 厂商 / 区域标签。
 *
 * 后端在清单与检索结果上统一给出有效值（老数据缺字段时按
 * software / windows / official / intl 归一），前端只做展示与筛选。
 */
export interface TagFields {
  /** software（软件）/ library（动态库 / 依赖库） */
  category?: string;
  /** windows / node / java / python / dotnet … */
  platform?: string;
  /** official（官方）/ third-party（三方） */
  vendor?: string;
  /** cn（国内）/ intl（国外） */
  region?: string;
  /** 来源包源标识：registry / npm / maven / pypi / nuget / winget … */
  source?: string;
  /** 第三方来源提示，由后端源契约或提供商配置提供。 */
  sourceWarning?: string;
}

/** 清单中的软件记录 */
export interface SoftwareRecord extends TagFields {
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
export interface SearchEntry extends TagFields {
  name: string;
  localVersion?: string;
  latestVersion?: string;
  status?: string;
  officialSite?: string;
  githubRepo?: string;
  /** 提供检索 / 下载 / 安装的包源标识（下载时原样回传） */
  sourceId?: string;
  /** 包源显示名（如 npm registry / winget） */
  provider?: string;
  /** 一句话描述（包源给出时才有） */
  description?: string;
  downloadUrl?: string;
}

/** 检索快照（GET /api/search/last） */
export interface LastSearch {
  /** 上次检索关键字（无检索时为空） */
  pattern?: string;
  platform?: string;
  category?: string;
  /** 检索时间（ISO-8601） */
  at?: string;
  entries?: SearchEntry[];
}

/** 包源 SPI 能力描述（GET /api/sources） */
export interface SourceInfo extends TagFields {
  id: string;
  label: string;
  platform: string;
  category: string;
  vendor: string;
  region: string;
  /** 是否支持检索 */
  search?: boolean;
  /** 是否有安装命令 */
  install?: boolean;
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
export interface ProviderConfig extends TagFields {
  name: string;
  builtin?: boolean;
  aliases?: string[];
  officialSite?: string;
  releasePage?: string;
  githubRepo?: string;
  format?: string;
  downloadUrl?: string;
  note?: string;
  /** 三方网站来源提示。 */
  sourceWarning?: string;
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
  /** 提交参数快照（download 任务含 name / version / install） */
  params?: Record<string, string>;
}

export interface JobCancelResult {
  message: string;
  cancelled: boolean;
}

export interface JobDeleteResult {
  deleted: boolean;
  message: string;
}

export interface JobClearResult {
  cleared: number;
  message: string;
}

// ---------- 动态库管理 ----------

export interface LibraryFile {
  relativePath: string;
  size: number;
  sha256: string;
  backedUp: boolean;
}

export interface LibraryRecord {
  id: string;
  name: string;
  version?: string;
  source?: string;
  targetDir: string;
  installedAt: string;
  status: "INSTALLED" | "MISSING" | "MODIFIED" | string;
  message: string;
  files: LibraryFile[];
}

export interface LibrarySearchResult {
  name: string;
  path: string;
  size: number;
  lastModified: number;
  extension: string;
  directory: boolean;
}

export interface LibrarySnapshot {
  records: LibraryRecord[];
  engine: Record<string, unknown>;
  targets: Array<{ id: string; label: string; path: string }>;
}

export const getLibraries = () => http.get<unknown, LibrarySnapshot>("/libraries");

export const searchLibraries = (pattern: string, root = "", limit = 100) =>
  http.get<unknown, { engine: Record<string, unknown>; items: LibrarySearchResult[] }>("/libraries/search", {
    params: { pattern, root, limit },
  });

export const installLibrary = (data: {
  name: string;
  version?: string;
  source?: string;
  targetDir: string;
  flatten?: boolean;
}) => http.post<unknown, Job>("/libraries/install", data);

export const repairLibrary = (id: string) =>
  http.post<unknown, Job>("/libraries/repair", { id });

export const removeLibrary = (id: string) =>
  http.post<unknown, { removed: boolean; message: string }>("/libraries/remove", { id });

/** 系统配置快照（GET /api/settings）：当前生效目录 + 配置本体 */
export interface SettingsSnapshot {
  /** 当前生效的软件目录（后端 volatile dir，可热切换） */
  dir: string;
  settings: UpdateSettings;
}

/** 保存设置结果；开启包名重命名时同时返回本次处理统计。 */
export interface SettingsSaveResult {
  settings: UpdateSettings;
  rename?: {
    scanned: number;
    renamed: number;
    skipped: number;
    failed: number;
    lines?: string[];
  } | null;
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

/** 检索参数：platform / category 为空表示不限 */
export interface SearchQuery {
  pattern: string;
  platform?: string;
  category?: string;
}

export const searchSoftware = (pattern: string, opts: { platform?: string; category?: string } = {}) =>
  http.get<unknown, SearchEntry[]>("/search", { params: { pattern, dir: 1, ...opts } });

/** 上次检索结果（检索数据库回放，UI 重新打开时直接显示） */
export const getLastSearch = () => http.get<unknown, LastSearch>("/search/last");

/** 包源 SPI 能力清单（检索 / 下载 / 安装能力由各源声明） */
export const getSources = () => http.get<unknown, SourceInfo[]>("/sources");

export const getVersions = (name: string, limit = 100, source?: string) =>
  http.get<unknown, VersionCatalog>("/versions", { params: { name, limit, source } });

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

export interface TempFileSummary {
  dir: string;
  exists: boolean;
  files: number;
  sizeBytes: number;
}

export interface TempCleanResult {
  dir: string;
  deleted: number;
  sizeBytes: number;
  errors: string[];
}

export const getSettings = () => http.get<unknown, SettingsSnapshot>("/settings");
export const getTempSummary = () => http.get<unknown, TempFileSummary>("/temp/summary");
export const cleanTempFiles = () => http.post<unknown, TempCleanResult>("/temp/clean");

// ---------- 命令类 ----------

export const downloadSoftware = (data: {
  name: string;
  version?: string | null;
  dryRun?: boolean;
  /** 包源标识（不传 / registry 走本地提供商配置解析） */
  source?: string;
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
  type: "check" | "update" | "download" | "installed-check" | "library-install" | "library-repair";
  only?: string;
  dryRun?: boolean;
  name?: string;
  version?: string;
  /** 下载完成后静默安装（已安装软件的「下载对应版本」） */
  install?: boolean;
  /** 覆盖自动判定的静默安装参数（一般留空） */
  installArgs?: string;
  /** 包源标识：npm / maven / pypi / nuget / winget …（决定下载与安装方式） */
  source?: string;
  /** 动态库部署目录与归档展开方式。 */
  targetDir?: string;
  flatten?: boolean;
  /** 动态库修复记录 ID。 */
  id?: string;
}

export const createJob = (data: JobCreateBody) =>
  http.post<unknown, Job>("/jobs/create", data);

export const cancelJob = (id: string) =>
  http.post<unknown, JobCancelResult>("/jobs/cancel", null, { params: { id } });

export const deleteJob = (id: string) =>
  http.post<unknown, JobDeleteResult>("/jobs/delete", null, { params: { id } });

export const clearJobs = () =>
  http.post<unknown, JobClearResult>("/jobs/clear");

/** 多版本切换：把目录内该软件的指定版本标记为「当前使用」，并刷新 .updater/current 硬链接 */
export const selectVersion = (name: string, version?: string | null) =>
  http.post<unknown, SoftwareRecord>("/use", {
    name,
    version: version || undefined,
  });

export const saveSettings = (data: UpdateSettings) =>
  http.post<unknown, SettingsSaveResult>("/settings", data);

// ---------- 实时任务流（SSE，GET /api/jobs/stream） ----------

/**
 * 订阅任务实时流（服务端推送，替代 2s 轮询）。
 *
 * 服务端推送两类命名事件：
 *   - `jobs`：任务全量快照（Job[]，任务状态每次变化整帧推送）
 *   - `ping`：15s 心跳（兼作断连检测）
 *
 * EventSource 断线后浏览器会自动重连，无需手动重试；
 * 返回关闭函数，供组件卸载时调用，避免连接泄漏。
 */
export function openJobsStream(handlers: {
  onJobs: (jobs: Job[]) => void;
  onPing?: () => void;
  onError?: (err: unknown) => void;
}): () => void {
  const es = new EventSource("/api/jobs/stream");
  const onJobsFrame = (ev: MessageEvent) => {
    try {
      const data = JSON.parse(String(ev.data)) as Job[];
      handlers.onJobs(Array.isArray(data) ? data : []);
    } catch {
      /* 单帧解析失败忽略，等下一帧全量快照 */
    }
  };
  es.addEventListener("jobs", onJobsFrame as EventListener);
  if (handlers.onPing) {
    es.addEventListener("ping", () => handlers.onPing?.());
  }
  es.onerror = (err) => handlers.onError?.(err);
  return () => {
    es.removeEventListener("jobs", onJobsFrame as EventListener);
    es.close();
  };
}

// ---------- 提供商模板目录（新增配置时一键预填） ----------

/** 提供商模板：按软件源生态预置字段 */
export interface ProviderTemplate {
  /** 模板名（建议直接作为提供商 name） */
  name: string;
  /** 分组（模板区按组展示） */
  group: string;
  /** 一句话说明 */
  desc: string;
  officialSite?: string;
  releasePage?: string;
  githubRepo?: string;
  /** 包格式（exe / zip / tgz / jar ...） */
  format?: string;
  /** 下载地址模板：{version} 为版本占位符，由后端在下载时替换 */
  downloadUrl?: string;
  aliases?: string[];
  note?: string;
  platform: string;
  category: "software" | "library";
  vendor: "official" | "third-party";
  region: "cn" | "intl";
  sourceWarning?: string;
}

/**
 * 内置模板目录：覆盖主流代码托管、语言生态、容器 / 系统包、应用市场与模型仓库。
 * 仅作预填参考——{version} 会被后端替换，其余路径段需按实际仓库 / 包名改写。
 */
export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  // ===== 代码托管 / 发布平台 =====
  {
    name: "github",
    group: "代码托管 / 发布",
    desc: "GitHub Releases（按仓库最新 Release 解析）",
    officialSite: "https://github.com",
    releasePage: "https://github.com/{owner}/{repo}/releases",
    githubRepo: "{owner}/{repo}",
    format: "zip",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    aliases: ["gh"],
    note: "填 githubRepo 后由后端自动解析最新版本与下载地址。",
  },
  {
    name: "gitee",
    group: "代码托管 / 发布",
    desc: "Gitee Releases",
    officialSite: "https://gitee.com",
    releasePage: "https://gitee.com/{owner}/{repo}/releases",
    format: "zip",
    platform: "windows", category: "software", vendor: "official", region: "cn",
    aliases: ["码云"],
  },
  {
    name: "gitlab",
    group: "代码托管 / 发布",
    desc: "GitLab Releases",
    officialSite: "https://gitlab.com",
    releasePage: "https://gitlab.com/{owner}/{repo}/-/releases",
    format: "zip",
    platform: "windows", category: "software", vendor: "official", region: "intl",
  },
  // ===== 语言生态 =====
  {
    name: "npm",
    group: "语言生态",
    desc: "npm registry（Node.js 包）",
    officialSite: "https://www.npmjs.com",
    releasePage: "https://www.npmjs.com/package/{name}",
    format: "tgz",
    downloadUrl: "https://registry.npmjs.org/{name}/-/{name}-{version}.tgz",
    platform: "node", category: "library", vendor: "official", region: "intl",
    aliases: ["node"],
  },
  {
    name: "pypi",
    group: "语言生态",
    desc: "Python Package Index",
    officialSite: "https://pypi.org",
    releasePage: "https://pypi.org/project/{name}/",
    format: "whl",
    platform: "python", category: "library", vendor: "official", region: "intl",
    note: "项目页用于确认具体包；版本与 wheel/sdist 下载请使用 PyPI 包源 SPI，元数据接口不是安装包直链。",
    aliases: ["pip", "python"],
  },
  {
    name: "maven-central",
    group: "语言生态",
    desc: "Maven Central（Java 构件）",
    officialSite: "https://central.sonatype.com",
    format: "jar",
    downloadUrl: "https://repo1.maven.org/maven2/{groupPath}/{artifactId}/{version}/{artifactId}-{version}.jar",
    platform: "java", category: "library", vendor: "official", region: "intl",
    aliases: ["maven"],
  },
  {
    name: "nuget",
    group: "语言生态",
    desc: "NuGet Gallery（.NET 包）",
    officialSite: "https://www.nuget.org",
    releasePage: "https://www.nuget.org/packages/{name}/",
    format: "nupkg",
    downloadUrl: "https://www.nuget.org/api/v2/package/{name}/{version}",
    platform: "dotnet", category: "library", vendor: "official", region: "intl",
    aliases: ["dotnet"],
  },
  {
    name: "cocoapods",
    group: "语言生态",
    desc: "CocoaPods（iOS / macOS 组件）",
    officialSite: "https://cocoapods.org",
    releasePage: "https://cocoapods.org/pods/{name}",
    platform: "macos", category: "library", vendor: "official", region: "intl",
    note: "仅作 CocoaPods 项目页参考；需按 podspec 的 source 确认真实源码包，CDN 索引不是安装包。",
    aliases: ["pods", "ios"],
  },
  // ===== 容器 / 系统包 =====
  {
    name: "docker-hub",
    group: "容器 / 系统包",
    desc: "Docker Hub 镜像",
    officialSite: "https://hub.docker.com",
    releasePage: "https://hub.docker.com/r/{namespace}/{repo}/tags",
    platform: "linux", category: "software", vendor: "official", region: "intl",
    note: "仅作镜像标签页参考；Registry manifest 不是安装包直链，本配置不声明 Docker 拉取或安装能力。",
    aliases: ["docker"],
  },
  {
    name: "homebrew",
    group: "容器 / 系统包",
    desc: "Homebrew（macOS / Linux）",
    officialSite: "https://brew.sh",
    releasePage: "https://formulae.brew.sh/formula/{name}",
    platform: "macos", category: "software", vendor: "third-party", region: "intl",
    sourceWarning: "Homebrew formula 由社区维护，不等同于各软件作者官方发行；请核对配方、下载域名与校验和。",
    note: "仅作 formula 页面参考；formula JSON 是元数据，需确认具体平台的 bottle 或源码下载地址。",
    aliases: ["brew", "macos"],
  },
  {
    name: "chocolatey",
    group: "容器 / 系统包",
    desc: "Chocolatey（Windows 包管理）",
    officialSite: "https://chocolatey.org",
    releasePage: "https://community.chocolatey.org/packages/{name}/",
    format: "nupkg",
    downloadUrl: "https://community.chocolatey.org/api/v2/package/{name}/{version}",
    platform: "windows", category: "software", vendor: "third-party", region: "intl",
    sourceWarning: "Chocolatey 社区包是第三方维护的安装配方；请核对维护者、安装脚本、下载域名与签名。",
    aliases: ["choco", "windows"],
  },
  {
    name: "winget",
    group: "容器 / 系统包",
    desc: "Windows Package Manager（winget-pkgs 清单）",
    officialSite: "https://github.com/microsoft/winget-pkgs",
    releasePage: "https://github.com/microsoft/winget-pkgs/tree/master/manifests",
    platform: "windows", category: "software", vendor: "third-party", region: "intl",
    sourceWarning: "winget-pkgs 是社区软件清单仓库；清单与各软件厂商发布物不同，请核对 InstallerUrl、哈希和签名。",
    note: "仅作清单目录参考；版本与安装包解析请使用 winget 包源 SPI，仓库目录不是下载直链。",
    aliases: ["winget-pkgs"],
  },
  // ===== 应用市场 =====
  {
    name: "vscode-marketplace",
    group: "应用市场",
    desc: "VS Code 扩展市场",
    officialSite: "https://marketplace.visualstudio.com",
    releasePage: "https://marketplace.visualstudio.com/items?itemName={publisher}.{name}",
    format: "vsix",
    downloadUrl: "https://marketplace.visualstudio.com/_apis/public/gallery/publishers/{publisher}/vsextensions/{name}/{version}/vspackage",
    platform: "windows", category: "library", vendor: "third-party", region: "intl",
    sourceWarning: "扩展由市场中的各发布者提供；请核对发布者身份、权限与扩展来源。",
    aliases: ["vscode", "vsix"],
  },
  {
    name: "jetbrains",
    group: "应用市场",
    desc: "JetBrains Marketplace（IDE 插件）",
    officialSite: "https://plugins.jetbrains.com",
    releasePage: "https://plugins.jetbrains.com/plugin/{pluginId}",
    format: "zip",
    platform: "java", category: "library", vendor: "third-party", region: "intl",
    sourceWarning: "插件由市场中的各发布者提供；请核对插件发布者、权限与兼容版本。",
    note: "仅作插件页面参考；请从具体版本页面取得真实下载地址，pluginId 与更新 ID 不可混用。",
    aliases: ["intellij", "idea"],
  },
  {
    name: "chrome-web-store",
    group: "应用市场",
    desc: "Chrome Web Store（浏览器扩展）",
    officialSite: "https://chromewebstore.google.com",
    format: "crx",
    downloadUrl: "https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prod=chromiumcrx&prodchannel=stable&x=id%3D{extensionId}%26uc",
    platform: "windows", category: "library", vendor: "third-party", region: "intl",
    sourceWarning: "浏览器扩展由各发布者提供；请核对扩展 ID、发布者和权限，下载不代表可自动安装。",
    aliases: ["chrome", "crx"],
  },
  // ===== 模型 / 数据 =====
  {
    name: "huggingface",
    group: "模型 / 数据",
    desc: "Hugging Face Hub（模型 / 数据集）",
    officialSite: "https://huggingface.co",
    releasePage: "https://huggingface.co/{repo}/tree/{version}",
    format: "safetensors",
    platform: "linux", category: "library", vendor: "third-party", region: "intl",
    sourceWarning: "模型与数据由各仓库维护者提供；请核对仓库身份、许可证、文件格式及哈希。",
    note: "模板只指向文件目录；下载地址须包含具体文件名，并将 {version} 用作 revision。",
    aliases: ["hf", "models"],
  },
  // ===== 国内软件镜像（目录不是安装包直链） =====
  {
    name: "tsinghua-mirror", group: "国内软件镜像", desc: "清华大学 TUNA 开源软件镜像站",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/legacy_index",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照软件官网核对版本、架构、哈希和签名。",
    note: "先选择站内具体软件目录，并修改提供商名、平台和包格式；镜像站索引不代表自动支持全部软件。",
  },
  {
    name: "ustc-mirror", group: "国内软件镜像", desc: "中国科学技术大学开源软件镜像站",
    officialSite: "https://mirrors.ustc.edu.cn/", releasePage: "https://mirrors.ustc.edu.cn/",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "中国科学技术大学提供的第三方镜像，可能晚于上游同步；请对照软件官网核对版本、架构、哈希和签名。",
    note: "先选择站内具体软件目录，并修改提供商名、平台和包格式；镜像站索引不代表自动支持全部软件。",
  },
  {
    name: "bfsu-mirror", group: "国内软件镜像", desc: "北京外国语大学开源软件镜像站",
    officialSite: "https://mirrors.bfsu.edu.cn/", releasePage: "https://mirrors.bfsu.edu.cn/legacy_index",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "北京外国语大学提供的第三方镜像，可能晚于上游同步；请对照软件官网核对版本、架构、哈希和签名。",
    note: "先选择站内具体软件目录，并修改提供商名、平台和包格式；镜像站索引不代表自动支持全部软件。",
  },
  {
    name: "python-tsinghua", group: "国内软件镜像", desc: "Python Windows 安装包 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/python/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["python-tuna"],
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 python.org 核对版本、架构、哈希和数字签名。",
    note: "进入版本目录选择 Windows 安装包；此处是 Python 发行文件镜像，与 PyPI 依赖镜像不同。",
  },
  {
    name: "nodejs-tsinghua", group: "国内软件镜像", desc: "Node.js Windows MSI · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/latest/", format: "msi",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["nodejs-tuna"],
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 nodejs.org 核对版本、SHASUMS256 与签名。",
    note: "latest 是当前发行，不等于 LTS；按需要选择版本与架构，再填写安装包直链。",
  },
  {
    name: "temurin-tsinghua", group: "国内软件镜像", desc: "Eclipse Temurin / Adoptium · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/Adoptium/", format: "msi / zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["temurin-tuna"],
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 adoptium.net 核对发行版本、哈希与签名。",
    note: "按 Java 主版本、JDK/JRE、操作系统与架构选择具体安装包。",
  },
  {
    name: "wireshark-tsinghua", group: "国内软件镜像", desc: "Wireshark Windows 安装包 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/wireshark/win64/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["wireshark-tuna"],
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 wireshark.org 核对软件名、版本、哈希与数字签名。",
    note: "目录也包含 Stratoshark；选择 Wireshark 对应版本及架构的安装包。",
  },
  {
    name: "libreoffice-tsinghua", group: "国内软件镜像", desc: "LibreOffice 稳定发行 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/libreoffice/libreoffice/stable/", format: "msi",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["libreoffice-tuna"],
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 libreoffice.org 核对版本、架构、哈希与签名。",
    note: "进入稳定版本目录，再选择 Windows 架构和安装包。",
  },
  {
    name: "vlc-ustc", group: "国内软件镜像", desc: "VLC Windows 安装包 · 中科大镜像",
    officialSite: "https://mirrors.ustc.edu.cn/", releasePage: "https://mirrors.ustc.edu.cn/videolan-ftp/vlc/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "中国科学技术大学提供的第三方镜像，可能晚于上游同步；请对照 videolan.org 核对版本、架构、哈希与签名。",
    note: "进入所需版本下的 win64 或 win32 目录选择安装包。",
  },
  {
    name: "gimp-ustc", group: "国内软件镜像", desc: "GIMP Windows 安装包 · 中科大镜像",
    officialSite: "https://mirrors.ustc.edu.cn/", releasePage: "https://mirrors.ustc.edu.cn/gimp/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "中国科学技术大学提供的第三方镜像，可能晚于上游同步；请对照 gimp.org 核对稳定版本、架构、哈希与签名。",
    note: "进入所需稳定版本分支的 windows 目录选择安装包。",
  },
  {
    name: "git-bfsu", group: "国内软件镜像", desc: "Git for Windows · 北外镜像",
    officialSite: "https://mirrors.bfsu.edu.cn/", releasePage: "https://mirrors.bfsu.edu.cn/github-release/git-for-windows/git/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    aliases: ["git-for-windows-bfsu"],
    sourceWarning: "北京外国语大学提供的第三方镜像，可能晚于上游同步；请对照 gitforwindows.org 核对版本、架构、哈希与数字签名。",
    note: "进入具体发行目录选择 Windows 安装包。",
  },
  {
    name: "huaweicloud-mirror", group: "国内软件镜像", desc: "华为云开源镜像站",
    officialSite: "https://mirrors.huaweicloud.com/", releasePage: "https://mirrors.huaweicloud.com/",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "华为云提供的第三方镜像，可能晚于上游同步；请对照软件官网核对版本、架构、哈希与签名。",
    note: "先选择具体软件的发行目录，并修改提供商名、平台和包格式；依赖仓库、系统镜像与软件安装包需分别配置。",
  },
  {
    name: "apache-maven-tsinghua", group: "国内软件镜像", desc: "Apache Maven 工具发行 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/apache/maven/", format: "zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 maven.apache.org 核对版本、运行环境、哈希与签名。",
    note: "选择 maven-3 或 maven-4 下的 binaries ZIP，需预装兼容 JDK；这是 Maven 工具发行，不是 Maven 构件仓库。",
  },
  {
    name: "apache-tomcat-tsinghua", group: "国内软件镜像", desc: "Apache Tomcat 服务器 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/apache/tomcat/", format: "zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 tomcat.apache.org 核对版本、运行环境、哈希与签名。",
    note: "选择主版本及具体发行的 bin ZIP，确认 JDK 与 Jakarta/Java EE 兼容性；本配置不自动创建 Windows 服务。",
  },
  {
    name: "apache-ant-tsinghua", group: "国内软件镜像", desc: "Apache Ant 二进制发行 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/apache/ant/binaries/", format: "zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 ant.apache.org 核对版本、运行环境、哈希与签名。",
    note: "选择 bin.zip 而非源码或校验文件，需预装兼容 JDK。",
  },
  {
    name: "qt-installer-tsinghua", group: "国内软件镜像", desc: "Qt 在线安装器 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/qt/official_releases/online_installers/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 qt.io 核对安装器版本、架构、许可与数字签名。",
    note: "选择 Windows x64 或 ARM64；安装器后续仍需联网并遵循 Qt 账号与许可要求，不是完整离线 SDK。",
  },
  {
    name: "gradle-huaweicloud", group: "国内软件镜像", desc: "Gradle 工具发行 · 华为云镜像",
    officialSite: "https://mirrors.huaweicloud.com/", releasePage: "https://mirrors.huaweicloud.com/gradle/", format: "zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "华为云提供的第三方镜像，可能晚于上游同步；请对照 gradle.org 核对发行版本、JDK 要求与 SHA-256。",
    note: "bin 为运行包，all 额外含源码与文档，src 为源码；需预装兼容 JDK。",
  },
  {
    name: "powershell-tsinghua", group: "国内软件镜像", desc: "PowerShell Windows MSI · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/PowerShell/PowerShell/", format: "msi",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 PowerShell/PowerShell 官方 Releases 核对版本、架构、哈希与签名。",
    note: "进入发行目录选择 Windows 对应架构 MSI。",
  },
  {
    name: "vscodium-tsinghua", group: "国内软件镜像", desc: "VSCodium 编辑器 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/VSCodium/vscodium/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 vscodium.com 核对版本、架构、哈希与签名。",
    note: "选择 Windows 安装包；VSCodium 与 Microsoft Visual Studio Code 是不同发行。",
  },
  {
    name: "freecad-tsinghua", group: "国内软件镜像", desc: "FreeCAD 三维建模 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/FreeCAD/FreeCAD/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 freecad.org 核对稳定版本、架构、哈希与签名。",
    note: "进入稳定发行目录选择 Windows installer，而非源码包。",
  },
  {
    name: "obs-studio-tsinghua", group: "国内软件镜像", desc: "OBS Studio 录屏直播 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/obsproject/obs-studio/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 obsproject.com 核对版本、架构、哈希与数字签名。",
    note: "选择 Windows 安装包并核对系统与显卡要求。",
  },
  {
    name: "rustdesk-tsinghua", group: "国内软件镜像", desc: "RustDesk 远程桌面客户端 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/rustdesk/rustdesk/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 rustdesk.com 核对客户端版本、架构、哈希与签名。",
    note: "选择 Windows 客户端，而非服务端或其他系统包。",
  },
  {
    name: "dbeaver-tsinghua", group: "国内软件镜像", desc: "DBeaver Community 数据库工具 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/dbeaver/dbeaver/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 dbeaver.io 核对社区版版本、架构、哈希与签名。",
    note: "选择 Windows 社区版安装包，不包含商业版授权。",
  },
  {
    name: "git-lfs-tsinghua", group: "国内软件镜像", desc: "Git LFS 大文件工具 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/git-lfs/git-lfs/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 git-lfs.com 核对版本、架构、哈希与签名。",
    note: "选择 Windows 安装包，需配合 Git 使用。",
  },
  {
    name: "miniforge-tsinghua", group: "国内软件镜像", desc: "Miniforge 环境管理器 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/conda-forge/miniforge/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 conda-forge.org 核对 Miniforge 版本、架构与哈希。",
    note: "选择 Windows Miniforge3 安装器；不是 Anaconda/Miniconda，后续依赖仓库需单独配置。",
  },
  {
    name: "joplin-tsinghua", group: "国内软件镜像", desc: "Joplin 笔记应用 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/laurent22/joplin/", format: "exe",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 joplinapp.org 核对版本、架构、哈希与签名。",
    note: "选择 Windows 桌面端安装包，区分安装版与便携版。",
  },
  {
    name: "ventoy-tsinghua", group: "国内软件镜像", desc: "Ventoy 启动盘工具 · 清华镜像",
    officialSite: "https://mirrors.tuna.tsinghua.edu.cn/", releasePage: "https://mirrors.tuna.tsinghua.edu.cn/github-release/ventoy/Ventoy/", format: "zip",
    platform: "windows", category: "software", vendor: "third-party", region: "cn",
    sourceWarning: "清华大学 TUNA 提供的第三方镜像，可能晚于上游同步；请对照 ventoy.net 核对版本、平台、哈希与签名。",
    note: "选择 windows.zip；制作启动盘需另行确认目标磁盘，本配置不自动写盘。",
  },
  // ===== 常用软件官方发行 =====
  {
    name: "dbeaver", group: "开发工具官方源", desc: "DBeaver Community 数据库管理工具",
    officialSite: "https://dbeaver.io/", releasePage: "https://dbeaver.io/download/", githubRepo: "dbeaver/dbeaver", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["dbeaver-community"],
    note: "选择 Windows 社区版安装包；数据库驱动可能需另行下载。",
  },
  {
    name: "vscodium", group: "开发工具官方源", desc: "VSCodium 项目官方编辑器构建",
    officialSite: "https://vscodium.com/", releasePage: "https://github.com/VSCodium/vscodium/releases", githubRepo: "VSCodium/vscodium", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "VSCodium 项目官方构建，不是 Microsoft Visual Studio Code 发行版。",
  },
  {
    name: "miniforge", group: "开发工具官方源", desc: "conda-forge Miniforge 环境管理器",
    officialSite: "https://conda-forge.org/", releasePage: "https://conda-forge.org/download/", githubRepo: "conda-forge/miniforge", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["miniforge3"],
    note: "Miniforge 项目官方安装器，不是 Anaconda/Miniconda；后续依赖下载由 conda 仓库配置决定。",
  },
  {
    name: "git-lfs", group: "开发工具官方源", desc: "Git LFS 大文件存储工具",
    officialSite: "https://git-lfs.com/", releasePage: "https://github.com/git-lfs/git-lfs/releases", githubRepo: "git-lfs/git-lfs", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["git-large-file-storage"],
    note: "选择 Windows 安装包，需配合 Git 使用。",
  },
  {
    name: "winscp", group: "开发工具官方源", desc: "WinSCP SFTP / FTP 客户端",
    officialSite: "https://winscp.net/", releasePage: "https://winscp.net/eng/download.php", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "从官方页选择安装版或便携版。",
  },
  {
    name: "putty", group: "开发工具官方源", desc: "PuTTY SSH 客户端与工具套件",
    officialSite: "https://www.chiark.greenend.org.uk/~sgtatham/putty/", releasePage: "https://www.chiark.greenend.org.uk/~sgtatham/putty/latest.html", format: "msi",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "按 x64、ARM64 或 x86 选择完整 MSI；单个 EXE 不是完整工具套件。",
  },
  {
    name: "freecad", group: "桌面软件官方源", desc: "FreeCAD 参数化三维建模",
    officialSite: "https://www.freecad.org/", releasePage: "https://www.freecad.org/downloads.php", githubRepo: "FreeCAD/FreeCAD", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "Windows 安装版与便携版分别选择。",
  },
  {
    name: "joplin", group: "桌面软件官方源", desc: "Joplin 笔记应用桌面版",
    officialSite: "https://joplinapp.org/", releasePage: "https://joplinapp.org/download/", githubRepo: "laurent22/joplin", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "选择 Windows 安装版或便携版。",
  },
  {
    name: "keepassxc", group: "桌面软件官方源", desc: "KeePassXC 密码管理器",
    officialSite: "https://keepassxc.org/", releasePage: "https://keepassxc.org/download/", githubRepo: "keepassxreboot/keepassxc", format: "msi",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "选择 Windows MSI；勿与 KeePass 其他发行混用。",
  },
  {
    name: "syncthing", group: "桌面软件官方源", desc: "Syncthing 官方核心同步程序",
    officialSite: "https://syncthing.net/", releasePage: "https://syncthing.net/downloads/", githubRepo: "syncthing/syncthing", format: "zip",
    platform: "windows", category: "software", vendor: "official", region: "intl",
    note: "选择官方 Windows ZIP；官网列出的托盘封装与 Windows 安装器由其他项目维护，不包含在本条官方标记中。",
  },
  {
    name: "winc", group: "开发工具官方源", desc: "WinC 原生代码编辑器",
    officialSite: "https://winc.si/zh-cn/", releasePage: "https://winc.si/zh-cn/downloads/", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["winc-editor"],
    note: "官网提供 Windows EXE、MSI 与便携 ZIP；不是 WinMerge。",
  },
  {
    name: "navicat", group: "开发工具官方源", desc: "Navicat Premium 数据库管理工具",
    officialSite: "https://www.navicat.com.cn/", releasePage: "https://www.navicat.com.cn/download/navicat-premium", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "cn", aliases: ["navicat-premium"],
    note: "官方试用版；商业授权需自行购买。",
  },
  {
    name: "zed", group: "开发工具官方源", desc: "Zed 代码编辑器",
    officialSite: "https://zed.dev", releasePage: "https://github.com/zed-industries/zed/releases", githubRepo: "zed-industries/zed", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["zed-editor"],
  },
  {
    name: "magpie", group: "桌面软件官方源", desc: "Magpie 窗口缩放工具",
    officialSite: "https://github.com/Blinue/Magpie", releasePage: "https://github.com/Blinue/Magpie/releases", githubRepo: "Blinue/Magpie", format: "zip",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["megpie", "magpie-scaler"],
    note: "按 x64 或 ARM64 选择 ZIP。",
  },
  {
    name: "uu-remote", group: "桌面软件官方源", desc: "网易 UU 远程",
    officialSite: "https://uuyc.163.com/", releasePage: "https://uuyc.163.com/download/", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "cn", aliases: ["uuremote", "uuyc", "uu远程", "网易UU远程"],
    note: "官方远程控制客户端；与 UU 加速器不同。",
  },
  {
    name: "bandizip", group: "桌面软件官方源", desc: "Bandizip 压缩工具",
    officialSite: "https://www.bandisoft.com", releasePage: "https://www.bandisoft.com/bandizip/", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["bindzip", "bandi-zip", "班迪压缩"],
  },
  {
    name: "wechat", group: "桌面软件官方源", desc: "微信 Windows 版",
    officialSite: "https://weixin.qq.com", releasePage: "https://weixin.qq.com/#wechat", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "cn", aliases: ["weixin", "微信"],
  },
  {
    name: "qq", group: "桌面软件官方源", desc: "腾讯 QQ Windows 版",
    officialSite: "https://im.qq.com", releasePage: "https://im.qq.com/pcqq", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "cn", aliases: ["tencent-qq", "腾讯QQ"],
  },
  {
    name: "edge", group: "桌面软件官方源", desc: "Microsoft Edge 浏览器",
    officialSite: "https://www.microsoft.com/edge", releasePage: "https://www.microsoft.com/zh-cn/edge/download", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["microsoft-edge", "msedge"],
  },
  {
    name: "anydesk", group: "桌面软件官方源", desc: "AnyDesk 远程桌面",
    officialSite: "https://anydesk.com/", releasePage: "https://anydesk.com/en/downloads/windows", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["any-desk"],
  },
  {
    name: "winrar", group: "桌面软件官方源", desc: "WinRAR 压缩工具",
    officialSite: "https://www.rarlab.com/", releasePage: "https://www.rarlab.com/download.htm", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["rar"],
    note: "官方试用版；按语言和架构选择。",
  },
  {
    name: "xmind", group: "桌面软件官方源", desc: "Xmind 思维导图",
    officialSite: "https://xmind.app/", releasePage: "https://xmind.app/download/", format: "exe",
    platform: "windows", category: "software", vendor: "official", region: "intl", aliases: ["x-mind"],
    note: "部分能力需商业订阅。",
  },
  // ===== 第三方发行 / 镜像（模板仅作来源参考，不代表后端已验证直链） =====
  {
    name: "ffmpeg-gyan",
    group: "第三方发行 / 镜像",
    desc: "Gyan.dev 维护的 FFmpeg Windows 构建",
    officialSite: "https://www.gyan.dev/ffmpeg/builds/",
    releasePage: "https://www.gyan.dev/ffmpeg/builds/",
    format: "7z",
    platform: "windows",
    category: "software",
    vendor: "third-party",
    region: "intl",
    sourceWarning: "这是第三方维护的 FFmpeg Windows 构建，并非 FFmpeg 项目官方二进制；请核对构建说明、来源与文件签名。",
    note: "FFmpeg 项目主要提供源码；该站点提供 Windows 预编译包。下载前核对构建变体与校验信息。",
  },
  {
    name: "ffmpeg-btbn",
    group: "第三方发行 / 镜像",
    desc: "BtbN 维护的 FFmpeg Windows 构建",
    officialSite: "https://github.com/FFmpeg-Builds/FFmpeg-Builds",
    releasePage: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases",
    githubRepo: "FFmpeg-Builds/FFmpeg-Builds",
    format: "zip",
    platform: "windows",
    category: "software",
    vendor: "third-party",
    region: "intl",
    sourceWarning: "这是第三方维护的 FFmpeg 构建，并非 FFmpeg 项目官方二进制；请核对发布者、构建选项与文件签名。",
  },
  {
    name: "portableapps",
    group: "第三方发行 / 镜像",
    desc: "PortableApps.com 便携版应用目录",
    officialSite: "https://portableapps.com/",
    releasePage: "https://portableapps.com/apps",
    format: "paf.exe",
    platform: "windows",
    category: "software",
    vendor: "third-party",
    region: "intl",
    sourceWarning: "PortableApps.com 是第三方重新打包/便携化发行渠道；请确认应用来源、授权与发布者签名。",
    note: "具体应用的下载地址需从对应页面核实后填写。",
  },
  {
    name: "fosshub",
    group: "第三方发行 / 镜像",
    desc: "FossHub 软件发布与下载目录",
    officialSite: "https://www.fosshub.com/",
    releasePage: "https://www.fosshub.com/",
    format: "exe / zip",
    platform: "windows",
    category: "software",
    vendor: "third-party",
    region: "intl",
    sourceWarning: "这是第三方软件分发站点，不等同于各软件项目官网；请回到项目官网交叉核对文件与签名。",
    note: "具体软件页面和直链需按发布项目核实。",
  },
  {
    name: "filehorse",
    group: "第三方发行 / 镜像",
    desc: "FileHorse 第三方软件目录",
    officialSite: "https://www.filehorse.com/",
    releasePage: "https://www.filehorse.com/",
    format: "exe / zip",
    platform: "windows",
    category: "software",
    vendor: "third-party",
    region: "intl",
    sourceWarning: "这是第三方软件下载站，不是软件作者官网；下载前核对版本、发布者、数字签名并优先使用官方来源。",
    note: "仅作为来源目录模板，具体下载地址需人工核实。",
  },
  {
    name: "majorgeeks", group: "第三方发行 / 镜像", desc: "MajorGeeks 第三方软件目录",
    officialSite: "https://www.majorgeeks.com/", releasePage: "https://www.majorgeeks.com/files/",
    platform: "windows", category: "software", vendor: "third-party", region: "intl",
    sourceWarning: "这是第三方软件下载目录，不是软件作者官网；请核对软件官网、版本与文件签名。",
    note: "仅作为来源目录模板，具体软件页面与下载地址需人工核实。",
  },
  {
    name: "filehippo", group: "第三方发行 / 镜像", desc: "FileHippo 第三方软件目录",
    officialSite: "https://filehippo.com/", releasePage: "https://filehippo.com/",
    platform: "windows", category: "software", vendor: "third-party", region: "intl",
    sourceWarning: "这是第三方软件下载站，不是软件作者官网；请优先交叉核对官方发布页和数字签名。",
    note: "仅作为来源目录模板，具体软件页面与下载地址需人工核实。",
  },
];
