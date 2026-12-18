import type { TraceSpan } from "../api/trace";
import type { ReTreeItem } from "@repo/ui/re-tree";

/** Span 标签可能含请求头、SQL 参数或凭据；展示前按常见敏感键脱敏。 */
const SENSITIVE_TAG = /(?:password|passwd|secret|token|authorization|cookie|api[-_]?key|access[-_]?key|private[-_]?key)/i;
const SENSITIVE_VALUE = /((?:password|passwd|secret|token|authorization|cookie|api[-_]?key|access[-_]?key|private[-_]?key)\s*[=:]\s*)([^\s,;]+)/gi;

/** 键名命中敏感词直接遮全值；普通键里的 `password=...` 等片段也遮掉。 */
function redactValue(key: string, value: string): string {
  if (SENSITIVE_TAG.test(key)) return value ? "******" : value;
  return value.replace(SENSITIVE_VALUE, (_match, prefix: string) => `${prefix}******`);
}

export function redactSpanTags(tags?: Array<{ key: string; value: string }>): Array<{ key: string; value: string }> {
  return (tags ?? []).filter((tag) => tag != null).map((tag) => {
    const key = String(tag.key ?? "");
    return { key, value: redactValue(key, String(tag.value ?? "")) };
  });
}

export interface SpanNode extends ReTreeItem {
  id: string;
  label: string;
  span: TraceSpan;
  children: SpanNode[];
}

/** Span ID 仅在 segment 内唯一；JSON 编码避免标识中的分隔符造成碰撞。 */
export function spanKey(span: Pick<TraceSpan, "traceId" | "segmentId" | "spanId">): string {
  return JSON.stringify([span.traceId, span.segmentId, String(span.spanId)]);
}

/**
 * 只依据真实父节点建树，不用时间相邻关系猜调用关系；多父引用完整保留在 span.refs。
 *
 * 先为全部节点确定父节点后再挂树，避免「父 Span 起始时间晚于子 Span」时子节点被误留为根；
 * 最后统一破环，保证异常数据也不会让 ReTree 无限递归。
 */
export function buildSpanTree(spans: TraceSpan[]): SpanNode[] {
  const nodes = new Map<string, SpanNode>();
  const nodesBySpanKey = new Map<string, SpanNode[]>();
  for (const span of [...spans].filter((item) => item != null).sort((a, b) => a.startTime - b.startTime)) {
    const identity = spanKey(span);
    const siblings = nodesBySpanKey.get(identity) ?? [];
    const id = siblings.length === 0 ? identity : `${identity}#duplicate-${siblings.length + 1}`;
    const node: SpanNode = {
      id,
      label: span.endpointName || span.serviceName || span.spanId || "span",
      span,
      children: [],
    };
    siblings.push(node);
    nodesBySpanKey.set(identity, siblings);
    nodes.set(id, node);
  }

  for (const siblings of nodesBySpanKey.values()) {
    if (siblings.length < 2) continue;
    siblings.forEach((node, index) => {
      node.label = `${node.label}（重复 Span 标识 ${index + 1}/${siblings.length}，关系可能不完整）`;
    });
  }

  const parentOf = new Map<string, string>();
  for (const node of nodes.values()) {
    const span = node.span;
    const identity = spanKey(span);
    const candidates: string[] = [];
    if (span.parentSpanId != null && span.parentSpanId !== "" && String(span.parentSpanId) !== "-1") {
      candidates.push(spanKey({ ...span, spanId: String(span.parentSpanId) }));
    }
    for (const ref of (span.refs ?? []).filter((item) => item != null)) {
      candidates.push(spanKey({
        traceId: ref.traceId || span.traceId,
        segmentId: ref.parentSegmentId,
        spanId: ref.parentSpanId,
      }));
    }
    const parent = candidates
      .filter((candidate) => candidate !== identity)
      .map((candidate) => nodesBySpanKey.get(candidate))
      .find((matches) => matches?.length === 1)?.[0];
    if (parent) parentOf.set(node.id, parent.id);
  }

  // 环形/时钟倒挂数据可能形成 A→B→A；在闭环处断开一条边，其余关系保留。
  for (const id of nodes.keys()) {
    const seen = new Set<string>();
    let cursor: string | undefined = id;
    while (cursor && parentOf.has(cursor)) {
      if (seen.has(cursor)) {
        parentOf.delete(cursor);
        break;
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }
  }

  const roots: SpanNode[] = [];
  for (const node of nodes.values()) {
    const parentId = parentOf.get(node.id);
    if (parentId && nodes.has(parentId)) nodes.get(parentId)!.children.push(node);
    else roots.push(node);
  }
  return roots;
}
