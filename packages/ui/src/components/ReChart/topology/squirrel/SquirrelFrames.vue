<script setup lang="ts">
import { computed, useId } from 'vue'
import { body, tail, head, poses, openMouth, closedEye, runFrameSeconds } from './artwork'
const props = defineProps<{ duration: number; begin: string; runDuration?: number }>()
const id = `squirrel-${useId().replace(/[^\w-]/g, '')}`
const cycle = computed(() => props.runDuration ?? runFrameSeconds * 8)
const timing = (index: number) => {
  const times = [...new Set([0, index / 8, (index + 1) / 8, 1])].sort((a, b) => a - b)
  return { times: times.join(';'), values: times.map(t => t >= index / 8 && t < (index + 1) / 8 ? 1 : 0).join(';') }
}
</script>

<template>
  <g class="topology-courier__squirrel" data-artwork="reference-vector" transform="translate(-34 -36) scale(.255)">
    <defs>
      <g v-for="(part, name) in { body, tail, head, openMouth, closedEye }" :id="`${id}-${name}`" :key="name">
        <component :is="mark.tag" v-for="(mark, index) in part" :key="index" v-bind="mark.attrs" />
      </g>
      <g v-for="pose in poses" :id="`${id}-${pose.name}`" :key="pose.name" :data-pose-source="pose.name">
        <g :transform="`translate(0 ${pose.lift}) rotate(${pose.tilt} 140 135)`">
          <use class="topology-courier__tail" :href="`#${id}-tail`" :transform="`rotate(${pose.tail} 91 139)`" />
          <g v-for="leg in [0, 1]" :key="leg" class="topology-courier__leg" :data-limb="leg === 0 ? 'rear-far' : 'front-far'"><component :is="mark.tag" v-for="(mark, i) in pose.legs[leg]" :key="i" v-bind="mark.attrs" /></g>
          <use :href="`#${id}-body`" />
          <g :transform="`rotate(${pose.head} 185 126)`"><use :href="`#${id}-head`" /><use v-if="pose.mouth !== 'closed'" :href="`#${id}-openMouth`" /><g v-if="pose.blink"><ellipse cx="218" cy="107" rx="7" ry="9" fill="var(--critter-squirrel-light)" /><use :href="`#${id}-closedEye`" /></g></g>
          <g v-for="leg in [2, 3]" :key="leg" class="topology-courier__leg" :data-limb="leg === 2 ? 'rear-near' : 'front-near'"><component :is="mark.tag" v-for="(mark, i) in pose.legs[leg]" :key="i" v-bind="mark.attrs" /></g>
        </g>
      </g>
    </defs>
    <g data-action="run">
      <animate attributeName="opacity" values="1;0;1;0;1" keyTimes="0;.4;.5;.9;1" calcMode="discrete" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" />
      <use v-for="(pose, index) in poses.slice(0, 8)" :key="pose.name" :href="`#${id}-${pose.name}`" :data-frame="pose.name" :opacity="index === 0 ? 1 : 0">
        <animate attributeName="opacity" :values="timing(index).values" :keyTimes="timing(index).times" calcMode="discrete" :dur="`${cycle}s`" :begin="begin" repeatCount="indefinite" />
      </use>
    </g>
    <use :href="`#${id}-spit`" data-action="spit" opacity="0"><animate attributeName="opacity" values="0;1;0;1;0;0" keyTimes="0;.4;.46;.9;.96;1" calcMode="discrete" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" /></use>
    <use :href="`#${id}-pickup`" data-action="pickup" opacity="0"><animate attributeName="opacity" values="0;1;0;1;0" keyTimes="0;.46;.5;.96;1" calcMode="discrete" :dur="`${duration}s`" :begin="begin" repeatCount="indefinite" /></use>
  </g>
</template>
