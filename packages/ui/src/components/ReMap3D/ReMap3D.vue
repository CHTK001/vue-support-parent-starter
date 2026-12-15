<template>
  <ReCard layout="simple" :radius="12" :padding="0" shadow="never" class="re-map3d-card">
    <template #header>
      <div class="map3d-head">
        <div class="map3d-title-wrap">
          <ReIcon v-if="currentEngine === 'mars3d'" name="Earth" :size="16" />
          <ReIcon v-else name="LayerGroup" :size="16" />
          <span class="map3d-title">{{ titleText }}</span>
          <ReTag v-if="showStatus && isReady" type="success" size="small" round>就绪</ReTag>
        </div>

        <div class="map3d-controls">
          <!-- 维度切换（2D/3D 内部切换）：常驻分段，切到 2D 时引擎同步降为平面视角 -->
          <ReSegmented
            v-model="selectedDimension"
            class="dimension-select"
            :options="dimensionOptions"
            size="small"
            aria-label="地图维度"
          />
          <!-- 引擎切换：开关统一 ReSegmented，变化只同步选中态，真正的初始化在 watch -->
          <ReSegmented
            v-model="selectedEngine"
            class="engine-select"
            :options="engineOptions"
            size="small"
            aria-label="地图引擎"
          />

          <!-- Mars3D 模式 -->
          <template v-if="currentEngine === 'mars3d'">
            <ReSegmented
              v-model="globeMode"
              class="map-mode"
              :options="globeModeOptions"
              size="small"
              aria-label="地球模式"
            />
            <ReButton layout="square" icon="Setting" :icon-size="16" tip="轨道与灯光" aria-label="轨道与灯光设置" @click="toggleMarsAdvanced" />
          </template>

          <!-- MapLibre 样式 -->
          <template v-else-if="currentEngine === 'maplibre'">
            <ReSegmented
              v-model="viewStyle"
              class="map-style"
              :options="mapStyleOptions"
              size="small"
              aria-label="地图样式"
            />
          </template>

          <!-- Google3D 无额外模式控件：瓦片集本身即真实三维网格 -->
          <ReButton layout="square" icon="HomeFilled" :icon-size="16" tip="回到初始视点" aria-label="回到初始视点" @click="resetView" />
          <ReButton
            v-if="currentEngine === 'mars3d'"
            layout="square"
            icon="RefreshRight"
            :icon-size="16"
            :tip="autoRotate ? '暂停自动旋转' : '自动旋转'"
            :aria-label="autoRotate ? '暂停自动旋转' : '自动旋转'"
            :type="autoRotate ? 'primary' : undefined"
            @click="toggleRotate"
          />
          <ReButton v-if="supportFullscreen" layout="square" icon="FullScreen" :icon-size="16" tip="全屏" aria-label="全屏" @click="toggleFullscreen" />
        </div>
      </div>
      <!-- Mars3D 轨道/灯光开关（独立一行，避免下拉把状态塞进浮层丢焦点） -->
      <div v-if="currentEngine === 'mars3d' && showMarsAdvanced" class="map3d-advanced">
        <ReButton layout="square" icon="Connection" :icon-size="16" :tip="toggleOrbit ? '关闭轨道环' : '显示轨道环'" :aria-label="toggleOrbit ? '关闭轨道环' : '显示轨道环'" :type="toggleOrbit ? 'primary' : undefined" @click="toggleOrbit = !toggleOrbit" />
        <ReButton layout="square" icon="Sunny" :icon-size="16" :tip="toggleLights ? '关闭灯光' : '开启灯光'" :aria-label="toggleLights ? '关闭灯光' : '开启灯光'" :type="toggleLights ? 'primary' : undefined" @click="toggleLights = !toggleLights" />
        <ReButton layout="square" icon="Location" :icon-size="16" tip="飞到第一个标记" aria-label="飞到第一个标记" :disabled="!pins.length" @click="flyToFirstPin" />
      </div>
    </template>

    <div ref="bodyRef" class="map3d-body" :style="{ height: geBodyHeight }">
      <!-- Mars3D 引擎（Three.js 程序化地球） -->
      <div v-if="currentEngine === 'mars3d'" class="engine-container" ref="marsContainer">
        <ReThree
          :key="marsEpoch"
          :render="renderMars3D"
          :animate="animateMars3D"
          :auto-rotate="autoRotate"
          :auto-rotate-speed="autoRotateSpeed"
          @ready="onMarsReady"
        />
      </div>

      <!-- MapLibre 引擎（容器由 ref/fn 传入 Map，杜绝全局 #map 多实例串扰） -->
      <div v-else-if="currentEngine === 'maplibre'" class="engine-container maplibre-container" ref="maplibreContainer" />

      <!-- Google3D 引擎（Cesium 画布由 Viewer 托管，同样按实例容器隔离） -->
      <div v-else-if="currentEngine === 'google3d'" class="engine-container cesium-container" ref="cesiumContainer" />

      <!-- 加载/未配置/失败态：统一 ReErrorState，不用纯文本或骨架冒充真实值 -->
      <div v-if="showStateOverlay" class="state-overlay">
        <ReErrorState
          v-if="loadError && !isLoading"
          :type="loadErrorType"
          :title="loadErrorTitle"
          :description="loadErrorDescription"
          :loading="isRetrying"
          retry-text="重新加载"
          @retry="retryEngine"
        />
        <ReErrorState
          v-else-if="isLoading"
          type="loading"
          title="正在加载地图"
          description="引擎初始化中（瓦片与底图按需加载，不阻塞页面其余内容）。"
          size="compact"
        />
      </div>
    </div>

    <!-- 状态栏：只展示真实计数与署名，不伪造坐标/缩放读数 -->
    <div v-if="showFooter" class="map3d-footer">
      <span class="map3d-info">
        <ReIcon name="InfoFilled" />
        {{ normalizedPins.length }} 个标记
      </span>
      <span class="map3d-stat">
        <ReIcon name="Monitor" />
        {{ footerStat }}
      </span>
      <span class="map3d-coords">
        <ReIcon name="Location" />
        {{ focalCoords }}
      </span>
      <span v-if="attributionText" class="map3d-attribution">{{ attributionText }}</span>
    </div>

    <!-- 调试浮层（仅 Mars3D）：颜色全部走令牌，不再写死深底绿字 -->
    <div v-if="currentEngine === 'mars3d' && debugEnabled" class="debug-overlay">
      <div class="debug-panel">
        <h4>调试信息</h4>
        <div class="debug-row">帧率：<span>{{ fps }}</span> FPS</div>
        <div class="debug-row">网格顶点：<span>{{ meshVertexCount }}</span></div>
        <div class="debug-row">场景对象：<span>{{ sceneObjectsCount }}</span></div>
      </div>
    </div>
  </ReCard>
</template>

