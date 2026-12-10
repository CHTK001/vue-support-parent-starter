/**
 * BaklavaJS 节点/连线上挂载的 ReFlowGraph 业务元数据。
 *
 * BaklavaJS 的节点与连接类是第三方对象，这里只扩展字段，不改变其运行机制。
 */
import type { AbstractNode, Connection } from "baklavajs";
import type { FlowEdgeKind } from "./types";

export type FlowPort = "top" | "right" | "bottom" | "left";

export interface BaklavaFlowNodeFields {
  flowId: string;
  flowType: string;
  /** 显示名镜像：Baklava 的 title 不是响应式，换名后靠它刷新卡片。 */
  flowLabel: string;
  flowData: Record<string, unknown>;
  flowColor: string;
  flowIconPath: string;
  flowImage: string;
  flowStrokeColor: string;
  flowStrokeWidth: number;
  flowStateText: string;
  flowLooping: boolean;
  flowStatus: string;
  flowFixed: boolean;
}

export type BaklavaFlowNode = AbstractNode & BaklavaFlowNodeFields;

export interface BaklavaFlowEdgeFields {
  flowId: string;
  flowKind: FlowEdgeKind;
  flowLabel: string;
  flowTransfer: boolean;
  flowFromPort: FlowPort;
  flowToPort: FlowPort;
  flowData: Record<string, unknown>;
  flowActive: boolean;
  flowTrace: "upstream" | "downstream" | "muted" | "";
}

export type BaklavaFlowEdge = Connection & BaklavaFlowEdgeFields;

/** 输入接口 key → 端口方向 */
export const INPUT_PORT_KEYS: Record<FlowPort, string> = {
  top: "in_top",
  right: "in_right",
  bottom: "in_bottom",
  left: "in_left",
};

/** 输出接口 key → 端口方向 */
export const OUTPUT_PORT_KEYS: Record<FlowPort, string> = {
  top: "out_top",
  right: "out_right",
  bottom: "out_bottom",
  left: "out_left",
};
