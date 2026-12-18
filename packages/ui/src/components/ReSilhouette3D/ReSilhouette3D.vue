<script setup lang="ts">
/**
 * ReSilhouette3D —— 六向 / 四向剪影重建 3D 模型
 *
 * 输入：前后左右（可选加上下）各一张剪影图（透明 PNG / 白底渲染图 / 线稿均可）。
 * 输出：可直接在 three 里渲染的 BufferGeometry + 一份纯数据结果（positions / indices / 统计）。
 *
 * 原理：体素雕刻（shape-from-silhouette）+ Surface Nets 等值面 + Laplacian 平滑。
 *   4 向（前后左右）已可用；补上「上」可把顶面从推测变成约束。
 *
 * 用法：
 *   import ReSilhouette3D from "@repo/ui/re-silhouette3d";
 *   <ReSilhouette3D height="480px" :views="[{ direction: 'front', src: url1 }]" @built="onBuilt" />
 *
 * 注意：本组件不做四视图的自动配准之外的魔改——autoFit 只按「内容包围盒 + 统一比例 + 底边对齐」
 * 归一，四张图的拍摄距离/透视若不一致，重建结果必然失真，请先用正交图或同机位照片。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import ReButton from "../ReButton";
import ReSegmented from "../ReSegmented";
import {
  DIRECTION_META,
  SILHOUETTE_DIRECTIONS,
  type SilhouetteBuildStats,
  type SilhouetteDirection,
  type SilhouetteMask,
  type SilhouetteMeshData,
  type SilhouetteViewInput,
} from "./types";
import { boundsOf, loadMaskFromSrc, maskFromImage, prepareRasters } from "./silhouette";
import { blurField, carveVolume } from "./carve";
import { smoothMesh, surfaceNets } from "./surface";

const props = withDefaults(
  defineProps<{
    /** 画布高度 */
    height?: string | number;
    /** 预置视图（direction + src / mask） */
    views?: SilhouetteViewInput[];
    /** 体素分辨率 */
    resolution?: number;
    /** 亮度阈值 0~1 */
    threshold?: number;
    /** 物体比背景亮时开启 */
    invert?: boolean;
    /** 按内容包围盒统一比例对齐 */
    autoFit?: boolean;
    /** 平滑迭代次数 */
    smooth?: number;
    /** 模型颜色（缺省取 --brand-500） */
    color?: string;
    /** 自动旋转 */
    autoRotate?: boolean;
    /** 只读：隐藏上传入口 */
    readonly?: boolean;
    /** 禁用交互与重建 */
    disabled?: boolean;
  }>(),
  {
    height: "460px",
    views: () => [],
    resolution: 128,
    threshold: 0.5,
    invert: false,
    autoFit: true,
    smooth: 2,
    color: "",
    autoRotate: false,
    readonly: false,
    disabled: false,
  },
);

const emit = defineEmits<{
  (e: "built", data: SilhouetteMeshData): void;
  (e: "error", message: string): void;
}>();

interface SlotState {
  src: string;
  mask: SilhouetteMask | null;
  flipU: boolean;
  flipV: boolean;
  fileName: string;
}

function emptySlot(): SlotState {
  return { src: "", mask: null, flipU: false, flipV: false, fileName: "" };
}

const slots = reactive<Record<SilhouetteDirection, SlotState>>({
  front: emptySlot(),
  back: emptySlot(),
  left: emptySlot(),
  right: emptySlot(),
  top: emptySlot(),
  bottom: emptySlot(),
});

const rootRef = ref<HTMLDivElement | null>(null);
const stageRef = ref<HTMLDivElement | null>(null);

const resolutionValue = ref(props.resolution);
const autoFitValue = ref(props.autoFit);
const smoothValue = ref(props.smooth);
const wireframeValue = ref(false);
const turntableValue = ref(props.autoRotate);
const exporting = ref(false);

const rebuilding = ref(false);
const errorText = ref("");
const meshData = ref<SilhouetteMeshData | null>(null);