<script setup lang="ts">
import { ref, computed, shallowRef, onMounted, onBeforeUnmount, watch, nextTick } from "vue";
import * as THREE from "three";
import type { ReThreeContext } from "@repo/ui/re-three";
import { ElMessage } from "element-plus";
import ReButton from "../ReButton";
import ReSegmented from "../ReSegmented";
import ReErrorState from "../ReErrorState";
import ReTag from "../ReTag";
import ReCard from "../ReCard";
import ReIcon from "../ReIcon";
import ReThree from "../ReThree";
import { MAP_PIN_TOKEN_MAP, MAP_STYLES, buildGaodeStyle, buildGoogleStyle, buildTiandituFallbackStyle, buildTiandituProxyStyle, buildTiandituStyle, resolveTokenColor } from "./mapStyles";
import { fromWgs84, normalizeCoordType, toWgs84 } from "./coord";
import type { CoordPoint, CoordType, MapDimension, MapEngine, MapLibreViewStyle, MarsGlobeMode, ReMap3DPin, ReMap3DLocation } from "./types";

defineOptions({ name: "ReMap3D" });

const props = withDefaults(
  defineProps<{
    /** 初始引擎（可运行时切换，切换会发出 engine-change）。 */
    engine?: MapEngine;
    /**
     * 宿主注入的 Google Maps API Key（Map Tiles API 已启用）。
     * 仅 google3d 引擎使用；缺失时显示「未配置」错误态，绝不内置任何密钥。
     */
    googleApiKey?: string;
    /** 标记点（缺省为空，不再内置写死城市假数据）。 */
    pins?: ReMap3DPin[];
    location?: ReMap3DLocation;
    height?: number | string;
    autoRotate?: boolean;
    showFooter?: boolean;
    showStatus?: boolean;
    debugEnabled?: boolean;
    supportFullscreen?: boolean;
    enableExportImage?: boolean;
    autoResetOnResize?: boolean;
    /** 覆盖 MapLibre 某个视图样式的 style URL（私有瓦片时由宿主提供）。 */
    mapStyleUrl?: string;
    /** Google3D 瓦片根地址覆盖（代理/镜像场景由宿主提供，缺省走官方端点）。 */
    googleTilesetUrl?: string;
    /**
     * 天地图 tk（仅本地测试直连时使用，生产不要配置）。
     * 生产口径：tk 只在服务端（geo.tianditu-token），前端经 tiandituProxyBase
     * 走后端按张代理取图，URL 不含 tk。仅当宿主显式传非空 tiandituKey 时才
     * 直连天地图官方端点（便于隔离调试）；组件不内置任何 tk。
     * mapStyleUrl 覆盖优先级最高，其次后端代理，最后才是本测试直连。
     */
    tiandituKey?: string;
    /**
     * 天地图后端代理基址（geo 服务 context-path），缺省 `/geo/api`。
     * 宿主经 vite 代理转发到 geo 服务时保持缺省即可（如本地 127.0.0.1:18171/geo/api）。
     */
    tiandituProxyBase?: string;
    /**
     * 组件级默认坐标系（wgs84/gcj02/bd09/webmercator，含别名）。
     * pins/location 自带 coordType 时以单点为准；组件内统一转 WGS84 后渲染。
     */
    coordType?: CoordType | string;
    /**
     * 初始维度（2d 平面 / 3d 立体）。维度分段在头部常驻，切换会同步到引擎：
     * maplibre 切 pitch/terrain/建筑，google3d 切 SceneMode，mars3d 忽略（恒 3D 球体）。
     */
    dimension?: MapDimension;
  }>(),
  {
    engine: "mars3d",
    googleApiKey: "",
    pins: () => [],
    location: undefined,
    height: 500,
    autoRotate: true,
    showFooter: true,
    showStatus: false,
    debugEnabled: false,
    supportFullscreen: true,
    enableExportImage: true,
    autoResetOnResize: true,
    mapStyleUrl: undefined,
    googleTilesetUrl: undefined,
    tiandituKey: "",
    tiandituProxyBase: "/geo/api",
    coordType: "wgs84",
    dimension: undefined,
  },
);

const emit = defineEmits<{
  (e: "pin-click", pin: ReMap3DPin): void;
  (e: "engine-change", engine: MapEngine): void;
  (e: "ready"): void;
  (e: "load-error", error: Error): void;
  (e: "update:engine", engine: MapEngine): void;
  (e: "update:dimension", dimension: MapDimension): void;
  (e: "dimension-change", dimension: MapDimension): void;
}>();

const engineOptions = [
  { label: "Mars3D", value: "mars3d" },
  { label: "MapLibre", value: "maplibre" },
  { label: "Google 3D", value: "google3d" },
];
const globeModeOptions = [
  { label: "球体", value: "globe" },
  { label: "线框", value: "wireframe" },
  { label: "点阵", value: "dots" },
];
const mapStyleOptions = [
  { label: "街道", value: "streets" },
  { label: "卫星", value: "satellite" },
  { label: "暗黑", value: "dark" },
  { label: "天地图", value: "tianditu" },
  { label: "高德", value: "gaode" },
  { label: "Google", value: "google" },
];
const dimensionOptions = [
  { label: "2D", value: "2d" },
  { label: "3D", value: "3d" },
];

const selectedEngine = ref<MapEngine>(props.engine);
const currentEngine = computed<MapEngine>(() => selectedEngine.value);

// 组件级默认坐标系（每点 coordType 优先；非法字面量归一化时 warn 一次）
const defaultCoordType = computed<CoordType>(() => normalizeCoordType(props.coordType));

/**
 * 维度状态：prop 优先，未传时按引擎缺省（maplibre/google3d → 3d，mars3d 恒 3d）。
 * 内部切换通过 selectedDimension 驱动，外部 prop 变化再同步回来。
 */
function defaultDimensionFor(engine: MapEngine): MapDimension {
  return engine === "mars3d" ? "3d" : "3d";
}
const selectedDimension = ref<MapDimension>(props.dimension ?? defaultDimensionFor(props.engine));
const currentDimension = computed<MapDimension>(() => selectedDimension.value);

/** 坐标规一化：任意声明系 → WGS84 经纬度（所有引擎入口先过这里）。 */
function toWgs84Point(point: CoordPoint): { lng: number; lat: number } {
  return toWgs84(point, defaultCoordType.value);
}

/** 标记规一化列表（WGS84 + 回填 wgs84 供点击事件直接取用）。 */
const normalizedPins = computed<ReMap3DPin[]>(() =>
  props.pins.map((pin) => {
    const wgs = toWgs84Point(pin);
    return { ...pin, lng: wgs.lng, lat: wgs.lat, wgs84: { lng: wgs.lng, lat: wgs.lat } };
  }),
);

/** 视点规一化（无视点时回落首个标记）。 */
const normalizedLocation = computed<ReMap3DLocation | undefined>(() => {
  if (props.location) {
    const wgs = toWgs84Point(props.location);
    return { ...props.location, lng: wgs.lng, lat: wgs.lat };
  }
  const first = normalizedPins.value[0];
  return first ? { lat: first.lat, lng: first.lng, zoom: 12 } : undefined;
});
const isReady = ref(false);
const isLoading = ref(false);
const isRetrying = ref(false);
const loadError = ref<Error | null>(null);
const loadErrorTitle = ref("地图加载失败");
const loadErrorDescription = ref("");
const autoRotate = ref(props.autoRotate);
const showMarsAdvanced = ref(false);

