import type { Component } from "vue";
import type { SegmentedProps } from "element-plus";

export type ReSegmentedValue = string | number | boolean;
export type ReSegmentedOption = ReSegmentedValue | {
  [key: string]: any;
  label?: string;
  value?: ReSegmentedValue;
  disabled?: boolean;
  icon?: string | Component;
  tip?: string;
};

/** 原生 Segmented 属性全部保留，增强属性只影响图标展示。 */
export interface ReSegmentedProps extends SegmentedProps<ReSegmentedOption> {
  layout?: "el" | "icon";
  iconSize?: number | string;
  tooltipProps?: Record<string, unknown>;
}
