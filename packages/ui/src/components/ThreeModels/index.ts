/**
 * ThreeModels —— 2.5D 场景的 three.js 模型库。
 *
 * <p>一套模型、两处使用：ReFlowGraph 的 2.5D 内核用「流程节点模型」，
 * SCADA / 组态页用「设备模型」。这里是纯 three.js，不依赖 Vue、不依赖主题，
 * 颜色由调用方传入（引擎从 koi 令牌解析后给 THREE.Color）。</p>
 *
 * <p>约定：所有模型都在 <b>XY 平面朝前</b>（与 2.5D 正交相机一致），
 * 局部原点在模型中心，Z 轴朝观察者；返回的 {@link BuiltModel.labelAnchor}
 * 是标签的挂点（模型顶部中心）。</p>
 */
import * as THREE from "three";
import {
  EQUIPMENT_MODEL_OPTIONS,
  NODE_MODEL_OPTIONS,
  type EquipmentModelKind,
  type ModelKind,
  type ModelParam,
  type ModelStatus,
  type NodeModelKind,
  type ScadaSnapshot,
  type ScadaSnapshotPoint,
} from "./kinds";

export type { EquipmentModelKind, ModelKind, ModelParam, ModelStatus, NodeModelKind, ScadaSnapshot, ScadaSnapshotPoint } from "./kinds";
export { EQUIPMENT_MODEL_OPTIONS, NODE_MODEL_OPTIONS } from "./kinds";

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

/** 建模参数。 */
export interface ModelOptions {
  /** 主色（主题色）。 */
  color?: THREE.ColorRepresentation;
  /** 结构色（底座 / 法兰 / 支架），缺省用主色压暗。 */
  structure?: THREE.ColorRepresentation;
  /** 节点模型宽度（px），仅流程节点使用。 */
  width?: number;
  /** 节点模型高度（px），仅流程节点使用。 */
  height?: number;
  /** 设备整体缩放（1 ≈ 40px 高），仅设备模型使用。 */
  scale?: number;
  /** 是否深色主题：提高环境光与自发光，避免暗底发黑。 */
  dark?: boolean;
}

/** 可旋转部件：运行时按轴匀速转（泵联轴器、风机叶轮）。 */
export interface SpinPart {
  object: THREE.Object3D;
  axis: "x" | "y" | "z";
  /** 角速度（弧度/秒） */
  speed: number;
}

/** 建模结果。 */
export interface BuiltModel {
  /** 模型根节点（调用方可整体摆放到场景里）。 */
  group: THREE.Group;
  /** 标签挂点（局部坐标）。 */
  labelAnchor: THREE.Vector3;
  /** 可旋转部件（由展示台按运行态驱动，缺省不转）。 */
  spinners: SpinPart[];
  /** 接管锚点（局部坐标，key 为接管名）；管线照此对接，不靠人估坐标。 */
  anchors: Record<string, THREE.Vector3>;
  /** 该模型可驱动的参数（与清单 `params` 同源）。 */
  params: ModelParam[];
  /** 当前运行状态（由 `setStatus` 写入，读快照/调试台回显用）。 */
  status: ModelStatus;
  /** 当前数值参数只读快照（键为参数名，值已归一）。 */
  values: { level?: number; opening?: number; speed?: number };
  /**
   * 增量切换主题色（不重建几何）：按建模时各部件与主色/结构色的比例重新映射。
   *
   * <p>页面切明暗时调此方法即可，不再整场 `stage.clear()` + 逐件重建；
   * 当前故障/离线状态色保持不变，选中态自发光随新基础色更新。</p>
   */
  setTheme(theme: { color?: THREE.ColorRepresentation; structure?: THREE.ColorRepresentation; dark?: boolean }): void;
  /** 设置运行状态：故障/离线变色，待机降转速，停转时由展示台按状态决定。 */
  setStatus(status: ModelStatus): void;
  /** 置选中态：外轮廓描边 + 自发光抬高；同一时刻只应有一个选中。 */
  setSelected(selected: boolean): void;
  /** 液位（0–1），仅登记了 `level` 的模型生效（储罐、水面）。 */
  setLevel(ratio: number): void;
  /** 阀门开度（0–100），仅 `opening` 模型生效。 */
  setOpening(percent: number): void;
  /** 转速比率（0–1，只影响转速档位，不直接启停），仅 `speed` 模型生效。 */
  setSpeed(ratio: number): void;
  /** 释放几何与材质（纹理由调用方自己管理）。 */
  dispose(): void;
}

/**
 * 把一份快照批量绑到模型集合（键为设备标识，与摆放时的 `pickId` 同键）。
 *
 * <p>只驱动模型登记了的参数；未登记的参数与未知标识直接跳过（不抛错），
 * 快照缺失的设备保持原样。返回真正被更新的标识清单，供页面做差量提示。</p>
 */
export function applySnapshot(
  models: Map<string, BuiltModel>,
  snapshot: ScadaSnapshot,
): string[] {
  const updated: string[] = [];
  for (const [id, point] of Object.entries(snapshot.points)) {
    const model = models.get(id);
    if (!model) continue;
    if (point.status) model.setStatus(point.status);
    const v = point.values ?? {};
    if (v.level !== undefined && model.params.includes("level")) model.setLevel(v.level);
    if (v.opening !== undefined && model.params.includes("opening")) model.setOpening(v.opening);
    if (v.speed !== undefined && model.params.includes("speed")) model.setSpeed(v.speed);
    updated.push(id);
  }
  return updated;
}

/** 模型内部驱动钩子（状态着色、参数映射），组装时一并登记到结果上。 */
interface ModelDriver {
  anchors?: Record<string, THREE.Vector3>;
  params?: ModelParam[];
  /** 建模时的主色与结构色（未做暗色提亮的原始值），供 `setTheme` 按比例重映射。 */
  baseColor?: THREE.Color;
  /** 建模时的结构色（原始值）；未传时由主色派生。 */
  baseStructure?: THREE.Color;
  onStatus?: (status: ModelStatus) => void;
  onLevel?: (ratio: number) => void;
  onOpening?: (percent: number) => void;
  onSpeed?: (ratio: number) => void;
}

/* ------------------------------------------------------------------ */
/* 内部工具                                                            */
/* ------------------------------------------------------------------ */

const DEFAULT_COLOR = "#4f7cff";

