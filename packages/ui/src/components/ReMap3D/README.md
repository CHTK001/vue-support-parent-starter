# ReMap3D - Triple-Engine 3D Map Component

基于三引擎的 3D 地图组件，支持 **Mars3D**（Three.js 三维地球）、**MapLibre GL**（矢量地图：地形 + 3D 建筑）和 **Google 3D**（Cesium Photorealistic 3D Tiles）三种引擎，三者共用 `pins`/`location`/事件契约，宿主可运行时切换。

> Google 3D 必须由宿主通过 `googleApiKey` prop 注入已启用 Map Tiles API 的密钥（建议限制 HTTP referrer）；缺失时组件显示「未配置」错误态，绝不内置密钥、绝不伪造画面。Cesium 仅在选中 google3d 时动态加载，不进首屏。

## 🎯 核心特性

### Mars3D 引擎特色
- ✅ **三种视图模式**: 球体 / 线框 / 点阵
- ✅ **灯光控制**: 环境光/方向光独立开关
- ✅ **轨道动画**: 可切换轨道显示
- ✅ **帧率统计**: 实时 FPS 显示（调试模式）
- ✅ **自动旋转**: 速度与开关控制
- ✅ **视角飞渡**: 一键飞向指定标记点
- ✅ **调试模式**: GPU 资源/物体数量监控

### MapLibre GL 引擎特色
- ✅ **六种地图样式**: 街道 / 卫星 / 暗黑 / 天地图 / 高德 / Google（天地图需宿主注入 `tiandituKey`；高德底图自动 WGS84→GCJ02 投影标记）
- ✅ **多坐标系自动转换**: 组件级 `coordType`（wgs84/gcj02/bd09/webmercator）+ 单点覆盖，入口统一转 WGS84
- ✅ **2D/3D 内部切换**: 头部维度分段同步 pitch/地形/建筑与 Cesium SceneMode
- ✅ **倾斜视角**: 45°立体视角展示
- ✅ **导航控件**: 缩放 + 指南针集成
- ✅ **边界适配**: 自动计算所有标记点包围盒
- ✅ **图像导出**: PNG 截图下载
- ✅ **缩放监听**: 实时更新缩放级别
- ✅ **响应式**: 窗口自适应调整

### 通用功能
- ✅ **引擎热切换**: 运行时自由切换引擎
- ✅ **全屏支持**: WebGL 容器全屏预览
- ✅ **状态标识**: 加载完成绿色指示器
- ✅ **错误处理**: 完善的错误回调机制
- ✅ **调试面板**: Mars3D 性能监控覆盖层

## 📦 安装依赖

### Mars3D 引擎 (默认)
无需额外安装，使用现有的 `three` 库。

### MapLibre GL 引擎
如需使用 MapLibre 引擎，需要安装：

```bash
pnpm add maplibre-gl
pnpm add -D @types/maplibre-gl
```

## 🚀 基本用法

### 1. Mars3D 引擎（3D 地球可视化）

```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
</script>

<template>
  <!-- 默认的 Mars3D 球体模式 -->
  <ReMap3D :height="500" />
  
  <!-- 线框 / 点阵模式由头部「地球模式」分段内部切换（无 mode prop） -->
  <ReMap3D
    engine="mars3d"
    height="500"
    :auto-rotate="true"
  />
  
  <!-- 自定义标记点 -->
  <ReMap3D 
    :pins="[
      { name: '北京', lat: 39.9042, lng: 116.4074, type: 'server' },
      { name: '上海', lat: 31.2304, lng: 121.4737, type: 'redis' }
    ]" 
    height="500" 
  />
</template>
```

### 2. MapLibre GL 引擎（矢量地图）

```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
</script>

<template>
  <!-- 默认街道视图；底图（街道/卫星/暗黑/天地图/高德/Google）由头部底图分段内部切换 -->
  <ReMap3D engine="maplibre" :height="500" />

  <!-- 天地图（需宿主注入 tk）-->
  <ReMap3D engine="maplibre" :tianditu-key="tk" :height="500" />

  <!-- 多坐标系：组件级默认 + 单点覆盖 -->
  <ReMap3D
    engine="maplibre"
    coord-type="gcj02"
    :pins="[{ name: '高德点', lat: 39.91, lng: 116.4134, coordType: 'gcj02' }]"
    :height="500"
  />
  
  <!-- 指定位置 + 图像导出 -->
  <ReMap3D 
    engine="maplibre"
    :location="{ lat: 30.2741, lng: 120.1551, zoom: 10 }" 
    height="500"
    :enable-export-image="true"
  />
</template>
```