watch(
  () => props.resolution,
  (value) => {
    resolutionValue.value = value;
  },
);
watch(
  () => props.autoFit,
  (value) => {
    autoFitValue.value = value;
  },
);
watch(
  () => props.smooth,
  (value) => {
    smoothValue.value = value;
  },
);

const autoFitUi = computed({
  get: () => (autoFitValue.value ? 1 : 0),
  set: (value: number | string | boolean) => {
    autoFitValue.value = Number(value) === 1;
  },
});
const wireframeUi = computed({
  get: () => (wireframeValue.value ? 1 : 0),
  set: (value: number | string | boolean) => {
    wireframeValue.value = Number(value) === 1;
  },
});
const turntableUi = computed({
  get: () => (turntableValue.value ? 1 : 0),
  set: (value: number | string | boolean) => {
    turntableValue.value = Number(value) === 1;
  },
});

const resolutionOptions = [
  { label: "64³", value: 64 },
  { label: "96³", value: 96 },
  { label: "128³", value: 128 },
  { label: "192³", value: 192 },
];
const boolOptions = [
  { label: "开", value: 1 },
  { label: "关", value: 0 },
];
const smoothOptions = [
  { label: "关", value: 0 },
  { label: "1 次", value: 1 },
  { label: "2 次", value: 2 },
  { label: "3 次", value: 3 },
];

const readyCount = computed(() => SILHOUETTE_DIRECTIONS.filter((dir) => !!slots[dir].src || !!slots[dir].mask).length);
const canBuild = computed(() => !props.disabled && !rebuilding.value && readyCount.value >= 2);

/* ------------------------------ three 舞台 ------------------------------ */

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let controls: OrbitControls | null = null;
let mesh: THREE.Mesh | null = null;
let material: THREE.MeshStandardMaterial | null = null;
let floor: THREE.Mesh | null = null;
let frame = 0;
let resizeObserver: ResizeObserver | null = null;

/** 读 koi 令牌，取不到时用中性兜底（令牌是唯一色源，组件不写死品牌色） */
function tokenColor(token: string, fallback: string): string {
  const host = rootRef.value ?? stageRef.value;
  if (!host || typeof window === "undefined") return fallback;
  const value = getComputedStyle(host).getPropertyValue(token).trim();
  return value || fallback;
}

function modelColor(): string {
  if (props.color) return props.color;
  return tokenColor("--brand-500", "gray");
}

function ensureMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(modelColor()),
    roughness: 0.48,
    metalness: 0.08,
    wireframe: wireframeValue.value,
  });
  return material;
}

function disposeMesh(): void {
  if (!mesh) return;
  if (scene) scene.remove(mesh);
  mesh.geometry.dispose();
  mesh = null;
}