function toColor(value: THREE.ColorRepresentation | undefined, fallback: string): THREE.Color {
  // three 不认 `var(--x)` 这类 CSS 变量串：调用方没解析就回落兜底色，避免整块几何变黑
  if (typeof value === "string" && value.trim().startsWith("var(")) return new THREE.Color(fallback);
  try {
    return new THREE.Color(value ?? fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

/** 结构色：主色压暗并降饱和，避免和主体抢视觉。 */
function structureOf(color: THREE.Color, override?: THREE.ColorRepresentation): THREE.Color {
  if (override) return new THREE.Color(override);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.max(0, hsl.s * 0.55), Math.max(0.12, hsl.l * 0.42));
}

/**
 * 几何复用：同参数圆柱/盒/球/圆环只建一份，按引用计数释放。
 *
 * <p>所有几何都必须经 `acquireGeometry` 取得并在模型 `dispose` 时 `releaseGeometry`，
 * 直接 `new` 的几何不在缓存内、由 `wrap.dispose` 按原路径释放。缓存键带几何类型与全部构造参数，
 * 浮点参数先量化到 0.001，避免 2.9999999 与 3.0 各建一份。</p>
 */
const geometryCache = new Map<string, { geometry: THREE.BufferGeometry; refs: number }>();

function acquireGeometry(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const existing = geometryCache.get(key);
  if (existing) {
    existing.refs += 1;
    return existing.geometry;
  }
  const geometry = create();
  geometryCache.set(key, { geometry, refs: 1 });
  return geometry;
}

function releaseGeometry(geometry: THREE.BufferGeometry | undefined): void {
  if (!geometry) return;
  for (const [key, entry] of geometryCache) {
    if (entry.geometry !== geometry) continue;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      geometryCache.delete(key);
      geometry.dispose();
    }
    return;
  }
  geometry.dispose();
}

function quantize(value: number): string {
  return Math.round(value * 1000).toString();
}

function material(
  color: THREE.Color,
  options: { roughness?: number; metalness?: number; emissive?: number; transparent?: number } = {},
): THREE.MeshStandardMaterial {
  const { roughness = 0.5, metalness = 0.12, emissive = 0, transparent } = options;
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive: emissive > 0 ? color.clone().multiplyScalar(emissive) : new THREE.Color(0x000000),
  });
  if (transparent !== undefined) {
    m.transparent = true;
    m.opacity = transparent;
  }
  return m;
}

/** 状态色（故障红 / 离线灰），与组态页图例同语义；主题色由调用方传入时优先。 */
const STATUS_COLORS: Record<ModelStatus, string> = {
  running: "",
  standby: "",
  fault: "#e5484d",
  offline: "#8b95a5",
};

/**
 * 由原始主色/结构色推导当前主题该用的色板（与各构建入口同口径：暗色提亮 1.18/1.55）。
 *
 * <p>每次 `setTheme` 都从原始色重算，绝不拿已提亮色再乘，重复切换不漂移。</p>
 */
function themePalette(
  rawColor: THREE.Color | undefined,
  rawStructure: THREE.Color | undefined,
  dark?: boolean,
): { color: THREE.Color; structure: THREE.Color } | null {
  if (!rawColor) return null;
  const color = rawColor.clone();
  const structure = rawStructure?.clone() ?? structureOf(rawColor);
  if (dark) {
    color.multiplyScalar(1.18);
    structure.multiplyScalar(1.55);
  }
  return { color, structure };
}

