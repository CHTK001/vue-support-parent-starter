/** * 地图组件 - Leaflet版本 * @author 根据ScLayer组件移植实现 */
<template>
  <div class="sc-map" :style="{ height: config.height + 'px' }">
    <div ref="mapContainer" class="map-container"></div>
    <!-- 底图状态条：加载中显示进度，失败给出可点的重试，不再只写控制台 -->
    <div
      v-if="mapReady && tileStatus !== 'ok' && tileStatus !== 'idle'"
      class="map-tile-status"
      :class="`is-${tileStatus}`"
      role="status"
      aria-live="polite"
    >
      <span class="map-tile-status__dot" aria-hidden="true"></span>
      <span class="map-tile-status__text">{{ tileStatusText }}</span>
      <button
        v-if="tileStatus === 'error'"
        type="button"
        class="map-tile-status__retry"
        data-act="tile-retry"
        @click.stop="handleTileRetry"
      >
        重试
      </button>
    </div>
    <MapToolbar
      ref="mapToolbarRef"
      v-if="config.showToolbar"
      :toolbar-config="toolbarConfig"
      :active-tool-id="activeToolId"
      @tool-activated="handleToolActivated"
      @tool-deactivated="handleToolDeactivated"
      class="map-toolbar"
    />
    <!-- 缩放 / 复位控件（右上角） -->
    <div
      v-if="props.showZoomControl && mapReady"
      class="map-zoom-control"
      role="group"
      aria-label="地图缩放"
    >
      <button
        type="button"
        class="map-zoom-control__btn"
        data-act="zoom-in"
        aria-label="放大"
        title="放大"
        @click.stop="handleZoomIn"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M7 3h2v4h4v2H9v4H7V9H3V7h4V3Z" fill="currentColor" />
        </svg>
      </button>
      <button
        type="button"
        class="map-zoom-control__btn"
        data-act="zoom-out"
        aria-label="缩小"
        title="缩小"
        @click.stop="handleZoomOut"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 7h10v2H3V7Z" fill="currentColor" />
        </svg>
      </button>
      <button
        type="button"
        class="map-zoom-control__btn"
        data-act="zoom-reset"
        aria-label="复位视图"
        title="复位视图"
        @click.stop="handleZoomReset"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M8 1.5 1.5 7h1.9v6.5h3.3V9.6h2.6v3.9h3.3V7h1.9L8 1.5Z"
            fill="currentColor"
          />
        </svg>
      </button>
      <button
        type="button"
        class="map-zoom-control__btn"
        data-act="fullscreen"
        :aria-label="isFullscreen ? '退出全屏' : '全屏显示'"
        :aria-pressed="isFullscreen ? 'true' : 'false'"
        :title="isFullscreen ? '退出全屏' : '全屏显示'"
        @click.stop="handleToggleFullscreen"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2 2h4v1.6H3.6V6H2V2Zm8 0h4v4h-1.6V3.6H10V2ZM2 10h1.6v2.4H6V14H2v-4Zm10.4 0H14v4h-4v-1.6h2.4V10Z"
            fill="currentColor"
          />
        </svg>
      </button>
    </div>
    <!-- 添加坐标面板 -->
    <CoordinatePanel
      v-if="showCoordinatePanel"
      :active="true"
      :coordinate-info="coordinateInfo"
      :show-projected="coordinateOptions.showProjected"
    />
    <!-- 添加图层面板 -->
    <LayerPanel
      v-if="showLayerPanel"
      :active="showLayerPanel"
      :position="layerPanelPosition"
      :map-type="configObject?.getMapType() || MapType.GAODE"
      :map-tile="configObject?.getMapTile() || MapTile.NORMAL"
      :map-config="configObject?.getMapConfig() || DEFAULT_MAP_CONFIG"
      @close="handleLayerPanelClose"
      @layer-change="handleLayerChange"
      @source-change="handleLayerSourceChange"
    />
    <!-- 增加引入OverviewMap组件 -->
    <OverviewMap
      v-if="showOverviewMap && mapObj?.getMapInstance()"
      :main-map="mapObj.getMapInstance()!"
      :visible="showOverviewMap"
      :position="determineOverviewMapPosition()"
      :config="overviewMapConfig"
      :map="props.map"
      :map-key="props.mapKey"
      @collapse-change="handleOverviewMapCollapseChange"
    />

    <!-- 添加轨迹播放器 -->
    <TrackPlayerMap
      v-if="showTrackPlayer && mapReady && trackObj"
      :trackObj="trackObj"
      :config="props.trackPlayerConfig"
      @track-selected="handleTrackSelected"
      @track-deleted="handleTrackDeleted"
      @collapse-change="handleTrackPlayerCollapseChange"
      ref="trackPlayerRef"
    />

    <!-- 添加飞线图面板 -->
    <FlightLinePanel
      v-if="showFlightLinePanel && mapReady && flightLineAdapter"
      :flight-line-obj="flightLineAdapter"
      :active="showFlightLinePanel"
      :position="props.flightLinePanelPosition"
      @close="handleFlightLinePanelClose"
      @selection-change="handleFlightLineSelectionChange"
      ref="flightLinePanelRef"
    />
  </div>
</template>

<script setup lang="ts" name="ScMap">
// @ts-nocheck

// @ts-nocheck
//@ts-ignore
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles/measure.scss"; // 导入测距样式
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { ComponentPublicInstance } from "vue";

// 组件导入
import CoordinatePanel from "./components/CoordinatePanel.vue";
import FlightLinePanel from "./components/FlightLinePanel.vue";
import LayerPanel from "./components/LayerPanel.vue";
import MapToolbar from "./components/MapToolbar.vue";
import OverviewMap, { OverviewMapConfig } from "./components/OverviewMap.vue";
import TrackPlayerMap from "./components/TrackPlayer.vue";

// 类和工具导入
import { ConfigObject } from "./composables/ConfigObject";
import {
  CoordinateInfo,
  CoordinateOptions,
  CoordinatePosition,
} from "./composables/CoordinateObject";
import type { GridConfig } from "./composables/GridManager";
import { GridManager, GridType } from "./composables/GridManager";
import logger, { LogLevel } from "./composables/LogObject";
import { MapObject } from "./composables/MapObject";
import type { TileStatus } from "./composables/MapObject";
import { BulkPointLayer } from "./composables/BulkPointLayer";
import type { BulkPoint } from "./composables/BulkPointLayer";
import { exportMapImage } from "./composables/MapExporter";
import { MarkerObject } from "./composables/MarkerObject";
import { ShapeObject } from "./composables/ShapeObject";
import { ToolbarObject } from "./composables/ToolbarObject";
import type { MapEventType, Track } from "./types/index.ts";
import { MapConfig, MapTile } from "./types/index.ts";
import { DEFAULT_MAP_CONFIG, MapType, RenderMode } from "./types/map.ts";
import type { MarkerConfig, MarkerOptions } from "./types/marker.ts";
import type { ShapeOption } from "./types/index.ts";
import {
  alarmColor,
  brandColor,
  inverseColor,
  readToken,
} from "./utils/themeTokens";
import { DEFAULT_TOOLBAR_CONFIG } from "./types/toolbar.ts";
import { TrackPlayerConfigOptions } from "./types/track.ts";
// 不再直接导入TrackObject，使用ToolbarObject.getTrackObject()方法获取
// 导入热力图相关类型
// 导入聚合相关类型
import type { AggregationOptions } from "./types/cluster";
// 导入Leaflet插件配置
import { setupLeafletPlugins } from "./plugin/index.ts";
// 导入事件常量
import { MAP_EVENTS } from "./constants/events";

