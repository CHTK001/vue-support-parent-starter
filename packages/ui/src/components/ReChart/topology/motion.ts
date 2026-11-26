import type { TopologyMotionOptions } from '../types'

const bounded = (value: number | undefined, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/** 保持 SVG 时间和缩放有效；缺省配置兼容原有 7 秒往返。 */
export function resolveTopologyMotion(motion?: TopologyMotionOptions) {
  return {
    enabled: motion?.enabled !== false,
    duration: bounded(motion?.duration, 7, 4, 30),
    courierScale: bounded(motion?.courierScale, 1, 0.5, 2),
    packetScale: bounded(motion?.packetScale, 1.8, 0.5, 3),
    runDuration: bounded(motion?.runDuration, 0.6, 0.3, 2),
  }
}