/** 统一包装：建组、记录几何材质、给出释放函数及运行参数接口。 */
function wrap(
  group: THREE.Group,
  labelAnchor: THREE.Vector3,
  spinners: SpinPart[] = [],
  driver: ModelDriver = {},
): BuiltModel {
  // 建模时算局部包围盒：此时 group 还没被摆到舞台，setFromObject 给的是局部坐标。
  // 选中时若改在已摆放的 group 上调用，会把世界坐标（已含平移/旋转）再当局部坐标用 → 双重偏移（实证蓝圈偏位）。
  const localBox = new THREE.Box3().setFromObject(group);
  // 原色存档：状态着色还原时用；流动小球等交互件标 paint=false 不入存档，避免被状态色误染
  // 同时存建模色比例：主题切换时按 (当前色/建模色) 的通道比例映射到新主题，避免逐件猜哪件是主色/结构色
  const baseColor = driver.baseColor?.clone();
  const baseStructure = driver.baseStructure?.clone() ?? (baseColor ? structureOf(baseColor) : undefined);
  // 原色存档分两档：主体（主色系）与结构件（结构色系）分别存，故障时两档一起染红，
  // 否则远观故障泵仍是蓝结构件、与图例「1 项报警」对不上（实测全景教训）。
  const primaries = new Map<THREE.Mesh, { color: THREE.Color; emissive: THREE.Color; base: THREE.Color; role: "main" | "structure" }>();
  const nearColor = (a: THREE.Color, b: THREE.Color) => Math.abs(a.r - b.r) < 0.02 && Math.abs(a.g - b.g) < 0.02 && Math.abs(a.b - b.b) < 0.02;
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && (mesh.material as THREE.Material)?.userData?.paint !== false) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat?.color) {
        const role: "main" | "structure" = baseStructure && baseColor && nearColor(mat.color, baseStructure) && !nearColor(mat.color, baseColor)
          ? "structure"
          : "main";
        primaries.set(mesh, { color: mat.color.clone(), emissive: mat.emissive.clone(), base: mat.color.clone(), role });
      }
    }
  });
  let outline: THREE.LineSegments | null = null;
  let isSelectedNow = false;

  function applySelected(selected: boolean): void {
    isSelectedNow = selected;
    if (selected && !outline) {
      // 用建模时的局部包围盒拼 12 条棱线做选中框（不能在摆放后重算，见 localBox 注释）
      const min = localBox.min.clone();
      const max = localBox.max.clone();
      const corners = [
        new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(max.x, min.y, min.z),
        new THREE.Vector3(max.x, max.y, min.z), new THREE.Vector3(min.x, max.y, min.z),
        new THREE.Vector3(min.x, min.y, max.z), new THREE.Vector3(max.x, min.y, max.z),
        new THREE.Vector3(max.x, max.y, max.z), new THREE.Vector3(min.x, max.y, max.z),
      ];
      const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      const points = pairs.flatMap(([a, b]) => [corners[a], corners[b]]);
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      outline = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x4f7cff }));
      outline.name = "selection-outline";
      group.add(outline);
    }
    if (outline) outline.visible = selected;
    for (const [mesh, saved] of primaries) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) continue;
      if (selected) mat.emissive.copy(saved.color).multiplyScalar(0.32);
      else mat.emissive.copy(saved.emissive);
    }
  }

  // 选中环：独立于主体材质的发光描边（不改材质 emissive，避免共享材质串扰）
  let halo: THREE.Mesh | null = null;
  function applyHalo(selected: boolean): void {
    if (selected && !halo) {
      const size = new THREE.Vector3();
      localBox.getSize(size);
      const center = localBox.getCenter(new THREE.Vector3());
      const radius = Math.max(size.x, size.y) * 0.62;
      halo = new THREE.Mesh(
        torusGeometry(radius, Math.max(1.2, radius * 0.035), 8, 48),
        new THREE.MeshBasicMaterial({ color: 0x4f7cff, transparent: true, opacity: 0.9 }),
      );
      halo.name = "selection-halo";
      halo.position.copy(center);
      // 放在模型前方一点，避免被本体遮住
      halo.position.z += size.z * 0.5 + 4;
      group.add(halo);
    }
    if (halo) halo.visible = selected;
  }

  const values: { level?: number; opening?: number; speed?: number } = {};
  let currentStatus: ModelStatus = "running";
  const model: BuiltModel = {
    group,
    labelAnchor,
    spinners,
    anchors: driver.anchors ?? {},
    params: driver.params ?? [],
    get status() { return currentStatus; },
    set status(v: ModelStatus) { currentStatus = v; },
    values,
    setTheme(theme) {
      const rawNextColor = theme.color !== undefined ? toColor(theme.color, "#4f7cff") : baseColor?.clone();
      const rawNextStructure = theme.structure !== undefined
        ? toColor(theme.structure, "#8b95a5")
        : rawNextColor ? structureOf(rawNextColor) : baseStructure?.clone();
      const next = themePalette(rawNextColor, rawNextStructure, theme.dark);
      const nextColor = next?.color;
      const nextStructure = next?.structure;
      for (const [mesh, saved] of primaries) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat || !nextColor || !nextStructure) continue;
        const base = saved.base;
        const near = (a: THREE.Color, b: THREE.Color) => Math.abs(a.r - b.r) < 0.02 && Math.abs(a.g - b.g) < 0.02 && Math.abs(a.b - b.b) < 0.02;
        let target: THREE.Color;
        if (baseColor && near(base, baseColor)) target = nextColor.clone();
        else if (baseStructure && near(base, baseStructure)) target = nextStructure.clone();
        else {
          // 派生色（向白混合的亮面等）：按相对主色的通道比例映射，保留原有明暗层次
          const ref = baseColor ?? nextColor;
          const ratio = (c: number, r: number) => (Math.abs(r) < 0.0001 ? 1 : c / r);
          target = new THREE.Color(
            Math.min(1, nextColor.r * ratio(base.r, ref.r)),
            Math.min(1, nextColor.g * ratio(base.g, ref.g)),
            Math.min(1, nextColor.b * ratio(base.b, ref.b)),
          );
        }
        saved.color.copy(target);
        mat.color.copy(target);
        // 故障/离线：主色与结构色两档一起染（全染红/全压灰），与图例报警语义一致
        if (currentStatus === "fault") mat.color.copy(new THREE.Color(STATUS_COLORS.fault));
        else if (currentStatus === "offline") mat.color.copy(target).lerp(new THREE.Color(STATUS_COLORS.offline), 0.55);
      }
      // 选中自发光在 applySelected 里按 saved.color 算，换色后若当前选中要重算
      if (isSelectedNow) applySelected(true);
    },
    setStatus(status) {
      currentStatus = status;
      const hex = STATUS_COLORS[status];
      for (const [mesh, saved] of primaries) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat) continue;
        if (hex && status === "fault") mat.color.copy(new THREE.Color(hex));
        else if (hex && status === "offline") mat.color.copy(saved.color).lerp(new THREE.Color(hex), 0.55);
        else mat.color.copy(saved.color);
      }
      driver.onStatus?.(status);
    },
    setSelected(selected: boolean) {
      applySelected(selected);
      applyHalo(selected);
    },
    setLevel(ratio) {
      const r = Math.min(1, Math.max(0, ratio));
      values.level = r;
      driver.onLevel?.(r);
    },
    setOpening(percent) {
      const p = Math.min(100, Math.max(0, percent));
      values.opening = p;
      driver.onOpening?.(p);
    },
    setSpeed(ratio) {
      const r = Math.min(1, Math.max(0, ratio));
      values.speed = r;
      driver.onSpeed?.(r);
    },
    dispose() {
      // 几何走引用计数释放（缓存命中时最后一个持有者才真正 dispose），材质仍逐件释放
      const seenGeometries = new Set<THREE.BufferGeometry>();
      group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry && !seenGeometries.has(mesh.geometry)) {
          seenGeometries.add(mesh.geometry);
          releaseGeometry(mesh.geometry);
        }
        const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((item) => item.dispose());
        else m?.dispose();
      });
      group.clear();
    },
  };
  return model;
}

/** 八面体几何（判断节点用，同参数复用一份）。 */
function octaGeometry(r: number): THREE.OctahedronGeometry {
  const key = `octa:${quantize(r)}`;
  return acquireGeometry(key, () => new THREE.OctahedronGeometry(r, 0)) as THREE.OctahedronGeometry;
}

/** 盒几何（同参数复用一份，引用计数释放；工厂体内必须直构，禁止自递归）。 */
function boxGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `box:${quantize(w)}:${quantize(h)}:${quantize(d)}`;
  return acquireGeometry(key, () => new THREE.BoxGeometry(w, h, d)) as THREE.BoxGeometry;
}

/** 水面几何（同参数复用一份，引用计数释放）。 */
function planeGeometry(w: number, h: number): THREE.PlaneGeometry {
  const key = `plane:${quantize(w)}:${quantize(h)}`;
  return acquireGeometry(key, () => new THREE.PlaneGeometry(w, h, 1, 1)) as THREE.PlaneGeometry;
}

/** 球几何（同参数复用一份，引用计数释放）。 */
function sphereGeometry(r: number, widthSeg = 24, heightSeg = 18): THREE.SphereGeometry {
  const key = `sph:${quantize(r)}:${widthSeg}:${heightSeg}`;
  return acquireGeometry(key, () => new THREE.SphereGeometry(r, widthSeg, heightSeg)) as THREE.SphereGeometry;
}

/** 六棱/通用圆柱（顶底同径、轴向 Z 前后）同口径复用，段数进键。 */
function prismGeometry(r: number, depth: number, segments: number): THREE.CylinderGeometry {
  const key = `prism:${quantize(r)}:${quantize(depth)}:${segments}`;
  return acquireGeometry(key, () => new THREE.CylinderGeometry(r, r, depth, segments, 1, false)) as THREE.CylinderGeometry;
}

/** 半球盖（磁极式，参数同球盖构造）同口径复用。 */
function domeGeometry(r: number): THREE.SphereGeometry {
  const key = `dome:${quantize(r)}`;
  return acquireGeometry(key, () => new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)) as THREE.SphereGeometry;
}

