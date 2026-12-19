/**
 * 主机画像「长期历史记录」API（纯新增，不复用也不修改 hostProfile.ts）。
 *
 * <p>数据全部来自后端 {@code host_metric_history} 表，经
 * {@code GET /ms/server/host/profile/{hostId}/history} 查询；没有数据时后端返回空数组，
 * 前端据此显示「该区间没有历史记录」，不造数。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { http, unwrapResult } from "@repo/utils";

/** 聚合粒度：raw 原始点 / 1m 每分钟 / 5m 每五分钟 / 1h 每小时 */
export type HostHistoryStep = "raw" | "1m" | "5m" | "1h";

/** 历史曲线数据点（与后端 HostHistoryPointVO 对齐） */
export interface HostHistoryPoint {
  /** 采集时间（ISO 文本） */
  time: string;
  cpuPercent: number | null;
  memPercent: number | null;
  memUsedMb: number | null;
  diskPercent: number | null;
  diskReadKbs: number | null;
  diskWriteKbs: number | null;
  netRxKb: number | null;
  netTxKb: number | null;
  processCount: number | null;
  threadCount: number | null;
  gpuPercent: number | null;
  /** CPU 当前频率（MHz，可空） */
  cpuFreqMhz?: number | null;
  /** CPU 温度（℃，可空） */
  cpuTempC?: number | null;
  /** CPU 功耗（W，可空） */
  cpuPowerW?: number | null;
  /** GPU 温度（℃，可空） */
  gpuTempC?: number | null;
  /** GPU 功耗（W，可空） */
  gpuPowerW?: number | null;
  /** 聚合帧的峰值（raw 帧为 null） */
  cpuMax?: number | null;
  memMax?: number | null;
  diskMax?: number | null;
}

/** 查询参数（from / to 可空，后端默认最近 24 小时） */
export interface HostHistoryOptions {
  from?: string;
  to?: string;
  step?: HostHistoryStep;
}

/**
 * 拉取主机指标历史区间。
 *
 * @param hostId 主机 id
 * @param opts   查询条件（from / to / step）
 * @returns 时间升序的数据点；该区间没有记录时为空数组
 */
export const fetchHostHistory = (hostId: number, opts: HostHistoryOptions = {}) =>
  http()
    .get(`/ms/server/host/profile/${hostId}/history`)
    .query({
      from: opts.from,
      to: opts.to,
      step: opts.step ?? "raw",
    })
    // 大区间聚合查询可能较慢，放宽到 60s
    .timeout(60_000)
    .then(r => unwrapResult<HostHistoryPoint[]>(r));
