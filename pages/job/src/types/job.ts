/**
 * 调度中心的前端类型，对应 job-starter 治理接口的出参 VO。
 *
 * 接口面是「任务运行态」（JobRuntimeVO）而不是 sys_job 台账行：哨兵值已由后端归一为 null
 * （lastFireTime=0 → null 表示从未派发，nextFireTime=-1 → null 表示不参与自动调度），
 * 前端不再判断 -1/0。所有写操作按 jobKey（执行器名 / 采集流程的 collect-flow-&lt;流程ID&gt;）定位，
 * jobNo 只作展示——雪花 ID 在 JS 里会失精，后端已统一按字符串出参。
 */

/** 任务运行态（JobRuntimeVO） */
export interface JobRuntime {
  /** 业务编号 */
  jobNo: string;
  /** 任务键：派发标识，与处理器名一致，所有操作的定位键 */
  jobKey: string;
  jobName: string | null;
  desc: string | null;
  /** 分组，collect-flow 表示这一行由采集流程托管 */
  group: string | null;
  /** CRON / FIXED / DELAY / NONE */
  scheduleType: string;
  /** cron 表达式或毫秒间隔，NONE 时为空 */
  scheduleTime: string | null;
  /** 是否启用自动调度 */
  enabled: boolean;
  executeParam: string | null;
  /** 最近一次派发时刻（毫秒），空表示无记录 */
  lastFireTime: number | null;
  /** 下一次触发时刻（毫秒），空表示不参与自动调度 */
  nextFireTime: number | null;
  /** 本节点是否登记了同名处理器 */
  handlerRegistered: boolean;
  /** LOCAL / REMOTE */
  dispatchMode: string | null;
  /** 远程执行器地址，仅 REMOTE 有意义 */
  remoteExecutorAddress: string | null;
  author: string | null;
  failRetry: number | null;
  /** 重试间隔秒，0 为立即重试 */
  retryInterval?: number | null;
  /** 执行超时秒，0 为不限 */
  executeTimeout: number | null;
  /** DO_NOTHING / FIRE_ONCE_NOW */
  misfireStrategy: string | null;
  /**
   * 执行类型：BEAN=对象处理器；裸引擎名（java / groovy）=脚本（完整文件）；
   * GLUE_ + 引擎名大写=片段（只写方法体，后端合成）。
   * 判据只有一条：以 GLUE_ 开头即片段；存量裸值 groovy / GLUE_GROOVY 都按此归一。
   */
  glueType?: string | null;
  /** 代码正文，仅脚本 / 片段任务有值：脚本是完整文件，片段只写方法体 */
  glueSource?: string | null;
  /** 片段版本时刻（毫秒），正文变更后递增，执行器据此失效缓存 */
  glueUpdatetimeMs?: number | null;
  /** 重试前回调处理器名，每次重试前调用 */
  retryCallbackBean?: string | null;
  /** 异常回调处理器名，最终失败时调用 */
  exceptionCallbackBean?: string | null;
  /** 失败告警目标：邮箱（逗号分隔）或 webhook 地址 */
  alarmEmail?: string | null;
  /** 失败告警类型：EMAIL / WEBHOOK，空按 EMAIL */
  alarmType?: string | null;
  /** 最近一次执行结果码：SUCCESS / FAILURE / SKIPPED，空表示尚无执行记录 */
  lastExecuteCode?: string | null;
  /** 最近一次执行的触发时刻（毫秒），空表示尚无执行记录 */
  lastExecuteTime?: number | null;
  /** 任务类型：SCHEDULED=调度任务；DISPATCH=一次性派发任务（NONE 且停用） */
  taskType?: string | null;
  /** 乐观锁版本：编辑保存时原样回传，后端据此判断台账是否已被他人修改 */
  version?: number | null;
}

