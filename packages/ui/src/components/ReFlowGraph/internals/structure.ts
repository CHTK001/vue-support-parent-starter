/**
 * ReFlowGraph 结构自检纯逻辑。
 *
 * 各渲染内核共用同一套「唯一开始、末端必须结束、无自环/环/悬空/孤立」口径。
 */
import { findFlowCycle } from "./dagRules";
import type { FlowGraphData, FlowStructureIssue } from "./types";

/**
 * 检查流程结构。
 *
 * <p>判据刻意只保留「会导致执行器跑不下去」的错误：没有开始、多个开始、没有结束、
 * 自环、环、悬空（非结束节点没有出边）、孤立（非开始节点没有入边）。
 * **不对「多个结束节点」告警**——多分支各接自己的结束节点是分支图常态，
 * 按 `ends.length > 1` 报错会把合法图误判成问题（「缺结束节点」由 NO_END 覆盖，
 * 「分支没收到结束」由 DANGLING 覆盖）。</p>
 *
 * @param data 当前图数据
 * @param startType 开始节点 type，默认 start
 * @param endType 结束节点 type，默认 end
 * @returns 问题列表；空数组表示通过
 */
export function checkFlowStructure(
  data: FlowGraphData,
  startType = "start",
  endType = "end",
): FlowStructureIssue[] {
  const issues: FlowStructureIssue[] = [];
  const { nodes, edges } = data;
  if (!nodes.length) {
    return [{ level: "error", code: "NO_START", message: "流程为空，请至少添加开始与结束节点" }];
  }
  const starts = nodes.filter((node) => node.type === startType);
  const ends = nodes.filter((node) => node.type === endType);
  if (!starts.length) issues.push({ level: "error", code: "NO_START", message: "缺少开始节点" });
  if (starts.length > 1) {
    issues.push({ level: "error", code: "MULTI_START", message: `只能有一个开始节点，当前 ${starts.length} 个`, cellId: starts[1].id });
  }
  if (!ends.length) issues.push({ level: "error", code: "NO_END", message: "缺少结束节点，流程必须结束在「结束」节点" });

  const outgoing = new Map<string, number>();
  const incoming = new Map<string, number>();
  edges.forEach((edge) => {
    outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    if (edge.from === edge.to) {
      issues.push({ level: "error", code: "SELF_LOOP", message: `节点「${edge.from}」存在自环连线`, cellId: edge.from });
    }
  });
  const cycle = findFlowCycle(nodes, edges);
  if (cycle.nodeIds.length) {
    issues.push({
      level: "error",
      code: "CYCLE",
      message: `流程存在环形依赖：${cycle.nodeIds.join(" → ")}，请调整连线方向`,
      cellId: cycle.nodeIds[0],
    });
  }
  nodes.forEach((node) => {
    if (!outgoing.get(node.id) && node.type !== endType) {
      issues.push({ level: "error", code: "DANGLING", message: `「${node.label}」没有出边，每条分支都必须收到「结束」节点`, cellId: node.id });
    }
    if (!incoming.get(node.id) && node.type !== startType && starts.length > 0) {
      issues.push({ level: "error", code: "ISOLATED", message: `「${node.label}」没有入边，永远不会被执行`, cellId: node.id });
    }
  });
  return issues;
}
