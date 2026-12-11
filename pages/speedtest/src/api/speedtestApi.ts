/**
 * 网络测速 API（@pages/speedtest）
 *
 * <p>三个端点，全部走真实后端（monitor 后端 /ms/monitor/speedtest/**），
 * 不内置任何 mock 数据；后端未装配原生测速实现时 capability.supported=false，
 * 页面按真实原因展示降级态，不伪造结果。</p>
 */
import { http, unwrapResult } from '@repo/utils';

/** 后端统一信封解包（success/data 信封，成功判定同靠 success） */
const unwrap = <T>(res: unknown): T => unwrapResult<T>(res);

/** 请求体转可序列化对象（接口类型无索引签名，直接传会被 http().data 拒绝） */
const body = (payload: object): Record<string, unknown> => payload as unknown as Record<string, unknown>;

/** 测速方向（后端枚举的 UI 口径） */
export type SpeedTestDirection = 'down' | 'up';

/** 输出模式（后端枚举的 UI 口径） */
export type SpeedTestMode = 'per-ip' | 'total';

/** 测速目标分类 */
export type SpeedTestCategory = 'LAN' | 'INTERNET';

/** 单目标状态 */
export type SpeedTestItemStatus = 'SUCCESS' | 'FAILED' | 'UNSUPPORTED';

/** 测速能力摘要（GET /capability） */
export interface SpeedTestCapability {
  /** 是否可用（libiperf 已装配） */
  supported: boolean;
  /** 实现版本字符串；不可用为 null */
  version: string | null;
  /** 已配置的内网目标 */
  lanTargets: SpeedTestTarget[];
  /** 是否启用互联网目标自动解析 */
  internetEnabled: boolean;
  /** 互联网目标数量（未启用或拉取失败为 0） */
  internetCount: number;
  /** 单次测速时长（秒） */
  durationSeconds: number;
  /** 测速方向：down / up */
  direction: SpeedTestDirection;
  /** 输出模式：per-ip / total */
  mode: SpeedTestMode;
  /** 并发测速数 */
  parallelism: number;
}

/** 测速目标（GET /targets 与能力摘要共用） */
export interface SpeedTestTarget {
  /** 目标 IP */
  ip: string;
  /** 目标端口 */
  port: number;
  /** 展示名（互联网目标为「城市 · 运营商」） */
  label: string;
  /** 来源分类：LAN / INTERNET */
  category: SpeedTestCategory;
}

/** 单个目标的测速结果（POST /run） */
export interface SpeedTestResult {
  /** 目标 IP */
  ip: string;
  /** 目标端口 */
  port: number;
  /** 展示名 */
  label: string;
  /** 来源分类 */
  category: SpeedTestCategory;
  /** 吞吐量（bit/s） */
  bitsPerSecond: number;
  /** 吞吐量（Mbit/s，界面展示口径） */
  mbitsPerSecond: number;
  /** 抖动（毫秒；未测得为 null） */
  jitterMillis: number | null;
  /** 丢包率（%） */
  lossPercent: number;
  /** 状态：SUCCESS / FAILED / UNSUPPORTED */
  status: SpeedTestItemStatus;
  /** 失败原因；成功为 null */
  error: string | null;
}

/** 测速汇总（总计模式填充） */
export interface SpeedTestSummary {
  aggregateBitsPerSecond: number;
  aggregateMbitsPerSecond: number;
  averageBitsPerSecond: number;
  averageMbitsPerSecond: number;
  total: number;
  success: number;
  failed: number;
}

/** 一次测速的完整报告 */
export interface SpeedTestReport {
  results: SpeedTestResult[];
  summary: SpeedTestSummary | null;
}

/** 测速请求（POST /run；可选字段留空用后端配置默认值） */
export interface SpeedTestRunRequest {
  targets?: SpeedTestTarget[];
  withInternet?: boolean;
  durationSeconds?: number;
  direction?: SpeedTestDirection;
  mode?: SpeedTestMode;
  parallelism?: number;
}

/** 测速门户配置（GET/POST /settings） */
export interface SpeedTestSettings {
  /** 默认方向 */
  direction: SpeedTestDirection;
  /** 默认输出模式 */
  mode: SpeedTestMode;
  /** 默认时长（1~300） */
  durationSeconds: number;
  /** 默认并发（1~64） */
  parallelism: number;
  /** 内网目标，ip:port#label，逗号或换行分隔 */
  lanTargets: string;
  /** 是否启用互联网目标 */
  internetEnabled: boolean;
  /** 互联网目标来源：ookla / builtin / url / file */
  internetSource: 'ookla' | 'builtin' | 'url' | 'file';
  /** 自定义 CSV 地址 */
  internetUrl: string;
  /** 本地 CSV 路径 / 内置文件名 */
  internetFile: string;
  /** 最多使用条数，0=全部 */
  internetLimit: number;
}

/** 获取测速门户配置（含已配置目标与默认参数） */
export async function fetchSpeedTestCapability(): Promise<SpeedTestCapability> {
  return unwrap<SpeedTestCapability>(await http().get('/ms/monitor/speedtest/capability'));
}

/** 读取测速门户配置（设置抽屉数据源） */
export async function fetchSpeedTestSettings(): Promise<SpeedTestSettings> {
  return unwrap<SpeedTestSettings>(await http().get('/ms/monitor/speedtest/settings'));
}

/** 保存测速门户配置（后端整体校验，任一不合法即整单拒绝） */
export async function saveSpeedTestSettings(settings: SpeedTestSettings): Promise<SpeedTestSettings> {
  return unwrap<SpeedTestSettings>(
    await http().post('/ms/monitor/speedtest/settings').data(body(settings)),
  );
}

/** 解析后的全部测速目标（内网配置 + 互联网实时解析） */
export async function fetchSpeedTestTargets(): Promise<SpeedTestTarget[]> {
  return unwrap<SpeedTestTarget[]>(await http().get('/ms/monitor/speedtest/targets'));
}

/** 执行一次测速（body 可为空对象表示使用配置默认值） */
export async function runSpeedTest(request: SpeedTestRunRequest): Promise<SpeedTestReport> {
  return unwrap<SpeedTestReport>(
    await http().post('/ms/monitor/speedtest/run').data(body(request ?? {})),
  );
}