// Mars3D 专属
const globeMode = ref<MarsGlobeMode>("globe");
const autoRotateSpeed = ref(0.2);
const toggleOrbit = ref(true);
const toggleLights = ref(true);
const fps = ref(0);
const marsEpoch = ref(0);
let lastTime = performance.now();
let frameCount = 0;

// MapLibre 专属
const viewStyle = ref<MapLibreViewStyle>("streets");
const currentZoom = ref<number | null>(null);

// 容器 refs（实例作用域，杜绝全局选择器串扰）
const bodyRef = ref<HTMLDivElement>();
const marsContainer = ref<HTMLDivElement>();
const maplibreContainer = ref<HTMLDivElement>();
const cesiumContainer = ref<HTMLDivElement>();
let mapLibreMap: InstanceType<typeof import("maplibre-gl").Map> | null = null;
let mapLibreMarkers: Array<{ remove: () => void }> = [];
let cesiumViewer: InstanceType<typeof import("cesium").Viewer> | null = null;
let cesiumHandler: InstanceType<typeof import("cesium").ScreenSpaceEventHandler> | null = null;
let cesiumPinEntities: unknown[] = [];
let disposed = false;
let engineSeq = 0;

// ========== 共享状态（ReThree / Globe） ==========
const globeMesh = shallowRef<THREE.Mesh | null>(null);
const dotCloud = shallowRef<THREE.Points | null>(null);
const pinGroup = shallowRef<THREE.Group | null>(null);
const ringGroup = shallowRef<THREE.Group | null>(null);
const globeGroup = shallowRef<THREE.Group | null>(null);
let ctx: ReThreeContext | null = null;

const titleText = computed(() =>
  currentEngine.value === "mars3d" ? "3D 地球" : currentEngine.value === "google3d" ? "Google 3D 地图" : "3D 地图",
);

const geBodyHeight = computed(() => (typeof props.height === "number" ? `${props.height}px` : props.height));

const focalCoords = computed(() => {
  const loc = normalizedLocation.value;
  if (loc) return `${loc.lat.toFixed(2)}, ${loc.lng.toFixed(2)}`;
  const p = normalizedPins.value[0];
  return p ? `${p.lat.toFixed(2)}, ${p.lng.toFixed(2)}` : "—";
});

const footerStat = computed(() => {
  if (currentEngine.value === "mars3d") return `旋转 ${autoRotate.value ? "开" : "关"} · 速度 ${autoRotateSpeed.value.toFixed(2)}x`;
  if (currentEngine.value === "maplibre") {
    const zoomText = currentZoom.value != null ? `缩放 ${currentZoom.value.toFixed(1)}x` : "缩放 —";
    return tiandituDegraded.value ? `${zoomText} · 天地图未配 tk，已回退高德路网` : zoomText;
  }
  if (!props.googleApiKey?.trim() && !props.googleTilesetUrl?.trim()) {
    return isReady.value ? "Google 栅格地球（未配 Key 降级卫星影像）" : "Google 3D 未就绪";
  }
  return isReady.value ? "Google Photorealistic 3D Tiles" : "Google 3D 未就绪";
});

const attributionText = computed(() => {
  if (currentEngine.value === "maplibre") {
    return tiandituDegraded.value ? "© 高德地图 AutoNavi（天地图未配 tk 时的回退底图）" : MAP_STYLES[viewStyle.value].attribution;
  }
  if (currentEngine.value === "google3d") {
    return props.googleApiKey?.trim() || props.googleTilesetUrl?.trim()
      ? "© Google · Map Tiles API"
      : "© Esri World Imagery（Google 3D 未配 Key 时的卫星栅格地球）";
  }
  return "";
});

const showStateOverlay = computed(() => isLoading.value || loadError.value != null);
const loadErrorType = computed<"error" | "network" | "auth">(() => {
  const msg = loadError.value?.message ?? "";
  if (/key|unauthorized|401|403|api/i.test(msg)) return "auth";
  if (/network|fetch|timeout|timed out|连接|网络/i.test(msg)) return "network";
  return "error";
});

const sceneObjectsCount = computed(
  () => (globeMesh.value ? 1 : 0) + (dotCloud.value ? 1 : 0) + (pinGroup.value ? 1 : 0),
);

const meshVertexCount = computed<number>(() => {
  const g = globeMesh.value?.geometry as unknown as { attributes?: { position?: { count?: number } } } | undefined;
  return g?.attributes?.position?.count ?? 0;
});

/** 标记色解析：优先宿主自定义色，其次按业务类型映射 koi 令牌，运行时取实色。 */
function pinColorCss(pin: ReMap3DPin): string {
  if (pin.color) return pin.color;
  const token = MAP_PIN_TOKEN_MAP[pin.type ?? "custom"] ?? "--text-tertiary";
  return resolveTokenColor(bodyRef.value ?? null, token);
}

function latLonToVec3(lat: number, lng: number, r: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  );
}

function setLoadError(title: string, description: string, error?: unknown) {
  const err =
    error instanceof Error ? error : new Error(typeof error === "string" && error ? error : description || title);
  loadError.value = err;
  loadErrorTitle.value = title;
  loadErrorDescription.value = description;
  isLoading.value = false;
  isReady.value = false;
  emit("load-error", err);
}

function clearLoadState() {
  loadError.value = null;
  loadErrorTitle.value = "地图加载失败";
  loadErrorDescription.value = "";
  isRetrying.value = false;
}

function destroyMapLibre() {
  for (const marker of mapLibreMarkers) {
    try {
      marker.remove();
    } catch {
      /* 已移除的标记忽略 */
    }
  }
  mapLibreMarkers = [];
  if (mapLibreMap) {
    try {
      mapLibreMap.remove();
    } catch {
      /* 忽略重复销毁 */
    }
    mapLibreMap = null;
  }
}

function destroyCesium() {
  cesiumPinEntities = [];
  if (cesiumHandler) {
    try {
      cesiumHandler.destroy();
    } catch {
      /* 忽略 */
    }
    cesiumHandler = null;
  }
  if (cesiumViewer) {
    try {
      cesiumViewer.destroy();
    } catch {
      /* 忽略 */
    }
    cesiumViewer = null;
  }
}

function destroyCurrentEngine(except?: MapEngine) {
  if (except !== "maplibre") destroyMapLibre();
  if (except !== "google3d") destroyCesium();
  if (except !== "mars3d") {
    globeMesh.value = null;
    dotCloud.value = null;
    pinGroup.value = null;
    ringGroup.value = null;
    globeGroup.value = null;
    ctx = null;
  }
}

// 引擎切换（含外部 prop 变化）：销毁旧引擎 → 初始化新引擎；seq 防快速切换竞态
watch(selectedEngine, async (next) => {
  if (next === props.engine) return;
  emit("update:engine", next);
  emit("engine-change", next);
  await initEngine(next);
});

watch(
  () => props.engine,
  (next) => {
    if (next !== selectedEngine.value) selectedEngine.value = next;
  },
);

watch(
  () => props.googleApiKey,
  () => {
    if (currentEngine.value === "google3d" && loadError.value) void initEngine("google3d");
  },
);

