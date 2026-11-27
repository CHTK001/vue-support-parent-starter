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

export const getSettings = () => http.get<unknown, SettingsSnapshot>("/settings");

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
  type: "check" | "update" | "download" | "installed-check";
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
}

export const createJob = (data: JobCreateBody) =>
  http.post<unknown, Job>("/jobs/create", data);

export const cancelJob = (id: string) =>
  http.post<unknown, JobCancelResult>("/jobs/cancel", null, { params: { id } });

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
    downloadUrl: "https://github.com/{owner}/{repo}/releases/download/{version}/",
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
    downloadUrl: "https://gitee.com/{owner}/{repo}/releases/download/{version}/",
    aliases: ["码云"],
  },
  {
    name: "gitlab",
    group: "代码托管 / 发布",
    desc: "GitLab Releases",
    officialSite: "https://gitlab.com",
    releasePage: "https://gitlab.com/{owner}/{repo}/-/releases",
    format: "zip",
    downloadUrl: "https://gitlab.com/{owner}/{repo}/-/releases/{version}/downloads/",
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
    aliases: ["node"],
  },
  {
    name: "pypi",
    group: "语言生态",
    desc: "Python Package Index",
    officialSite: "https://pypi.org",
    releasePage: "https://pypi.org/project/{name}/",
    format: "whl",
    downloadUrl: "https://pypi.org/pypi/{name}/{version}/",
    aliases: ["pip", "python"],
  },
  {
    name: "maven-central",
    group: "语言生态",
    desc: "Maven Central（Java 构件）",
    officialSite: "https://central.sonatype.com",
    format: "jar",
    downloadUrl: "https://repo1.maven.org/maven2/{groupPath}/{artifactId}/{version}/{artifactId}-{version}.jar",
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
    aliases: ["dotnet"],
  },
  {
    name: "cocoapods",
    group: "语言生态",
    desc: "CocoaPods（iOS / macOS 组件）",
    officialSite: "https://cocoapods.org",
    releasePage: "https://cocoapods.org/pods/{name}",
    format: "tar",
    downloadUrl: "https://cdn.cocoapods.org/{name}/{version}/",
    aliases: ["pods", "ios"],
  },
  // ===== 容器 / 系统包 =====
  {
    name: "docker-hub",
    group: "容器 / 系统包",
    desc: "Docker Hub 镜像",
    officialSite: "https://hub.docker.com",
    releasePage: "https://hub.docker.com/r/{namespace}/{repo}/tags",
    format: "image",
    downloadUrl: "https://registry-1.docker.io/v2/{namespace}/{repo}/manifests/{version}",
    aliases: ["docker"],
  },
  {
    name: "homebrew",
    group: "容器 / 系统包",
    desc: "Homebrew（macOS / Linux）",
    officialSite: "https://brew.sh",
    releasePage: "https://formulae.brew.sh/formula/{name}",
    format: "bottle",
    downloadUrl: "https://formulae.brew.sh/api/formula/{name}.json",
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
    aliases: ["choco", "windows"],
  },
  {
    name: "winget",
    group: "容器 / 系统包",
    desc: "Windows Package Manager（winget-pkgs 清单）",
    officialSite: "https://github.com/microsoft/winget-pkgs",
    githubRepo: "microsoft/winget-pkgs",
    releasePage: "https://github.com/microsoft/winget-pkgs/tree/master/manifests",
    format: "yaml",
    downloadUrl: "https://github.com/microsoft/winget-pkgs/raw/master/manifests/{publisher}/{name}/{version}/",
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
    aliases: ["vscode", "vsix"],
  },
  {
    name: "jetbrains",
    group: "应用市场",
    desc: "JetBrains Marketplace（IDE 插件）",
    officialSite: "https://plugins.jetbrains.com",
    releasePage: "https://plugins.jetbrains.com/plugin/{pluginId}",
    format: "zip",
    downloadUrl: "https://plugins.jetbrains.com/plugin/download?pluginId={pluginId}&version={version}",
    aliases: ["intellij", "idea"],
  },
  {
    name: "chrome-web-store",
    group: "应用市场",
    desc: "Chrome Web Store（浏览器扩展）",
    officialSite: "https://chromewebstore.google.com",
    format: "crx",
    downloadUrl: "https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prod=chromiumcrx&prodchannel=stable&x=id%3D{extensionId}%26uc",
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
    downloadUrl: "https://huggingface.co/{repo}/resolve/{version}/",
    aliases: ["hf", "models"],
  },
];