// 修复Leaflet图标问题
const fixLeafletIcon = () => {
  // 解决Leaflet默认图标路径问题
  delete (L.Icon.Default.prototype as any)._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: new URL(
      "leaflet/dist/images/marker-icon-2x.png",
      import.meta.url,
    ).href,
    iconUrl: new URL("leaflet/dist/images/marker-icon.png", import.meta.url)
      .href,
    shadowUrl: new URL("leaflet/dist/images/marker-shadow.png", import.meta.url)
      .href,
  });
};

// 定义组件属性 - 使用types中的配置作为类型定义
const props = withDefaults(
  defineProps<
    MapConfig & {
      overviewMapConfig?: OverviewMapConfig;
      trackPlayerConfig?: Partial<TrackPlayerConfigOptions>;
      gridConfig?: Partial<GridConfig>;
      flightLinePanelPosition?:
        | "top-left"
        | "top-right"
        | "bottom-left"
        | "bottom-right";
      markerConfig?: MarkerConfig;
      // 添加聚合配置选项
      aggregationOptions?: AggregationOptions;
      // 天地图瓦片代理基地址（缺省 /geo/api，tk 只在服务端）
      tileProxyBase?: string;
      // 缩放范围（不传则由 Leaflet 决定，通常 0~18）
      minZoom?: number;
      maxZoom?: number;
      // 是否显示右上角缩放/复位控件（缺省显示）
      showZoomControl?: boolean;
      // 拖拽范围限制（[[南,西],[北,东]]），不传则不限制
      maxBounds?: [[number, number], [number, number]];
    }
  >(),
  {
    height: 500,
    center: () => [39.90923, 116.397428],
    mapType: MapType.GAODE,
    mapTile: MapTile.NORMAL,
    map: () => DEFAULT_MAP_CONFIG as any, // 使用类型断言处理复杂类型
    mapKey: () => ({}),
    zoom: 10,
    dragging: true,
    scrollWheelZoom: true,
    renderMode: RenderMode.CANVAS, // 默认使用Canvas渲染
    showToolbar: true,
    toolbarConfig: () => ({ ...DEFAULT_TOOLBAR_CONFIG }),
    coordinateOptions: () => ({
      decimals: 8,
      position: "bottom-right",
      showProjected: false,
    }),
    overviewMapConfig: () => ({}),
    showZoomControl: true,
    showScaleLine: true, // 默认显示比例尺
    tileProxyBase: "/geo/api", // 天地图后端代理基地址
    trackPlayerConfig: () => ({}), // 使用默认轨迹播放器配置
    flightLinePanelPosition: "top-right", // 飞线面板默认位置改为右上角
    markerConfig: () => ({
      scaleWithZoom: true, // 默认图标大小受到zoom影响
      groupIcon: {}, // 空的分组图标集合
      baseZoom: 10, // 基准缩放级别
      zoomFactor: 0.03, // 缩放系数降低为0.03，减少缩放影响
      minScale: 0.8, // 最小缩放比例调整为0.8
      maxScale: 1.2, // 最大缩放比例调整为1.2，防止图标过大
    }), // 使用默认标记点配置
    aggregationOptions: () => ({
      maxClusterRadius: 80, // 默认聚合半径为80像素
      radiusUnit: "pixel", // 默认单位为像素
      color: brandColor(), // 默认取品牌主色（koi 令牌）
      borderColor: inverseColor(), // 默认边框取反色（koi 令牌）
      useWeightAsSize: true, // 根据数量显示大小
      showCount: true, // 显示数量
      enablePulse: true, // 启用脉冲效果
      enableAnimation: true, // 启用持续动画，即使地图静止不动也会运行动画
      zoomToBoundsOnClick: true, // 点击聚合点时缩放到边界
      colorRanges: [
        { value: 10, color: brandColor() },
        { value: 50, color: readToken("--status-success") },
        { value: 100, color: readToken("--pulse-unknown") },
        { value: 200, color: alarmColor() },
      ],
    }), // 默认聚合配置
  },
);

// 定义组件事件
const emit = defineEmits<{
  (e: string, payload: any): void;
  (e: "update:center", center: [number, number]): void;
  (e: "update:zoom", zoom: number): void;
  (
    e: "toolbar-tool-activated",
    payload: { toolId: string; toolbarObj: ToolbarObject },
  ): void;
  (
    e: "toolbar-tool-deactivated",
    payload: { toolId: string; toolbarObj: ToolbarObject },
  ): void;
  (
    e: "toolbar-state-change",
    payload: { toolId: string; active: boolean; toolType: string; data?: any },
  ): void;
  (
    e: "map-initialized",
    payload: { map: MapObject; toolbar: ToolbarObject },
  ): void;
  (
    e: "marker-click",
    payload: { coordinates: number[]; data: MarkerOptions },
  ): void;
  (e: "marker-create", payload: { id: string; options: MarkerOptions }): void;
  (
    e: "marker-update",
    payload: { id: string; options: Partial<MarkerOptions> },
  ): void;
  (e: "marker-delete", payload: { id: string }): void;
  (e: "shape-create", payload: { id: string; options: ShapeOption }): void;
  (
    e: "shape-update",
    payload: { id: string; options: Partial<ShapeOption> },
  ): void;
  (e: "shape-delete", payload: { id: string }): void;
  (e: "layer-change", payload: { mapType: MapType; mapTile: MapTile }): void;
  (e: "grid-enabled", payload: { gridType: GridType }): void;
  (e: "grid-disabled", payload: { gridType: GridType }): void;
  (
    e: "flight-line-selection-change",
    payload: { selectedIds: string[]; count: number },
  ): void;
  (e: "map-mouse-move", payload: any): void;
  (e: "map-mousemove", payload: any): void;
  (e: "map-click", payload: any): void;
}>();

// 组件状态
const mapContainer = ref<HTMLElement>();
// 初始设置为null，组件构建时创建实例
let configObject: ConfigObject | null = null;
let mapObj: MapObject | null = null;
let toolbarObject: ToolbarObject | null = null;
let markerObject: MarkerObject | null = null;
let shapeObject: ShapeObject | null = null;
// 海量点位的 canvas 批量图层（按需创建，销毁随地图）
let bulkLayer: BulkPointLayer | null = null;
// 使用类型别名表示任意满足轨迹播放接口的对象
let trackObj: any = null;
let gridManager: GridManager | null = null;

// 响应式状态
const activeToolId = ref<string | undefined>(undefined);
const mapInitialized = ref<boolean>(false);
const showCoordinatePanel = ref<boolean>(false);
const showOverviewButton = ref<boolean>(false);
const showOverviewMap = ref<boolean>(false);
const showLayerPanel = ref<boolean>(false);
const showTrackPlayer = ref<boolean>(false);
const showFlightLinePanel = ref<boolean>(false);
const layerPanelPosition = ref<
  "top-left" | "top-right" | "bottom-left" | "bottom-right"
>("bottom-right");
const mapToolbarRef =
  ref<
    ComponentPublicInstance<{ setToolbarObj: (obj: ToolbarObject) => void }>
  >();
const trackPlayerRef = ref(null);
const flightLinePanelRef = ref(null);
const mapReady = ref(false);