watch(
  () => props.tiandituKey,
  () => {
    if (currentEngine.value === "maplibre" && viewStyle.value === "tianditu" && loadError.value) void initEngine("maplibre");
  },
);

watch(
  () => props.pins,
  () => {
    const pins = normalizedPins.value;
    if (currentEngine.value === "maplibre" && mapLibreMap) void syncMapLibrePins(pins);
    if (currentEngine.value === "google3d" && cesiumViewer) void syncCesiumPins(pins);
    if (currentEngine.value === "mars3d") marsEpoch.value += 1;
  },
  { deep: true },
);

watch(
  () => props.location,
  (loc) => {
    if (loc) flyTo(loc);
  },
  { deep: true },
);

watch(
  () => props.dimension,
  (next) => {
    if (next && next !== selectedDimension.value) selectedDimension.value = next;
  },
);

watch(selectedDimension, (next) => {
  emit("update:dimension", next);
  emit("dimension-change", next);
  applyDimension(next);
});

watch(viewStyle, () => {
  if (currentEngine.value === "maplibre") void initEngine("maplibre");
});

watch(globeMode, () => {
  if (currentEngine.value === "mars3d") marsEpoch.value += 1;
});

/**
 * 等待当前引擎的容器真实挂载（nextTick 只等本组件一帧，主题异步组件
 * 的容器在下一帧才出现；靠死等两帧会让第二实例容器恒为空）。
 * 最多等 30 帧（约 0.5s），仍无容器才走明确错误态，不静默失败。
 */
async function waitForContainer(engine: MapEngine): Promise<boolean> {
  const pick = () =>
    engine === "maplibre" ? maplibreContainer.value : engine === "google3d" ? cesiumContainer.value : marsContainer.value;
  const deadline = performance.now() + 3000;
  while (!disposed && performance.now() < deadline) {
    if (pick()) return true;
    await nextTick();
    await new Promise((r) => setTimeout(r, 16));
  }
  return !!pick();
}

async function initEngine(engine: MapEngine) {
  const seq = ++engineSeq;
  destroyCurrentEngine(engine);
  clearLoadState();
  isReady.value = false;
  isLoading.value = true;
  await nextTick();
  await nextTick();
  if (disposed || seq !== engineSeq) return;
  if (engine !== "mars3d") {
    const ready = await waitForContainer(engine);
    if (disposed || seq !== engineSeq) return;
    if (!ready) {
      setLoadError(
        "地图容器未就绪",
        engine === "maplibre" ? "MapLibre 容器尚未挂载，请点「重新加载」重试。" : "Cesium 容器尚未挂载，请点「重新加载」重试。",
        new Error(engine === "maplibre" ? "MapLibre 容器未挂载" : "Cesium 容器未挂载"),
      );
      return;
    }
  }
  if (engine === "mars3d") {
    marsEpoch.value += 1;
    isLoading.value = false;
    return;
  }
  if (engine === "maplibre") {
    await initMapLibre(seq);
    return;
  }
  await initGoogle3D(seq);
}

async function retryEngine() {
  isRetrying.value = true;
  loadError.value = null;
  await initEngine(currentEngine.value);
  isRetrying.value = false;
}

// ========== Mars3D（Three.js 程序化地球） ==========
const MARS_RADIUS = 20;

function renderMars3D(tctx: ReThreeContext) {
  const { scene } = tctx;
  ctx = tctx;
  const grp = new THREE.Group();
  scene.add(grp);
  globeGroup.value = grp;

  // 材质色全部经运行时从 koi 令牌解析，明暗主题跟随；不再写死十六进制
  const host = marsContainer.value ?? bodyRef.value ?? null;
  const sphereColor = new THREE.Color(resolveTokenColor(host, "--bg-elevated"));
  const wireColor = new THREE.Color(resolveTokenColor(host, "--border-default"));
  const dotColor = new THREE.Color(resolveTokenColor(host, "--text-tertiary"));
  const orbitColor = new THREE.Color(resolveTokenColor(host, "--border-subtle"));

  const R = MARS_RADIUS;
  const mode = globeMode.value;

  if (mode === "globe") {
    const geo = new THREE.SphereGeometry(R * 0.98, 64, 48);
    const mat = new THREE.MeshPhongMaterial({
      color: sphereColor,
      transparent: true,
      opacity: 0.92,
      shininess: 40,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = "mars-globe";
    grp.add(mesh);
    globeMesh.value = mesh;
  }

  if (mode === "wireframe" || mode === "globe") {
    const wireGeo = new THREE.SphereGeometry(R, 24, 16);
    const wireMat = new THREE.MeshBasicMaterial({
      color: wireColor,
      wireframe: true,
      transparent: true,
      opacity: mode === "wireframe" ? 0.65 : 0.18,
    });
    const wire = new THREE.Mesh(wireGeo, wireMat);
    wire.name = "mars-wireframe";
    grp.add(wire);
  }

  if (mode === "dots" || mode === "globe") {
    const count = 2000;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const lat = (Math.random() - 0.5) * 180;
      const lng = (Math.random() - 0.5) * 360;
      const v = latLonToVec3(lat, lng, R * 1.01);
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = v.y;
      positions[i * 3 + 2] = v.z;
    }
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const dotMat = new THREE.PointsMaterial({
      size: mode === "dots" ? 0.4 : 0.25,
      color: dotColor,
      transparent: true,
      opacity: mode === "dots" ? 0.85 : 0.4,
      sizeAttenuation: true,
    });
    const dots = new THREE.Points(dotGeo, dotMat);
    dots.name = "mars-dots";
    grp.add(dots);
    dotCloud.value = dots;
  }

  const pinGrp = new THREE.Group();
  pinGrp.name = "mars-pins";
  grp.add(pinGrp);
  pinGroup.value = pinGrp;

  for (const pin of normalizedPins.value) {
    const pos = latLonToVec3(pin.lat, pin.lng, R);
    const col = new THREE.Color(pinColorCss(pin));

    const pinGeo = new THREE.CylinderGeometry(0.15, 0.15, 1.5, 8);
    pinGeo.translate(0, 0.75, 0);
    const pinMat = new THREE.MeshPhongMaterial({ color: col, transparent: true, opacity: 0.9, shininess: 80 });
    const pinMesh = new THREE.Mesh(pinGeo, pinMat);
    pinMesh.position.copy(pos);
    pinMesh.lookAt(0, 0, 0);
    pinMesh.rotateX(Math.PI / 2);
    pinMesh.userData.pin = pin;
    pinMesh.name = `pin:${pin.name}`;
    pinGrp.add(pinMesh);

    const headGeo = new THREE.SphereGeometry(0.4, 12, 12);
    const headMesh = new THREE.Mesh(headGeo, pinMat);
    headMesh.position.copy(pos);
    headMesh.position.multiplyScalar(1.08);
    headMesh.userData.pin = pin;
    headMesh.name = `pin:${pin.name}`;
    pinGrp.add(headMesh);

    const ringGeo = new THREE.RingGeometry(0.5, 0.6, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    });
    const ring1 = new THREE.Mesh(ringGeo, ringMat);
    ring1.position.copy(pos);
    ring1.lookAt(0, 0, 0);
    ring1.name = "pin-ring";
    pinGrp.add(ring1);

    const ring2 = ring1.clone();
    ring2.scale.set(1.8, 1.8, 1.8);
    ring2.name = "pin-ring";
    pinGrp.add(ring2);
  }

  const rGrp = new THREE.Group();
  rGrp.name = "mars-orbit";
  grp.add(rGrp);
  ringGroup.value = rGrp;

  const orbitGeo = new THREE.TorusGeometry(R * 1.15, 0.03, 8, 100);
  const orbitMat = new THREE.MeshBasicMaterial({ color: orbitColor, transparent: true, opacity: 0.45 });
  const orbit1 = new THREE.Mesh(orbitGeo, orbitMat);
  orbit1.rotation.x = Math.PI / 3;
  rGrp.add(orbit1);

  const orbit2 = new THREE.Mesh(orbitGeo, orbitMat.clone());
  orbit2.rotation.x = -Math.PI / 4;
  orbit2.rotation.y = Math.PI / 6;
  orbit2.scale.set(1.05, 0.95, 0.95);
  rGrp.add(orbit2);

  // 灯光：ReThree 已自带环境光与方向光，这里只补背光，不重复叠加导致过曝
  const backColor = new THREE.Color(resolveTokenColor(host, "--brand-500"));
  const back = new THREE.DirectionalLight(backColor, toggleLights.value ? 0.35 : 0);
  back.position.set(-40, -20, -30);
  scene.add(back);

  ctx.camera.position.set(0, 10, 70);
  ctx.camera.lookAt(0, 0, 0);

  // 标记拾取：射线命中 pin 网格（带 userData.pin）→ pin-click；与 MapLibre/Google 同契约
  const dom = tctx.renderer.domElement;
  dom.addEventListener("pointerdown", onMarsPointerDown);
}

