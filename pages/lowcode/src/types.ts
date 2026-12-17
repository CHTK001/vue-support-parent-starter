/**
 * 低代码页面搭建类型。
 *
 * schema 采用 `{ type: "page", items: LowcodeNode[] }` 的树形结构：
 * 节点 = `id + type + props + 子节点`，与 tmagic-editor 的 DSL 形状一致，
 * 后续把画布替换成 @tmagic/editor 时存储与接口不需要改。
 */

/** 页面类型 */
export type LowcodePageType = "PAGE" | "FORM";

/** 页面状态 */
export type LowcodePageStatus = "DRAFT" | "PUBLISHED";

/** 页面（后端实体） */
export interface LowcodePage {
  id: string;
  code: string;
  name: string;
  type: LowcodePageType;
  /** 草稿 schema（JSON 文本） */
  schema: string;
  status: LowcodePageStatus;
  version: number;
  publishedVersion: number;
  publishedSchema?: string | null;
  gmtCreate: number;
  gmtModified: number;
}

/** 分页结果 */
export interface LowcodePagePage {
  total: number;
  page: number;
  pageSize: number;
  data: LowcodePage[];
}

/** 渲染产物 */
export interface LowcodeRenderResult {
  id: string;
  code: string;
  name: string;
  type: LowcodePageType;
  version: number;
  schema: string;
}

/** 发布历史快照 */
export interface LowcodePageVersion {
  id: string;
  pageId: string;
  versionNo: number;
  name: string;
  type: LowcodePageType;
  schema: string;
  gmtCreate: number;
}

/** 快照保留策略 */
export interface LowcodeRetention {
  maxVersionsPerPage: number;
  maxAgeDays: number;
}

/** schema 节点 */
export interface LowcodeNode {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  items?: LowcodeNode[];
}

/** 页面 schema */
export interface LowcodeSchema {
  type: "page";
  props?: Record<string, unknown>;
  items: LowcodeNode[];
}