// 底图瓦片加载状态：加载中 / 失败都要在界面上可见（此前只写控制台，用户只看到灰底）
const tileStatus = ref<TileStatus>("idle");
const tileLoaded = ref(0);
const tileErrored = ref(0);
const tileStatusText = computed(() => {
  if (tileStatus.value === "error") {
    return tileErrored.value > 0
      ? `底图加载失败（${tileErrored.value} 张瓦片未取到）`
      : "底图加载失败";
  }
  if (tileStatus.value === "loading") return "底图加载中…";
  return "";
});

// 重试当前底图（摘掉再挂回同一图层，强制重新请求瓦片）
const handleTileRetry = () => {
  if (mapObj?.retryBaseLayer?.()) {
    logger.info("已重试当前底图");
  }
};

// 缩放 / 复位（走 Leaflet 自带 zoomIn/zoomOut，自动遵守 minZoom/maxZoom）
const handleZoomIn = () => {
  const map = mapObj?.getMapInstance?.();
  if (map) map.zoomIn();
  else mapObj?.setZoom((mapObj?.getZoom?.() || 0) + 1);
};

const handleZoomOut = () => {
  const map = mapObj?.getMapInstance?.();
  if (map) map.zoomOut();
  else mapObj?.setZoom((mapObj?.getZoom?.() || 0) - 1);
};

const handleZoomReset = () => {
  const center = props.center || [39.90923, 116.397428];
  const zoom = typeof props.zoom === "number" ? props.zoom : 10;
  mapObj?.setCenter?.(center[0], center[1]);
  mapObj?.setZoom?.(zoom);
};

// 全屏（对地图根容器 requestFullscreen，退出时恢复）
const isFullscreen = ref(false);
const handleToggleFullscreen = async () => {
  const root = document.querySelector(".sc-map") as HTMLElement | null;
  if (!root) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (root.requestFullscreen) {
      await root.requestFullscreen();
    } else {
      logger.warn("当前环境不支持全屏 API");
    }
  } catch (e) {
    logger.warn("切换全屏失败:", e);
  }
};

const onFullscreenChange = () => {
  isFullscreen.value = !!document.fullscreenElement;
};

// 键盘快捷键：+ / - 缩放，Esc 关闭面板并停用当前工具（输入框内不劫持）
const handleGlobalKeydown = (e: KeyboardEvent) => {
  const target = e.target as HTMLElement | null;
  const tag = target?.tagName?.toLowerCase();
  if (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    target?.isContentEditable
  ) {
    return;
  }
  if (e.key === "+" || e.key === "=") {
    handleZoomIn();
    e.preventDefault();
  } else if (e.key === "-" || e.key === "_") {
    handleZoomOut();
    e.preventDefault();
  } else if (e.key === "Escape") {
    let closed = false;
    if (showLayerPanel.value) {
      showLayerPanel.value = false;
      closed = true;
    }
    if (showCoordinatePanel.value) {
      showCoordinatePanel.value = false;
      closed = true;
    }
    if (showOverviewMap.value) {
      showOverviewMap.value = false;
      closed = true;
    }
    if (showTrackPlayer.value) {
      showTrackPlayer.value = false;
      closed = true;
    }
    if (showFlightLinePanel.value) {
      showFlightLinePanel.value = false;
      closed = true;
    }
    const active = activeToolId.value;
    if (active && toolbarObject) {
      toolbarObject.deactivateTool(active);
      activeToolId.value = undefined;
      closed = true;
    }
    if (closed) e.preventDefault();
  }
};

// 坐标选项
const coordinateOptions = computed<CoordinateOptions>(() => ({
  decimals: props.coordinateOptions?.decimals ?? 8,
  position:
    (props.coordinateOptions?.position as CoordinatePosition) || "bottom-right",
  showProjected:
    props.coordinateOptions?.showProjected !== undefined
      ? props.coordinateOptions.showProjected
      : true,
}));

// 坐标信息状态
const coordinateInfo = ref<CoordinateInfo>({
  lng: 0,
  lat: 0,
  x: 0,
  y: 0,
  projection: "EPSG:3857",
  decimals: coordinateOptions.value.decimals ?? 8,
  position: coordinateOptions.value.position ?? "bottom-right",
});

// 计算属性
const config = computed(() => ({
  mapType: props.mapType,
  mapTile: props.mapTile,
  map: props.map,
  mapKey: props.mapKey,
  renderMode: props.renderMode,
  height: props.height,
  center: props.center,
  zoom: props.zoom,
  dragging: props.dragging,
  scrollWheelZoom: props.scrollWheelZoom,
  showToolbar: props.showToolbar,
  tileProxyBase: props.tileProxyBase,
  minZoom: props.minZoom,
  maxZoom: props.maxZoom,
  showZoomControl: props.showZoomControl,
  maxBounds: props.maxBounds,
}));

const toolbarConfig = computed(() => {
  if (!toolbarObject) return { ...props.toolbarConfig };
  // 从ToolbarObject获取最新的工具栏配置
  return toolbarObject.getConfig();
});

// 创建飞线适配器，满足FlightLinePanel需要的接口
const flightLineAdapter = computed(() => {
  if (!toolbarObject?.getFlightLineObject()) return null;

  const flightLineObj = toolbarObject.getFlightLineObject()!;

  return {
    // 原始方法
    getAllFlightLines: () => {
      // 将Map<string, FlightLineData>转换为Panel需要的FlightLine[]格式
      const lines = flightLineObj.getAllFlightLines();
      const result: any[] = [];

      lines.forEach((line, id) => {
        result.push({
          id,
          name: `${line.fromName} → ${line.toName}`,
          from: {
            name: line.fromName,
            latlng: line.from || (line.coords as any)[0],
          },
          to: {
            name: line.toName,
            latlng: line.to || (line.coords as any)[1],
          },
          color: line.style?.color,
          width: line.style?.width,
          visible: line.highlight !== false,
        });
      });

      return result;
    },

    // 添加必要的缺失方法
    getAllFlightLinesList: () => {
      // 面板需要数组口径（`flightLines.value = getAllFlightLines()` 后直接 v-for）
      const lines = flightLineObj.getAllFlightLines();
      const result: any[] = [];
      lines.forEach((line, id) => {
        result.push({
          id,
          name: `${line.fromName} → ${line.toName}`,
          from: {
            name: line.fromName,
            latlng: line.from || (line.coords as any)[0],
          },
          to: {
            name: line.toName,
            latlng: line.to || (line.coords as any)[1],
          },
          color: line.style?.color,
          width: line.style?.width,
          visible: line.highlight !== false,
        });
      });
      return result;
    },
    removeFlightLine: (id: string) => {
      if (flightLineObj.getAllFlightLines().has(id)) {
        flightLineObj.getAllFlightLines().delete(id);
        flightLineObj.drawFlightLines();
        return true;
      }
      return false;
    },

    toggleFlightLineVisibility: (id: string) => {
      const lines = flightLineObj.getAllFlightLines();
      const line = lines.get(id);
      if (line) {
        // 切换highlight属性
        line.highlight = line.highlight === false ? true : false;
        lines.set(id, line);
        flightLineObj.drawFlightLines();
        return true;
      }
      return false;
    },

    startDrawing: () => {
      // 简单实现，可以在这里添加绘制逻辑
      logger.debug("开始绘制飞线");
      return true;
    },

    getFlightLineById: (id: string) => {
      const line = flightLineObj.getAllFlightLines().get(id);
      if (!line) return null;

      return {
        id,
        name: `${line.fromName} → ${line.toName}`,
        from: {
          name: line.fromName,
          latlng: line.from || (line.coords as any)[0],
        },
        to: {
          name: line.toName,
          latlng: line.to || (line.coords as any)[1],
        },
        color: line.style?.color,
        width: line.style?.width,
        visible: line.highlight !== false,
      };
    },

    updateFlightLineStyle: (options: any) => {
      // 更新所有选中飞线的样式
      const lines = flightLineObj.getAllFlightLines();
      lines.forEach((line, id) => {
        if (line.highlight) {
          line.style = {
            ...line.style,
            color: options.color,
            width: options.width,
            curveness: options.arcHeight,
          };
          lines.set(id, line);
        }
      });
      flightLineObj.drawFlightLines();
    },

    updateFlightLine: (id: string, options: any) => {
      // 调用原始方法如果存在
      if (typeof flightLineObj.updateFlightLine === "function") {
        return flightLineObj.updateFlightLine(id, options);
      }

      // 否则实现自己的逻辑
      const lines = flightLineObj.getAllFlightLines();
      const line = lines.get(id);
      if (line) {
        if (options.style) {
          line.style = {
            ...(line.style || {}),
            ...options.style,
          };
        }
        if (options.highlight !== undefined) {
          line.highlight = options.highlight;
        }
        lines.set(id, line);
        flightLineObj.drawFlightLines();
        return true;
      }
      return false;
    },

    addFlightLine: flightLineObj.addFlightLine.bind(flightLineObj),
  };
});

