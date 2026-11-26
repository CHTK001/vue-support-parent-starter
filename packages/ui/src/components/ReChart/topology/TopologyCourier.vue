<script setup lang="ts">
import type { TopologyEdge, TopologyNode } from '../types'
import SquirrelFrames from './squirrel/SquirrelFrames.vue'
import TopologyPacket from './TopologyPacket.vue'
withDefaults(defineProps<{
  path: string; duration: number; begin: string; facing: number
  source: TopologyNode; target: TopologyNode; edge: TopologyEdge
  sourceColor: string; targetColor: string
  courierScale?: number; packetScale?: number; runDuration?: number
}>(), { courierScale: 1, packetScale: 1.8, runDuration: 0.6 })
</script>

<template>
  <g class="topology-courier" :data-source="source.id" :data-target="target.id">
    <animateMotion :path="path" :dur="`${duration}s`" :begin="begin" keyPoints="0;1;1;0;0" keyTimes="0;.4;.5;.9;1" calcMode="linear" repeatCount="indefinite" />
    <g class="topology-courier__scale" :transform="`scale(${courierScale})`">
    <g :transform="`scale(${facing} 1)`">
      <!-- 吐出、叼取完成后再转身，停靠时不继续原地跑。 -->
      <animateTransform attributeName="transform" type="scale" :values="`${facing} 1;${-facing} 1;${facing} 1`" keyTimes="0;.5;1" calcMode="discrete" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
      <slot name="courier" :source="source" :target="target" :edge="edge" :scale="courierScale" :run-duration="runDuration"><SquirrelFrames :duration="duration" :begin="begin" :run-duration="runDuration" /></slot>
      <g class="topology-courier__payload" :style="{ color: sourceColor }" data-direction="outbound">
        <animate attributeName="opacity" values="1;1;0;0;1" keyTimes="0;.4;.46;.99;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <animateTransform attributeName="transform" type="translate" values="0 0;0 0;16 0;16 0;0 0" keyTimes="0;.4;.46;.99;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <g class="topology-courier__packet-scale" :transform="`translate(27 -1.5) scale(${packetScale}) translate(-27 1.5)`">
          <slot name="packet" direction="outbound" :color="sourceColor" :source="source" :target="target" :edge="edge" :scale="packetScale"><TopologyPacket /></slot>
        </g>
      </g>
      <g class="topology-courier__payload" :style="{ color: targetColor }" data-direction="return" opacity="0">
        <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.46;.5;.9;.96;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <animateTransform attributeName="transform" type="translate" values="0 0;0 0;16 0;16 0" keyTimes="0;.9;.96;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <g class="topology-courier__packet-scale" :transform="`translate(27 -1.5) scale(${packetScale}) translate(-27 1.5)`">
          <slot name="packet" direction="return" :color="targetColor" :source="source" :target="target" :edge="edge" :scale="packetScale"><TopologyPacket /></slot>
        </g>
      </g>
    </g>
    </g>
  </g>
</template>

<style scoped>
@media (prefers-reduced-motion: reduce) { .topology-courier { display: none; } }
</style>