### 3. 动态切换引擎

```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
import { ref } from 'vue'

const selectedEngine = ref<'mars3d' | 'maplibre' | 'google3d'>('mars3d')

function onEngineChange(engine: string) {
  console.log('Engine switched to:', engine)
  // 可以在此处触发业务逻辑
}

function handleReady() {
  console.log('地图已准备好')
}

function handleError(error: Error) {
  console.error('地图加载失败:', error)
}
</script>

<template>
  <ReMap3D 
    v-model:engine="selectedEngine"
    @engine-change="onEngineChange"
    @ready="handleReady"
    @load-error="handleError"
    height="600"
  />
</template>
```

### 4. 高级功能演示

#### Mars3D 调试模式
```vue
<template>
  <ReMap3D 
    engine="mars3d"
    :debug-enabled="true"
    :support-fullscreen="true"
    :show-status="true"
    height="500"
  />
</template>
```

#### MapLibre 边界适配（命令式 API）
```vue
<script setup lang="ts">
import { ref } from 'vue'
import type { ReMap3DExpose } from '@repo/ui/re-map3d'
const mapRef = ref<ReMap3DExpose | null>(null)
function fitAll() { mapRef.value?.fitBounds() }
</script>

<template>
  <ReMap3D ref="mapRef" engine="maplibre" :height="500" @pin-click="handlePinClick" />
  <button type="button" @click="fitAll">适配所有标记点</button>
</template>
```

#### 全屏预览
```vue
<template>
  <ReMap3D 
    height="800"
    :support-fullscreen="true"
    @ready="console.log('地图就绪')"
  />
</template>
```

## 💡 高级用法

### 1. 使用事件回调
```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
import { ElMessage } from 'element-plus'

function handlePinClick(pin: ReMap3DPin) {
  ElMessage.info(`点击了：${pin.name}`)
  // 打开详情页
}

function handleReady() {
  ElMessage.success('地图加载完成')
}

function handleError(error: Error) {
  ElMessage.error(`地图错误：${error.message}`)
}
</script>

<template>
  <ReMap3D 
    @pin-click="handlePinClick"
    @ready="handleReady"
    @load-error="handleError"
  />
</template>
```

### 2. 组合使用多个实例（容器按实例隔离，可同屏）
```vue
<template>
  <div class="dual-map">
    <ReMap3D engine="mars3d" :height="400" :pins="pins" />
    <ReMap3D engine="maplibre" :height="400" :pins="pins" />
  </div>
</template>

<style scoped>
.dual-map {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
</style>
```

### 3. 通过 Ref 操作实例
```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
import type { ReMap3DExpose } from '@repo/ui/re-map3d'
import { ref } from 'vue'

const marsInstance = ref<ReMap3DExpose | null>(null)

function flyToBeijing() {
  marsInstance.value?.flyTo({ lat: 39.9042, lng: 116.4074, zoom: 12 })
}
function fitAll() { marsInstance.value?.fitBounds() }
function toOwn() { marsInstance.value?.setDimension('2d') }
</script>
```

## 📝 Props

