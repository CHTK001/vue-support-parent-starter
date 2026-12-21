/**
 * 软件资源维护模块的数据类型（@pages/software）。
 *
 * <p>字段以后端 `spring-api-support-common-software-starter` 的实体与 DTO 为准，
 * 不回传、不臆造：后端未提供的字段一律可选，界面按真实值展示或显示占位。</p>
 */

/** 平台统一分页体（PageResult）：记录数组字段是 data，总页数字段是 totalPages */
export interface PagedData<T> {
  pageNo: number;
  pageSize: number;
  totalPages: number;
  total: number;
  data: T[];
}

/** 软件提供商（下载模板、版本来源与官网图标） */
export interface SwProvider {
  id: number;
  name: string;
  aliases: string;
  namePatterns: string;
  filePatterns: string;
  officialSite: string;
  releasePage: string;
  githubRepo: string;
  downloadUrl: string;
  versionIndex: string;
  format: string;
  platform: string;
  architecture: string;
  vendor: string;
  region: string;
  category: string;
  /** 提供商类型：software 单软件 / suite 软件集 */
  providerType?: string;
  logoUrl: string;
  note: string;
  builtin: boolean;
  enabled: number;
  sort: number;
  createdAt?: string;
  updatedAt?: string;
}

/** 软件资源目录 */
export interface SwDirectory {
  id: number;
  name: string;
  path: string;
  recursive: boolean;
  enabled: number;
  note: string;
  lastScanAt?: string;
  fileCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** 软件清单行 */
export interface SwSoftware {
  id: number;
  name: string;
  displayName: string;
  providerId?: number;
  platform: string;
  architecture: string;
  tags: string;
  latestVersion: string;
  fileCount?: number;
  note: string;
  status: number;
  createdAt?: string;
  updatedAt?: string;
  /** 最新版本是否已下载（服务端填充，卡片显示「可升级 / 已备份」）。 */
  latestDownloaded?: boolean;
}

/** 软件版本行 */
export interface SwVersion {
  id: number;
  softwareId?: number;
  version: string;
  tag: string;
  downloadUrl: string;
  fileName: string;
  sizeBytes?: number;
  sha256?: string;
  publishedAt?: string;
  prerelease?: boolean;
  downloaded?: number;
  filePath?: string;
  source?: string;
  softwareName?: string;
  platform?: string;
  architecture?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** 任务类型 */
export type SwJobType = "scan" | "check" | "download" | "download-all" | "delete";

/** 任务状态 */
export type SwJobState = "QUEUED" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED";

/** 异步任务 */
export interface SwJob {
  id: number;
  type: SwJobType | string;
  title: string;
  state: SwJobState | string;
  progress?: number;
  unit?: string;
  totalSteps?: number;
  doneSteps?: number;
  message?: string;
  error?: string;
  params?: string;
  result?: string;
  /** asynctask 任务标识（融合后执行底座的任务号） */
  asyncTaskId?: string;
  /** asynctask 链路标识 */
  asyncTraceId?: string;
  /** 来源任务标识（重试链） */
  retryOf?: number;
  /** 重试轮次 */
  retryRound?: number;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
}

/** 配置项定义（后端 SoftwareSettingService.SettingDef） */
export interface SoftwareSettingDef {
  key: string;
  label: string;
  type: "boolean" | "int" | "long" | "string" | "enum" | string;
  defaultValue: string;
  description: string;
  group: string;
  min: number;
  max: number;
}

/** 配置视图（值 + 定义） */
export interface SoftwareSettingView {
  values: Record<string, string>;
  items: SoftwareSettingDef[];
}

/** 提供商分页查询 */
export interface ProviderPageQuery {
  keyword?: string;
  category?: string;
  enabled?: number;
  pageNum: number;
  pageSize: number;
}

/** 目录探测结果 */
export interface DirectoryProbe {
  readable?: boolean;
  path?: string;
  exists?: boolean;
  fileCount?: number;
  files?: number;
  packages?: number;
  message?: string;
  [key: string]: unknown;
}

/** 动态库配置视图（库目录默认指向当前操作系统 lib） */
export interface LibraryConfigView {
  /** 系统名（如 Windows） */
  os?: string;
  /** 已配置的库目录（空串 = 自动指向当前操作系统 lib） */
  dir: string;
  /** 生效的库目录（= dir 或缺省时的 OS lib） */
  resolvedDir: string;
  /** 当前操作系统的候选动态库目录 */
  osLibPaths: string[];
}

/** 本机扫描到的动态库文件 */
export interface LocalLibrary {
  name: string;
  path: string;
  sizeBytes?: number;
  modifiedAt?: string;
}