/** 盒式投影 UV：只按面朝向做平面投影，商品页拿到 GLB 后可自行贴图 */
function applyBoxUv(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (!position || !normal) return;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const sizeX = box.max.x - box.min.x || 1;
  const sizeY = box.max.y - box.min.y || 1;
  const sizeZ = box.max.z - box.min.z || 1;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const fx = (position.getX(i) - box.min.x) / sizeX;
    const fy = (position.getY(i) - box.min.y) / sizeY;
    const fz = (position.getZ(i) - box.min.z) / sizeZ;
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    let u = fx;
    let v = fy;
    if (nx >= ny && nx >= nz) {
      u = fz;
      v = fy;
    } else if (ny >= nx && ny >= nz) {
      u = fx;
      v = fz;
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function applyMesh(data: SilhouetteMeshData): void {
  meshData.value = data;
  if (!scene) return;
  const firstBuild = !mesh;
  disposeMesh();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geometry.computeVertexNormals();
  applyBoxUv(geometry);
  geometry.computeBoundingSphere();
  mesh = new THREE.Mesh(geometry, ensureMaterial());
  mesh.castShadow = true;
  scene.add(mesh);
  // 首次出网格时把相机拉到「刚好装下模型」的距离，之后不再打扰用户的视角
  if (firstBuild) fitView();
}

/** 按包围球算出能装下模型的相机距离；保留当前观察方向 */
function fitView(): void {
  if (!camera || !controls || !mesh) return;
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const radius = mesh.geometry.boundingSphere?.radius ?? 1.4;
  const fov = (camera.fov * Math.PI) / 180;
  const distance = (radius / Math.sin(fov / 2)) * 1.18;
  const direction = camera.position.clone().sub(controls.target);
  if (direction.lengthSq() < 1e-6) direction.set(1.1, 0.9, 1.7);
  direction.normalize();
  camera.position.copy(controls.target).addScaledVector(direction, distance);
  camera.updateProjectionMatrix();
  controls.minDistance = distance * 0.35;
  controls.maxDistance = distance * 3;
  controls.update();
}

function initStage(): void {
  const host = stageRef.value;
  if (!host) return;
  const width = host.clientWidth || 480;
  const height = host.clientHeight || 360;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
  camera.position.set(1.4, 1.15, 2.35);

  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  // 中性白光：只为照亮形体，不承担品牌色
  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(1.6, 2.4, 1.9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 12;
  key.shadow.camera.left = -2.2;
  key.shadow.camera.right = 2.2;
  key.shadow.camera.top = 2.2;
  key.shadow.camera.bottom = -2.2;
  key.shadow.radius = 4;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  fill.position.set(-1.8, -1.0, -1.4);
  scene.add(fill);

  // 展台地板：接住真实投影（颜色只取令牌，不写死色值）
  floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(tokenColor("--bg-container", "white")),
      roughness: 1,
      metalness: 0,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.02;
  floor.receiveShadow = true;
  scene.add(floor);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.6;
  controls.maxDistance = 8;
  controls.autoRotate = props.autoRotate;
  controls.autoRotateSpeed = 1.2;
  controls.target.set(0, 0, 0);
  controls.update();

  const loop = () => {
    frame = requestAnimationFrame(loop);
    controls?.update();
    if (renderer && scene && camera) renderer.render(scene, camera);
  };
  loop();

  resizeObserver = new ResizeObserver(() => {
    if (!stageRef.value || !renderer || !camera) return;
    const w = stageRef.value.clientWidth;
    const h = stageRef.value.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(host);

  if (meshData.value) applyMesh(meshData.value);
}

function destroyStage(): void {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  resizeObserver?.disconnect();
  resizeObserver = null;
  disposeMesh();
  controls?.dispose();
  controls = null;
  if (floor) {
    floor.geometry.dispose();
    (floor.material as THREE.Material).dispose();
    if (scene) scene.remove(floor);
    floor = null;
  }
  material?.dispose();
  material = null;
  if (renderer) {
    renderer.dispose();
    const dom = renderer.domElement;
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
  renderer = null;
  scene = null;
  camera = null;
}

/* ------------------------------ 视图与重建 ------------------------------ */

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

function pickImage(direction: SilhouetteDirection): void {
  if (props.readonly || props.disabled || rebuilding.value) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void applyFile(direction, file);
  };
  input.click();
}

async function applyFile(direction: SilhouetteDirection, file: File): Promise<void> {
  try {
    const src = await fileToDataUrl(file);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("图片解码失败"));
      img.src = src;
    });
    const mask = maskFromImage(img, { threshold: props.threshold, invert: props.invert });
    if (!boundsOf(mask)) {
      fail(`「${DIRECTION_META[direction].label}」这张图没有可识别的主体，检查是否整张都是背景`);
      return;
    }
    const slot = slots[direction];
    slot.src = src;
    slot.mask = mask;
    slot.fileName = file.name;
    errorText.value = "";
    if (readyCount.value >= 2) void build();
  } catch (error) {
    fail(error instanceof Error ? error.message : "图片处理失败");
  }
}

function dropImage(direction: SilhouetteDirection, event: DragEvent): void {
  if (props.readonly || props.disabled) return;
  const file = event.dataTransfer?.files?.[0];
  if (file) void applyFile(direction, file);
}

function toggleFlip(direction: SilhouetteDirection): void {
  const slot = slots[direction];
  if (!slot.src) return;
  // 只翻标记：栅格化时统一应用，避免「镜像 mask + 再翻一次」的双翻转
  slot.flipU = !slot.flipU;
  if (meshData.value || readyCount.value >= 2) void build();
}

function removeSlot(direction: SilhouetteDirection): void {
  slots[direction] = emptySlot();
}

function clearAll(): void {
  for (const direction of SILHOUETTE_DIRECTIONS) slots[direction] = emptySlot();
  meshData.value = null;
  errorText.value = "";
  disposeMesh();
}

function fail(message: string): void {
  errorText.value = message;
  emit("error", message);
}

/** 把「只有 src 的视图」解码成 mask；单张失败只跳过该张，不中断整次重建 */
async function resolveMasks(
  directions: SilhouetteDirection[],
): Promise<Array<{ direction: SilhouetteDirection; slot: SlotState }>> {
  const pairs: Array<{ direction: SilhouetteDirection; slot: SlotState }> = [];
  for (const direction of directions) {
    const slot = slots[direction];
    if (!slot.mask && slot.src) {
      try {
        slot.mask = await loadMaskFromSrc(slot.src, { threshold: props.threshold, invert: props.invert });
      } catch {
        /* 交给下游「可用视图不足」的统一提示 */
      }
    }
    if (slot.mask) pairs.push({ direction, slot });
  }
  return pairs;
}

async function exportGlb(): Promise<void> {
  if (!mesh || exporting.value) return;
  exporting.value = true;
  try {
    const exporter = new GLTFExporter();
    const buffer = (await exporter.parseAsync(mesh, { binary: true, onlyVisible: true })) as ArrayBuffer;
    const blob = new Blob([buffer], { type: "model/gltf-binary" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `silhouette-model-${meshData.value?.stats.triangles ?? 0}.glb`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  } catch (error) {
    fail(error instanceof Error ? error.message : "导出 GLB 失败");
  } finally {
    exporting.value = false;
  }
}

async function build(): Promise<void> {
  if (!canBuild.value) return;
  errorText.value = "";
  rebuilding.value = true;
  // 让「重建中」先渲染一帧，再做重活（128³ 约 0.3~1s）
  await nextTick();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const started = performance.now();
  try {
    const pairs = await resolveMasks(SILHOUETTE_DIRECTIONS.filter((dir) => !!slots[dir].src || !!slots[dir].mask));
    if (pairs.length < 2) {
      fail("至少需要两个可用的方向剪影");
      return;
    }
    const rasters = prepareRasters(
      pairs.map((pair) => ({
        direction: pair.direction,
        mask: pair.slot.mask as SilhouetteMask,
        flipU: pair.slot.flipU,
        flipV: pair.slot.flipV,
      })),
      { autoFit: autoFitValue.value },
    );
    const resolution = resolutionValue.value;
    const carve = carveVolume(rasters, resolution);
    if (!carve.kept) {
      fail("剪影交集为空：检查阈值、抠图是否干净，或四张图是否真对齐");
      return;
    }
    const field = blurField(carve.field, carve.resolution, 1);
    const surface = surfaceNets(field, carve.resolution);
    if (!surface.indices.length) {
      fail("没有提取到表面：剪影太薄或分辨率过低，换更高分辨率再试");
      return;
    }
    smoothMesh(surface.positions, surface.indices, smoothValue.value);

    const stats: SilhouetteBuildStats = {
      views: carve.views,
      resolution: carve.resolution,
      voxels: carve.total,
      keptVoxels: carve.kept,
      vertices: surface.positions.length / 3,
      triangles: surface.indices.length / 3,
      ms: Math.round(performance.now() - started),
    };
    const data: SilhouetteMeshData = { positions: surface.positions, indices: surface.indices, stats };
    applyMesh(data);
    emit("built", data);
  } catch (error) {
    fail(error instanceof Error ? error.message : "重建失败");
  } finally {
    rebuilding.value = false;
  }
}

function applyPresetViews(views: SilhouetteViewInput[]): void {
  for (const view of views) {
    if (!view?.direction) continue;
    const slot = slots[view.direction];
    if (!slot) continue;
    slot.src = view.src ?? "";
    slot.mask = view.mask ?? null;
    slot.flipU = !!view.flipU;
    slot.flipV = !!view.flipV;
  }
}

/* ------------------------------ 生命周期 ------------------------------ */

onMounted(async () => {
  await nextTick();
  initStage();
  if (props.views?.length) {
    applyPresetViews(props.views);
    if (readyCount.value >= 2) void build();
  }
});

onBeforeUnmount(() => {
  destroyStage();
});

watch(
  () => wireframeValue.value,
  (value) => {
    if (material) material.wireframe = value;
  },
);
watch(
  () => turntableValue.value,
  (value) => {
    if (controls) controls.autoRotate = value;
  },
);
watch(
  () => props.autoRotate,
  (value) => {
    turntableValue.value = value;
    if (controls) controls.autoRotate = value;
  },
);
watch(
  () => props.color,
  () => {
    if (material) material.color.set(modelColor());
  },
);

defineExpose({
  /** 手动重建 */
  rebuild: build,
  /** 清空所有视图 */
  clear: clearAll,
  /** 导出当前网格为 GLB（带盒式投影 UV，可直接贴图） */
  exportGlb,
  /** 最近一次结果（纯数据） */
  getModel: () => meshData.value,
  /** 当前三维网格（含 geometry / material） */
  getMesh: () => mesh,
});

const rootStyle = computed(() => ({
  height: typeof props.height === "number" ? `${props.height}px` : props.height,
}));
</script>

<template>
  <div ref="rootRef" class="re-silhouette3d" :style="rootStyle">
    <div class="rs3-bar">
      <div class="rs3-bar__info">
        <span class="rs3-bar__name">剪影重建</span>
        <span class="rs3-bar__count">{{ readyCount }} / {{ SILHOUETTE_DIRECTIONS.length }} 视图</span>
      </div>
      <div class="rs3-bar__controls">
        <span class="rs3-label">分辨率</span>
        <ReSegmented v-model="resolutionValue" :options="resolutionOptions" size="small" />
        <span class="rs3-label">自动对齐</span>
        <ReSegmented v-model="autoFitUi" :options="boolOptions" size="small" />
        <span class="rs3-label">平滑</span>
        <ReSegmented v-model="smoothValue" :options="smoothOptions" size="small" />
        <span class="rs3-label">线框</span>
        <ReSegmented v-model="wireframeUi" :options="boolOptions" size="small" />
        <span class="rs3-label">自转</span>
        <ReSegmented v-model="turntableUi" :options="boolOptions" size="small" />
      </div>
      <div class="rs3-bar__actions">
        <ReButton :disabled="!meshData || rebuilding || exporting" :loading="exporting" @click="exportGlb">导出 GLB</ReButton>
        <ReButton type="primary" :loading="rebuilding" :disabled="!canBuild" @click="build">重建</ReButton>
        <ReButton :disabled="rebuilding || disabled || !readyCount" @click="clearAll">清空</ReButton>
      </div>
    </div>

    <div class="rs3-body">
      <div class="rs3-views">
        <div
          v-for="direction in SILHOUETTE_DIRECTIONS"
          :key="direction"
          class="rs3-slot"
          :class="{ 'is-ready': !!slots[direction].src, 'is-muted': readonly || disabled }"
          role="button"
          tabindex="0"
          :aria-label="`${DIRECTION_META[direction].label}视图：点击或拖入图片`"
          @click="pickImage(direction)"
          @keydown.enter.prevent="pickImage(direction)"
          @keydown.space.prevent="pickImage(direction)"
          @dragover.prevent
          @drop.prevent="dropImage(direction, $event)"
        >
          <img v-if="slots[direction].src" class="rs3-slot__img" :src="slots[direction].src" alt="" />
          <span class="rs3-slot__label">{{ DIRECTION_META[direction].label }}视图</span>
          <div v-if="slots[direction].src" class="rs3-slot__ops" @click.stop @keydown.stop>
            <ReButton size="small" text @click="toggleFlip(direction)">镜像</ReButton>
            <ReButton size="small" text type="danger" @click="removeSlot(direction)">移除</ReButton>
          </div>
        </div>
        <p class="rs3-tip">四向（前后左右）即可重建；补「上」后顶面由推测变成约束。</p>
      </div>

      <div class="rs3-stage">
        <div ref="stageRef" class="rs3-canvas"></div>
        <div v-if="!meshData && !rebuilding" class="rs3-stage__empty">
          至少上传两个方向的剪影，然后点「重建」
        </div>
        <div v-if="rebuilding" class="rs3-stage__busy" role="status">重建中…</div>
        <div v-if="errorText" class="rs3-stage__error" role="alert">{{ errorText }}</div>
        <div v-if="meshData" class="rs3-stats">
          {{ meshData.stats.views }} 视图 · {{ meshData.stats.resolution }}³ 体素 · 保留
          {{ meshData.stats.keptVoxels }} · {{ meshData.stats.vertices }} 顶点 ·
          {{ meshData.stats.triangles }} 三角面 · {{ meshData.stats.ms }} ms
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.re-silhouette3d {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg, 12px);
  background: var(--bg-container);
  overflow: hidden;
}

.rs3-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
}

.rs3-bar__info {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.rs3-bar__name {
  font-weight: 600;
  color: var(--text-primary);
}

.rs3-bar__count {
  font-size: 12px;
  color: var(--text-tertiary);
}

.rs3-bar__controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.rs3-label {
  font-size: 12px;
  color: var(--text-tertiary);
}

.rs3-bar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.rs3-body {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  gap: 12px;
  padding: 12px;
  flex: 1 1 auto;
  min-height: 0;
}

.rs3-views {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: min-content;
  gap: 8px;
  align-content: start;
  overflow-y: auto;
  min-height: 0;
}

.rs3-slot {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1 / 1;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-hover);
  cursor: pointer;
  overflow: hidden;
  transition: border-color var(--ease-out, 0.2s) ease;
}

.rs3-slot:hover,
.rs3-slot:focus-visible {
  border-color: var(--brand-500);
}

.rs3-slot.is-ready {
  border-style: solid;
}

.rs3-slot.is-muted {
  cursor: default;
}

.rs3-slot__img {
  position: absolute;
  inset: 8px;
  width: calc(100% - 16px);
  height: calc(100% - 16px);
  object-fit: contain;
  pointer-events: none;
}

.rs3-slot__label {
  font-size: 12px;
  color: var(--text-secondary);
}

.rs3-slot.is-ready .rs3-slot__label {
  position: absolute;
  left: 6px;
  bottom: 4px;
  padding: 0 6px;
  border-radius: var(--radius-sm, 4px);
  background: var(--bg-container);
  font-size: 11px;
  color: var(--text-tertiary);
}

.rs3-slot__ops {
  position: absolute;
  top: 2px;
  right: 2px;
  display: none;
  gap: 2px;
  padding: 2px 4px;
  border-radius: var(--radius-sm, 4px);
  background: var(--bg-container);
}

.rs3-slot:hover .rs3-slot__ops,
.rs3-slot:focus-within .rs3-slot__ops {
  display: flex;
}

.rs3-slot__ops :deep(.el-button) {
  margin-left: 0;
  padding: 2px 4px;
  height: auto;
}

.rs3-tip {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.rs3-stage {
  position: relative;
  min-height: 0;
  border-radius: var(--radius-md, 8px);
  background: var(--bg-hover);
  overflow: hidden;
}

.rs3-canvas {
  position: absolute;
  inset: 0;
}

.rs3-stage__empty,
.rs3-stage__busy {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-tertiary);
  pointer-events: none;
}

.rs3-stage__busy {
  background: color-mix(in srgb, var(--bg-container) 72%, transparent);
}

.rs3-stage__error {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  padding: 6px 10px;
  border: 1px solid var(--status-danger);
  border-radius: var(--radius-sm, 4px);
  background: var(--sev-p1-bg);
  color: var(--sev-p1-text);
  font-size: 12px;
}

.rs3-stats {
  position: absolute;
  left: 12px;
  top: 10px;
  max-width: calc(100% - 24px);
  padding: 3px 8px;
  border-radius: var(--radius-sm, 4px);
  background: color-mix(in srgb, var(--bg-container) 82%, transparent);
  font-size: 12px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

@media (max-width: 720px) {
  .rs3-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .rs3-views {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
