<template>
  <div class="login-backdrop" :data-variant="variant" aria-hidden="true">
    <span class="login-backdrop__wash"></span>
    <span v-for="i in variant === 'voxel' ? 6 : 3" :key="i" class="login-backdrop__shape" :style="{ '--shape-index': i }"></span>
  </div>
</template>
<script setup lang="ts">
defineProps<{ variant: string }>();
</script>
<style scoped>
.login-backdrop { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.login-backdrop__wash { position: absolute; inset: 0; background: radial-gradient(ellipse at 14% 20%, var(--el-color-primary-light-9), transparent 55%); }
.login-backdrop__shape { position: absolute; left: calc(var(--shape-index) * 27% - 18%); top: calc(var(--shape-index) * 23% - 14%); width: clamp(120px, 18vw, 300px); aspect-ratio: 1; border: 1px solid var(--el-color-primary-light-8); border-radius: 50%; opacity: .7; }
[data-variant="bubble"] .login-backdrop__shape { background: radial-gradient(circle at 30% 30%, var(--el-bg-color), var(--el-color-primary-light-8)); box-shadow: var(--shadow-lg); animation: login-drift 14s ease-in-out infinite alternate; animation-delay: calc(var(--shape-index) * -4s); }
[data-variant="glass"] .login-backdrop__wash { background: linear-gradient(125deg, var(--el-color-primary-light-8), var(--el-bg-color-page) 48%, var(--el-color-primary-light-9)); }
[data-variant="glass"] .login-backdrop__shape { border-radius: var(--radius-xl); background: var(--el-color-primary-light-7); transform: rotate(-25deg); opacity: .35; }
[data-variant="slide"] .login-backdrop__shape { width: 45vw; top: calc(var(--shape-index) * 26% - 30%); left: calc(var(--shape-index) * 32% - 42%); aspect-ratio: 3; border-radius: var(--radius-xl); transform: rotate(-28deg); background: var(--el-color-primary-light-9); }
[data-variant="voxel"] .login-backdrop__shape { width: clamp(60px, 8vw, 120px); left: calc(3% + var(--shape-index) * 13%); top: calc(12% + var(--shape-index) * 9%); border-radius: var(--radius-lg); background: linear-gradient(135deg, var(--el-color-primary-light-7), var(--el-color-primary-light-9)); box-shadow: var(--shadow-lg); transform: rotate(-22deg) skew(8deg, 8deg); }
[data-variant="voxel"] .login-backdrop__shape:nth-of-type(2n) { top: 68%; transform: rotate(24deg) skew(-8deg, -8deg); }
[data-variant="voxel"] .login-backdrop__shape::before { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--el-color-primary-light-8); transform: skewY(-38deg) scaleX(.35); transform-origin: left center; border: 1px solid var(--el-color-primary-light-7); }
[data-variant="voxel"] .login-backdrop__shape::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--el-color-primary-light-5); opacity: .4; transform: skewX(-38deg) scaleY(.35); transform-origin: top center; }
[data-variant="mono"] .login-backdrop__wash { background: var(--terminal-bg); }
[data-variant="mono"] .login-backdrop__shape, [data-variant="simple"] .login-backdrop__shape { display: none; }
[data-variant="simple"] .login-backdrop__wash { background: radial-gradient(var(--el-border-color) 1px, transparent 1px) 0 0 / 24px 24px; opacity: .55; }
[data-variant="card"] .login-backdrop__shape, [data-variant="split"] .login-backdrop__shape, [data-variant="splitReverse"] .login-backdrop__shape { display: none; }
@keyframes login-drift { to { transform: translate3d(18px, -24px, 0); } }
@media (prefers-reduced-motion: reduce) { .login-backdrop__shape { animation: none !important; } }
</style>
