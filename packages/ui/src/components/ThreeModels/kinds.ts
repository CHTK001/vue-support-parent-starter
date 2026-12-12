/**
 * 2.5D 模型的种类与清单（**不含 three**）。
 *
 * <p>主题层 / 属性面板只需要「有哪些造型可选」，不应该为此把整个 three 拖进包里，
 * 所以种类与清单单独放这里；几何实现留在 {@code index.ts}。</p>
 */

/** 流程节点模型：卡片 / 立柱 / 圆球 / 棱形 / 六棱柱 / 叠板。 */
export type NodeModelKind = "slab" | "pillar" | "orb" | "octa" | "prism6" | "stack";

/** 设备运行状态（组态页据此着色与启停动画，不是装饰标签）。 */
export type ModelStatus = "running" | "standby" | "fault" | "offline";

/** 模型可接受的运行参数（只有实现了的模型才登记，不实现的禁止在清单里冒称可驱动）。 */
export type ModelParam = "level" | "opening" | "speed";

/** 组态快照点位：状态 + 数值参数（键名即后端点位名）。不含 three，属性面板等轻量消费方可用。 */
export interface ScadaSnapshotPoint {
  status?: ModelStatus;
  values?: Partial<Record<ModelParam, number>>;
}

/** 组态快照：设备标识 → 点位；`quality` 标新鲜度，`updatedAt` 为快照时刻。 */
export interface ScadaSnapshot {
  points: Record<string, ScadaSnapshotPoint>;
  quality?: "good" | "stale" | "bad";
  updatedAt?: number;
}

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

/** SCADA 设备模型清单：`params` 只登记真正实现驱动的模型，`ports` 是可对接的接管名。 */
export const EQUIPMENT_MODEL_OPTIONS: ReadonlyArray<{
  value: EquipmentModelKind;
  label: string;
  hint: string;
  ports: string[];
  params: ModelParam[];
}> = [
  { value: "pump", label: "离心泵", hint: "底座 + 蜗壳 + 电机，进口在左、出口在上", ports: ["inlet", "outlet"], params: ["speed"] },
  { value: "tank", label: "储罐", hint: "立式罐体 + 顶盖，液位随读数升降", ports: ["inletTop", "outletBottom"], params: ["level"] },
  { value: "valve", label: "阀门", hint: "管段 + 阀体 + 手轮，开度驱动手轮高低", ports: ["inlet", "outlet"], params: ["opening"] },
  { value: "hx", label: "换热器", hint: "卧式筒体 + 两端封头，双侧接管在顶部", ports: ["leftTop", "rightTop"], params: [] },
  { value: "column", label: "塔器", hint: "细高筒体 + 裙座 + 平台环", ports: ["feed", "top"], params: [] },
  { value: "fan", label: "风机", hint: "开放叶轮 + 网罩环，叶轮看得见转", ports: ["inlet"], params: ["speed"] },
  { value: "pipe", label: "弯管", hint: "90° 弯头，端点与弧线严格对齐", ports: ["right", "top"], params: [] },
  { value: "water", label: "水面", hint: "半透明水面 + 波纹线", ports: [], params: ["level"] },
];