// 初始化地图
const initMap = async () => {
  try {
    // 设置Leaflet插件
    // setupLeafletPlugins();

    if (!mapContainer.value) {
      logger.error("地图容器未找到，无法初始化地图");
      return;
    }

    // 创建配置对象
    configObject = new ConfigObject(config.value);

    // 创建地图对象
    mapObj = new MapObject(configObject);

    // 瓦片加载状态监听必须在 init 之前注册：init 内部就会挂首个底图并触发状态
    mapObj.setTileStatusListener((info) => {
      tileStatus.value = info.status;
      tileLoaded.value = info.loaded;
      tileErrored.value = info.errored;
      // 对外广播瓦片状态，宿主可据此做统一错误兜底
      emit("tile-status", info);
    });

    // 初始化地图
    const initialized = mapObj.init(mapContainer.value, (event, payload) => {
      emit(event as MapEventType, payload);
      if (event === "map-mousemove") {
        handleMouseMove(payload);
      }
    });

    if (!initialized) {
      logger.error("地图初始化失败");
      return;
    }

    // 应用缩放范围（init 内已按配置应用一次；props 变更后再同步）
    mapObj.setZoomLimits?.(props.minZoom, props.maxZoom);

    // 创建工具栏对象
    toolbarObject = new ToolbarObject(props.toolbarConfig, mapObj);

    // 设置工具状态变化回调
    toolbarObject.setToolStateChangeCallback(
      (toolId, active, toolType, data) => {
        emit("toolbar-state-change", { toolId, active, toolType, data });
        handleToolStateByType(toolId, active, toolType, data);
      },
    );
    nextTick(() => {
      if (mapToolbarRef.value && toolbarObject) {
        mapToolbarRef.value.setToolbarObj(toolbarObject as ToolbarObject);
      }
    });
    // 获取其他对象引用
    markerObject = toolbarObject.getMarkerObject();
    shapeObject = toolbarObject.getShapeObject();
    trackObj = toolbarObject.getTrackObject(); // 获取轨迹对象（实际是LeafletTrackplayerObject实例）
    gridManager = toolbarObject.getGridObject();

    // 设置marker点击监听器，处理MarkerPanel显示逻辑
    if (markerObject) {
      markerObject.setClickListener((event: any) => {
        // 如果是自定义事件，包含marker数据
        if (event.markerData) {
          const { markerData, pixelPosition } = event;

          // 触发marker-click事件
          emit("marker-click", {
            coordinates: markerData.position,
            data: markerData,
          });
        } else {
          // 兼容旧版事件处理
          const marker = event.target;
          const latlng = marker.getLatLng();

          emit("marker-click", {
            coordinates: [latlng.lat, latlng.lng],
            data: marker.options || {},
          });
        }
      });
    }

    // 测距对象由 ToolbarObject 内部创建并管理（此处不再建第二份）
    // 标记地图已准备好
    mapReady.value = true;
    mapInitialized.value = true;

    // 发射地图初始化完成事件
    emit("map-initialized", { map: mapObj, toolbar: toolbarObject });

    logger.info("地图初始化完成");
  } catch (error) {
    logger.error("初始化地图失败:", error);
  }
};
// 根据工具ID和类型处理不同状态变化
const handleToolStateByType = (
  toolId: string,
  active: boolean,
  toolType: string,
  data?: any,
) => {
  // 使用Map对象替代条件判断链
  const handlers: Record<string, () => void> = {
    // 坐标工具处理
    coordinate: () => {
      showCoordinatePanel.value = active;
      logger.debug(
        `坐标工具状态变化: ${active ? "激活" : "停用"}, 面板显示: ${showCoordinatePanel.value}`,
      );
    },

    // 坐标面板强制显示事件
    "coordinate-panel-visible": () => {
      if (toolType === "panel" && active) {
        showCoordinatePanel.value = true;
        logger.debug("收到坐标面板强制显示事件");
      }
    },

    // 图层面板强制显示事件
    "layer-panel-visible": () => {
      if (toolType === "panel" && active) {
        showLayerPanel.value = true;
        layerPanelPosition.value = determineLayerPanelPosition();
        logger.debug("收到图层面板强制显示事件");
      }
    },

    // 飞线面板显示/隐藏（ToolbarObject 以 flightLine 触发，本处以 flight-line 转发兼容）
    flightLine: () => {
      showFlightLinePanel.value = active;
      logger.debug(
        `[FlightLine] 飞线面板状态变化: ${active ? "显示" : "隐藏"}`,
      );
    },
    "flight-line": () => {
      logger.debug(
        `[FlightLine] 收到旧版flight-line事件，转发到flightLine处理器`,
      );
      handlers["flightLine"]();
    },

    // 轨迹播放器工具状态变化
    "track-player": () => {
      showTrackPlayer.value = active;
      if (active) {
        logger.debug("[Track] 轨迹播放器工具已激活");

        // 获取轨迹对象
        if (data && data.trackObj) {
          trackObj = data.trackObj;
          logger.debug("[Track] 从事件数据中获取轨迹对象");
        } else if (toolbarObject) {
          const toolbarTrackObj = toolbarObject.getTrackObject();
          if (toolbarTrackObj) {
            trackObj = toolbarTrackObj;
            logger.debug("[Track] 从工具栏对象获取轨迹对象");
          } else {
            // 如果工具栏没有轨迹对象，尝试初始化
            if (mapObj && mapReady.value) {
              initTrackObject();
            } else {
              logger.warn("[Track] 无法初始化轨迹对象：地图未就绪");
            }
          }
        }

        if (!trackObj && mapObj && mapReady.value) {
          logger.debug("[Track] 未获取到轨迹对象，尝试初始化");
          initTrackObject();
        }

        logger.debug("[Track] 显示轨迹播放器面板，trackObj状态: " + !!trackObj);
      } else {
        logger.debug("[Track] 轨迹播放器工具已停用，隐藏轨迹播放器面板");
      }
    },
    // 图层切换按钮状态变化
    "layer-switch": () => {
      // 当图层按钮状态变化时，控制图层面板的显示/隐藏
      showLayerPanel.value = active;
      if (active) {
        // 如果激活按钮，确定面板位置
        layerPanelPosition.value = determineLayerPanelPosition();
        logger.debug("图层切换按钮已激活，显示图层面板");
      } else {
        logger.debug("图层切换按钮已停用，隐藏图层面板");
      }
    },

    // 鹰眼工具状态变化
    overview: () => {
      logger.debug(`[Overview] 鹰眼工具状态变化: ${active ? "激活" : "停用"}`);

      // 直接控制鹰眼地图的显示和隐藏
      showOverviewMap.value = active;

      if (active) {
        logger.debug("[Overview] 鹰眼工具已激活，显示鹰眼地图");
      } else {
        logger.debug("[Overview] 鹰眼工具已停用，隐藏鹰眼地图");
      }

      // 既然没有关闭按钮，就不需要辅助按钮
      showOverviewButton.value = false;
    },

    // 鹰眼控件特殊事件
    "overview-map": () => {
      if (active && data?.forced) {
        logger.debug("[Overview] 收到鹰眼控件强制显示事件");
      }
    },
    "overview-map-enabled": () => {
      if (active && data?.forced) {
        logger.debug("[Overview] 收到鹰眼控件启用事件");
      }
    },
    "overview-map-expanded": () => {
      if (active && data?.forced) {
        logger.debug("[Overview] 收到鹰眼控件展开事件");
      }
    },

    // 标记点显隐 / 标签显隐：单一所有者在本层，按 ToolbarObject 当下真实状态收敛；
    // 停用后仍可能收到一次迟到的 active=true 事件，因此在 0/300/800ms 各同步一次，保证终态正确。
    "marker-toggle": () => {
      if (!markerObject) return;
      const sync = () => {
        const on = !!toolbarObject?.getTools?.().find((t) => t.id === "marker-toggle")?.active;
        if (on) {
          markerObject?.hideAllMarkers();
        } else {
          markerObject?.showAllMarkers();
        }
      };
      sync();
      setTimeout(sync, 300);
      setTimeout(sync, 800);
    },

    "label-toggle": () => {
      if (!markerObject) return;
      const sync = () => {
        const on = !!toolbarObject?.getTools?.().find((t) => t.id === "label-toggle")?.active;
        if (on) {
          markerObject?.showAllLabels();
        } else {
          markerObject?.hideAllLabels();
        }
      };
      sync();
      setTimeout(sync, 300);
      setTimeout(sync, 800);
    },

    // 聚合工具状态变化
    cluster: () => {
      if (markerObject) {
        markerObject.setClusterMode(active);
        logger.debug(`[Marker] 标记点聚合模式: ${active ? "启用" : "禁用"}`);
      }
    },

    // 删除模式按钮 - 启用单击删除图形或标记点的功能
    "clear-shapes": () => {
      // 此处不需要做任何操作，因为ToolbarObject中的activateTool方法已经处理了激活删除模式
      // 避免与ToolbarObject中的逻辑重复，以防止删除功能被错误触发两次
      logger.debug("[Shape] 删除模式按钮处理 - 已由ToolbarObject处理");
    },

    // 处理图形编辑工具
    "edit-shape": () => {
      // 此处不需要做任何操作，因为ToolbarObject中的handleShapeEditActivate方法已经处理了激活编辑模式
      // 避免与ToolbarObject中的逻辑重复
      logger.debug("[Shape] 编辑模式按钮处理 - 已由ToolbarObject处理");
    },

    // 处理图形创建完成事件
    "shape-created": () => {
      if (toolType === "shape" && active && data) {
        // 图形绘制完成后，发出创建事件
        const { id, options } = data;
        if (id && options) {
          logger.debug(
            `[Shape] 接收到图形创建事件，ID: ${id}, 类型: ${options.type}`,
          );
          emit("shape-create" as MapEventType, { id, options });
        }
      }
    },

    // 处理图形更新事件
    edit: () => {
      if (
        toolType === "edit" &&
        data &&
        data.action === "update" &&
        data.shapeId
      ) {
        logger.debug(
          `[Shape] 接收到图形更新事件，ID: ${data.shapeId}, 类型: ${data.shapeType}`,
        );
        emit("shape-update" as MapEventType, { id: data.shapeId, options: {} });
      }
    },
  };

  // 执行对应的处理函数
  const handler = handlers[toolId];
  if (handler) {
    handler();
  }
};

