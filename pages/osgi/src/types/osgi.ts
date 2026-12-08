/**
 * OSGi 插件管理类型。
 *
 * 字段与后端 `/osgi/bundles` 原始出参一一对应（该端点不套 ReturnResult 信封）。
 */

/** 已安装 bundle 的运行时描述 */
export interface OsgiBundle {
  /** 框架内 bundle 标识 */
  bundleId: number;
  /** 符号名，安装/升级/卸载都以它为准 */
  symbolicName: string;
  /** bundle 版本 */
  version: string;
  /** ACTIVE / RESOLVED / INSTALLED / STARTING / STOPPING / UNINSTALLED */
  state: string;
  /** 安装来源位置，本地 jar 可直接下载 */
  location: string;
}

/** 变更类操作的返回 */
export interface OsgiAction {
  symbolicName?: string;
  success?: boolean;
}

/**
 * 部署目录里的 jar 文件。
 *
 * <p>「卸载」只是把 bundle 从框架里摘掉，jar 仍留在磁盘上；要删文件必须先卸载。
 * 后端把「文件是否存在、是否仍在框架中」一次返回，页面据此决定删除按钮是否可用，
 * 而不是让用户点了才收到「请先卸载」。</p>
 */
export interface OsgiJar {
  /** 部署目录中的文件名 */
  fileName: string;
  /** 文件字节数，读取失败为 -1 */
  size: number;
  /** 最后修改时间（毫秒），读取失败为 0 */
  lastModified: number;
  /** 是否仍是框架中的 bundle */
  installed: boolean;
  /**
   * 符号名。
   *
   * <p>已安装时取框架返回值；未安装时由后端回退读取 MANIFEST——
   * 因此「非 null」表示这是一个合法 bundle，与「当前是否安装」无关。
   * 只有读不出 MANIFEST 的孤儿文件才是 null。</p>
   */
  symbolicName: string | null;
  /** 版本号；未安装时来自 MANIFEST，读不到为 null */
  version?: string | null;
  /** 对应 bundle 的状态，未安装为 null */
  state: string | null;
}

/** 删除 jar 的结果 */
export interface OsgiJarDeleteResult {
  /** 被删除的文件名 */
  fileName: string;
  /** 是否真的删掉了一个文件（已不存在时为 false） */
  deleted: boolean;
  /** 是否移入了回收站（false 表示物理删除或文件本就不存在） */
  recycled: boolean;
}

/** 回收站中的 jar 条目 */
export interface OsgiRecycleItem {
  /** 回收站中的文件名（重名删除时可能带时间戳后缀） */
  fileName: string;
  /** 删除前的原始文件名 */
  originalName: string;
  /** 文件字节数 */
  size: number;
  /** 删除时间（毫秒），边车损坏时退化用文件修改时间 */
  deletedAt: number;
  /** 删除时读到的 OSGi 符号名，未知为空串 */
  symbolicName: string;
  /** 删除时读到的 OSGi 版本，未知为空串 */
  version: string;
}

/**
 * 插件操作实时日志（socket {@code osgi / operation-log}）。
 *
 * <p>字段与后端 {@code OsgiLogEvent} 一一对应：{@code status} 区分开始 / 成功 / 失败，
 * {@code duration} 是后端实测耗时（毫秒），失败时 {@code message} 就是原因。</p>
 */
export interface OsgiLogEntry {
  /** 日志级别：INFO / WARN / ERROR */
  level: string;
  /** 阶段：start / success / failure */
  status: string;
  /** 操作：install / update / start / stop / uninstall / delete-jar / list ... */
  action: string;
  /** 插件符号名，清单类操作可能为空 */
  symbolicName: string;
  /** 说明或错误信息 */
  message: string;
  /** 开始时间戳（毫秒） */
  startedAt: number;
  /** 耗时（毫秒），start 阶段为 0 */
  duration: number;
}

/**
 * 框架统计（`/osgi/stats`）。
 *
 * <p>后端返回 Map，这里只声明页面用到的字段，其余原样保留在索引签名里，
 * 避免后端新增字段时前端类型报错。</p>
 */
export interface OsgiStats {
  /** bundle 总数（含系统 bundle） */
  totalBundles?: number;
  /** 被持有的服务引用数 */
  heldServiceReferences?: number;
  /** 自动启动失败数 */
  autoStartFailures?: number;
  /** 已注册服务类型清单 */
  registeredServiceTypes?: string[];
  [key: string]: unknown;
}

/** 服务注册表中的一条登记（`/osgi/services`） */
export interface OsgiService {
  /** 服务接口类型名 */
  type: string;
  /** 服务持久化 ID */
  pid: string;
  /** 实现类名 */
  implClass: string;
  /** 稳定标识 */
  stableId: string;
  /** OSGi 服务 ID */
  osgiServiceId: number;
  /** 排序值，降序排列，首项即当前生效服务 */
  ranking: number;
  /** 服务属性 */
  properties: Record<string, unknown>;
}

/**
 * 容器侧桥接快照（`/osgi/snapshot`）。
 *
 * <p>用于确认「OSGi 侧变化是否已传导到容器侧」；rejected 是验收拒绝记录，
 * 空对象表示没有拒绝。</p>
 */
