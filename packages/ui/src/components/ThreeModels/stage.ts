/**
 * ModelStage —— 2.5D 模型展示台。
 *
 * <p>把「建渲染器 / 相机 / 灯光 / 自适应 / 释放」收在一处，页面与组态页只需要
 * {@code add(buildModel(...))} 就能摆出模型墙，不必各自 import three。</p>
 *
 * <p>相机是透视相机正视 XY 平面，模型整体做轻微侧倾，既有立体感又不影响辨认；
 * 所有颜色由调用方传入（从 koi 令牌解析），这里不写死主题色。</p>
 */
import * as THREE from "three";
import type { BuiltModel } from "./index";

export interface ModelStageOptions {
  /** 渲染画布。 */
  canvas: HTMLCanvasElement;
  /** 舞台背景（CSS 颜色串）；不传则透明。 */
  background?: string;
  /** 模型是否缓慢自转（默认 false，减少动态效果时也会被关掉）。 */
  autoRotate?: boolean;
  /** 设备像素比上限，默认 2。 */
  maxPixelRatio?: number;
  /** 是否显示地面网格（缺省 false；组态页开启以获得空间参照）。 */
  showGrid?: boolean;
  /** 是否显示设备接触阴影（缺省 false；开网格时一并开启更像场景）。 */
  showShadow?: boolean;
  /** 点击命中模型时回调（拾取）；传了才绑定画布监听，页面可据此选中设备。 */
  onPick?: (id: string | null) => void;
  /**
   * 保留绘制缓冲（缺省 true）。
   *
   * <p>验收采样与「导出 PNG」依赖此项；纯展示且不需要截图时可关掉省一次拷贝。
   * 关闭后 `toDataURL`／跨 canvas 采样会拿到空白，必须由调用方自己保证不依赖。</p>
   */
  preserveDrawingBuffer?: boolean;
  /** 画布是否支持缩放/平移（组态页与调试台开启；缺省关闭时行为与旧版一致）。 */
  cameraControls?: boolean;
  /**
   * 相机变化回调（缩放/平移/复位/fit 后触发）。
   *
   * <p>读数牌等 HTML 浮层靠 `project()` 跟随设备，相机一变就必须重投影；
   * 页面把本回调接到自己的重投影函数，不接就会出现「画布平移了、读数牌还在原地」的脱节。</p>
   */
  onCameraChange?: () => void;
  /**
   * WebGL 不可用时的回调（缺省无）。
   *
   * <p>触发：浏览器无 WebGL、或渲染器构造抛错。触发后展示台进入降级态：
   * 后续 `add/project/pickAt` 全部空转，页面应切到列表模式并提示用户。</p>
   */
  onUnsupported?: (reason: string) => void;
  /**
   * 是否在页面隐藏/画布离视口时暂停渲染循环（缺省 true）。
   *
   * <p>切后台标签或画布滚出视口时停掉 rAF，回可见时恢复。静态场景本来就不起循环，
   * 此项只对自转/动画生效。</p>
   */
  pauseWhenHidden?: boolean;
}

/** 摆放位置（舞台坐标，单位 px，原点在中心，Y 向上）。 */
export interface ModelPlacement {
  x?: number;
  y?: number;
  z?: number;
  /** 左右侧倾弧度，默认 -0.34。 */
  tilt?: number;
  /** 上下俯仰弧度，默认 0.16。 */
  pitch?: number;
  /** 整体缩放，默认 1。 */
  scale?: number;
  /** 是否驱动可旋转部件（泵联轴器 / 风机叶轮），默认 true；备用设备通常传 false。 */
  spin?: boolean;
}

interface Placed {
  model: BuiltModel;
  object: THREE.Group;
  baseTilt: number;
  basePitch: number;
  /** 是否驱动该模型的可旋转部件（备用设备不转） */
  spin: boolean;
  /** 拾取标识（画布点选的命中键）；未登记的模型不参与拾取。 */
  pickId?: string;
  /** 命中时自身置选中态的模型引用（与拾取一一对应）。 */
  pickModel?: BuiltModel;
}

