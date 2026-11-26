<script setup lang="ts">
import type { TopologyEdge, TopologyNode } from '../types'
defineProps<{
  path: string; duration: number; begin: string; facing: number
  source: TopologyNode; target: TopologyNode; edge: TopologyEdge
  sourceColor: string; targetColor: string
}>()
</script>

<template>
  <!-- 往返共用同一条路径；停靠的 10% 时间用于吐出并换取另一端的数据。 -->
  <g class="topology-courier" :data-source="source.id" :data-target="target.id">
    <animateMotion :path="path" :dur="`${duration}s`" :begin="begin" keyPoints="0;1;1;0;0" keyTimes="0;.4;.5;.9;1" calcMode="linear" repeatCount="indefinite" />
    <g :transform="`scale(${facing} 1)`">
      <animateTransform attributeName="transform" type="scale" :values="`${facing} 1;${-facing} 1;${facing} 1`" keyTimes="0;.5;1" calcMode="discrete" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
      <slot name="courier" :source="source" :target="target" :edge="edge">
        <g class="topology-courier__squirrel">
          <!-- 尾根连接臀部，外沿以细毛簇收束；小尺寸仍保留红松鼠侧影。 -->
          <g class="topology-courier__tail">
            <path class="topology-courier__tail-base" d="M-8 3C-16 2-18-4-20-9C-25-17-31-21-29-28L-27-26-27-31-24-29-22-33-20-30-17-32-15-29-12-29-11-26-8-25C-5-18-11-13-14-12C-18-10-15-5-8-3Z" />
            <path class="topology-courier__tail-light" d="M-10-22C-11-30-23-30-25-24C-23-18-16-18-16-13C-13-14-7-17-10-22Z" />
            <path class="topology-courier__tail-detail" d="M-13-24q-5-4-9-1m8 4q-4-3-7-1m4 5-3-1M-12-8q-6-1-7-7" />
          </g>
          <g class="topology-courier__legs topology-courier__legs--far">
            <path class="topology-courier__leg topology-courier__leg--rear-far" d="M-8 0q-5 4-1 7l4 2 1 3h-9l-2-2 2-5Z" />
            <path class="topology-courier__leg topology-courier__leg--front-far" d="M6-1 8 7l5 3-1 2H6L3 4Z" />
          </g>
          <path class="topology-courier__fur" d="M-13 1C-16-7-9-12-3-10L4-8 9-10 12-6 10 1C5 7-6 7-13 1Z" />
          <path class="topology-courier__belly" d="M-5 2Q4 5 9-3L11-1C8 7-2 6-7 3Z" />
          <path class="topology-courier__haunch" d="M-11-5C-16-2-12 5-7 6L-4 9l-1 3h-10l-1-2 5-2-3-5Z" />
          <path class="topology-courier__fur" d="M6-9 6-18 8-22 10-19 11-13 13-16 15-19 16-15 15-10C19-9 19-4 18-3L22-1 22 1 17 3 10 1 6-4Z" />
          <path class="topology-courier__ear" d="m8-18 1 5 1-1-1-5Zm6 5 1-3v5Z" />
          <path class="topology-courier__cheek" d="M13-2q3-3 6 0l3 2-6 2-4-2Z" />
          <ellipse class="topology-courier__ink" cx="16" cy="-6" rx="1.2" ry="1.6" transform="rotate(-15 16 -6)" />
          <circle class="topology-courier__shine" cx="16.3" cy="-6.6" r=".4" />
          <path class="topology-courier__ink" d="m21-1 2 1-1 1-1-1Z" />
          <path class="topology-courier__whiskers" d="m19 1 4 1m-5 0 4 2" />
          <path class="topology-courier__leg topology-courier__leg--rear-near" d="M-10 1q-4 5 2 7l3 2v2h-10l-1-2 5-2-3-4Z" />
          <path class="topology-courier__leg topology-courier__leg--front-near" d="M7-1 9 7l6 3-1 2H8L4 4Z" />
          <path class="topology-courier__fur-detail" d="m-9-7 3 1m1-2 3 1m-8 3 3 1m15-3 1 2" />
        </g>
      </slot>
      <g class="topology-courier__payload" :style="{ color: sourceColor }" data-direction="outbound">
        <animate attributeName="opacity" values="1;1;0;0;1" keyTimes="0;.4;.48;.99;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <animateTransform attributeName="transform" type="translate" values="0 0;0 0;16 0;16 0;0 0" keyTimes="0;.4;.48;.99;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <slot name="packet" direction="outbound" :color="sourceColor" :source="source" :target="target" :edge="edge"><rect x="22" y="0" width="7" height="5" rx="1.5" /><path d="m23 1 2.5 2L28 1" /></slot>
      </g>
      <g class="topology-courier__payload" :style="{ color: targetColor }" data-direction="return" opacity="0">
        <animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.49;.5;.9;.98;1" calcMode="linear" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <animateTransform attributeName="transform" type="translate" values="0 0;0 0;16 0;16 0" keyTimes="0;.9;.98;1" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
        <slot name="packet" direction="return" :color="targetColor" :source="source" :target="target" :edge="edge"><rect x="22" y="0" width="7" height="5" rx="1.5" /><path d="m23 1 2.5 2L28 1" /></slot>
      </g>
    </g>
  </g>
</template>

<style scoped>
.topology-courier__fur, .topology-courier__leg { fill: var(--critter-squirrel-fur); }
.topology-courier__haunch, .topology-courier__tail-base { fill: var(--critter-squirrel-shadow); }
.topology-courier__belly, .topology-courier__cheek { fill: var(--critter-squirrel-cream); }
.topology-courier__shine { fill: var(--critter-paper); }
.topology-courier__tail-light { fill: var(--critter-squirrel-fur); }
.topology-courier__ink { fill: var(--critter-ink); }
.topology-courier__ear { fill: var(--critter-squirrel-shadow); }
.topology-courier__tail-detail, .topology-courier__fur-detail { fill: none; stroke: var(--critter-squirrel-light); stroke-width: .65; stroke-linecap: round; }
.topology-courier__whiskers { fill: none; stroke: var(--critter-squirrel-shadow); stroke-width: .45; stroke-linecap: round; }
.topology-courier__legs--far { opacity: .65; }
.topology-courier__leg { transform-box: fill-box; transform-origin: 45% 0; animation: courier-run .26s ease-in-out infinite alternate; }
.topology-courier__leg--rear-near, .topology-courier__leg--front-far { animation-delay: -.26s; }
.topology-courier__squirrel { animation: courier-bounce .28s ease-in-out infinite alternate; }
@keyframes courier-run { from { transform: translateX(-1px) rotate(-28deg); } to { transform: translateX(1px) rotate(22deg); } }
@keyframes courier-bounce { from { transform: translateY(0); } to { transform: translateY(-1.8px); } }
.topology-courier__payload rect { fill: currentColor; stroke: var(--bg-container); stroke-width: .8; }
.topology-courier__payload path { fill: none; stroke: var(--critter-paper); stroke-width: .6; }
.topology-courier__tail { transform-box: view-box; transform-origin: -6px 3px; animation: courier-tail .42s ease-in-out infinite alternate; }
@keyframes courier-tail { from { transform: rotate(9deg); } to { transform: rotate(-15deg); } }
@media (prefers-reduced-motion: reduce) { .topology-courier { display: none; } }
</style>