// 初始化轨迹播放器对象
const initTrackObject = () => {
  if (!toolbarObject || !mapObj) {
    logger.warn("[Track] 无法初始化轨迹对象：工具栏或地图对象不存在");
    return;
  }

  try {
    // 确保工具栏对象有最新的MapObject
    if (typeof toolbarObject.updateMapObject === "function") {
      toolbarObject.updateMapObject(mapObj);
    }

    // 获取轨迹对象
    trackObj = toolbarObject.getTrackObject();

    if (trackObj) {
      logger.debug("[Track] 轨迹对象初始化成功");
    } else {
      logger.warn("[Track] 轨迹对象初始化失败");
    }
  } catch (error) {
    logger.error("[Track] 初始化轨迹对象时发生错误:", error);
  }
};

// 确定图层面板位置
const determineLayerPanelPosition = ():
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right" => {
  // 如果有工具栏配置，根据工具栏位置和方向确定图层面板位置
  if (toolbarObject) {
    const toolbarConfig = toolbarObject.getConfig();
    const toolbarPosition =
      toolbarConfig.position || (DEFAULT_TOOLBAR_CONFIG.position as string);
    const toolbarDirection =
      toolbarConfig.direction || (DEFAULT_TOOLBAR_CONFIG.direction as string);

    // 根据工具栏方向和位置确定面板位置
    if (toolbarDirection === "horizontal") {
      // 水平工具栏时，面板在工具栏下方
      if (toolbarPosition.startsWith("top-")) {
        // 如果工具栏在顶部，面板放在其下方相同水平位置
        return toolbarPosition as "top-left" | "top-right";
      } else {
        // 如果工具栏在底部，面板放在其上方相同水平位置
        return toolbarPosition === "bottom-left" ? "top-left" : "top-right";
      }
    } else {
      // 垂直工具栏时，面板在工具栏旁边
      // 如果工具栏在左侧，面板放在其右侧
      // 如果工具栏在右侧，面板放在其左侧
      return toolbarPosition === "top-right" ? "top-right" : "bottom-right";
    }
  }

  // 如果没有工具栏配置，使用默认位置
  return "top-left"; // 默认位置为左上角
};
// 处理工具激活
const handleToolActivated = (toolId: string) => {
  if (!toolbarObject) return;
  activeToolId.value = toolId;
  emit("toolbar-tool-activated", {
    toolId,
    toolbarObj: toolbarObject,
  });

  // 特定工具激活处理
  if (toolId === "coordinate") {
    showCoordinatePanel.value = true;
  } else if (toolId === "layer") {
    showLayerPanel.value = true;
  } else if (toolId === "overview") {
    showOverviewMap.value = true;
  } else if (toolId === "trackPlayer") {
    showTrackPlayer.value = true;
  } else if (toolId === "flightLine") {
    showFlightLinePanel.value = true;
  }

  // 测距工具的激活同样交给 ToolbarObject（避免双实例）
};

