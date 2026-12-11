/**
 * 2.5D 模型的种类与清单（**不含 three**）。
 *
 * <p>主题层 / 属性面板只需要「有哪些造型可选」，不应该为此把整个 three 拖进包里，
 * 所以种类与清单单独放这里；几何实现留在 {@code index.ts}。</p>
 */

/** 流程节点模型：卡片 / 立柱 / 圆球 / 棱形 / 六棱柱 / 叠板。 */
export type NodeModelKind = "slab" | "pillar" | "orb" | "octa" | "prism6" | "stack";

/** SCADA 设备模型：泵 / 储罐 / 阀门 / 换热器 / 塔器 / 风机 / 弯管 / 水面。 */
export type EquipmentModelKind =
  | "pump"
  | "tank"
  | "valve"
  | "hx"
  | "column"
  | "fan"
  | "pipe"
  | "water";

export type ModelKind = NodeModelKind | EquipmentModelKind;

/** 流程节点模型的可选清单（顺序即建议展示顺序）。 */
export const NODE_MODEL_OPTIONS: ReadonlyArray<{ value: NodeModelKind; label: string; hint: string }> = [
  { value: "slab", label: "卡片", hint: "圆角卡片 + 文字面板，信息量最大" },
  { value: "pillar", label: "立柱", hint: "竖圆柱 + 底座环，适合步骤 / 服务" },
  { value: "orb", label: "圆球", hint: "球体 + 赤道环，适合入口 / 触发器" },
  { value: "octa", label: "棱形", hint: "八面体，适合判断 / 分支" },
  { value: "prism6", label: "六棱柱", hint: "六边形厚片，适合数据 / 产物" },
  { value: "stack", label: "叠板", hint: "三层叠板，适合批量 / 队列" },
];

/** SCADA 设备模型清单。 */
export const EQUIPMENT_MODEL_OPTIONS: ReadonlyArray<{ value: EquipmentModelKind; label: string; hint: string }> = [
  { value: "pump", label: "离心泵", hint: "底座 + 蜗壳 + 电机 + 进出口" },
  { value: "tank", label: "储罐", hint: "立式罐体 + 顶盖 + 液位带" },
  { value: "valve", label: "阀门", hint: "管段 + 阀体 + 手轮" },
  { value: "hx", label: "换热器", hint: "卧式筒体 + 封头 + 接管" },
  { value: "column", label: "塔器", hint: "细高筒体 + 裙座 + 平台环" },
  { value: "fan", label: "风机", hint: "机壳 + 轮毂 + 叶片" },
  { value: "pipe", label: "弯管", hint: "90° 弯头 + 两段直管" },
  { value: "water", label: "水面", hint: "半透明水面 + 波纹线" },
];
