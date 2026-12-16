/**
 * 物料清单。
 *
 * 物料定义同时驱动三处：左侧物料面板、右侧属性面板、渲染器。
 * 新增物料只改这里 + 渲染器里的一个分支，避免三处各写一份字段表。
 */

/** 属性控件类型 */
export type MaterialFieldControl = "text" | "textarea" | "number" | "switch" | "select";

/** 物料属性字段 */
export interface MaterialField {
  key: string;
  label: string;
  control: MaterialFieldControl;
  /** select 控件的选项 */
  options?: Array<{ label: string; value: string }>;
  min?: number;
  max?: number;
  placeholder?: string;
}

/** 物料定义 */
export interface MaterialDef {
  type: string;
  label: string;
  icon: string;
  category: "布局" | "基础" | "表单";
  /** 是否可容纳子节点 */
  container?: boolean;
  /** 新节点默认属性 */
  defaultProps: Record<string, unknown>;
  /** 属性面板字段 */
  fields: MaterialField[];
}

/** 物料清单 */
export const MATERIALS: MaterialDef[] = [
  {
    type: "container",
    label: "容器",
    icon: "Grid",
    category: "布局",
    container: true,
    defaultProps: { direction: "column", gap: 12, padding: 16 },
    fields: [
      {
        key: "direction",
        label: "排列方向",
        control: "select",
        options: [
          { label: "纵向", value: "column" },
          { label: "横向", value: "row" },
        ],
      },
      { key: "gap", label: "间距", control: "number", min: 0, max: 64 },
      { key: "padding", label: "内边距", control: "number", min: 0, max: 64 },
    ],
  },
  {
    type: "text",
    label: "文本",
    icon: "Document",
    category: "基础",
    defaultProps: { text: "这是一段文本", fontSize: 16, align: "left", bold: false },
    fields: [
      { key: "text", label: "内容", control: "textarea" },
      { key: "fontSize", label: "字号", control: "number", min: 12, max: 48 },
      {
        key: "align",
        label: "对齐",
        control: "select",
        options: [
          { label: "左对齐", value: "left" },
          { label: "居中", value: "center" },
          { label: "右对齐", value: "right" },
        ],
      },
      { key: "bold", label: "加粗", control: "switch" },
    ],
  },
  {
    type: "image",
    label: "图片",
    icon: "Picture",
    category: "基础",
    defaultProps: { src: "", alt: "图片", height: 160 },
    fields: [
      { key: "src", label: "图片地址", control: "text", placeholder: "https://…" },
      { key: "alt", label: "替代文本", control: "text" },
      { key: "height", label: "高度", control: "number", min: 40, max: 640 },
    ],
  },
  {
    type: "button",
    label: "按钮",
    icon: "Pointer",
    category: "基础",
    defaultProps: { text: "按钮", kind: "primary", block: false },
    fields: [
      { key: "text", label: "文案", control: "text" },
      {
        key: "kind",
        label: "样式",
        control: "select",
        options: [
          { label: "主要", value: "primary" },
          { label: "次要", value: "default" },
        ],
      },
      { key: "block", label: "整行宽", control: "switch" },
    ],
  },
  {
    type: "divider",
    label: "分割线",
    icon: "Minus",
    category: "基础",
    defaultProps: {},
    fields: [],
  },
  {
    type: "spacer",
    label: "间距",
    icon: "Rank",
    category: "布局",
    defaultProps: { height: 24 },
    fields: [{ key: "height", label: "高度", control: "number", min: 4, max: 200 }],
  },
  {
    type: "form-input",
    label: "单行输入",
    icon: "EditPen",
    category: "表单",
    defaultProps: { label: "字段名称", placeholder: "请输入", required: false },
    fields: [
      { key: "label", label: "字段名", control: "text" },
      { key: "placeholder", label: "占位提示", control: "text" },
      { key: "required", label: "必填", control: "switch" },
    ],
  },
  {
    type: "form-textarea",
    label: "多行输入",
    icon: "Memo",
    category: "表单",
    defaultProps: { label: "备注", placeholder: "请输入内容", rows: 3, required: false },
    fields: [
      { key: "label", label: "字段名", control: "text" },
      { key: "placeholder", label: "占位提示", control: "text" },
      { key: "rows", label: "行数", control: "number", min: 2, max: 8 },
      { key: "required", label: "必填", control: "switch" },
    ],
  },
  {
    type: "form-select",
    label: "下拉选择",
    icon: "Select",
    category: "表单",
    defaultProps: { label: "选项", placeholder: "请选择", options: "选项A,选项B", required: false },
    fields: [
      { key: "label", label: "字段名", control: "text" },
      { key: "placeholder", label: "占位提示", control: "text" },
      { key: "options", label: "选项（逗号分隔）", control: "text" },
      { key: "required", label: "必填", control: "switch" },
    ],
  },
  {
    type: "form-submit",
    label: "提交按钮",
    icon: "Promotion",
    category: "表单",
    defaultProps: { text: "提交" },
    fields: [{ key: "text", label: "文案", control: "text" }],
  },
];

/** 按类型取物料定义 */
export function materialOf(type: string): MaterialDef | undefined {
  return MATERIALS.find((item) => item.type === type);
}

/** 物料类型的中文名 */
export function materialLabel(type: string): string {
  return materialOf(type)?.label ?? type;
}