/**
 * 探测 WebGL 是否可用（只建一个临时上下文，建完立即丢弃，不占画布）。
 *
 * @returns 可用返回 true；不可用返回 false
 */
export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export class ModelStage {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 1, 8000);
  private readonly root = new THREE.Group();
  private readonly placed: Placed[] = [];
  private readonly resizeObserver?: ResizeObserver;
  private readonly maxPixelRatio: number;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly options: ModelStageOptions;
  private frame = 0;
  private disposed = false;
  private rotating: boolean;
  private animating = false;
  private lastTick = 0;
  private clock = 0;
  private radius = 900;
  /** 相机中心（舞台坐标）；滚轮缩放/拖动画布/双击复位都改它与 radius。 */
  private center = new THREE.Vector2(0, 0);
  private pickHandler: ((event: MouseEvent) => void) | null = null;
  private wheelHandler: ((event: WheelEvent) => void) | null = null;
  private dragDownHandler: ((event: MouseEvent) => void) | null = null;
  private dragMoveHandler: ((event: MouseEvent) => void) | null = null;
  private dragUpHandler: (() => void) | null = null;
  private dragStart: { x: number; y: number; cx: number; cy: number } | null = null;
  private dblClickHandler: (() => void) | null = null;
  private selectedPickId: string | null = null;
  private gridMesh: THREE.Object3D | null = null;
  private readonly shadows: THREE.Mesh[] = [];
  /** WebGL 不可用时的降级标记：后续操作空转，页面据此切列表模式。 */
  private unsupported = false;
  private visibilityPaused = false;
  private viewportObserver: IntersectionObserver | null = null;
  private visChangeHandler: (() => void) | null = null;

  constructor(options: ModelStageOptions) {
    this.options = options;
    this.maxPixelRatio = options.maxPixelRatio ?? 2;
    this.rotating = !!options.autoRotate;
    if (!isWebGLAvailable()) {
      this.unsupported = true;
      options.onUnsupported?.("当前浏览器不支持 WebGL");
      this.scene.add(this.root);
      this.bindVisibilityPause(options);
      return;
    }
    // preserveDrawingBuffer 缺省 true：验收采样与导出依赖它；可显式关省拷贝
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: options.canvas,
        antialias: true,
        alpha: !options.background,
        preserveDrawingBuffer: options.preserveDrawingBuffer !== false,
      });
    } catch (error) {
      this.unsupported = true;
      options.onUnsupported?.(error instanceof Error ? error.message : "WebGL 初始化失败");
      this.scene.add(this.root);
      this.bindVisibilityPause(options);
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    if (options.background) this.renderer.setClearColor(new THREE.Color(options.background), 1);

    // 三点光：主光给体积、侧光给轮廓、环境光保证暗底不发黑
    const hemi = new THREE.HemisphereLight(0xffffff, 0x223044, 1.05);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-320, 460, 780);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fc4ff, 0.55);
    fill.position.set(420, -160, 520);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0x7be0c8, 0.35);
    rim.position.set(160, 320, -680);
    this.scene.add(rim);

    this.scene.add(this.root);

    if (options.showGrid) this.attachGrid();

    if (options.onPick) {
      this.pickHandler = (event: MouseEvent) => {
        const id = this.pickAt(event.clientX, event.clientY);
        options.onPick?.(id);
      };
      options.canvas.addEventListener("click", this.pickHandler);
    }

    this.bindCameraControls(options);
    this.bindVisibilityPause(options);
    this.resize();
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      const parent = options.canvas.parentElement;
      if (parent) this.resizeObserver.observe(parent);
    }
    this.render();
  }

  /** 是否已因 WebGL 不可用降级（页面据此切列表模式）。 */
  isUnsupported(): boolean {
    return this.unsupported;
  }

  /** 当前是否因页面隐藏/画布离视口而暂停（调试期读状态用）。 */
  isVisibilityPaused(): boolean {
    return this.visibilityPaused;
  }

  /** 当前相机中心（舞台坐标）与半径，调试/探针读状态用。 */
  getCamera(): { center: { x: number; y: number }; radius: number } {
    return { center: { x: this.center.x, y: this.center.y }, radius: this.radius };
  }

  /** 复位视角到原点（双击画布与「适应画布」共用入口）。 */
  resetView(): void {
    this.center.set(0, 0);
    this.applyCamera();
    this.render();
    this.options.onCameraChange?.();
  }

  /**
   * 绑定滚轮缩放、拖动画布平移与双击复位。
   *
   * <p>平移只在按下时未命中模型才启动（命中模型仍走点选），且移动超过 4px 后
   * 抑制随后的 click 选中，避免拖完画布又误选设备。双击只复位中心不改距离，
   * 距离复位走「适应画布」（{@link fitBounds}）。</p>
   */
  private bindCameraControls(options: ModelStageOptions): void {
    if (options.cameraControls !== true) return;
    const canvas = options.canvas;
    this.wheelHandler = (event: WheelEvent) => {
      if (this.disposed || this.unsupported) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 0.9 : 1.11;
      this.radius = Math.min(4000, Math.max(220, this.radius * factor));
      this.applyCamera();
      this.render();
      this.options.onCameraChange?.();
    };
    canvas.addEventListener("wheel", this.wheelHandler, { passive: false });

    this.dragDownHandler = (event: MouseEvent) => {
      if (this.disposed || this.unsupported || event.button !== 0) return;
      // 命中的模型交给 click 点选；只有空白处才进入平移
      if (this.pickAt(event.clientX, event.clientY) !== null) return;
      this.dragStart = { x: event.clientX, y: event.clientY, cx: this.center.x, cy: this.center.y };
    };
    canvas.addEventListener("mousedown", this.dragDownHandler);
    this.dragMoveHandler = (event: MouseEvent) => {
      if (!this.dragStart || this.disposed) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1) return;
      // 屏幕像素 → 舞台坐标：半径越大每像素对应的舞台距离越大
      const worldPerPixel = (this.radius * 2 * Math.tan(((34 * Math.PI) / 180) / 2)) / rect.height;
      const dx = (event.clientX - this.dragStart.x) * worldPerPixel;
      const dy = (this.dragStart.y - event.clientY) * worldPerPixel;
      this.center.set(this.dragStart.cx - dx, this.dragStart.cy - dy);
      this.applyCamera();
      this.render();
      this.options.onCameraChange?.();
    };
    this.dragUpHandler = () => {
      this.dragStart = null;
    };
    window.addEventListener("mousemove", this.dragMoveHandler);
    window.addEventListener("mouseup", this.dragUpHandler);

    this.dblClickHandler = () => this.resetView();
    canvas.addEventListener("dblclick", this.dblClickHandler);
  }

  /** 把相机中心/半径写到相机（resize 与 controls 共用，避免两处各写一份）。 */
  private applyCamera(): void {
    this.camera.position.set(this.center.x, this.center.y, this.radius);
    this.camera.lookAt(this.center.x, this.center.y, 0);
  }

  /**
   * 绑定可见性暂停：隐藏标签停 rAF、离视口停 rAF，恢复时续转。
   *
   * <p>只暂停循环、不改变动画状态本身；`stopLoop` 会清 lastTick，回可见时 dt 从 0 起，
   * 不会因为离场太久出现大步跳。</p>
   */
  private bindVisibilityPause(options: ModelStageOptions): void {
    if (options.pauseWhenHidden === false) return;
    this.visChangeHandler = () => {
      if (this.disposed) return;
      if (document.hidden) {
        this.visibilityPaused = true;
        this.stopLoop();
      } else if (this.visibilityPaused) {
        this.visibilityPaused = false;
        this.start();
      }
    };
    document.addEventListener("visibilitychange", this.visChangeHandler);
    if (typeof IntersectionObserver !== "undefined") {
      this.viewportObserver = new IntersectionObserver(
        (entries) => {
          if (this.disposed) return;
          const entry = entries[0];
          if (!entry) return;
          if (!entry.isIntersecting) {
            this.visibilityPaused = true;
            this.stopLoop();
          } else if (this.visibilityPaused && !document.hidden) {
            this.visibilityPaused = false;
            this.start();
          }
        },
        { threshold: 0.01 },
      );
      this.viewportObserver.observe(options.canvas);
    }
  }

  /**
   * 地面网格 + 接触阴影（组态页需要空间参照时开启）。
   *
   * <p>网格是 XY 平面上的细线，随半径自适应；阴影是根部一枚半透明深色椭圆面片，
   * 比真实 shadowmap 便宜得多，在 2.5D 正交式组态里足够。</p>
   */
  private attachGrid(): void {
    // 地面网格：XY 平面的细线（Z 压到模型后方），随半径自适应铺满可视区
    const size = 4000;
    const divisions = 40;
    const half = size / 2;
    const points: THREE.Vector3[] = [];
    const step = size / divisions;
    for (let i = -half; i <= half; i += step) {
      const a = new THREE.Vector3(i, -half, -60);
      const b = new THREE.Vector3(i, half, -60);
      const c = new THREE.Vector3(-half, i, -60);
      const d = new THREE.Vector3(half, i, -60);
      points.push(a, b, c, d);
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const gridLines = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x8b95a5, transparent: true, opacity: 0.16 }),
    );
    gridLines.name = "stage-grid";
    this.scene.add(gridLines);
    this.gridMesh = gridLines;
  }

  /** 摆一个模型：位置在 XY 平面，Z 用于层次。降级态（无 WebGL）下仍登记但不渲染。 */
  add(model: BuiltModel, placement: ModelPlacement & { pickId?: string } = {}): void {
    const object = model.group;
    object.position.set(placement.x ?? 0, placement.y ?? 0, placement.z ?? 0);
    const scale = placement.scale ?? 1;
    object.scale.setScalar(scale);
    const baseTilt = placement.tilt ?? -0.34;
    const basePitch = placement.pitch ?? 0.16;
    object.rotation.set(basePitch, baseTilt, 0);
    if (placement.pickId) {
      object.traverse((child) => {
        (child as THREE.Object3D).userData.pickId = placement.pickId;
      });
      model.group.userData.pickId = placement.pickId;
    }
    this.root.add(object);
    this.placed.push({
      model,
      object,
      baseTilt,
      basePitch,
      spin: placement.spin !== false,
      pickId: placement.pickId,
      pickModel: placement.pickId ? model : undefined,
    });
    if (this.options.showShadow) {
      // 阴影要挂在摆好之后量一次（位置/缩放已定），用世界包围盒反推脚下椭圆
      const box = new THREE.Box3().setFromObject(object, true);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      // 阴影收敛（实测全景教训）：宽度取包围盒 62%、高度 22%、透明度 0.10，避免多台设备椭圆叠成一大片压住管线。
      // 管线（无 pickId 且为长条形）不打阴影——它们本身就是连接线，脚下椭圆只会糊成带。
      const isPipeLike = !placement.pickId && size.x > size.y * 2.2;
      if (!isPipeLike) {
        const w = Math.max(14, size.x * 0.62);
        const h = Math.max(7, size.x * 0.22);
        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(1, 28),
          new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.1, depthWrite: false }),
        );
        shadow.name = "contact-shadow";
        shadow.scale.set(w / 2, h / 2, 1);
        shadow.position.set(center.x, box.min.y - 1.5, -8);
        this.scene.add(shadow);
        this.shadows.push(shadow);
      }
    }
    this.render();
  }

  /** 按舞台坐标把模型投影到画布像素（设备中心跟随时用）。 */
  projectObject(object: THREE.Object3D): { x: number; y: number; visible: boolean } {
    const world = new THREE.Vector3();
    object.getWorldPosition(world);
    return this.project({ x: world.x, y: world.y, z: world.z });
  }

  /** 按所有已摆放模型（含管线）的包围盒反推相机半径并居中，让整个场景刚好入画。 */
  fitBounds(margin = 1.04): void {
    if (this.unsupported || !this.renderer || !this.placed.length) return;
    const box = new THREE.Box3();
    for (const item of this.placed) {
      box.expandByObject(item.object);
    }
    if (box.isEmpty()) return;
    const size = new THREE.Vector3();
    const center = box.getCenter(new THREE.Vector3());
    box.getSize(size);
    // 透视相机：能装下的半径 ≈ max(宽/高方向) / (2 tan(fov/2))，留边距；中心取包围盒中点
    const canvas = this.renderer.domElement;
    const aspect = Math.max(0.2, (canvas.clientWidth || 1) / (canvas.clientHeight || 1));
    const fovRad = (34 * Math.PI) / 180;
    const fitHeight = size.y / (2 * Math.tan(fovRad / 2));
    const fitWidth = size.x / (2 * Math.tan(fovRad / 2) * aspect);
    this.radius = Math.max(fitHeight, fitWidth) * margin;
    this.center.set(center.x, center.y);
    this.resize();
    this.options.onCameraChange?.();
  }

  /** 画布点选：返回命中的拾取标识，未命中返回 null（点击空白即取消选中）。 */
  pickAt(clientX: number, clientY: number): string | null {
    if (this.unsupported || !this.renderer) return null;
    const canvas = this.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = this.placed.filter((item) => item.pickId).map((item) => item.object);
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object;
      while (node) {
        const id = node.userData.pickId as string | undefined;
        if (id) {
          this.setSelectedPick(id);
          return id;
        }
        node = node.parent;
      }
    }
    this.setSelectedPick(null);
    return null;
  }

  /** 程序化选中（台账点击与画布点击共用同一条路径）。 */
  setSelectedPick(id: string | null): void {
    for (const item of this.placed) {
      if (item.pickModel) item.pickModel.setSelected(item.pickId !== null && item.pickId === id);
    }
    this.selectedPickId = id;
    this.render();
  }

  /** 当前程序化选中的拾取标识。 */
  getSelectedPick(): string | null {
    return this.selectedPickId;
  }

  /** 清空所有模型（几何与材质一起释放），阴影一并清掉，避免搜索无结果时留孤儿椭圆。 */
  clear(): void {
    for (const item of this.placed) {
      this.root.remove(item.object);
      item.model.dispose();
    }
    this.placed.length = 0;
    for (const shadow of this.shadows) {
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
      this.scene.remove(shadow);
    }
    this.shadows.length = 0;
  }

  /** 是否自转。 */
  setAutoRotate(enabled: boolean): void {
    this.rotating = enabled;
  }

  /**
   * 是否驱动设备可旋转部件（泵联轴器 / 风机叶轮）。
   *
   * <p>只有运行中的设备才该转；备用设备在 {@link add} 时传 {@code spin: false}。
   * 关闭后立即停转并停掉渲染循环（静态场景不再占用 rAF）。</p>
   */
  setAnimating(enabled: boolean): void {
    this.animating = enabled;
    if (enabled) this.start();
    else if (!this.rotating) this.stopLoop();
  }

  /** 主题色变化后重绘一帧。 */
  refresh(): void {
    this.render();
  }

  /**
   * 把舞台坐标投影成画布内的像素坐标，供 HTML 数值牌 / 图例跟随设备。
   *
   * @returns 相对画布左上角的 {x, y}；点在相机背面时 `visible=false`。
   */
  project(point: { x: number; y: number; z?: number }): { x: number; y: number; visible: boolean } {
    if (this.unsupported || !this.renderer) return { x: 0, y: 0, visible: false };
    const vec = new THREE.Vector3(point.x, point.y, point.z ?? 0);
    this.camera.updateMatrixWorld();
    vec.project(this.camera);
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    return {
      x: ((vec.x + 1) / 2) * width,
      y: ((-vec.y + 1) / 2) * height,
      visible: vec.z > -1 && vec.z < 1,
    };
  }

  /** 相机距离：模型墙越大给得越远。 */
  setRadius(radius: number): void {
    this.radius = Math.max(200, radius);
    this.resize();
  }

  private resize(): void {
    if (this.disposed || !this.renderer) return;
    const canvas = this.renderer.domElement;
    const parent = canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth ?? canvas.clientWidth ?? 1);
    const height = Math.max(1, parent?.clientHeight ?? canvas.clientHeight ?? 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.applyCamera();
    // 让「宽 1、高 aspect」的视野装下半径范围内的内容
    this.camera.fov = 34;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render(): void {
    if (this.disposed || !this.renderer) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const dt = this.lastTick ? Math.min(0.05, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    if (this.rotating) {
      this.clock += dt || 0.012;
      for (const item of this.placed) {
        item.object.rotation.y = item.baseTilt + Math.sin(this.clock) * 0.22;
      }
    }
    if (this.animating && dt > 0) {
      for (const item of this.placed) {
        if (!item.spin) continue;
        for (const part of item.model.spinners) {
          const flow = (part.object.userData as { pipeFlow?: { points: Array<{ x: number; y: number }>; cumulative: number[]; total: number; offset: number } }).pipeFlow;
          if (flow) {
            // 管路流动小球：按累计长度定位，沿折线匀速走
            flow.offset = (flow.offset + part.speed * dt) % 1;
            const target = flow.offset * flow.total;
            let seg = 0;
            while (seg < flow.cumulative.length - 2 && flow.cumulative[seg + 1] < target) seg += 1;
            const segLen = Math.max(0.001, flow.cumulative[seg + 1] - flow.cumulative[seg]);
            const t = (target - flow.cumulative[seg]) / segLen;
            const from = flow.points[seg];
            const to = flow.points[seg + 1];
            if (from && to) part.object.position.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, 0);
          } else {
            part.object.rotation[part.axis] += part.speed * dt;
          }
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** 停掉渲染循环（静止场景不占 rAF）。 */
  private stopLoop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.lastTick = 0;
  }

  /** 启动一个轻量渲染循环（自转或设备转动时需要）。 */
  start(): void {
    if (this.disposed || this.unsupported || this.visibilityPaused || (!this.rotating && !this.animating) || this.frame) return;
    const tick = (): void => {
      if (this.disposed) return;
      this.render();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    if (this.options && this.renderer) {
      const el = this.renderer.domElement;
      if (this.wheelHandler) el.removeEventListener("wheel", this.wheelHandler);
      if (this.dragDownHandler) el.removeEventListener("mousedown", this.dragDownHandler);
      if (this.dblClickHandler) el.removeEventListener("dblclick", this.dblClickHandler);
    }
    if (this.dragMoveHandler) window.removeEventListener("mousemove", this.dragMoveHandler);
    if (this.dragUpHandler) window.removeEventListener("mouseup", this.dragUpHandler);
    this.wheelHandler = null;
    this.dragDownHandler = null;
    this.dragMoveHandler = null;
    this.dragUpHandler = null;
    this.dblClickHandler = null;
    this.dragStart = null;
    if (this.visChangeHandler) {
      document.removeEventListener("visibilitychange", this.visChangeHandler);
      this.visChangeHandler = null;
    }
    this.viewportObserver?.disconnect();
    this.viewportObserver = null;
    if (this.pickHandler && this.renderer) {
      this.renderer.domElement.removeEventListener("click", this.pickHandler);
      this.pickHandler = null;
    }
    this.resizeObserver?.disconnect();
    this.clear();
    if (this.gridMesh) {
      this.gridMesh.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((item) => item.dispose());
        else mat?.dispose();
      });
      this.scene.remove(this.gridMesh);
    }
    for (const shadow of this.shadows) {
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
      this.scene.remove(shadow);
    }
    this.shadows.length = 0;
    this.scene.traverse((object) => {
      const light = object as THREE.Light;
      light.dispose?.();
    });
    this.renderer?.dispose();
    this.renderer = null;
  }
}