/** 圆环几何（同参数复用一份，引用计数释放）。 */
function torusGeometry(radius: number, tube: number, radialSeg = 12, tubularSeg = 36, arc = Math.PI * 2): THREE.TorusGeometry {
  const key = `tor:${quantize(radius)}:${quantize(tube)}:${radialSeg}:${tubularSeg}:${quantize(arc)}`;
  return acquireGeometry(key, () => new THREE.TorusGeometry(radius, tube, radialSeg, tubularSeg, arc)) as THREE.TorusGeometry;
}

/** 轴向圆柱：axis = 圆柱轴方向（同参数复用一份几何，引用计数释放）。 */
function cylinder(
  radius: number,
  height: number,
  axis: "x" | "y" | "z",
  segments = 28,
  radialSegments = 1,
): THREE.CylinderGeometry {
  const key = `cyl:${quantize(radius)}:${quantize(height)}:${axis}:${segments}:${radialSegments}`;
  return acquireGeometry(key, () => {
    const g = new THREE.CylinderGeometry(radius, radius, height, segments, 1, false);
    if (axis === "x") g.rotateZ(Math.PI / 2);
    else if (axis === "z") g.rotateX(Math.PI / 2);
    return g;
  }) as THREE.CylinderGeometry;
}

/* ------------------------------------------------------------------ */
/* 流程节点模型                                                        */
/* ------------------------------------------------------------------ */

function buildPillar(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const radius = Math.min(width, height) * 0.34;
  const bodyHeight = height - 16;

  // 立柱主体
  const body = new THREE.Mesh(cylinder(radius, bodyHeight, "y"), material(color, { roughness: 0.38, metalness: 0.18 }));
  group.add(body);

  // 顶 / 底盖：略微外扩，做出「端面」
  for (const sign of [1, -1]) {
    const cap = new THREE.Mesh(
      cylinder(radius * 1.12, 4, "y"),
      material(color.clone().lerp(new THREE.Color(0xffffff), 0.18), { roughness: 0.3, metalness: 0.25 }),
    );
    cap.position.y = (sign * (bodyHeight - 4)) / 2;
    group.add(cap);
  }

  // 底座环
  const ring = new THREE.Mesh(
    torusGeometry(radius * 1.42, radius * 0.11, 10, 40),
    material(structure, { roughness: 0.55, metalness: 0.3 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -bodyHeight / 2 + 2;
  group.add(ring);

  return wrap(group, new THREE.Vector3(0, bodyHeight / 2 + 12, 0), [], { baseColor: color, baseStructure: structure });
}

function buildOrb(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const radius = Math.min(width, height) * 0.38;

  const body = new THREE.Mesh(sphereGeometry(radius, 32, 24), material(color, { roughness: 0.28, metalness: 0.22 }));
  group.add(body);

  // 赤道环：一眼看出「球」，也给状态色留位置
  const ring = new THREE.Mesh(
    torusGeometry(radius * 1.12, radius * 0.06, 8, 48),
    material(structure, { roughness: 0.35, metalness: 0.5 }),
  );
  group.add(ring);

  return wrap(group, new THREE.Vector3(0, radius + 14, 0), [], { baseColor: color, baseStructure: structure });
}

function buildOcta(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const radius = Math.min(width, height) * 0.46;

  // 八面体：判断节点的「分叉」语义
  const body = new THREE.Mesh(
    octaGeometry(radius),
    material(color, { roughness: 0.32, metalness: 0.35, emissive: 0.06 }),
  );
  group.add(body);

  const waist = new THREE.Mesh(
    torusGeometry(radius * 0.78, radius * 0.05, 8, 40),
    material(structure, { roughness: 0.4, metalness: 0.45 }),
  );
  waist.rotation.x = Math.PI / 2;
  group.add(waist);

  return wrap(group, new THREE.Vector3(0, radius + 12, 0), [], { baseColor: color, baseStructure: structure });
}

function buildPrism6(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const radius = Math.min(width, height) * 0.44;
  const depth = 18;

  // 六棱柱：轴向朝观察者，像一块「厚的六边形铭牌」
  const body = new THREE.Mesh(
    prismGeometry(radius, depth, 6),
    material(color, { roughness: 0.42, metalness: 0.16 }),
  );
  body.rotation.x = Math.PI / 2;
  group.add(body);

  // 顶面薄片：把「面」提亮，正对相机时更立体
  const face = new THREE.Mesh(
    prismGeometry(radius * 0.82, 2.4, 6),
    material(color.clone().lerp(new THREE.Color(0xffffff), 0.22), { roughness: 0.3, metalness: 0.2 }),
  );
  face.rotation.x = Math.PI / 2;
  face.position.z = depth / 2 + 1.2;
  group.add(face);

  const edge = new THREE.Mesh(
    torusGeometry(radius * 1.02, radius * 0.045, 6, 6),
    material(structure, { roughness: 0.5, metalness: 0.4 }),
  );
  edge.position.z = depth / 2;
  group.add(edge);

  return wrap(group, new THREE.Vector3(0, radius + 12, 0), [], { baseColor: color, baseStructure: structure });
}

/**
 * 圆角卡片外壳（与 2.5D 引擎的卡片同形，只是不带文字面板）。
 *
 * <p>引擎里卡片会把 Canvas 文字面贴在它前面，所以这里只造「壳」；
 * 展示页与需要纯几何卡片的场景可以直接用。</p>
 */
function buildSlab(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const radius = Math.min(18, height * 0.28);
  const shape = new THREE.Shape();
  const w = width - 8;
  const h = height - 8;
  shape.moveTo(-w / 2 + radius, -h / 2);
  shape.lineTo(w / 2 - radius, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + radius);
  shape.lineTo(w / 2, h / 2 - radius);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - radius, h / 2);
  shape.lineTo(-w / 2 + radius, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - radius);
  shape.lineTo(-w / 2, -h / 2 + radius);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + radius, -h / 2);

  const body = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 12, bevelEnabled: true, bevelSegments: 2, bevelSize: 1.4, bevelThickness: 1.4, curveSegments: 6 }),
    material(color, { roughness: 0.46, metalness: 0.06 }),
  );
  group.add(body);

  // 左缘类型色带：与引擎卡片同一识别符号
  const bar = new THREE.Mesh(boxGeometry(5, h - 10, 2), material(structure, { roughness: 0.5, metalness: 0.2 }));
  bar.position.set(-w / 2 + 6, 0, 13.4);
  group.add(bar);

  return wrap(group, new THREE.Vector3(0, h / 2 + 16, 0), [], { baseColor: color, baseStructure: structure });
}

