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
}

export class ModelStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly root = new THREE.Group();
  private readonly placed: Placed[] = [];
  private readonly resizeObserver?: ResizeObserver;
  private readonly maxPixelRatio: number;
  private frame = 0;
  private disposed = false;
  private rotating: boolean;
  private animating = false;
  private lastTick = 0;
  private clock = 0;
  private radius = 900;

  constructor(options: ModelStageOptions) {
    this.maxPixelRatio = options.maxPixelRatio ?? 2;
    // preserveDrawingBuffer：让 canvas 在合成后仍可被 drawImage / toDataURL 读取，
    // 验收采样与「导出模型图」都依赖它；对展示型舞台性能影响可忽略。
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      alpha: !options.background,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    if (options.background) this.renderer.setClearColor(new THREE.Color(options.background), 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 1, 8000);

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
    this.rotating = !!options.autoRotate;

    this.resize();
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      const parent = options.canvas.parentElement;
      if (parent) this.resizeObserver.observe(parent);
    }
    this.render();
  }

  /** 摆一个模型：位置在 XY 平面，Z 用于层次。 */
  add(model: BuiltModel, placement: ModelPlacement = {}): void {
    const object = model.group;
    object.position.set(placement.x ?? 0, placement.y ?? 0, placement.z ?? 0);
    const scale = placement.scale ?? 1;
    object.scale.setScalar(scale);
    const baseTilt = placement.tilt ?? -0.34;
    const basePitch = placement.pitch ?? 0.16;
    object.rotation.set(basePitch, baseTilt, 0);
    this.root.add(object);
    this.placed.push({ model, object, baseTilt, basePitch, spin: placement.spin !== false });
    this.render();
  }

  /** 清空所有模型（几何与材质一起释放）。 */
  clear(): void {
    for (const item of this.placed) {
      this.root.remove(item.object);
      item.model.dispose();
    }
    this.placed.length = 0;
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
    if (this.disposed) return;
    const canvas = this.renderer.domElement;
    const parent = canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth ?? canvas.clientWidth ?? 1);
    const height = Math.max(1, parent?.clientHeight ?? canvas.clientHeight ?? 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.position.set(0, 0, this.radius);
    this.camera.lookAt(0, 0, 0);
    // 让「宽 1、高 aspect」的视野装下半径范围内的内容
    this.camera.fov = 34;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render(): void {
    if (this.disposed) return;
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
          part.object.rotation[part.axis] += part.speed * dt;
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
    if (this.disposed || (!this.rotating && !this.animating) || this.frame) return;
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
    this.resizeObserver?.disconnect();
    this.clear();
    this.scene.traverse((object) => {
      const light = object as THREE.Light;
      light.dispose?.();
    });
    this.renderer.dispose();
  }
}