// 处理工具停用
const handleToolDeactivated = (toolId: string) => {
  if (!toolbarObject) return;

  // 清除激活的工具ID
  if (activeToolId.value === toolId) {
    activeToolId.value = undefined;
  }

  emit("toolbar-tool-deactivated", {
    toolId,
    toolbarObj: toolbarObject,
  });

  // 特定工具停用处理
  if (toolId === "coordinate") {
    showCoordinatePanel.value = false;
  } else if (toolId === "layer") {
    showLayerPanel.value = false;
  } else if (toolId === "overview") {
    showOverviewMap.value = false;
  } else if (toolId === "trackPlayer") {
    showTrackPlayer.value = false;
  } else if (toolId === "flightLine") {
    showFlightLinePanel.value = false;
  } else if (toolId === "label-toggle" && markerObject) {
    // 处理标签工具停用，确保显示所有标签
    markerObject.showAllLabels();
    logger.debug("[Marker] 标签工具停用，显示所有标签");
  }

  // 测距工具的生命周期由 ToolbarObject 单一持有（handleMeasureActivate/Deactivate），
  // 组件层不再维护第二个 MeasureObject —— 两个实例同时监听地图点击会在同屏叠出两份测距结果。
};

// 处理图层面板关闭
const handleLayerPanelClose = () => {
  showLayerPanel.value = false;

  // 如果工具栏存在，停用layer工具
  if (toolbarObject) {
    toolbarObject.deactivateTool("layer");
  }
};

// 处理飞线面板关闭
const handleFlightLinePanelClose = () => {
  showFlightLinePanel.value = false;

  // 如果工具栏存在，停用flightLine工具
  if (toolbarObject) {
    toolbarObject.deactivateTool("flightLine");
  }
};

// 处理图层切换
const handleLayerChange = ({
  mapType,
  mapTile,
}: {
  mapType: MapType;
  mapTile: MapTile;
}) => {
  if (!mapObj || !configObject) return;

  // 更新配置对象
  configObject.setMapType(mapType);
  configObject.setMapTile(mapTile);

  // 切换底图
  const success = mapObj.switchBaseLayer(mapType, mapTile);

  if (success) {
    emit("layer-change", { mapType, mapTile });
    logger.info(`图层已切换: ${mapType} - ${mapTile}`);
  } else {
    logger.error(`图层切换失败: ${mapType} - ${mapTile}`);
  }
};

// 处理底图源切换（面板内直接选源，不必再写代码调 switchBaseLayer）
const handleLayerSourceChange = (mapType: MapType) => {
  if (!mapObj || !configObject) return;
  const mapTile = configObject.getMapTile() || MapTile.NORMAL;
  configObject.setMapType(mapType);
  configObject.setMapTile(mapTile);
  const success = mapObj.switchBaseLayer(mapType, mapTile);
  if (success) {
    emit("layer-change", { mapType, mapTile });
    logger.info(`底图源已切换: ${mapType} - ${mapTile}`);
  } else {
    logger.error(`底图源切换失败: ${mapType} - ${mapTile}`);
  }
};

// 确定鹰眼地图位置
const determineOverviewMapPosition = ():
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right" => {
  // 根据工具栏位置调整鹰眼地图位置
  if (props.toolbarConfig?.position === "bottom-right") {
    return "bottom-left";
  } else if (props.toolbarConfig?.position === "bottom-left") {
    return "bottom-right";
  } else if (props.toolbarConfig?.position === "top-left") {
    return "top-right";
  }
  return "bottom-right"; // 默认位置
};

// 处理鹰眼地图折叠状态变化
const handleOverviewMapCollapseChange = (collapsed: boolean) => {
  if (toolbarObject) {
    // 通知工具栏鹰眼地图状态已变更
    toolbarObject.triggerToolStateChange("overview", !collapsed, "OVERVIEW");
  }
};

// 处理轨迹选择
const handleTrackSelected = (trackId: string) => {
  // 处理轨迹选择事件
  logger.info(`轨迹已选中: ${trackId}`);
};

// 处理轨迹删除
const handleTrackDeleted = (trackId: string) => {
  // 处理轨迹删除事件
  logger.info(`轨迹已删除: ${trackId}`);
};

// 处理轨迹播放器折叠状态变化
const handleTrackPlayerCollapseChange = (collapsed: boolean) => {
  if (toolbarObject) {
    // 通知工具栏轨迹播放器状态已变更
    toolbarObject.triggerToolStateChange(
      "trackPlayer",
      !collapsed,
      "TRACK_PLAYER",
    );
  }
};

// 处理飞线选择变化
const handleFlightLineSelectionChange = (selectedIds: string[]) => {
  emit("flight-line-selection-change", {
    selectedIds,
    count: selectedIds.length,
  });
};

// 组件挂载时初始化地图
onMounted(() => {
  // 设置日志级别
  logger.setLevel(LogLevel.DEBUG);
  logger.info("ScMap组件已挂载");

  // 初始化Leaflet插件
  // setupLeafletPlugins();

  // 修复Leaflet图标路径问题
  fixLeafletIcon();

  // 全屏状态与快捷键（键盘只在非输入控件上生效）
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("keydown", handleGlobalKeydown);

  // 初始化地图
  nextTick(() => {
    initMap();

    // 如果配置了自动激活鹰眼地图，则激活它
    if (props.overviewMapConfig?.autoActivate && toolbarObject) {
      toolbarObject.activateTool("overview");
    }
  });
});

// 组件卸载前清理资源
onBeforeUnmount(() => {
  logger.info("ScMap组件即将卸载，清理资源...");

  document.removeEventListener("fullscreenchange", onFullscreenChange);
  window.removeEventListener("keydown", handleGlobalKeydown);

  // 释放批量点图层
  bulkLayer?.destroy();
  bulkLayer = null;

  // 清理工具栏
  if (toolbarObject) {
    toolbarObject.destroy();
    toolbarObject = null;
  }

  // 清理地图
  if (mapObj) {
    mapObj.destroy();
    mapObj = null;
  }

  // 测距对象的销毁由 ToolbarObject.destroy() 负责（单一所有者）

  // 重置状态
  mapInitialized.value = false;
  mapReady.value = false;
  configObject = null;
});

// 监听属性变化 - 使用数组join作为版本号避免深度监听
const centerVersion = computed(() => props.center?.join(",") ?? "");
watch(centerVersion, () => {
  if (mapObj && mapInitialized.value) {
    mapObj.setCenter(props.center[0], props.center[1]);
  }
});

// 缩放范围变更时同步到地图（不重建地图）
watch(
  () => `${props.minZoom ?? ""},${props.maxZoom ?? ""}`,
  () => {
    if (mapObj && mapInitialized.value) {
      mapObj.setZoomLimits(props.minZoom, props.maxZoom);
    }
  },
);

// 拖拽范围变更时同步
watch(
  () => JSON.stringify(props.maxBounds ?? null),
  () => {
    if (mapObj && mapInitialized.value) {
      mapObj.setMaxBounds(props.maxBounds ?? null);
    }
  },
);

watch(
  () => props.zoom,
  (newZoom) => {
    if (mapObj && mapInitialized.value) {
      mapObj.setZoom(newZoom);
    }
  },
);