| 参数 | 说明 | 类型 | 默认值 |
|------|------|------|--------|
| `engine`（`v-model:engine`） | 地图引擎类型 | `'mars3d' \| 'maplibre' \| 'google3d'` | `'mars3d'` |
| `pins` | 标记点列表（每点可带 `coordType`） | `ReMap3DPin[]` | `[]` |
| `location` | 初始位置（可带 `coordType`） | `ReMap3DLocation` | `undefined` |
| `coordType` | 组件级默认坐标系 | `'wgs84' \| 'gcj02' \| 'bd09' \| 'webmercator'`（含别名） | `'wgs84'` |
| `dimension`（`v-model:dimension`） | 初始维度 | `'2d' \| '3d'` | 按引擎缺省（`3d`） |
| `googleApiKey` | Google 3D 密钥（仅 `google3d`） | `string` | `''`（未配置走错误态） |
| `tiandituKey` | 天地图 tk（仅天地图底图） | `string` | `''`（未配置走错误态） |
| `mapStyleUrl` | 底图样式 URL 覆盖 | `string` | `undefined` |
| `height` | 容器高度 | `number \| string` | `500` |
| `autoRotate` | 是否自动旋转 | `boolean` | `true` |
| `showFooter` | 显示底部信息栏 | `boolean` | `true` |
| `showStatus` | 显示运行状态标识 | `boolean` | `false` |
| `debugEnabled` | 启用调试模式 | `boolean` | `false` |
| `supportFullscreen` | 是否支持全屏 | `boolean` | `true` |
| `enableExportImage` | 是否支持图像导出 | `boolean` | `true` |
| `autoResetOnResize` | 窗口 resize 后自动重置 | `boolean` | `true` |

### Mars3D 专用

地球模式（球体/线框/点阵）与旋转由头部控件内部切换，无对外 `mode` prop。

### MapLibre 专用

底图（街道/卫星/暗黑/天地图/高德/Google）由头部底图分段内部切换，无对外 `viewStyle` prop；初始底图为街道，私有瓦片用 `mapStyleUrl` 覆盖。

## 🔧 Events

| 事件名 | 说明 | 参数 |
|--------|------|------|
| `pin-click` | 点击标记点（回传含 `wgs84` 规一化坐标） | `(pin: ReMap3DPin)` |
| `engine-change` / `update:engine` | 引擎切换 | `(engine: 'mars3d' \| 'maplibre' \| 'google3d')` |
| `dimension-change` / `update:dimension` | 维度切换 | `(dimension: '2d' \| '3d')` |
| `ready` | 地图初始化完成 | - |
| `load-error` | 地图加载失败（含未配置密钥） | `(error: Error)` |

## 🎯 Types

```typescript
export interface ReMap3DPin {
  name: string        // 标记名称
  lat: number         // 纬度（webmercator 时为投影 Y 米）
  lng: number         // 经度（webmercator 时为投影 X 米）
  coordType?: string  // 该点坐标系，缺省回落组件级 coordType
  type?: string       // 标记类型（用于颜色）
  color?: string      // 自定义颜色
  value?: number      // 数值标识
  wgs84?: { lng: number; lat: number } // 点击回传时附带的规一化坐标
}

export interface ReMap3DLocation {
  lat: number
  lng: number
  coordType?: string
  zoom?: number       // 缩放级别（MapLibre/Google3D）
  altitude?: number   // 高度米（Google3D）
}

export type MapEngine = 'mars3d' | 'maplibre' | 'google3d'
export type CoordType = 'wgs84' | 'gcj02' | 'bd09' | 'webmercator'
```

## 🌟 功能特性

### Mars3D 引擎
- ✅ 真实 3D 地球球体渲染
- ✅ 三种模式：实体球 / 线框 / 点阵
- ✅ 自动旋转控制
- ✅ 多标记点展示
- ✅ 环绕轨道动画
- ✅ 光照明暗效果

### MapLibre GL 引擎
- ✅ 高性能 WebGL 矢量地图
- ✅ 六种底图：街道/卫星/暗黑/天地图/高德/Google（头部底图分段内部切换）
- ✅ 交互式平移缩放
- ✅ 自定义标记点
- ✅ 导航控件与比例尺
- ✅ 响应式布局

## 🔗 与其他组件配合

```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
import ReCard from '@repo/ui/re-card'

const pins = ref([
  { name: '服务器 A', lat: 39.9042, lng: 116.4074, type: 'server', value: 3 },
  { name: 'Redis 节点', lat: 31.2304, lng: 121.4737, type: 'redis', value: 2 }
])

function handlePinClick(pin: ReMap3DPin) {
  console.log('Clicked:', pin)
  // 可打开详情抽屉或弹窗
}
</script>

<template>
  <ReCard shadow="always">
    <ReMap3D 
      :pins="pins"
      @pin-click="handlePinClick"
      height="600"
    />
  </ReCard>
</template>
```

## 📚 完整示例