let marsPickDom: HTMLCanvasElement | null = null;

function onMarsPointerDown(event: PointerEvent) {
  if (!ctx || !pinGroup.value) return;
  const rect = ctx.renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -(((event.clientY - rect.top) / rect.height) * 2 - 1),
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, ctx.camera);
  const hits = raycaster.intersectObjects(pinGroup.value.children, false);
  for (const hit of hits) {
    const pin = hit.object.userData.pin as ReMap3DPin | undefined;
    if (pin && !(hit.object as THREE.Mesh).name.startsWith("pin-ring")) {
      emit("pin-click", pin);
      return;
    }
  }
}

function onMarsReady(tctx: ReThreeContext) {
  marsPickDom = tctx.renderer.domElement;
  isReady.value = true;
  isLoading.value = false;
  emit("ready");
}

function animateMars3D() {
  const t = Date.now() * 0.001;

  frameCount++;
  const now = performance.now();
  if (now - lastTime >= 1000) {
    fps.value = frameCount;
    frameCount = 0;
    lastTime = now;
  }

  if (pinGroup.value) {
    pinGroup.value.children.forEach((child, i) => {
      if (child instanceof THREE.Mesh && child.name === "pin-ring") {
        const s = 1 + Math.sin(t * 2 + i * 0.5) * 0.6;
        child.scale.set(s, s, s);
        const mat = child.material as THREE.Material & { opacity?: number };
        if (mat && "opacity" in mat) mat.opacity = Math.max(0, 0.5 - Math.abs(s - 1) * 0.4);
      }
    });
  }

  if (ringGroup.value) {
    ringGroup.value.rotation.y = toggleOrbit.value ? t * 0.1 : 0;
    ringGroup.value.visible = toggleOrbit.value;
  }

  if (dotCloud.value) {
    const mat = dotCloud.value.material as THREE.Material & { opacity?: number };
    if (mat && "opacity" in mat) mat.opacity = 0.3 + Math.sin(t * 1.5) * 0.15;
  }
}

function toggleMarsAdvanced() {
  showMarsAdvanced.value = !showMarsAdvanced.value;
}

function flyToFirstPin() {
  const pin = normalizedPins.value[0];
  if (!pin) return;
  flyTo({ lat: pin.lat, lng: pin.lng });
  ElMessage.success(`已飞向 ${pin.name}`);
}

// ========== MapLibre（矢量地图：地形 + 3D 建筑，免 Key） ==========
function getMapCenter(): [number, number] {
  const loc = normalizedLocation.value;
  if (loc) return [loc.lng, loc.lat];
  const first = normalizedPins.value[0];
  if (first) return [first.lng, first.lat];
  return [105, 35];
}

/**
 * 当前底图的坐标系（底图瓦片所在系）：
 * - gaode 底图是 GCJ02 网格，内部 WGS84 标记/视点须转 GCJ02 才能对齐；
 * - tianditu（CGCS2000 ≈ WGS84）与 google/streets/satellite/dark 均为 WGS84 直连。
 * 无单独底图坐标系时返回 wgs84。
 */
function basemapCoordType(): "wgs84" | "gcj02" {
  if (props.mapStyleUrl?.trim()) return "wgs84";
  // gaode 底图与天地图（代理或直连均为 CGCS2000≈WGS84）不同：仅 gaode 走 GCJ02；
  // 天地图无 tk 的高德回退源仍是 GCJ02（见 tiandituDegraded），其余底图直连 WGS84。
  if (viewStyle.value === "gaode") return "gcj02";
  if (viewStyle.value === "tianditu" && tiandituDegraded.value) return "gcj02";
  return "wgs84";
}

/**
 * 天地图是否处于高德回退降级：仅当既无后端代理、也无测试直连 tk、也无自定义样式时。
 * 后端代理可用时（默认）走天地图真瓦片（CGCS2000），页脚不再提示降级。
 */
const tiandituDegraded = computed(
  () =>
    viewStyle.value === "tianditu" &&
    !props.mapStyleUrl?.trim() &&
    !props.tiandituKey?.trim() &&
    !props.tiandituProxyBase?.trim(),
);

/** 把内部 WGS84 坐标投影到当前底图坐标系（高德底图时 WGS84 → GCJ02）。 */
function toBasemapPoint(point: { lng: number; lat: number }): [number, number] {
  const target = basemapCoordType();
  if (target === "wgs84") return [point.lng, point.lat];
  const converted = fromWgs84(point, target);
  return [converted.lng, converted.lat];
}

function getMapStyleUrl(): string | import("maplibre-gl").StyleSpecification | null {
  const custom = props.mapStyleUrl?.trim();
  if (custom) return custom;
  if (viewStyle.value === "satellite") {
    // 栅格瓦片模板不是合法 style JSON，必须内联成 raster style 才能喂给 MapLibre
    return {
      version: 8,
      sources: {
        satellite: {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          attribution: "Esri World Imagery",
        },
      },
      layers: [{ id: "satellite", type: "raster", source: "satellite" }],
    } as import("maplibre-gl").StyleSpecification;
  }
  if (viewStyle.value === "tianditu") {
    // 优先级：测试直连 tk（仅本地调试）> 后端代理（生产默认）> 高德路网降级兜底
    if (props.tiandituKey?.trim()) {
      return buildTiandituStyle(props.tiandituKey) as import("maplibre-gl").StyleSpecification;
    }
    if (props.tiandituProxyBase?.trim()) {
      return buildTiandituProxyStyle(props.tiandituProxyBase) as import("maplibre-gl").StyleSpecification;
    }
    return buildTiandituFallbackStyle() as import("maplibre-gl").StyleSpecification;
  }
  if (viewStyle.value === "gaode") {
    return buildGaodeStyle() as import("maplibre-gl").StyleSpecification;
  }
  if (viewStyle.value === "google") {
    return buildGoogleStyle() as import("maplibre-gl").StyleSpecification;
  }
  return MAP_STYLES[viewStyle.value].url;
}

