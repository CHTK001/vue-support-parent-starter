import type { TreeNodeData } from "element-plus";

export interface ReTreeItem extends TreeNodeData {
  id?: string | number;
  label?: string;
  children?: ReTreeItem[];
  disabled?: boolean;
  bgColor?: string;
  [key: string]: unknown;
}

export interface ReTreeEmitParams {
  item: ReTreeItem;
  tree: ReTreeItem[];
}

/** 节点图标解析结果：给 resolveFileIconName 的入参（图标素材仍由 @repo/assets 决定） */
export interface ReTreeNodeIconSpec {
  /** 参与后缀识别的名称，缺省取节点 label */
  name?: string;
  /** 直接指定后缀（优先于 name） */
  ext?: string;
  /** 目录：渲染为文件夹图标 */
  directory?: boolean;
}

export interface ReTreeDragEvent {
  dragNode: ReTreeItem;
  dropNode: ReTreeItem;
  dragParent: ReTreeItem | null;
  dropParent: ReTreeItem | null;
  tree: ReTreeItem[];
}

export type ReTreeLoader = (node: ReTreeItem) => Promise<ReTreeItem[]> | ReTreeItem[];