watch(
  () => props.dragging,
  (newVal) => {
    if (mapObj && mapInitialized.value) {
      mapObj.setInteractions({ dragging: newVal });
    }
  },
);

watch(
  () => props.scrollWheelZoom,
  (newVal) => {
    if (mapObj && mapInitialized.value) {
      mapObj.setInteractions({ scrollWheelZoom: newVal });
    }
  },
);

// 监听标记配置变化 - 使用版本号避免深度监听
const markerConfigVersion = computed(() => JSON.stringify(props.markerConfig));
watch(markerConfigVersion, () => {
  if (markerObject && props.markerConfig) {
    markerObject.setConfig(props.markerConfig);
  }
});

// 监听聚合配置变化 - 使用版本号避免深度监听
const aggregationOptionsVersion = computed(() =>
  JSON.stringify(props.aggregationOptions),
);
watch(aggregationOptionsVersion, () => {
  if (toolbarObject && props.aggregationOptions) {
    toolbarObject.setClusterConfig(props.aggregationOptions);
  }
});

// 地图事件处理函数
const handleMapClick = (event: any) => {
  emit(MAP_EVENTS.MAP_CLICK, event);
};

const handleMapMove = (event: any) => {
  emit(MAP_EVENTS.MAP_MOVE, event);
};

const handleMapZoom = (event: any) => {
  emit(MAP_EVENTS.MAP_ZOOM, event);
  // 更新缩放级别
  if (event.zoom !== undefined) {
    emit("update:zoom", event.zoom);
  }
};

const handleMapMoveEnd = (event: any) => {
  emit(MAP_EVENTS.MAP_MOVE_END, event);
  // 更新中心点
  if (event.center) {
    emit("update:center", event.center);
  }
};

const handleMapZoomEnd = (event: any) => {
  emit(MAP_EVENTS.MAP_ZOOM_END, event);
};

const handleMouseMove = (event: any) => {
  // 更新坐标信息
  if (event.coordinates) {
    coordinateInfo.value = {
      ...coordinateInfo.value,
      lat: event.coordinates[0],
      lng: event.coordinates[1],
      x: event.projectedX || 0,
      y: event.projectedY || 0,
    };
  }
  emit(MAP_EVENTS.MAP_MOUSE_MOVE, event);
};

// 工具栏事件处理
const handleToolbarEvent = (eventName: string, payload: any) => {
  // 根据事件名发射对应事件
  emit(eventName as MapEventType, payload);
};

// 对外暴露方法
defineExpose({
  // 地图操作
  getMapInstance: () => mapObj?.getMapInstance(),
  getMapObject: () => mapObj,
  getToolbarObject: () => toolbarObject,
  setCenter: (lat: number, lng: number) => mapObj?.setCenter(lat, lng),
  setZoom: (zoom: number) => mapObj?.setZoom(zoom),
  getCenter: () => mapObj?.getCenter(),
  getZoom: () => mapObj?.getZoom(),
  // 切换底图源（图层面板只能切同源 tile；跨源切换走此 API，与面板同一条 switchBaseLayer 链路）
  switchBaseLayer: (mapType: MapType, mapTile: MapTile) => {
    if (!mapObj || !configObject) return false;
    configObject.setMapType(mapType);
    configObject.setMapTile(mapTile);
    const success = mapObj.switchBaseLayer(mapType, mapTile);
    if (success) emit("layer-change", { mapType, mapTile });
    return success;
  },
  getBaseLayer: () => ({
    mapType: configObject?.getMapType(),
    mapTile: configObject?.getMapTile(),
  }),

  // 标记点操作
  addMarker: (options: MarkerOptions) => {
    if (!markerObject) {
      logger.error("添加标记点失败: markerObject未初始化");
      return "";
    }

    // 验证和记录位置信息
    if (!options.position || options.position.length < 2) {
      logger.error("添加标记点失败: 无效的位置信息", options.position);
      return "";
    }

    logger.debug("ScMap.addMarker: 添加标记点", options.position);
    try {
      const id = markerObject.addMarker(options);
      if (!id) {
        logger.error("添加标记点失败: 返回ID为空");
      }
      return id;
    } catch (error) {
      logger.error("添加标记点时发生错误:", error);
      return "";
    }
  },
  updateMarker: (id: string, options: Partial<MarkerOptions>) =>
    markerObject?.updateMarker(id, options),
  removeMarker: (id: string) => markerObject?.removeMarker(id),
  getMarker: (id: string) => markerObject?.getMarker(id),
  showAllMarkers: () => markerObject?.showAll(),
  hideAllMarkers: () => markerObject?.hideAll(),
  clearMarkers: () => markerObject?.clearAll(),
  getMarkers: () => {
    if (!markerObject) {
      return [];
    }

    try {
      // 获取所有标记点并转换为数组
      const markersMap = markerObject.getAllMarkers() || new Map();
      return Array.from(markersMap.values());
    } catch (error) {
      logger.error("获取标记点时发生错误:", error);
      return [];
    }
  },

  // 图形操作
  addShape: (options: ShapeOption) => shapeObject?.addShape(options),
  updateShape: (id: string, options: Partial<ShapeOption>) =>
    shapeObject?.updateShape(id, options),
  removeShape: (id: string) => shapeObject?.removeShape(id),
  getShape: (id: string) => shapeObject?.getShape(id),
  getShapes: () => {
    const all = shapeObject?.getAllShapes?.();
    return all ? Array.from(all.values()) : [];
  },
  // 视图范围：把当前视野缩放到给定经纬范围（[[lat,lng],[lat,lng]] 或 Leaflet LatLngBounds）
  fitBounds: (
    bounds: [[number, number], [number, number]] | any,
    options?: Record<string, unknown>,
  ) => {
    const map = mapObj?.getMapInstance?.();
    if (!map) return false;
    map.fitBounds(bounds, options as any);
    return true;
  },
  // 拖拽范围限制（传 null 取消）
  setMaxBounds: (bounds: [[number, number], [number, number]] | null) => {
    mapObj?.setMaxBounds?.(bounds);
  },
  // 聚合配置（运行时读回 / 修改半径、色带、开关）
  setAggregationOptions: (options: Partial<AggregationOptions>) => {
    toolbarObject?.setClusterConfig?.(options);
  },
  getAggregationOptions: () =>
    toolbarObject?.getClusterConfig?.() ?? props.aggregationOptions,
  // 海量点位：canvas 批量绘制（不建 DOM 标记，适合上万点）
  addBulkPoints: (
    points: BulkPoint[],
    options?: { radius?: number },
  ): { total: number; drawn: number; elapsedMs: number } => {
    const map = mapObj?.getMapInstance?.();
    if (!map) return { total: 0, drawn: 0, elapsedMs: 0 };
    if (!bulkLayer) bulkLayer = new BulkPointLayer(map, [], options);
    const stats = bulkLayer.addPoints(points);
    emit("bulk-points-change", { ...stats, mode: "add" });
    return stats;
  },
  setBulkPoints: (
    points: BulkPoint[],
    options?: { radius?: number },
  ): { total: number; drawn: number; elapsedMs: number } => {
    const map = mapObj?.getMapInstance?.();
    if (!map) return { total: 0, drawn: 0, elapsedMs: 0 };
    if (!bulkLayer) bulkLayer = new BulkPointLayer(map, [], options);
    const stats = bulkLayer.setPoints(points);
    emit("bulk-points-change", { ...stats, mode: "set" });
    return stats;
  },
  getBulkPointCount: () => bulkLayer?.getCount() ?? 0,
  clearBulkPoints: () => {
    bulkLayer?.clear();
    emit("bulk-points-change", { total: 0, drawn: 0, elapsedMs: 0, mode: "clear" });
  },
  setBulkPointClickListener: (
    handler:
      | ((point: BulkPoint, latlng: [number, number]) => void)
      | null,
  ) => {
    bulkLayer?.setClickListener(
      handler
        ? (point, latlng) => handler(point, [latlng.lat, latlng.lng])
        : null,
    );
  },
  // 批量装载飞线（真实数据源直接灌入，不依赖演示数据）
  setFlightLines: (
    lines: Array<{
      id?: string;
      from: [number, number];
      to: [number, number];
      fromName?: string;
      toName?: string;
      color?: string;
    }>,
  ) => {
    const fl: any = toolbarObject?.getFlightLineObject?.();
    if (!fl) return 0;
    // 先清空已有飞线（Map<string, FlightLineData>），避免不同数据源叠加
    const map = fl.getAllFlightLines?.();
    if (map && typeof map.clear === "function") {
      map.clear();
      fl.drawFlightLines?.();
    }
    let added = 0;
    for (const line of lines || []) {
      try {
        fl.addFlightLine?.({
          id: line.id,
          from: line.from,
          to: line.to,
          coords: [line.from, line.to],
          fromName: line.fromName ?? "",
          toName: line.toName ?? "",
          style: line.color ? { color: line.color } : undefined,
        });
        added += 1;
      } catch (e) {
        logger.warn("装载飞线失败:", e);
      }
    }
    return added;
  },
  // 导出当前视口为 PNG（详见 MapExporter 的诚实边界）
  exportImage: (options?: { pixelRatio?: number; background?: string }) =>
    exportMapImage(mapObj?.getMapInstance?.() ?? null, options),
  clearShapes: () => shapeObject?.clearAll(),

  // 轨迹操作
  addTrack: (track: Track) => trackObj?.addTrack(track),
  removeTrack: (trackId: string) => trackObj?.removeTrack(trackId),
  getTrack: (trackId: string) => trackObj?.getTrack(trackId),
  clearTracks: () => trackObj?.clearTracks?.(), // 添加可选链，防止clearTracks不存在

  // 网格操作
  enableGrid: (gridType: GridType) => gridManager?.enableGrid(gridType),
  disableGrid: (gridType: GridType) => gridManager?.disableGrid(gridType),

  // 飞线操作
  addFlightLine: (
    from: [number, number],
    to: [number, number],
    options?: any,
  ) => {
    const flightLineObj = toolbarObject?.getFlightLineObject();
    if (flightLineObj) {
      // 创建飞线数据对象
      const flightLineData = {
        fromName: options?.fromName || "Origin",
        toName: options?.toName || "Destination",
        from: from,
        to: to,
        coords: [from, to], // 添加coords属性满足FlightLineData接口要求
        style: options?.style,
        data: options?.data,
      };
      return flightLineObj.addFlightLine(flightLineData);
    }
    return null;
  },
  removeFlightLine: (id: string) => {
    const flightLineObj = toolbarObject?.getFlightLineObject();
    if (flightLineObj && flightLineObj.getAllFlightLines().has(id)) {
      flightLineObj.getAllFlightLines().delete(id);
      flightLineObj.drawFlightLines(); // 重绘飞线
      return true;
    }
    return false;
  },
  clearFlightLines: () => {
    const flightLineObj = toolbarObject?.getFlightLineObject();
    if (flightLineObj) {
      flightLineObj.getAllFlightLines().clear();
      return true;
    }
    return false;
  },
  getAllFlightLines: () => {
    const flightLineObj = toolbarObject?.getFlightLineObject();
    if (flightLineObj) {
      return flightLineObj.getAllFlightLines();
    }
    return new Map();
  },

  // 工具面板控制
  showFlightLineList: () => {
    showFlightLinePanel.value = true;
    if (toolbarObject) {
      toolbarObject.activateTool("flightLine");
    }
  },
  hideFlightLineList: () => {
    showFlightLinePanel.value = false;
    if (toolbarObject) {
      toolbarObject.deactivateTool("flightLine");
    }
  },
});
</script>