/** 登记/更新任务入参（JobSpecDTO） */
export interface JobSave {
  jobKey: string;
  jobName?: string;
  desc?: string;
  group?: string;
  scheduleType: string;
  scheduleTime?: string;
  enabled?: boolean;
  executeParam?: string;
  dispatchMode?: string;
  remoteExecutorAddress?: string;
  author?: string;
  failRetry?: number;
  /** 重试间隔秒，0/空为立即重试 */
  retryInterval?: number;
  executeTimeout?: number;
  misfireStrategy?: string;
  /** 执行类型：BEAN（默认，对象处理器）/ 裸引擎名（脚本，完整文件）/ GLUE_+引擎名（片段，方法体） */
  glueType?: string;
  /** 代码正文，执行类型非 BEAN 时必填；片段只写方法体，脚本写完整文件，均按 glueType 区分 */
  glueSource?: string;
  /** 重试前回调处理器名 */
  retryCallbackBean?: string;
  /** 异常回调处理器名 */
  exceptionCallbackBean?: string;
  /** 失败告警目标：邮箱（逗号分隔）或 webhook 地址 */
  alarmEmail?: string;
  /** 失败告警类型：EMAIL / WEBHOOK，空按 EMAIL */
  alarmType?: string;
  /** 编辑前的任务键：与 jobKey 不同时按重命名处理（编辑全字段放开） */
  originJobKey?: string;
  /**
   * 编辑前读到的乐观锁版本：回传后后端按此版本做 CAS，
   * 期间台账被他人改过则保存被拒绝，而不是静默覆盖
   */
  version?: number | null;
}

/** 执行日志行（JobLogVO） */
export interface JobLog {
  logId: string;
  jobId: string | null;
  jobNo: string | null;
  /** 触发键；台账任务名要靠它回查，日志行本身不存名称 */
  jobKey: string | null;
  app: string | null;
  /** CRON / API / MANUAL 等 */
  triggerType: string | null;
  triggerCode: string | null;
  /** SUCCESS / FAILURE / SKIPPED 等 */
  executeCode: string | null;
  costMs: number | null;
  message: string | null;
  executeParam: string | null;
  address: string | null;
  nodeId: string | null;
  filePath: string | null;
  /** 触发时刻（毫秒） */
  triggerTime: number | null;
}

/**
 * 单次执行的日志正文（JobLogContentVO）。
 *
 * 日志行的 message 截断在 4000 字符且只是「结果说明」，长任务的业务日志会被截掉；
 * 完整正文在每次执行一个的日志文件里，filePath 就是它的相对路径。
 */
export interface JobLogContent {
  /** 日志文件相对路径；文件日志未启用时为空串 */
  filePath: string;
  /** 文件是否存在；false 表示本节点没开文件日志，或文件已被清理 */
  exists: boolean;
  /** 文件超过读取上限、只返回了尾部 */
  truncated: boolean;
  /** 日志正文 */
  content: string;
}

/** 调度概览（JobSummaryVO） */
export interface JobSummary {
  /** SCHEDULER / EXECUTOR / SINGLE */
  role: string | null;
  nodeId: string | null;
  leader: boolean;
  group: string | null;
  scanIntervalMs: number;
  preReadMs: number;
  totalJobs: number;
  runningJobs: number;
  stoppedJobs: number;
  localJobs: number;
  remoteJobs: number;
  /** 启用中但本节点没有同名处理器的任务数：这些行每一拍都会记「处理器未注册」 */
  unregisteredJobs: number;
  /**
   * 本机不领取的远程任务数（单机/执行器角色下启用的 REMOTE 行）：这些行既不会被本机单秒循环领走
   * （领取只过 LOCAL），本机也不是下发方，所以在本机永远不出日志。不是调度坏了，是归属在别的节点。
   */
  unclaimedRemoteJobs: number;
  registeredHandlers: number;
  /** 24 小时内的失败派发数 */
  recentFailures: number;
  /** 24 小时内的跳过派发数（含处理器未注册与丢单补记） */
  recentSkipped: number;
  /** 远程分发是否由本节点下发（单机/执行器角色为 false，远程行在本机不会跑） */
  remoteDispatchOwnedByMe: boolean;
  onlineExecutors: string[];
}

/**
 * 传输链路健康指标（JobLinkMetricsVO）。
 *
 * 回答「命令从调度中心走到执行器、日志再回流」这一段发生过的自愈与损耗：
 * 断线补偿重放了多少帧、命令缓冲积压到多深、丢单补记了多少条、执行器去重挡掉多少次
 * 重复帧、重连成功多少次、日志队列丢了多少条，以及执行器本体的处理/丢弃/并发跳过计数。
 * 计数只增不减、重启归零，回答的是「这一轮进程运行以来」而不是历史台账。
 */
