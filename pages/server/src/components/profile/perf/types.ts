/**
 * 性能页组件共用类型。
 */

/** 一条图表曲线 */
export interface ChartSeries {
  /** 与采样点一一对应的值；通道缺值为 null（断开不连） */
  values: Array<number | null>;
  /** CSS 颜色（可用 var(--argus-*)） */
  color: string;
  /** 虚线（Argus 用它区分第二条线：写入 / 发送） */
  dashed?: boolean;
  /** 面积填充 */
  fill?: boolean;
}

/** 主区视图页签（Argus 的「概览 / 详情」分段控件） */
export type DevicePage = "overview" | "details";

/** 设备种类 */
export type DeviceKind = "cpu" | "mem" | "disk" | "net" | "gpu" | "battery";

/** 左栏一台设备（一行） */
export interface PerfDevice {
  /** 唯一键："cpu" | "mem" | "disk:0" | "net:2" | "gpu:0" | "battery:0" */
  key: string;
  kind: DeviceKind;
  index: number;
  title: string;
  sub: string;
  color: string;
  preview: Array<number | null>;
  preview2?: Array<number | null> | null;
  previewMax?: number | null;
}
