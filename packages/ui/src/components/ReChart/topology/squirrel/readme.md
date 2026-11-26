# 松鼠 SVG 动作

依据用户提供的棕松鼠侧身参考图进行矢量重绘，透明背景；大尾巴、圆润脸部、乳白腹部和四肢均由可编辑路径组成。没有嵌入 PNG、图片链接或 SVG 滤镜。

## 资源

`svg/` 中包含 12 个独立动作 SVG、1 个动画 SVG 和 1 个符号表：

| 文件 | 动作 |
| --- | --- |
| `run-01.svg` — `run-08.svg` | 落地、承重、蹬伸、腾空、前伸、落爪、收腿、回摆 |
| `idle.svg` | 停靠等待 |
| `pickup.svg` | 低头叼取 |
| `spit.svg` | 抬头吐出 |
| `blink.svg` | 停靠眨眼 |
| `run-animated.svg` | 八帧奔跑，单帧 75ms，循环 600ms |
| `sprite.svg` | 12 个可复用的 `symbol`，id 为 `squirrel-<动作名>` |

在 template 文档应用打开 `/template/squirrel`，可查看放大动画、实际拓扑搬运和逐帧动作，也可逐个下载 SVG。

## 源码和导出

`artwork.ts` 是唯一源稿，定义分件路径和各帧关节位置。每个奔跑帧有独立的四肢轮廓、身体起伏、头部角度和尾巴角度。`SquirrelFrames.vue` 在 SVG 内复用这些源稿，通过离散 SMIL 帧切换播放，使用 Vue `useId` 隔离不同实例的引用。

修改源稿或 koi 动物配色令牌后，在仓库根目录执行（Node 22.18+，支持原生 TypeScript 类型剥离）：

```sh
node packages/ui/src/components/ReChart/topology/squirrel/export.mjs
```

导出器从 `packages/theme/src/styles/tokens.css` 读取 `--critter-*` 令牌，把配色写进独立 SVG，使 SVG 脱离应用也能直接显示。应用内仍引用系统令牌。

```vue
<script setup lang="ts">
// 同目录 Vue 文件中使用；宿主可复制导出的 SVG 到自己的资源目录。
import animatedSquirrel from './svg/run-animated.svg?url'
</script>
<template>
  <img :src="animatedSquirrel" alt="奔跑的棕松鼠" width="284" height="208" />
</template>
```

包内使用相对导入 SVG；宿主请按自己配置的资源别名引用，或直接使用已安装的 `ReRouterTopology`。`@repo/ui` 的公共组件导出不依赖上述深路径示例。

## 拓扑时间线

| 周期位置 | 松鼠动作 | 数据包 |
| --- | --- | --- |
| 0—40% | 奔跑到目标 | 叼来源色 |
| 40—46% | 抬头吐出 | 来源包向前移并淡出 |
| 46—50% | 低头叼取 | 换取目标色 |
| 50—90% | 转身返回 | 叼目标色 |
| 90—96% | 抬头吐出 | 目标包向前移并淡出 |
| 96—100% | 低头叼取 | 准备下一轮 |

往返、动作帧、数据包共用 SVG 时间线，离屏和标签页隐藏时一起暂停。系统减少动态效果时拓扑隐藏搬运形象；独立动画 SVG 改为显示静态等待姿态。多入口、多实例的帧和引用互不覆盖。动画仅表示活动线路，不代替后端请求状态。

拓扑可通过 `motion` 配置 `courierScale`（整体大小）、`packetScale`（嘴部物件，默认1.8倍）、`duration`（往返周期）和 `runDuration`（八帧奔跑循环）。完整参数见 [公共拓扑组件](../readme.md)。模板 `/template/squirrel` 提供四个滑块和恢复默认，直接调节真实组件。独立导出的 run-animated.svg 固定为 0.6 秒循环，不受 Vue 配置影响。