function buildStack(color: THREE.Color, structure: THREE.Color, width: number, height: number): BuiltModel {
  const group = new THREE.Group();
  const w = width * 0.82;
  const h = height * 0.52;

  // 三层叠板：层次感表达「批量 / 队列 / 多层」
  for (let index = 0; index < 3; index += 1) {
    const scale = 1 - index * 0.12;
    const plate = new THREE.Mesh(
      boxGeometry(w * scale, h * scale, 6 + index * 0.5),
      material(
        index === 0 ? color : color.clone().lerp(new THREE.Color(0xffffff), 0.08 + index * 0.12),
        { roughness: 0.4, metalness: 0.14 },
      ),
    );
    plate.position.set(0, index * 8, index * 12);
    group.add(plate);
  }

  // 底部托板
  const base = new THREE.Mesh(boxGeometry(w * 1.04, 3, 26), material(structure, { roughness: 0.6, metalness: 0.2 }));
  base.position.set(0, -h * 0.5 - 4, 12);
  group.add(base);

  return wrap(group, new THREE.Vector3(0, h * 0.5 + 26, 12), [], { baseColor: color, baseStructure: structure });
}

/** 建流程节点模型（slab 由引擎自己用 Canvas 面板绘制，这里不重复实现）。 */
export function buildNodeModel(kind: NodeModelKind, options: ModelOptions = {}): BuiltModel {
  const color = toColor(options.color, DEFAULT_COLOR);
  const structure = structureOf(color, options.structure);
  // 暗色主题：模型整体提亮、结构件提亮更多，避免在深底上「糊成一团」
  if (options.dark) {
    color.multiplyScalar(1.18);
    structure.multiplyScalar(1.55);
  }
  const width = options.width ?? 216;
  const height = options.height ?? 64;
  switch (kind) {
    case "pillar":
      return buildPillar(color, structure, width, height);
    case "orb":
      return buildOrb(color, structure, width, height);
    case "octa":
      return buildOcta(color, structure, width, height);
    case "prism6":
      return buildPrism6(color, structure, width, height);
    case "stack":
      return buildStack(color, structure, width, height);
    case "slab":
      return buildSlab(color, structure, width, height);
    default:
      // 未知值兜底成卡片，保证永远有可见模型
      return buildSlab(color, structure, width, height);
  }
}

/* ------------------------------------------------------------------ */
/* SCADA 设备模型                                                       */
/* ------------------------------------------------------------------ */

function buildPump(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();
  const spinners: SpinPart[] = [];
  let speedRatio = 1;
  let statusFactor = 1;
  const applySpeed = (): void => {
    for (const part of spinners) part.speed = 3.4 * speedRatio * statusFactor;
  };

  // 底座
  const base = new THREE.Mesh(boxGeometry(34 * s, 4 * s, 16 * s), material(structure, { roughness: 0.65, metalness: 0.2 }));
  base.position.y = -12 * s;
  group.add(base);

  // 蜗壳（泵体）：轴向朝观察者的圆盘
  const volute = new THREE.Mesh(
    cylinder(9 * s, 9 * s, "z", 28),
    material(color, { roughness: 0.35, metalness: 0.3 }),
  );
  volute.rotation.x = Math.PI / 2;
  volute.position.set(-6 * s, -3 * s, 0);
  group.add(volute);

  // 蜗壳前盖（提亮）
  const cover = new THREE.Mesh(
    cylinder(9.6 * s, 1.6 * s, "z", 28),
    material(color.clone().lerp(new THREE.Color(0xffffff), 0.24), { roughness: 0.3, metalness: 0.25 }),
  );
  cover.rotation.x = Math.PI / 2;
  cover.position.set(-6 * s, -3 * s, 5.2 * s);
  group.add(cover);

  // 电机
  const motor = new THREE.Mesh(cylinder(5.6 * s, 14 * s, "x", 24), material(structure, { roughness: 0.5, metalness: 0.35 }));
  motor.position.set(11 * s, -3 * s, 0);
  group.add(motor);

  // 联轴器：可旋转的盘 + 一段标记块（对称圆柱转起来看不出来）
  const rotor = new THREE.Group();
  rotor.position.set(3.2 * s, -3 * s, 0);
  const coupling = new THREE.Mesh(cylinder(3.2 * s, 3 * s, "x", 16), material(structure, { roughness: 0.4, metalness: 0.5 }));
  rotor.add(coupling);
  const key = new THREE.Mesh(boxGeometry(4.4 * s, 1.6 * s, 1.4 * s), material(color, { roughness: 0.35, metalness: 0.45 }));
  key.position.y = 2.2 * s;
  rotor.add(key);
  group.add(rotor);
  spinners.push({ object: rotor, axis: "x", speed: 3.4 });

  // 进口（水平）与出口（垂直）
  const inlet = new THREE.Mesh(cylinder(3 * s, 9 * s, "x", 18), material(color, { roughness: 0.4, metalness: 0.3 }));
  inlet.position.set(-16 * s, -3 * s, 0);
  group.add(inlet);

  const outlet = new THREE.Mesh(cylinder(3 * s, 12 * s, "y", 18), material(color, { roughness: 0.4, metalness: 0.3 }));
  outlet.position.set(-6 * s, 7 * s, 0);
  group.add(outlet);

  return wrap(group, new THREE.Vector3(0, 18 * s, 0), spinners, {
    baseColor: color,
    baseStructure: structure,
    anchors: {
      inlet: new THREE.Vector3(-20.5 * s, -3 * s, 0),
      outlet: new THREE.Vector3(-6 * s, 13 * s, 0),
    },
    params: ["speed"],
    onSpeed(ratio) { speedRatio = ratio; applySpeed(); },
    onStatus(status) { statusFactor = status === "running" ? 1 : status === "standby" ? 0.12 : 0; applySpeed(); },
  });
}

