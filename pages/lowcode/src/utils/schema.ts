/**
 * schema 编辑工具。
 *
 * 所有操作都返回新对象（结构共享不改原值），页面只需替换 `schema.value`，
 * 避免深层修改漏触发渲染。
 */
import type { LowcodeNode, LowcodeSchema } from "../types";
import { materialOf } from "../materials";

/** 生成节点 id */
export function newNodeId(): string {
  return `n_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-3)}`;
}

/** 空 schema */
export function emptySchema(): LowcodeSchema {
  return { type: "page", items: [] };
}

/** 解析 schema 文本，非法时抛出可读错误 */
export function parseSchema(text: string | null | undefined): LowcodeSchema {
  if (!text || !text.trim()) {
    return emptySchema();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("schema 不是合法 JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("schema 根节点必须是 JSON 对象");
  }
  const root = parsed as Partial<LowcodeSchema>;
  if (root.type !== "page") {
    throw new Error("schema 根节点 type 必须为 page");
  }
  return {
    type: "page",
    props: root.props ?? {},
    items: sanitizeItems(root.items),
  };
}

/** 递归规整节点数组 */
function sanitizeItems(value: unknown): LowcodeNode[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is LowcodeNode => Boolean(item) && typeof item === "object" && typeof (item as LowcodeNode).type === "string")
    .map((item) => ({
      id: typeof item.id === "string" && item.id ? item.id : newNodeId(),
      type: item.type,
      props: item.props && typeof item.props === "object" ? item.props : {},
      items: sanitizeItems(item.items),
    }));
}

/** 深拷贝 schema（编辑前取副本） */
export function cloneSchema(schema: LowcodeSchema): LowcodeSchema {
  return JSON.parse(JSON.stringify(schema)) as LowcodeSchema;
}

/** 记录节点及其父节点 */
export interface NodeLocation {
  node: LowcodeNode;
  /** 父节点列表（根级为 null） */
  parent: LowcodeNode | null;
}

/** 深度优先查找节点 */
export function findNode(schema: LowcodeSchema, id: string): NodeLocation | null {
  const walk = (items: LowcodeNode[], parent: LowcodeNode | null): NodeLocation | null => {
    for (const item of items) {
      if (item.id === id) {
        return { node: item, parent };
      }
      const found = walk(item.items ?? [], item);
      if (found) {
        return found;
      }
    }
    return null;
  };
  return walk(schema.items, null);
}

/** 统计节点数量 */
export function countNodes(schema: LowcodeSchema): number {
  const walk = (items: LowcodeNode[]): number =>
    items.reduce((total, item) => total + 1 + walk(item.items ?? []), 0);
  return walk(schema.items);
}

/** 按物料创建节点 */
export function createNode(type: string): LowcodeNode {
  const material = materialOf(type);
  return {
    id: newNodeId(),
    type,
    props: { ...(material?.defaultProps ?? {}) },
    items: material?.container ? [] : undefined,
  };
}

/**
 * 新建并插入节点。
 *
 * 目标容器：选中的节点是可容纳子节点的容器时插入其内部，否则插到根级末尾。
 */
export function appendNode(schema: LowcodeSchema, node: LowcodeNode, selectedId?: string): LowcodeSchema {
  const next = cloneSchema(schema);
  const target = selectedId ? findNode(next, selectedId) : null;
  if (target && materialOf(target.node.type)?.container) {
    target.node.items = [...(target.node.items ?? []), node];
  } else {
    next.items = [...next.items, node];
  }
  return next;
}

/** 删除节点 */
export function removeNode(schema: LowcodeSchema, id: string): LowcodeSchema {
  const next = cloneSchema(schema);
  const removeIn = (items: LowcodeNode[]): LowcodeNode[] =>
    items
      .filter((item) => item.id !== id)
      .map((item) => ({ ...item, items: item.items ? removeIn(item.items) : undefined }));
  next.items = removeIn(next.items);
  return next;
}

/** 更新节点属性 */
export function updateNodeProps(
  schema: LowcodeSchema,
  id: string,
  patch: Record<string, unknown>,
): LowcodeSchema {
  const next = cloneSchema(schema);
  const target = findNode(next, id);
  if (target) {
    target.node.props = { ...(target.node.props ?? {}), ...patch };
  }
  return next;
}

/** 在同级内移动节点 */
export function moveNode(schema: LowcodeSchema, id: string, offset: -1 | 1): LowcodeSchema {
  const next = cloneSchema(schema);
  const moveIn = (items: LowcodeNode[]): LowcodeNode[] => {
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) {
      const target = index + offset;
      if (target < 0 || target >= items.length) {
        return items;
      }
      const copy = [...items];
      const [node] = copy.splice(index, 1);
      copy.splice(target, 0, node);
      return copy;
    }
    return items.map((item) => ({ ...item, items: item.items ? moveIn(item.items) : undefined }));
  };
  next.items = moveIn(next.items);
  return next;
}

/** 读取字符串属性 */
export function propText(props: Record<string, unknown> | undefined, key: string, fallback = ""): string {
  const value = props?.[key];
  return value == null ? fallback : String(value);
}

/** 读取数字属性 */
export function propNumber(props: Record<string, unknown> | undefined, key: string, fallback: number): number {
  const value = Number(props?.[key]);
  return Number.isFinite(value) ? value : fallback;
}

/** 读取布尔属性 */
export function propBool(props: Record<string, unknown> | undefined, key: string, fallback = false): boolean {
  const value = props?.[key];
  return typeof value === "boolean" ? value : fallback;
}