async function initMapLibre(seq: number) {
  const container = maplibreContainer.value;
  if (!container) {
    setLoadError("地图容器未就绪", "MapLibre 容器尚未挂载，请稍后重试。", new Error("MapLibre 容器未挂载"));
    return;
  }
  // 天地图缺 tk 时直接走高德路网降级样式建图（页脚明示），不再硬拦截
  try {
    const maplibreGL = await import("maplibre-gl");
    await import("maplibre-gl/dist/maplibre-gl.css");
    if (disposed || seq !== engineSeq || currentEngine.value !== "maplibre") return;
    destroyMapLibre();

    const style = getMapStyleUrl();
    if (!style) return;
    const map = new maplibreGL.Map({
      container,
      style,
      center: toBasemapPoint({ lng: getMapCenter()[0], lat: getMapCenter()[1] }),
      zoom: normalizedLocation.value?.zoom ?? 4,
      minZoom: 0.5,
      maxZoom: 20,
      attributionControl: false,
      pitch: currentDimension.value === "3d" ? 45 : 0,
      bearing: 0,
    });
    mapLibreMap = map;

    map.addControl(new maplibreGL.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibreGL.ScaleControl({ unit: "metric" }), "bottom-left");

    currentZoom.value = map.getZoom();
    map.on("move", () => {
      currentZoom.value = map.getZoom();
    });
    map.on("error", (event: unknown) => {
      if (disposed || seq !== engineSeq) return;
      const message = (event as { error?: { message?: string } })?.error?.message ?? "";
      // 解析单条瓦片失败只降级该瓦片（地图本体仍可用），不弹整引擎错误态冒充不可用
      if (/Failed to parse|404|瓦片|tile/i.test(message) || !message) {
        console.warn("[ReMap3D] MapLibre 瓦片解析失败，已降级为空瓦片继续渲染", message);
        return;
      }
      setLoadError("地图底图加载失败", message, new Error(message));
    });

    await syncMapLibrePins(normalizedPins.value);

    map.once("load", () => {
      if (disposed || seq !== engineSeq) return;
      isReady.value = true;
      isLoading.value = false;
      emit("ready");
      addTerrainAndBuildings(map, maplibreGL);
    });
  } catch (err) {
    if (disposed || seq !== engineSeq) return;
    setLoadError("地图加载失败", "MapLibre 引擎初始化失败，请检查网络后重试。", err);
  }
}

function addTerrainAndBuildings(
  map: InstanceType<typeof import("maplibre-gl").Map>,
  maplibreGL: typeof import("maplibre-gl"),
) {
  // 地形（公开 DEM 瓦片）+ 建筑拉伸只在街道样式可用；卫星/暗黑加载无建筑源时跳过
  if (viewStyle.value !== "streets") return;
  try {
    if (!map.getSource("terrain-dem")) {
      map.addSource("terrain-dem", {
        type: "raster-dem",
        tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"],
        tileSize: 256,
        encoding: "terrarium",
        maxzoom: 15,
      });
    }
    map.setTerrain({ source: "terrain-dem", exaggeration: 1 });
  } catch {
    /* 无 DEM 或样式不支持 terrain 时保持平面，不中断地图 */
  }
  try {
    const style = map.getStyle() as { sources?: Record<string, unknown> } | undefined;
    const sourceId = style?.sources && "openmaptiles" in style.sources ? "openmaptiles" : null;
    if (sourceId && !map.getLayer("buildings-3d")) {
      map.addLayer({
        id: "buildings-3d",
        source: sourceId,
        "source-layer": "building",
        filter: ["!=", ["get", "hide_3d"], true] as never,
        type: "fill-extrusion",
        minzoom: 14,
        paint: {
          "fill-extrusion-color": resolveTokenColor(maplibreContainer.value ?? null, "--brand-300"),
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], ["get", "height"], 10] as never,
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] as never,
          "fill-extrusion-opacity": 0.85,
        },
      });
    }
  } catch {
    /* 建筑源不可用时静默跳过三维建筑（二维底图仍可用） */
  }
  void maplibreGL;
}

async function syncMapLibrePins(pins: ReMap3DPin[]) {
  if (!mapLibreMap) return;
  const maplibreGL = await import("maplibre-gl");
  for (const marker of mapLibreMarkers) {
    try {
      marker.remove();
    } catch {
      /* 忽略 */
    }
  }
  mapLibreMarkers = [];
  for (const pin of pins) {
    const el = document.createElement("div");
    el.className = "custom-marker";
    el.style.backgroundColor = pinColorCss(pin);
    el.title = pin.name;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", pin.name);
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      emit("pin-click", pin);
    });
    const marker = new maplibreGL.Marker({ element: el }).setLngLat(toBasemapPoint(pin)).addTo(mapLibreMap);
    mapLibreMarkers.push(marker as unknown as { remove: () => void });
  }
}