<style scoped>
/* 修复图片四角灰色问题 */
.leaflet-container img.leaflet-image-layer {
  background: transparent !important;
  image-rendering: crisp-edges;
  border: none !important;
  outline: none !important;
}

/* 修复瓦片图层灰色边框 */
.leaflet-tile {
  filter: none !important;
  background: transparent !important;
}

.sc-map {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 300px;
  /* 增加最小高度，确保地图可见 */
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.map-container {
  width: 100%;
  height: 100%;
  z-index: 1;
}

.map-toolbar {
  position: absolute;
  z-index: 10;
}

/* 缩放 / 复位控件（右上角，Leaflet 惯用位置） */
.map-zoom-control {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background-color: var(--bg-container, var(--el-bg-color));
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-md);
  overflow: hidden;

  .map-zoom-control__btn {
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    color: var(--text-primary);
    background-color: transparent;
    border: none;
    cursor: pointer;
    transition:
      background-color 0.2s ease,
      color 0.2s ease;

    svg {
      width: 14px;
      height: 14px;
    }

    & + .map-zoom-control__btn {
      border-top: 1px solid var(--border-subtle);
    }

    &:hover {
      color: var(--brand-500, var(--el-color-primary));
      background-color: var(--bg-hover, var(--el-fill-color-light));
    }

    &:focus-visible {
      outline: none;
      box-shadow: var(--focus-ring);
    }
  }
}

/* 底图状态条：置于地图底部中间，不遮操作控件 */
.map-tile-status {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  z-index: 1200;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 32px);
  padding: 6px 12px;
  font-size: 12px;
  line-height: 18px;
  color: var(--text-primary);
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-md);
  pointer-events: auto;

  .map-tile-status__dot {
    flex: 0 0 auto;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: var(--brand-500, var(--el-color-primary));
  }

  .map-tile-status__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .map-tile-status__retry {
    flex: 0 0 auto;
    height: 22px;
    padding: 0 10px;
    font-size: 12px;
    font-family: inherit;
    color: var(--brand-500, var(--el-color-primary));
    background-color: var(--brand-50);
    border: 1px solid var(--brand-300);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition:
      background-color 0.2s ease,
      color 0.2s ease;

    &:hover {
      color: var(--text-inverse);
      background-color: var(--brand-500, var(--el-color-primary));
      border-color: var(--brand-500, var(--el-color-primary));
    }

    &:focus-visible {
      outline: none;
      box-shadow: var(--focus-ring);
    }
  }

  &.is-loading .map-tile-status__dot {
    animation: tile-status-pulse 1.2s ease-in-out infinite;
  }

  &.is-error {
    border-color: var(--status-error-border);
    background-color: var(--status-error-bg);

    .map-tile-status__dot {
      background-color: var(--status-error);
    }

    .map-tile-status__text {
      color: var(--status-error-text);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    &.is-loading .map-tile-status__dot {
      animation: none;
    }
  }
}

@keyframes tile-status-pulse {
  0%,
  100% {
    opacity: 0.35;
  }

  50% {
    opacity: 1;
  }
}

.toolbar-container {
  position: absolute;
  z-index: 10;
}
</style>