export interface OsgiSnapshot {
  /** 框架是否处于活跃状态 */
  frameworkActive?: boolean;
  /** 自动启动失败数 */
  autoStartFailures?: number;
  /** 是否装配了 Bean 桥接 */
  bridgeAvailable?: boolean;
  /** 桥接记录的框架版本号 */
  frameworkVersion?: string;
  /** 是否开启验收 */
  acceptanceEnabled?: boolean;
  /** bundle 生命周期是否触发定义失效 */
  invalidateOnBundleLifecycle?: boolean;
  /** 桥接定义数 */
  definitionCount?: number;
  /** 桥接定义名清单 */
  definitions?: string[];
  /** 验收拒绝记录 */
  rejected?: Record<string, unknown>;
  [key: string]: unknown;
}

/** 批量操作中单个 bundle 的执行结果 */
export interface OsgiBatchItem {
  /** bundle 符号名 */
  symbolicName: string;
  /** 该项是否执行成功 */
  success?: boolean;
  /** 失败原因（success=false 时存在） */
  error?: string;
}

/** 批量启停 / 卸载的汇总结果（`/osgi/bundles/batch-*`） */
export interface OsgiBatchResult {
  /** 提交的符号名个数 */
  total?: number;
  /** 执行成功的个数 */
  successCount?: number;
  /** 执行失败的个数 */
  failureCount?: number;
  /** 逐项执行结果（与提交顺序一致） */
  items?: OsgiBatchItem[];
}

/**
 * bundle 详情（`GET /osgi/bundles/{symbolicName}`）。
 *
 * <p>在清单字段基础上追加 Manifest 头与该 bundle 已注册的服务类型，
 * 供模块详情抽屉展示。</p>
 */
export interface OsgiBundleDetail {
  /** 框架内 bundle 标识 */
  bundleId?: number;
  /** 符号名 */
  symbolicName?: string;
  /** bundle 版本 */
  version?: string;
  /** ACTIVE / RESOLVED / INSTALLED / STARTING / STOPPING / UNINSTALLED */
  state?: string;
  /** 安装来源位置 */
  location?: string;
  /** Manifest 头（Bundle-SymbolicName、Import-Package、Export-Package 等） */
  headers?: Record<string, string>;
  /** 该 bundle 注册到服务注册表的接口类型名 */
  registeredServiceTypes?: string[];
  /**
   * 未满足的依赖（后端按 BundleWiring 诊断）。
   *
   * <p>只在 bundle 非 ACTIVE 且有 wiring 时可能非空；为空既可能表示「不缺」，
   * 也可能表示「从未解析过」，页面需结合 state 表述。</p>
   */
  unresolvedRequirements?: Array<{
    /** 需求命名空间，如 osgi.wiring.package / osgi.wiring.bundle / osgi.service */
    type: string;
    /** 原始 LDAP 过滤器 */
    filter: string;
    /** 人话说明，如「缺少导入包 com.foo」 */
    reason: string;
  }>;
  [key: string]: unknown;
}

/**
 * 框架体征采样点（`GET /osgi/stats/history` 的元素）。
 *
 * <p>后端周期采样框架读数写入内存环形缓冲（不落库，重启后清零），
 * 按时间升序返回；前端据此绘制 bundle 总数 / 活跃数趋势线。</p>
 */
export interface OsgiStatSamplePoint {
  /** 采样时间戳（毫秒） */
  timestamp: number;
  /** 框架是否处于活跃状态 */
  frameworkActive: boolean;
  /** bundle 总数（含系统 bundle） */
  totalBundles: number;
  /** 处于 ACTIVE 状态的 bundle 数 */
  activeBundles: number;
  /** 服务注册表已登记的服务类型数 */
  serviceTypes: number;
  /** 自动启动失败累计数 */
  autoStartFailures: number;
  /** 各生命周期状态 → bundle 数 */
  bundleStates: Record<string, number>;
}

/** 插件操作统计（`GET /osgi/stats/actions` 的元素） */
export interface OsgiActionStatItem {
  /** 操作类型：install / update / start / stop / uninstall / delete-jar 等 */
  action: string;
  /** 总次数（成功 + 失败） */
  total: number;
  /** 成功次数 */
  success: number;
  /** 失败次数 */
  failure: number;
  /** 平均耗时（毫秒） */
  avgDurationMillis: number;
  /** 最近一次该操作的时间戳（毫秒） */
  lastTimestamp: number;
}

/** bundle 状态实时推送载荷（socket 通道 `osgi` / `bundle-state` 的 data 字段） */
export interface OsgiStateEventPayload {
  /** 生命周期动作：installed / started / stopped / updated / uninstalled / state-changed / removed / resolve-failed */
  action: string;
  /** bundle 符号名 */
  symbolicName: string;
  /** 状态变化前状态（仅 state-changed 携带） */
  oldState?: string;
  /** 变化后状态（如 ACTIVE / RESOLVED / UNINSTALLED） */
  newState?: string;
  /** bundle 版本（updated / removed 时携带） */
  version?: string;
  /** 附加说明（如解析失败原因） */
  message?: string;
  /** 事件时间戳（毫秒） */
  timestamp: number;
}