function buildTank(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();

  const bodyHeight = 30 * s;
  const radius = 11 * s;

  // 罐体
  const body = new THREE.Mesh(cylinder(radius, bodyHeight, "y", 32), material(color, { roughness: 0.45, metalness: 0.2 }));
  group.add(body);

  // 顶盖（半球压扁）
  const dome = new THREE.Mesh(domeGeometry(radius), material(color.clone().lerp(new THREE.Color(0xffffff), 0.12), { roughness: 0.4, metalness: 0.22 }));
  dome.scale.y = 0.55;
  dome.position.y = bodyHeight / 2;
  group.add(dome);

  // 底裙
  const skirt = new THREE.Mesh(cylinder(radius * 1.02, 4 * s, "y", 28), material(structure, { roughness: 0.65, metalness: 0.18 }));
  skirt.position.y = -bodyHeight / 2 - 2 * s;
  group.add(skirt);

  // 液位带（半透明，示意介质高度）：半径必须明显大于罐体，否则会被不透明罐壁挡住只剩一条缝
  const levelHeight = bodyHeight * 0.55;
  const level = new THREE.Mesh(
    cylinder(radius * 1.09, levelHeight, "y", 32),
    material(color.clone().lerp(new THREE.Color(0x22d3ee), 0.55), { roughness: 0.2, metalness: 0.1, transparent: 0.62, emissive: 0.22 }),
  );
  level.position.y = -bodyHeight / 2 + levelHeight / 2;
  group.add(level);

  // 顶部平台环
  const platform = new THREE.Mesh(torusGeometry(radius * 1.16, radius * 0.05, 8, 44), material(structure, { roughness: 0.55, metalness: 0.35 }));
  platform.rotation.x = Math.PI / 2;
  platform.position.y = bodyHeight / 2 - 1.5 * s;
  group.add(platform);

  return wrap(group, new THREE.Vector3(0, bodyHeight / 2 + radius * 0.6 + 8 * s, 0), [], {
    baseColor: color,
    baseStructure: structure,
    anchors: {
      inletTop: new THREE.Vector3(0, bodyHeight / 2 + radius * 0.55, 0),
      outletBottom: new THREE.Vector3(0, -bodyHeight / 2 - 4 * s, 0),
    },
    params: ["level"],
    onLevel(ratio) {
      const height = Math.max(0.4 * s, bodyHeight * ratio);
      level.scale.y = height / levelHeight;
      (level.material as THREE.MeshStandardMaterial).opacity = 0.18 + ratio * 0.45;
      level.position.y = -bodyHeight / 2 + height / 2;
    },
  });
}

function buildValve(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();

  // 两侧管段
  for (const sign of [1, -1]) {
    const pipe = new THREE.Mesh(cylinder(4.2 * s, 12 * s, "x", 22), material(structure, { roughness: 0.55, metalness: 0.3 }));
    pipe.position.x = sign * 9 * s;
    group.add(pipe);
    const flange = new THREE.Mesh(cylinder(5.4 * s, 1.6 * s, "x", 22), material(structure.clone().lerp(new THREE.Color(0xffffff), 0.15), { roughness: 0.5, metalness: 0.35 }));
    flange.position.x = sign * 15 * s;
    group.add(flange);
  }

  // 阀体
  const body = new THREE.Mesh(sphereGeometry(6.4 * s, 26, 18), material(color, { roughness: 0.35, metalness: 0.32 }));
  group.add(body);

  // 阀杆 + 手轮
  const stem = new THREE.Mesh(cylinder(1.4 * s, 8 * s, "y", 12), material(structure, { roughness: 0.45, metalness: 0.5 }));
  stem.position.y = 6.5 * s;
  group.add(stem);

  const wheel = new THREE.Mesh(torusGeometry(5.8 * s, 1.1 * s, 8, 30), material(color.clone().lerp(new THREE.Color(0xffffff), 0.3), { roughness: 0.4, metalness: 0.4 }));
  wheel.rotation.x = Math.PI / 2;
  wheel.position.y = 10.5 * s;
  group.add(wheel);

  return wrap(group, new THREE.Vector3(0, 15 * s, 0), [], {
    baseColor: color,
    baseStructure: structure,
    anchors: {
      inlet: new THREE.Vector3(-15 * s, 0, 0),
      outlet: new THREE.Vector3(15 * s, 0, 0),
    },
    params: ["opening"],
    onOpening(percent) {
      const travel = (percent / 100) * 4.6 * s;
      wheel.position.y = 10.5 * s - travel;
      wheel.rotation.z = (percent / 100) * Math.PI * 1.5;
      stem.scale.y = Math.max(0.35, 1 - (percent / 100) * 0.45);
      stem.position.y = 6.5 * s - travel / 2;
    },
  });
}

function buildHx(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();

  // 卧式筒体
  const shell = new THREE.Mesh(cylinder(9 * s, 26 * s, "x", 30), material(color, { roughness: 0.42, metalness: 0.24 }));
  group.add(shell);

  // 两端封头
  for (const sign of [1, -1]) {
    const head = new THREE.Mesh(sphereGeometry(9 * s, 26, 18), material(color.clone().lerp(new THREE.Color(0xffffff), 0.14), { roughness: 0.38, metalness: 0.26 }));
    head.scale.set(0.45, 1, 1);
    head.position.x = sign * 13 * s;
    group.add(head);
  }

  // 鞍座
  for (const sign of [1, -1]) {
    const saddle = new THREE.Mesh(boxGeometry(4 * s, 8 * s, 10 * s), material(structure, { roughness: 0.65, metalness: 0.18 }));
    saddle.position.set(sign * 8 * s, -11 * s, 0);
    group.add(saddle);
  }

  // 双侧顶部接管：与锚点 leftTop/rightTop 一一对应（一侧进一侧出）
  for (const sign of [-1, 1]) {
    const nozzle = new THREE.Mesh(cylinder(2.6 * s, 7 * s, "y", 18), material(structure, { roughness: 0.5, metalness: 0.3 }));
    nozzle.position.set(sign * 9 * s, 11 * s, 0);
    group.add(nozzle);
  }

  const nozzleBottom = new THREE.Mesh(cylinder(2.6 * s, 7 * s, "y", 18), material(structure, { roughness: 0.5, metalness: 0.3 }));
  nozzleBottom.position.set(0, -11 * s, 0);
  group.add(nozzleBottom);

  return wrap(group, new THREE.Vector3(0, 19 * s, 0), [], {
    baseColor: color,
    baseStructure: structure,
    anchors: {
      leftTop: new THREE.Vector3(-9 * s, 14 * s, 0),
      rightTop: new THREE.Vector3(9 * s, 14 * s, 0),
    },
  });
}

