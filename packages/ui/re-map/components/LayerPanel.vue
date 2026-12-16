<template>
  <div class="layer-panel" :class="[`position-${position}`, { active }]">
    <div class="layer-panel-arrow" :class="getArrowPositionClass()"></div>
    <!-- 底图源切换：天地图 / 高德 / Google 等由 mapConfig 的键决定 -->
    <div v-if="availableSources.length > 1" class="layer-sources" role="tablist" aria-label="底图源">
      <button
        v-for="src in availableSources"
        :key="src.value"
        type="button"
        role="tab"
        class="layer-source"
        :class="{ active: currentMapType === src.value }"
        :aria-selected="currentMapType === src.value"
        :data-source="src.value"
        @click.stop="selectSource(src.value)"
      >
        {{ src.label }}
      </button>
    </div>
    <div class="layer-panel-content">
      <div class="layer-list">
        <div
          v-for="(layer, key) in availableLayers"
          :key="key"
          class="layer-item"
          :class="{
            active: currentMapTile === key,
          }"
          :data-key="key"
          :title="layer.description"
          role="button"
          tabindex="0"
          :aria-label="`${getLayerDisplayName(key) as string}`"
          @click="selectLayer(key)"
          @keydown.enter.prevent="selectLayer(key)"
          @keydown.space.prevent="selectLayer(key)"
        >
          <div class="layer-preview">
            <img v-if="layer.image" :src="layer.image" alt="" />
            <div v-else class="layer-preview-swatch" :class="`swatch-${key}`"></div>
            <div v-if="currentMapTile === key" class="layer-selected-indicator">
              <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M7 10L9 12L13 8"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <div class="layer-name" :class="{ active: currentMapTile === key }">
              {{ getLayerDisplayName(key) }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
export default {
  name: "LayerPanel",
};
</script>

<script setup lang="ts">
import { MapTile, MapType } from "../types";
import { computed } from "vue";
import { MapUrlConfig } from "../types/map";

const props = defineProps<{
  active: boolean;
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  mapType: MapType;
  mapTile: MapTile;
  mapConfig: Record<MapType, Record<string, MapUrlConfig>>;
}>();

const emit = defineEmits(["close", "layer-change", "source-change"]);

const currentMapType = computed(() => props.mapType);
const currentMapTile = computed(() => props.mapTile);

const SOURCE_LABELS: Record<string, string> = {
  [MapType.TIANDITU]: "天地图",
  [MapType.GAODE]: "高德",
  [MapType.GOOGLE]: "Google",
};

/**
 * 可切换的底图源：以 mapConfig 中真实存在的键为准，
 * 避免面板里出现没有配置的源（点了必然拿不到瓦片）。
 */
const availableSources = computed(() =>
  Object.keys(props.mapConfig || {})
    .filter((key) => Object.keys((props.mapConfig as Record<string, unknown>)[key] || {}).length > 0)
    .map((key) => ({
      value: key as MapType,
      label: SOURCE_LABELS[key] || key,
    })),
);

const getArrowPositionClass = () => {
  switch (props.position) {
    case "top-left":
      return "arrow-top-left";
    case "top-right":
      return "arrow-top-right";
    case "bottom-left":
      return "arrow-bottom-left";
    case "bottom-right":
      return "arrow-bottom-right";
    default:
      return "arrow-top-left";
  }
};

const availableLayers = computed(() => {
  const mapConfig = props.mapConfig[props.mapType] || {};
  const layersWithMetadata: Record<string, any> = {};
  Object.keys(mapConfig).forEach((key) => {
    layersWithMetadata[key] = {
      ...mapConfig[key],
      image: (mapConfig[key] as any)?.image || "",
      description: getLayerDescription(key),
    };
  });
  return layersWithMetadata;
});

const selectSource = (source: MapType) => {
  if (source === props.mapType) return;
  emit("source-change", source);
};

const selectLayer = (layerKey: string) => {
  if (layerKey === props.mapTile) return;
  emit("layer-change", {
    mapType: props.mapType,
    mapTile: layerKey as MapTile,
  });
};

const getLayerDescription = (layerKey: string): string => {
  const descriptions: Record<string, string> = {
    normal: "标准地图，显示街道和基础地理信息",
    satellite: "卫星影像图，显示真实地貌",
    hybrid: "混合地图，卫星影像与标注结合",
    grey: "灰底地图",
    dark: "暗色地图",
    blue: "蓝黑底图",
    light: "亮色地图",
    en: "英文标注地图",
  };
  return descriptions[layerKey] || "";
};

const getLayerDisplayName = (layerKey: string) => {
  const nameMap: Record<string, string> = {
    normal: "彩色版",
    satellite: "卫星版",
    hybrid: "混合版",
    en: "彩色英文版",
    dark: "暗色版",
    light: "亮色版",
    grey: "灰色版",
    blue: "蓝黑版",
  };
  return nameMap[layerKey] || layerKey;
};
</script>

<style lang="scss" scoped>
.layer-panel {
  position: absolute;
  background-color: var(--bg-container, var(--el-bg-color));
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  padding: 12px;
  z-index: 3000;
  transform: scale(0.95);
  opacity: 0;
  pointer-events: none;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);

  .layer-panel-arrow {
    position: absolute;
    width: 14px;
    height: 14px;
    background-color: var(--bg-container, var(--el-bg-color));
    border-left: 1px solid var(--border-default);
    border-top: 1px solid var(--border-default);
    transform: rotate(45deg);
    z-index: 3001;
  }

  .arrow-top-left {
    top: -7px;
    left: 50px;
  }

  .arrow-top-right {
    top: -7px;
    right: 50px;
  }

  .arrow-bottom-left {
    bottom: -7px;
    left: 50px;
  }

  .arrow-bottom-right {
    bottom: -7px;
    right: 50px;
  }

  &.active {
    transform: scale(1);
    opacity: 1;
    pointer-events: auto;
  }

  &.position-top-left {
    top: 50px;
    left: 15px;
  }

  &.position-top-right {
    top: 50px;
    right: 15px;
  }

  &.position-bottom-left {
    bottom: 50px;
    left: 15px;
  }

  &.position-bottom-right {
    bottom: 50px;
    right: 15px;
  }

  /* 底图源切换 */
  .layer-sources {
    display: flex;
    gap: 6px;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--border-subtle);

    .layer-source {
      flex: 1 1 0;
      height: 28px;
      padding: 0 10px;
      font-size: 12px;
      font-family: inherit;
      color: var(--text-secondary);
      background-color: var(--bg-fill);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition:
        background-color 0.2s ease,
        color 0.2s ease,
        border-color 0.2s ease;
      white-space: nowrap;

      &:hover {
        color: var(--brand-500, var(--el-color-primary));
        border-color: var(--brand-300);
      }

      &.active {
        color: var(--text-inverse);
        background-color: var(--brand-500, var(--el-color-primary));
        border-color: var(--brand-500, var(--el-color-primary));
        font-weight: 600;
      }

      &:focus-visible {
        outline: none;
        box-shadow: var(--focus-ring);
      }
    }
  }

  .layer-panel-content {
    padding: 0;
    max-height: 550px;
    overflow-y: auto;

    .layer-list {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      width: 100%;
      justify-content: center;

      .layer-item {
        display: flex;
        flex-direction: column;
        cursor: pointer;
        transition: all 0.25s ease;
        position: relative;
        overflow: hidden;
        border-radius: 2px;

        &:focus-visible {
          outline: none;
          box-shadow: var(--focus-ring);
        }

        &:hover {
          transform: translateY(-2px);
        }

        &.active {
          .layer-preview {
            border-color: var(--brand-500, var(--el-color-primary));
            box-shadow: var(--shadow-brand);

            .layer-selected-indicator {
              display: flex;
            }
          }
        }

        .layer-preview {
          width: 160px;
          height: 105px;
          border-radius: 2px;
          overflow: hidden;
          border: 1px solid var(--border-default);
          transition: all 0.25s ease;
          position: relative;

          img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            transition: all 0.25s ease;
          }

          /* 本地绘制预览：不再依赖外部图片（内网/被拦时原本只剩灰框） */
          .layer-preview-swatch {
            width: 100%;
            height: 100%;
            background-color: var(--bg-fill);
            background-image:
              linear-gradient(
                135deg,
                color-mix(in srgb, var(--brand-500) 16%, transparent) 0 24%,
                transparent 24%
              ),
              linear-gradient(
                -20deg,
                color-mix(in srgb, var(--status-success) 18%, transparent) 0 30%,
                transparent 30%
              );
            background-size:
              100% 100%,
              100% 100%;
            position: relative;

            &::after {
              content: "";
              position: absolute;
              inset: 0;
              background-image:
                linear-gradient(
                  to right,
                  color-mix(in srgb, var(--text-primary) 12%, transparent) 0 1px,
                  transparent 1px 100%
                ),
                linear-gradient(
                  to bottom,
                  color-mix(in srgb, var(--text-primary) 12%, transparent) 0 1px,
                  transparent 1px 100%
                );
              background-size:
                32px 32px,
                32px 32px;
              opacity: 0.5;
            }

            &.swatch-satellite {
              background-image:
                radial-gradient(
                  circle at 30% 65%,
                  color-mix(in srgb, var(--status-success) 55%, transparent) 0 22%,
                  transparent 23%
                ),
                radial-gradient(
                  circle at 72% 38%,
                  color-mix(in srgb, var(--pulse-unknown) 45%, transparent) 0 18%,
                  transparent 19%
                ),
                linear-gradient(
                  160deg,
                  color-mix(in srgb, var(--bg-page) 70%, transparent) 0 100%
                );
            }

            &.swatch-hybrid {
              background-image:
                linear-gradient(
                  to bottom,
                  color-mix(in srgb, var(--text-inverse) 22%, transparent) 0 46%,
                  transparent 46%
                ),
                radial-gradient(
                  circle at 40% 68%,
                  color-mix(in srgb, var(--status-success) 45%, transparent) 0 26%,
                  transparent 27%
                );
            }

            &.swatch-dark {
              background-color: var(--bg-page);
              background-image: linear-gradient(
                135deg,
                color-mix(in srgb, var(--brand-500) 30%, transparent) 0 40%,
                transparent 40%
              );
            }

            &.swatch-blue {
              background-color: color-mix(in srgb, var(--brand-600) 55%, var(--bg-page));
              background-image: linear-gradient(
                25deg,
                color-mix(in srgb, var(--brand-300) 40%, transparent) 0 45%,
                transparent 45%
              );
            }

            &.swatch-grey {
              background-image: linear-gradient(
                135deg,
                color-mix(in srgb, var(--text-primary) 12%, transparent) 0 40%,
                transparent 40%
              );
            }

            &.swatch-light,
            &.swatch-normal,
            &.swatch-en {
              background-color: var(--bg-elevated);
            }
          }

          .layer-selected-indicator {
            position: absolute;
            top: 6px;
            right: 6px;
            width: 18px;
            height: 18px;
            color: var(--text-inverse);
            background-color: var(--brand-500, var(--el-color-primary));
            border-radius: 50%;
            display: none;
            align-items: center;
            justify-content: center;

            svg {
              width: 14px;
              height: 14px;
            }
          }

          .layer-name {
            position: absolute;
            right: 0;
            bottom: 0;
            padding: 4px 6px;
            border-radius: 6px 0 0 0;
            font-size: 12px;
            color: var(--text-primary);
            background-color: color-mix(
              in srgb,
              var(--bg-container) 82%,
              transparent
            );
            text-align: right;
            transition: all 0.25s ease;

            &.active {
              background-color: var(--brand-500, var(--el-color-primary));
              color: var(--text-inverse);
            }
          }
        }
      }
    }
  }
}
</style>