// ========== Google3D（Cesium + Photorealistic 3D Tiles） ==========
async function initGoogle3D(seq: number) {
  const container = cesiumContainer.value;
  if (!container) {
    setLoadError("地图容器未就绪", "Cesium 容器尚未挂载，请稍后重试。", new Error("Cesium 容器未挂载"));
    return;
  }
  const apiKey = props.googleApiKey?.trim();
  const hasTilesetUrl = !!props.googleTilesetUrl?.trim();
  // 无 Key 且无自定义瓦片集时走卫星栅格地球降级（真影像、真标记拾取），不再硬拦截；
  // 页脚会明示「Google 栅格地球（未配 Key 降级卫星影像）」，宿主注入 Key 后自动走真实三维瓦片。
  const usePhotorealistic = !!apiKey || hasTilesetUrl;
  try {
    const Cesium = await import("cesium");
    if (disposed || seq !== engineSeq || currentEngine.value !== "google3d") return;
    await import("cesium/Build/Cesium/Widgets/widgets.css");
    if (!cesiumContainer.value || disposed || seq !== engineSeq) return;
    destroyCesium();

    const viewer = new Cesium.Viewer(cesiumContainer.value, {
      geocoder: Cesium.IonGeocodeProviderType.GOOGLE,
      globe: usePhotorealistic ? false : undefined,
      baseLayerPicker: false,
      fullscreenButton: false,
      vrButton: false,
      selectionIndicator: false,
      infoBox: false,
      animation: false,
      timeline: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      homeButton: false,
      creditContainer: document.createElement("div"),
      ...(usePhotorealistic
        ? {}
        : {
            // 无 Key 降级：Esri 卫星栅格影像挂到地球表面（与 2D satellite 底图同源）
            imageryProvider: new Cesium.UrlTemplateImageryProvider({
              url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
              credit: "Esri World Imagery",
              maximumLevel: 18,
            }),
          }),
    });
    cesiumViewer = viewer;

    if (usePhotorealistic) {
      // 有 Key（或宿主自定义根地址）时走真实三维瓦片网络络
      const tileset = props.googleTilesetUrl?.trim()
        ? await Cesium.Cesium3DTileset.fromUrl(props.googleTilesetUrl, { maximumScreenSpaceError: 16 })
        : await Cesium.createGooglePhotorealistic3DTileset({
            key: apiKey,
            onlyUsingWithGoogleGeocoder: true,
          });
      if (disposed || seq !== engineSeq) {
        viewer.destroy();
        return;
      }
      viewer.scene.primitives.add(tileset);
    }

    await syncCesiumPins(normalizedPins.value, Cesium);

    cesiumHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    cesiumHandler.setInputAction((movement: { position: import("cesium").Cartesian2 }) => {
      const picked = viewer.scene.pick(movement.position);
      const entity = picked?.id as { properties?: { pin?: ReMap3DPin } } | undefined;
      const pin = entity?.properties?.pin;
      if (pin) emit("pin-click", pin);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    flyTo(normalizedLocation.value ?? { lat: 35.6762, lng: 139.6503, zoom: 13 }, Cesium);
    isReady.value = true;
    isLoading.value = false;
    emit("ready");
    ElMessage.success(
      usePhotorealistic ? "Google 3D 瓦片已加载（Photorealistic 3D Tiles）" : "Google 栅格地球已加载（卫星影像降级，未配 Key）",
    );
  } catch (err) {
    if (disposed || seq !== engineSeq) return;
    const message = err instanceof Error ? err.message : "未知错误";
    setLoadError(
      "Google 3D 加载失败",
      usePhotorealistic
        ? `Photorealistic 3D Tiles 加载失败（${message}）。请确认密钥已启用 Map Tiles API、已绑定结算、且当前网络可达 tile.googleapis.com。`
        : `卫星栅格地球加载失败（${message}）。请检查网络后点「重新加载」重试。`,
      err,
    );
  }
}

async function syncCesiumPins(pins: ReMap3DPin[], CesiumModule?: typeof import("cesium")) {
  if (!cesiumViewer) return;
  const Cesium = CesiumModule ?? (await import("cesium"));
  for (const entity of cesiumPinEntities as Array<{ remove?: () => void }>) {
    try {
      cesiumViewer.entities.remove(entity as never);
    } catch {
      /* 忽略 */
    }
  }
  cesiumPinEntities = [];
  for (const pin of pins) {
    const entity = cesiumViewer.entities.add({
      name: pin.name,
      position: Cesium.Cartesian3.fromDegrees(pin.lng, pin.lat, 0),
      point: {
        pixelSize: 12,
        color: Cesium.Color.fromCssColorString(pinColorCss(pin)),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      },
      label: {
        text: pin.name,
        font: "12px sans-serif",
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -18),
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      },
    });
    (entity as unknown as { properties: { pin: ReMap3DPin } }).properties = { pin };
    cesiumPinEntities.push(entity);
  }
}

// ========== 通用命令（fitBounds / flyTo / resetView / 导出 / 全屏） ==========
function toggleRotate() {
  autoRotate.value = !autoRotate.value;
}

async function toggleFullscreen() {
  try {
    const container =
      currentEngine.value === "mars3d"
        ? marsContainer.value
        : currentEngine.value === "maplibre"
          ? maplibreContainer.value
          : cesiumContainer.value;
    if (!container) return;
    if (!document.fullscreenElement) {
      await container.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    ElMessage.warning("全屏不可用（浏览器未授权或当前引擎不支持）");
  }
}

function resetView() {
  const loc = normalizedLocation.value;
  if (loc) {
    flyTo(loc);
    return;
  }
  if (currentEngine.value === "maplibre" && mapLibreMap) {
    mapLibreMap.flyTo({ center: [105, 35], zoom: 2, speed: 1.2 });
  } else if (currentEngine.value === "mars3d" && globeGroup.value) {
    globeGroup.value.rotation.set(0, 0, 0);
    if (ctx) {
      ctx.camera.position.set(0, 10, 70);
      ctx.camera.lookAt(0, 0, 0);
    }
  }
}

function fitBounds() {
  const pins = normalizedPins.value;
  if (!pins.length) {
    resetView();
    return;
  }
  if (currentEngine.value === "maplibre" && mapLibreMap) {
    void import("maplibre-gl").then((maplibreGL) => {
      if (!mapLibreMap) return;
      const bounds = new maplibreGL.LngLatBounds();
      for (const pin of pins) bounds.extend([pin.lng, pin.lat]);
      mapLibreMap.fitBounds(bounds, { padding: 60, maxZoom: 15 });
    });
    return;
  }
  if (currentEngine.value === "google3d" && cesiumViewer) {
    const first = pins[0];
    flyTo({ lat: first.lat, lng: first.lng, zoom: pins.length > 1 ? 2 : 15 });
    return;
  }
  // Mars3D：居中到首个标记的经纬方向
  flyToFirstPin();
}

function flyTo(rawLocation: ReMap3DLocation, CesiumModule?: typeof import("cesium")) {
  // 命令式飞渡同样先规一化（location.coordType 优先，其次组件级 coordType）
  const wgs = toWgs84Point(rawLocation);
  const location: ReMap3DLocation = { ...rawLocation, lng: wgs.lng, lat: wgs.lat };
  if (currentEngine.value === "maplibre" && mapLibreMap) {
    mapLibreMap.flyTo({
      center: [location.lng, location.lat],
      zoom: location.zoom ?? 12,
      speed: 1.4,
      pitch: currentDimension.value === "3d" ? (location.pitch ?? 45) : 0,
    });
    return;
  }
  if (currentEngine.value === "google3d" && cesiumViewer) {
    const Cesium = CesiumModule as typeof import("cesium") | undefined;
    const fly = () => {
      if (!cesiumViewer || !Cesium) return;
      const height = location.altitude ?? zoomToAltitude(location.zoom ?? 13);
      cesiumViewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(location.lng, location.lat, height),
        orientation: {
          heading: Cesium.Math.toRadians(location.heading ?? 0),
          pitch: Cesium.Math.toRadians(currentDimension.value === "2d" ? -90 : (location.pitch ?? -55)),
          roll: 0,
        },
        duration: 1.6,
      });
    };
    if (Cesium) {
      fly();
    } else {
      void import("cesium").then((mod) => {
        // 异步取到的模块只在仍是 google3d 时生效
        if (currentEngine.value === "google3d") flyTo(rawLocation, mod);
      });
    }
    return;
  }
  // Mars3D：把相机放到标记方向的球外
  if (ctx) {
    const pos = latLonToVec3(location.lat, location.lng, MARS_RADIUS * 1.8);
    ctx.camera.position.copy(pos);
    ctx.camera.lookAt(0, 0, 0);
  }
}