```vue
<script setup lang="ts">
import ReMap3D from '@repo/ui/re-map3d'
import { ref } from 'vue'
import { ElMessage } from 'element-plus'

const engine = ref<'mars3d' | 'maplibre' | 'google3d'>('mars3d')

// 自定义标记点
const customPins = ref([
  { name: '数据中心 A', lat: 40.1234, lng: 116.5678, type: 'server', value: 10 },
  { name: 'Redis 集群', lat: 39.8765, lng: 116.4321, type: 'redis', value: 8 },
  { name: 'MySQL 主库', lat: 31.5678, lng: 121.2345, type: 'mysql', value: 5 }
])

function handlePinClick(pin: ReMap3DPin) {
  ElMessage.success(`访问：${pin.name}`)
}

function handleReady() {
  console.log('地图已就绪')
}

function handleError(error: Error) {
  ElMessage.error('地图加载失败')
  console.error(error)
}
</script>

<template>
  <ReCard title="三引擎 3D 地图展示" shadow="always">
    <ReMap3D 
      :engine="engine"
      :pins="customPins"
      :height="600"
      @ready="handleReady"
      @load-error="handleError"
      @pin-click="handlePinClick"
      :support-fullscreen="true"
      :debug-enabled="false"
    />
    
    <el-button-group style="margin-top: 16px;">
      <el-radio-group v-model="engine" size="small">
        <el-radio-button value="mars3d">Mars3D</el-radio-button>
        <el-radio-button value="maplibre">MapLibre</el-radio-button>
        <el-radio-button value="google3d">Google 3D</el-radio-button>
      </el-radio-group>
    </el-button-group>
  </ReCard>
</template>
```

## 💡 注意事项

1. **MapLibre 需要网络**: MapLibre GL 需要从远程服务器加载瓦片数据和样式文件，确保网络连接正常。

2. **性能优化**: 
   - Mars3D 在大数据量标记时可能影响性能，建议限制 pins 数量
   - MapLibre 对于大规模 marker 建议使用 Custom Overlay 或 Canvas Layer

3. **跨域问题**: 使用 MapLibre 时，如果本地加载本地瓦片，可能需要配置 CORS。

4. **API Token**: 某些地图服务需要 API Token，可在代码中替换对应的 token。

5. **响应式**: 组件会根据父容器自适应宽度，请确保设置了明确的高度。

6. **全屏兼容性**: 全屏功能依赖浏览器全屏 API，iOS Safari 支持有限。

7. **错误处理**: 务必监听 `load-error` 事件以捕获地图加载失败的情况。

8. **调试模式**: 生产环境请关闭 `debug-enabled`，避免泄露敏感信息。

## 🔗 API 参考

### 类型定义

```typescript
export interface ReMap3DPin {
  name: string         // 标记名称（必填）
  lat: number          // 纬度 -180 ~ 180（必填）
  lng: number          // 经度 -180 ~ 180（必填）
  type?: string        // 标记类型（可选）- server/redis/mysql/alert/custom
  color?: string       // 自定义颜色 (#RRGGBB)
  value?: number       // 数值标识
}

export interface ReMap3DLocation {
  lat: number          // 纬度
  lng: number          // 经度
  zoom?: number        // 缩放级别（仅 MapLibre）
}

export type MapEngine = 'mars3d' | 'maplibre' | 'google3d'
export type CoordType = 'wgs84' | 'gcj02' | 'bd09' | 'webmercator'
```

### 工具函数

```typescript
// 经纬度转三维向量
export function latLonToVec3(lat: number, lng: number, r: number): THREE.Vector3
```

## 🎨 UI 定制

可以通过 CSS 变量定制样式：

```css
.re-map3d-card {
  /* 自定义卡片样式 */
}

.map3d-footer {
  background: var(--your-bg-color);
}

.debug-panel {
  background: var(--bg-elevated);
  color: var(--text-secondary);
}
```

## 🌟 扩展能力

- **自定义 Marker**: 可通过 `custom-marker` 样式修改 MapLibre 的 marker
- **自定义地球纹理**: Mars3D 的球体材质可修改为贴图
- **数据绑定**: 可通过 props/reactive 数据驱动地图更新
- **组合布局**: 可与图表、表格等组件组合使用

完整的示例代码请参考项目中的演示页面或使用 Storybook 查看交互式演示。</p>