export interface JobLinkMetrics {
  /** 断线补偿重放的命令帧数（调度中心侧） */
  replayedCommands: number;
  /** 近期命令缓冲水位峰值（同时刻最多积压过多少条） */
  commandBufferWatermark: number;
  /** 近期命令缓冲容量上限（超出淘汰最旧） */
  commandBufferCapacity: number;
  /** 近期命令缓冲存活时长（毫秒），重放只补该窗口内的命令 */
  commandBufferTtlMs: number;
  /** 丢单补记的 SKIPPED 日志条数（0 在线执行器时写入） */
  missedDispatchRecords: number;
  /** 执行器按消息 id 幂等去重命中次数 */
  executorDedupHits: number;
  /** 执行器连接+注册成功次数（含首次上线与断线重连） */
  executorConnects: number;
  /** 日志队列已满被丢弃的日志条数 */
  logQueueDrops: number;
  /** 执行器计数是否可用（本进程装配了执行器才有值） */
  executorOnline: boolean;
  /** 执行器累计已处理任务数 */
  executorProcessed: number;
  /** 执行器累计因线程池满被丢弃的任务数 */
  executorDropped: number;
  /** 执行器累计因并发策略被跳过的任务数 */
  executorConcurrentSkipped: number;
}

/** 已注册执行器（JobExecutorVO），来自后端处理器注册表 */
export interface JobExecutor {
  /** 执行器名，即 jobKey */
  name: string;
  desc: string | null;
  /** ANNOTATION=@Job 注解扫描；INJECTED=三方模块运行期 register 注入；REMOTE=在线执行器上报 */
  source: "ANNOTATION" | "INJECTED" | "REMOTE";
  /** 处理器实现类全名 */
  handlerClass: string | null;
}

/** 执行器节点（JobNodeVO，远程作业页） */
export interface JobNode {
  /** 同步通道客户端标识 */
  clientId: string;
  /** 执行器自述节点标识（通常带进程号） */
  nodeId: string | null;
  /** 角色（EXECUTOR 等） */
  role: string | null;
  /** 调度中心长链地址（执行器侧配置） */
  serverUrl: string | null;
  /** 处理器清单 */
  handlers: string[];
  /** 处理器数量 */
  handlerCount: number;
  /** 在线状态 */
  online: boolean;
  /** 首次登记时间（毫秒） */
  registeredAt: number;
}

/** 后端统一分页信封（PageResult） */
export interface JobPage<T> {
  pageNo: number;
  pageSize: number;
  totalPages: number;
  total: number;
  data: T[];
}

/** 任务分页查询条件 */
export interface JobQuery {
  pageNum: number;
  pageSize: number;
  /** 关键字：任务名 / 处理器名 / 描述 / 编号 / 负责人 */
  keyword?: string;
  group?: string;
  /** 1 启用 0 停用，空为全部 */
  status?: number;
  /** LOCAL / REMOTE，空为全部 */
  dispatchMode?: string;
  /** 任务类型：SCHEDULED 调度任务 / DISPATCH 派发任务，空为全部（服务端过滤） */
  taskType?: string;
}

/** 日志分页查询条件 */
export interface JobLogQuery {
  pageNum: number;
  pageSize: number;
  keyword?: string;
  jobKey?: string;
  executeCode?: string;
  /** 触发方式精确匹配：CRON / API / MANUAL 等，空为全部 */
  triggerType?: string;
  startTime?: number;
  endTime?: number;
}

/** 采集流程在台账里的固定分组，与后端 CollectFlowJobHandler.JOB_GROUP 一致 */
export const COLLECT_FLOW_GROUP = "collect-flow";

/**
 * 执行日志按小时聚合的一个趋势点（JobTrendPointVO）。
 *
 * 后端按触发时刻分桶聚合，替代「把窗口内日志全量拉到前端再本地分桶」；
 * 窗口内没有日志的桶不在结果里，趋势图需要自行按小时补零。
 */
export interface JobLogTrendPoint {
  /** 桶起点（整点毫秒时间戳） */
  time: number;
  total: number;
  success: number;
  failure: number;
  skipped: number;
}

/** 执行失败次数排名中的一个任务（JobFailureTopVO） */
export interface JobFailureTopItem {
  /** 处理器 Bean 名（任务键） */
  jobKey: string;
  /** 窗口内失败次数 */
  failures: number;
  /** 最近一次失败触发时刻（毫秒），无记录为 null */
  lastFailureTime: number | null;
}

/** 执行耗时统计（JobDurationStatsVO）：平均 / 最大 / P95 只统计记录了耗时的日志行 */
export interface JobDurationStats {
  /** 窗口内日志总行数（含未记录耗时的行） */
  total: number;
  avgCostMs: number | null;
  maxCostMs: number | null;
  p95CostMs: number | null;
}