function zoomToAltitude(zoom: number): number {
  // 粗略映射：zoom 越大高度越低（仅用于首屏定位，宿主可传 altitude 精确控制）
  const clamped = Math.max(0, Math.min(20, zoom));
  return Math.pow(2, 20 - clamped) * 120;
}

function exportImage() {
  if (!props.enableExportImage) {
    ElMessage.warning("导出图像未启用（enableExportImage=false）");
    return;
  }
  const canvas =
    currentEngine.value === "maplibre"
      ? (maplibreContainer.value?.querySelector("canvas") as HTMLCanvasElement | null)
      : currentEngine.value === "google3d"
        ? (cesiumContainer.value?.querySelector("canvas") as HTMLCanvasElement | null)
        : marsContainer.value?.querySelector("canvas") ?? null;
  if (!canvas) {
    ElMessage.warning("当前引擎暂无可导出画布");
    return;
  }
  try {
    const link = document.createElement("a");
    link.download = `map3d-${currentEngine.value}-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    ElMessage.success("图像已导出");
  } catch {
    ElMessage.error("导出失败：画布被跨域污染或尚未渲染完成");
  }
}

/**
 * 维度同步（2D/3D 内部切换的落点）：
 * - maplibre：2D 关地形、pitch 归 0、隐藏 buildings-3d；3D 开地形、pitch 45、显示建筑。
 * - google3d：2D 切 SCENE2D flat 俯视；3D 切 SCENE3D 倾斜。
 * - mars3d：恒为球体 3D，维度分段仅同步状态（切 2D 时暂停自动旋转，不伪造平面图）。
 */
async function applyDimension(dimension: MapDimension) {
  if (currentEngine.value === "maplibre" && mapLibreMap) {
    const map = mapLibreMap;
    try {
      const hasTerrain = !!map.getSource("terrain-dem");
      if (dimension === "2d") {
        map.setTerrain(null);
        if (map.getLayer("buildings-3d")) map.setLayoutProperty("buildings-3d", "visibility", "none");
        map.easeTo({ pitch: 0, duration: 600 });
      } else {
        if (hasTerrain) map.setTerrain({ source: "terrain-dem", exaggeration: 1 });
        if (map.getLayer("buildings-3d")) map.setLayoutProperty("buildings-3d", "visibility", "visible");
        map.easeTo({ pitch: 45, duration: 600 });
      }
    } catch {
      /* 地形/图层不可用时只同步视角 pitch，不中断切换 */
      try {
        map.easeTo({ pitch: dimension === "3d" ? 45 : 0, duration: 600 });
      } catch {
        /* 忽略 */
      }
    }
    return;
  }
  if (currentEngine.value === "google3d" && cesiumViewer) {
    const Cesium = await import("cesium");
    if (currentEngine.value !== "google3d" || !cesiumViewer) return;
    if (dimension === "2d") {
      cesiumViewer.scene.mode = Cesium.SceneMode.SCENE2D;
    } else {
      cesiumViewer.scene.mode = Cesium.SceneMode.SCENE3D;
    }
    return;
  }
  if (currentEngine.value === "mars3d") {
    // 程序化地球没有平面形态：切 2D 时暂停自转并收起轨道，状态仍同步供宿主读取
    if (dimension === "2d") autoRotate.value = false;
  }
}

function setDimension(dimension: MapDimension) {
  selectedDimension.value = dimension;
}

/** 对外转换入口（与内部同一套实现，点自带 coordType 优先于入参）。 */
function toWgs84Expose(point: CoordPoint, coordType?: CoordType | string) {
  return toWgs84(point, coordType ?? defaultCoordType.value);
}

// 对外命令式 API
defineExpose({
  flyTo,
  fitBounds,
  resetView,
  exportImage,
  setDimension,
  toWgs84: toWgs84Expose,
});

// ========== 生命周期 ==========
let resizeObserver: ResizeObserver | null = null;

onMounted(async () => {
  await initEngine(currentEngine.value);
  if (props.autoResetOnResize && bodyRef.value) {
    resizeObserver = new ResizeObserver(() => {
      if (currentEngine.value === "maplibre" && mapLibreMap) mapLibreMap.resize();
      if (currentEngine.value === "google3d" && cesiumViewer) cesiumViewer.resize();
    });
    resizeObserver.observe(bodyRef.value);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  engineSeq += 1;
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (marsPickDom) {
    marsPickDom.removeEventListener("pointerdown", onMarsPointerDown);
    marsPickDom = null;
  }
  destroyMapLibre();
  destroyCesium();
});
</script>

<style scoped>
.re-map3d-card {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.map3d-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.map3d-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-primary);
}
.map3d-title {
  font-size: 14px;
  font-weight: 600;
}

.map3d-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.map3d-advanced {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.engine-select :deep(.el-segmented__item-label),
.map-mode :deep(.el-segmented__item-label),
.map-style :deep(.el-segmented__item-label) {
  padding: 0 10px;
  font-size: 12px;
  min-width: 70px;
  justify-content: center;
}

.map3d-body {
  width: 100%;
  flex: 1;
  overflow: hidden;
  border-top: 1px solid var(--border-default);
  position: relative;
  background: var(--bg-fill);
}

.engine-container {
  width: 100%;
  height: 100%;
  position: absolute;
  inset: 0;
}

.state-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--bg-container) 88%, transparent);
  backdrop-filter: blur(2px);
  z-index: 5;
  /* 加载中浮层不拦截地图交互（标记点击须可达）；错误态浮层恢复拦截见下 */
  pointer-events: none;
}
.state-overlay:has(.re-error-state:not(.re-error-state--loading)) {
  pointer-events: auto;
}

/* 调试浮层（仅 Mars3D）：颜色全部走令牌，明暗自动跟随 */
.debug-overlay {
  position: absolute;
  bottom: 12px;
  left: 10px;
  z-index: 6;
}
.debug-panel {
  background: var(--bg-elevated);
  color: var(--text-secondary);
  border: 1px solid var(--border-default);
  padding: 10px 12px;
  border-radius: var(--radius-md);
  font-family: "Consolas", "Monaco", monospace;
  font-size: 12px;
  line-height: 1.6;
  max-width: 220px;
  box-shadow: var(--shadow-md);
}
.debug-panel h4 {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--text-primary);
}
.debug-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin: 2px 0;
}
.debug-row span:last-child {
  color: var(--text-primary);
  font-weight: bold;
}

/* 状态栏：间距由布局 gap 控制，不再额外叠加外层 padding 冒充组件内边距 */
.map3d-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 24px;
  padding: 8px 16px;
  border-top: 1px solid var(--border-default);
  background: var(--bg-fill);
  font-size: 12px;
}
.map3d-info,
.map3d-stat,
.map3d-coords {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
}
.map3d-attribution {
  margin-left: auto;
  color: var(--text-tertiary);
}

/* MapLibre 标记（JS 创建的 DOM 节点，背景色由 JS 按令牌实色写入） */
:deep(.custom-marker) {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid var(--bg-container);
  box-shadow: var(--shadow-md);
  cursor: pointer;
  transition: transform 0.18s ease;
}
:deep(.custom-marker:hover) {
  transform: scale(1.25);
}
</style>