function buildColumn(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();

  const bodyHeight = 44 * s;
  const radius = 7 * s;

  const body = new THREE.Mesh(cylinder(radius, bodyHeight, "y", 30), material(color, { roughness: 0.4, metalness: 0.25 }));
  group.add(body);

  // 裙座
  const skirt = new THREE.Mesh(cylinder(radius * 1.35, 8 * s, "y", 24), material(structure, { roughness: 0.7, metalness: 0.15 }));
  skirt.position.y = -bodyHeight / 2 - 4 * s;
  group.add(skirt);

  // 顶部封头
  const dome = new THREE.Mesh(domeGeometry(radius), material(color.clone().lerp(new THREE.Color(0xffffff), 0.15), { roughness: 0.36, metalness: 0.25 }));
  dome.scale.y = 0.5;
  dome.position.y = bodyHeight / 2;
  group.add(dome);

  // 两层平台环
  for (const factor of [0.18, -0.16]) {
    const ring = new THREE.Mesh(torusGeometry(radius * 1.5, radius * 0.07, 8, 36), material(structure, { roughness: 0.55, metalness: 0.35 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = bodyHeight * factor;
    group.add(ring);
  }

  return wrap(group, new THREE.Vector3(0, bodyHeight / 2 + 10 * s, 0), [], {
    baseColor: color,
    baseStructure: structure,
    anchors: {
      feed: new THREE.Vector3(0, -bodyHeight / 2 - 8 * s, 0),
      top: new THREE.Vector3(0, bodyHeight / 2 + radius * 0.5, 0),
    },
  });
}

function buildFan(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();
  const spinners: SpinPart[] = [];
  let speedRatio = 1;
  let statusFactor = 1;
  const applySpeed = (): void => {
    for (const part of spinners) part.speed = 5.2 * speedRatio * statusFactor;
  };

  // 壁挂式开放叶轮：只有一圈导流环 + 中央轮毂，不做实心机壳（实心圆柱会把叶轮吞掉）
  const rim = new THREE.Mesh(torusGeometry(10 * s, 1.4 * s, 10, 40), material(color, { roughness: 0.45, metalness: 0.35 }));
  group.add(rim);

  // 网罩纵筋：三条细辐与外环同色，读作「风机面」
  for (let index = 0; index < 3; index += 1) {
    const spoke = new THREE.Mesh(boxGeometry(19 * s, 0.7 * s, 0.7 * s), material(structure, { roughness: 0.5, metalness: 0.4 }));
    spoke.rotation.z = (index / 3) * Math.PI;
    spoke.position.z = 2.2 * s;
    group.add(spoke);
  }

  // 转子：轮毂 + 叶片整体绕 Z 转（叶轮在网罩后方，可见转动）
  const rotor = new THREE.Group();
  const hub = new THREE.Mesh(cylinder(2.6 * s, 3 * s, "z", 20), material(color.clone().lerp(new THREE.Color(0xffffff), 0.2), { roughness: 0.4, metalness: 0.3 }));
  rotor.add(hub);
  for (let index = 0; index < 5; index += 1) {
    const blade = new THREE.Mesh(boxGeometry(7.6 * s, 2.1 * s, 0.9 * s), material(color, { roughness: 0.42, metalness: 0.28 }));
    const angle = (index / 5) * Math.PI * 2;
    blade.position.set(Math.cos(angle) * 4.6 * s, Math.sin(angle) * 4.6 * s, 0);
    blade.rotation.z = angle + 0.45;
    rotor.add(blade);
  }
  group.add(rotor);
  spinners.push({ object: rotor, axis: "z", speed: 5.2 });

  // 底座
  const base = new THREE.Mesh(boxGeometry(16 * s, 3 * s, 12 * s), material(structure.clone().lerp(new THREE.Color(0x000000), 0.15), { roughness: 0.7, metalness: 0.15 }));
  base.position.y = -11.5 * s;
  group.add(base);

  return wrap(group, new THREE.Vector3(0, 15 * s, 0), spinners, {
    baseColor: color,
    baseStructure: structure,
    anchors: { inlet: new THREE.Vector3(0, 0, 4 * s) },
    params: ["speed"],
    onSpeed(ratio) { speedRatio = ratio; applySpeed(); },
    onStatus(status) { statusFactor = status === "running" ? 1 : status === "standby" ? 0.12 : 0; applySpeed(); },
  });
}

function buildPipe(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();
  const tube = 3.4 * s;
  const bendRadius = 9 * s;

  // 90° 弯头：TorusGeometry 的弧从 +X 起，逆时针 90° 到 +Y。
  // 圆心放在 (0,0)，端点严格落在 (R,0) 与 (0,R)；直管从端点沿切线接出，法兰正对气口，
  // 不再像旧版那样把圆心偏移半格导致两段直管与弧之间各差一截、端面互相错位。
  const elbow = new THREE.Mesh(
    torusGeometry(bendRadius, tube, 12, 30, Math.PI / 2),
    material(color, { roughness: 0.45, metalness: 0.3 }),
  );
  group.add(elbow);

  // 水平直管：沿 +X 从 (R,0) 向外接出
  const straight = 14 * s;
  const horizontal = new THREE.Mesh(cylinder(tube, straight, "x", 20), material(color, { roughness: 0.45, metalness: 0.3 }));
  horizontal.position.set(bendRadius + straight / 2, 0, 0);
  group.add(horizontal);

  // 垂直直管：沿 +Y 从 (0,R) 向外接出
  const vertical = new THREE.Mesh(cylinder(tube, straight, "y", 20), material(color, { roughness: 0.45, metalness: 0.3 }));
  vertical.position.set(0, bendRadius + straight / 2, 0);
  group.add(vertical);

  // 两端法兰：紧贴端面，轴向与直管一致
  const flangeRight = new THREE.Mesh(cylinder(tube * 1.5, 1.6 * s, "x", 22), material(structure, { roughness: 0.5, metalness: 0.35 }));
  flangeRight.position.set(bendRadius + straight, 0, 0);
  group.add(flangeRight);
  const flangeTop = new THREE.Mesh(cylinder(tube * 1.5, 1.6 * s, "y", 22), material(structure, { roughness: 0.5, metalness: 0.35 }));
  flangeTop.position.set(0, bendRadius + straight, 0);
  group.add(flangeTop);

  const rightEnd = new THREE.Vector3(bendRadius + straight + 0.8 * s, 0, 0);
  const topEnd = new THREE.Vector3(0, bendRadius + straight + 0.8 * s, 0);
  return wrap(
    group,
    new THREE.Vector3(bendRadius / 2, bendRadius + 10 * s, 0),
    [],
    { baseColor: color, baseStructure: structure, anchors: { right: rightEnd, top: topEnd } },
  );
}

function buildWater(color: THREE.Color, structure: THREE.Color, s: number): BuiltModel {
  const group = new THREE.Group();

  const width = 44 * s;
  const depth = 26 * s;

  // 半透明水面：混色比从 0.55 降到 0.28，避免整面青蓝平板盖住语义色；边缘加一圈深环收边
  const surface = new THREE.Mesh(
    planeGeometry(width, depth),
    material(color.clone().lerp(new THREE.Color(0x38bdf8), 0.28), { roughness: 0.08, metalness: 0.35, transparent: 0.34, emissive: 0.08 }),
  );
  group.add(surface);
  const rim = new THREE.Mesh(
    torusGeometry(width * 0.36, 0.9 * s, 8, 44),
    material(structure, { roughness: 0.4, metalness: 0.3, transparent: 0.85 }),
  );
  rim.scale.y = depth / width;
  group.add(rim);

  // 波纹线：几条细环，读作「水流动」
  for (let index = 0; index < 3; index += 1) {
    const ring = new THREE.Mesh(
      torusGeometry((6 + index * 5) * s, 0.28 * s, 6, 40),
      material(structure.clone().lerp(new THREE.Color(0xffffff), 0.45), { roughness: 0.2, metalness: 0.2, transparent: 0.6 }),
    );
    ring.position.z = 0.6;
    group.add(ring);
  }

  return wrap(group, new THREE.Vector3(0, depth / 2 + 8 * s, 0), [], {
    baseColor: color,
    baseStructure: structure,
    params: ["level"],
    onLevel(ratio) {
      const mat = surface.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.16 + ratio * 0.5;
      for (const ring of group.children) {
        const mesh = ring as THREE.Mesh;
        if (mesh.geometry?.type === "TorusGeometry") {
          (mesh.material as THREE.Material).opacity = 0.25 + ratio * 0.5;
        }
      }
    },
  });
}

/** 建 SCADA 设备模型。 */
export function buildEquipmentModel(kind: EquipmentModelKind, options: ModelOptions = {}): BuiltModel {
  const color = toColor(options.color, "#3f8cff");
  const structure = structureOf(color, options.structure);
  if (options.dark) {
    color.multiplyScalar(1.18);
    structure.multiplyScalar(1.55);
  }
  const s = options.scale ?? 1;
  switch (kind) {
    case "pump":
      return buildPump(color, structure, s);
    case "tank":
      return buildTank(color, structure, s);
    case "valve":
      return buildValve(color, structure, s);
    case "hx":
      return buildHx(color, structure, s);
    case "column":
      return buildColumn(color, structure, s);
    case "fan":
      return buildFan(color, structure, s);
    case "pipe":
      return buildPipe(color, structure, s);
    case "water":
    default:
      return buildWater(color, structure, s);
  }
}

/** 按种类建模（节点与设备共用入口，方便统一清单驱动的展示页）。 */
export function buildModel(kind: ModelKind, options: ModelOptions = {}): BuiltModel {
  if (EQUIPMENT_MODEL_OPTIONS.some((item) => item.value === kind)) {
    return buildEquipmentModel(kind as EquipmentModelKind, options);
  }
  return buildNodeModel(kind as NodeModelKind, options);
}

/** 管线点位（舞台坐标系，Z 忽略，视为平面内折线）。 */
export interface PipePoint {
  x: number;
  y: number;
}

/**
 * 把局部锚点转到舞台坐标（考虑摆放的平移与统一缩放；倾斜不参与，组态约定 tilt=0）。
 *
 * <p>注意：设备模型在 {@code buildEquipmentModel} 时已按 `scale` 把几何放大，
 * 锚点向量里也已乘了同一个 `s`。因此这里的 `at.scale` 必须传摆放时的整体缩放
 * （组态页摆放用 1，已烘焙进几何），**不能再传建模 scale**——传了会把锚点推到
 * 设备外一倍距离，管线就会从设备外侧斜穿过去（实测满屏斜线根因）。</p>
 *
 * @param built  设备模型
 * @param anchor 锚点名（见各设备的 `anchors`）
 * @param at     设备在舞台中的中心坐标与整体缩放
 */
export function anchorWorld(
  built: BuiltModel,
  anchor: string,
  at: { x: number; y: number; scale?: number },
): PipePoint {
  const local = built.anchors[anchor];
  if (!local) throw new Error(`模型没有锚点「${anchor}」`);
  const s = at.scale ?? 1;
  return { x: at.x + local.x * s, y: at.y + local.y * s };
}

/** 管路选项：`flow` 为是否生成流动小球（默认 false，组态页按运行态开启）。 */
export interface PipeRunOptions extends ModelOptions {
  radius?: number;
  /** 生成 2 颗流动小球，沿折线匀速移动；由展示台 `setAnimating` 驱动。 */
  flow?: boolean;
  /** 流动小球颜色（缺省取管色提亮）。 */
  flowColor?: THREE.ColorRepresentation;
}

/**
 * 折线管路：直管段 + 拐点弯头。
 *
 * <p>组态场景里设备是模型、连接是管线；管线用「圆柱段 + 球关节」拼，
 * 相比贴图线条有真实厚度，且与设备同光照、同色系。</p>
 *
 * <p>端点必须由设备锚点算出，禁止手写估坐标：先用
 * {@link anchorWorld} 把设备锚点转到舞台坐标，再把首末点喂进来。</p>
 */
export function buildPipeRun(points: PipePoint[], options: PipeRunOptions = {}): BuiltModel {
  const group = new THREE.Group();
  const color = toColor(options.color, "#64748b");
  const radius = options.radius ?? 3.2;
  const metal = material(color, { roughness: 0.42, metalness: 0.45 });

  // 累积长度表供流动小球定位
  const cumulative: number[] = [0];
  let totalLength = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index];
    const to = points[index + 1];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    totalLength += length;
    cumulative.push(totalLength);
    if (length < 0.5) continue;
    const segment = new THREE.Mesh(cylinder(radius, length, "y", 16), metal);
    segment.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, 0);
    // 圆柱默认沿 Y，绕 Z 转到线段方向（XY 平面内）
    segment.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
    group.add(segment);
  }

  // 拐点弯头：球关节，遮住两段之间的缺口
  for (let index = 1; index < points.length - 1; index += 1) {
    const joint = new THREE.Mesh(sphereGeometry(radius * 1.22, 14, 12), metal);
    joint.position.set(points[index].x, points[index].y, 0);
    group.add(joint);
  }

  const spinners: SpinPart[] = [];
  if (options.flow && totalLength > 1 && points.length >= 2) {
    const flowColor = toColor(options.flowColor, "#ffffff");
    for (let index = 0; index < 2; index += 1) {
      const bead = new THREE.Mesh(
        sphereGeometry(radius * 0.72, 12, 10),
        material(flowColor, { roughness: 0.25, metalness: 0.1, emissive: 0.35 }),
      );
      bead.name = `flow-bead-${index}`;
      bead.userData.paint = false;
      group.add(bead);
      spinners.push({
        object: bead,
        axis: "x",
        speed: (28 + index * 9) / totalLength,
      });
      // 自定义推进：按累计长度定位，比单轴旋转更贴折线
      const original = bead.position.clone();
      void original;
      (bead.userData as { pipeFlow?: { points: PipePoint[]; cumulative: number[]; total: number; offset: number } }).pipeFlow = {
        points,
        cumulative,
        total: totalLength,
        offset: index * 0.5,
      };
    }
  }

  const first = points[0] ?? { x: 0, y: 0 };
  return wrap(group, new THREE.Vector3(first.x, first.y + radius + 10, 0), spinners, { baseColor: color, baseStructure: structureOf(color, options.structure) });
}

/* ------------------------------------------------------------------ */
/* 展示台                                                              */
/* ------------------------------------------------------------------ */

export { ModelStage, isWebGLAvailable } from "./stage";
export type { ModelStageOptions, ModelPlacement } from "./stage";