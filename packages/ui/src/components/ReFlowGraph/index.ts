/**
 * ReFlowGraph —— 可视化流程设计器（按主题加载）
 *
 * 支持 SVG.js（缺省，自绘原生 SVG）、BaklavaJS、X6 与 Three.js 2.5D 四种可运行时切换的渲染内核
 * （https://x6.antv.antgroup.com/examples/showcase/practices/#dag）：
 *   - 216×64 横向卡片节点（表面色 + 图标磁贴 + 状态环 + 角标），SVG.js 内核直接绘制 SVG，
 *     X6 内核由 Vue 组件经 `@antv/x6-vue-shape` 渲染
 *   - 四向磁吸端口，连线按语义着色：正常绿 / 异常红 / 条件蓝 / 其余灰，不传递变量转虚线
 *   - 左侧调色板（点击或 HTML5 拖拽入板）、右侧可拖宽停靠属性面板（表单由插槽提供）
 *   - 就地改名、右键菜单、框选、复制粘贴、辅助线、撤销重做、快捷键
 *   - 结构预检（唯一开始、末端必须结束、悬空/孤立告警）、缩放适配、缩略图、PNG 导出
 *
 * 与官方实践的有意差异见 `internals/engine.ts` 文件头（方向约束、平移手势、框选修饰键）
 * 与 README 的「与官方 DAG 实践的差异」一节。
 *
 * 主题：
 *   - default：完整设计器
 *   - koi：只读视图（editable 时才带调色板）
 */
import { defineThemeComponent } from "../../theme";

const themed = defineThemeComponent("ReFlowGraph", {
  default: () => import("./theme/default/ReFlowGraph.vue"),
  koi: () => import("./theme/koi/ReFlowGraph.vue"),
});

export const component = themed.component;
export { themed as install };
export default component;

export type {
  FlowEdgeCreatePatch,
  FlowEdgeUpdatePatch,
  FlowEngineGraph,
  FlowEngineHandlers,
  FlowEngineOptions,
  FlowGraphEngine,
  FlowGraphEngineKind,
  FlowInteractionPatch,
} from "./internals/engine-types";
export type {
  FlowEdge,
  FlowEdgeKind,
  FlowGraphData,
  FlowMenuAction,
  FlowMenuItem,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
  FlowToolbarPosition,
  FlowToolbarVisibility,
} from "./internals/types";
export type {
  FlowGraphLayout,
  FlowStageEdge,
  FlowStageGroup,
  FlowStageItem,
  FlowStageKind,
  FlowStageLayoutOption,
  FlowStageMeta,
  FlowStageModel,
  FlowStageNodeState,
  FlowStageNodeStates,
} from "./internals/stage/types";
export { buildStageFromGraph, flowStageLetter, flowStageRole } from "./internals/stage/types";
