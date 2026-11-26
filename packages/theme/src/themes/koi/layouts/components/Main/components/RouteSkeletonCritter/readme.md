# RouteSkeletonCritter 路由骨架屏小动物

koi 主布局加载期间的小鸟和熊猫。小鸟有头羽、分层翅羽、尾羽、腹部纹理、脚趾与眨眼，跳跃时加快扇翅。
熊猫把现有 `.rs-bone` 骨架条当作竹节，以背影抓住条块顶边；左右手脚错相抓握、蹬踏，身体分步向相邻骨架条攀爬。不生成额外竹子，不改骨架条本身。
绝对定位的小动物和尘粒不进入骨架内容流，避免底部分页随跳动发生高度抖动。

小鸟与熊猫的实时示例统一放在 `apps/vue-support-template-starter` 的
`/template/charts` 页面，不保存效果图文件。

## 使用

此组件由 koi 主布局内部使用，无独立包子路径，不安装到业务 app 的全局组件表。
维护该布局时可在 `Main/index.vue` 同级上下文中使用：

```vue
<script setup lang="ts">
import RouteSkeletonCritter from './components/RouteSkeletonCritter.vue'
</script>
<template>
  <div class="route-skeleton">
    <RouteSkeletonCritter animal="bird" :leaving="false" />
    <div class="rs-card">
      <span class="rs-bone rs-line" />
      <span class="rs-bone rs-line is-short" />
    </div>
  </div>
</template>
```

复用现有 Main 的 `.route-skeleton/.rs-card/.rs-bone` 样式；宿主须建立定位上下文、
确定可见尺寸，并提供 `.rs-bone` 作为落脚点。独立宿主至少使用
`position: relative; overflow: clip; contain: layout`，同时保留真实骨架条样式。
不要在业务页面深层 import 该布局组件以复制骨架；应通过现有主题布局加载能力使用。

| 参数 | 类型 | 默认值 / 说明 |
| --- | --- | --- |
| `animal` | `bird \| panda` | `bird` |
| `motion` | `hop \| climb` | 不传时 bird→hop，panda→climb |
| `leaving` | `boolean` | `false`；加载结束置 true，停止移动并播放离场 |

无公开事件、插槽或实例方法。装饰图形 `aria-hidden=true` 且 `pointer-events:none`，
不拦截页面操作。小鸟约 34×30px，熊猫 48×52px；颜色使用 koi / Element Plus 映射令牌。

## 动画与布局约束

- 位移使用 Web Animations API 的 transform；熊猫的抓握点来自真实骨架条矩形，优先攀到纵向相邻条块；手脚错相运动。
- 熊猫离场向上爬并淡出，小鸟起飞离场。
- 页面隐藏或 `prefers-reduced-motion: reduce` 时停止移动，卸载时释放动画、定时器与监听。
- 尘粒由 Vue 渲染并绝对定位，不能用缺少 scoped 属性的临时 DOM 插入 flex 内容流。
- 宿主尺寸变化后重新选择落点，底部高度不依赖动画位置。

模板页使用本地骨架示例。稳定性验收对 bird/panda 分别连续采样底部坐标、根高度和 scrollHeight；
该检查验证布局与动画，不代表实际路由接口加载时间。
