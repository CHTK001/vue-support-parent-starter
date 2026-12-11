<template>
  <span ref="hostRef" class="liquid-logo" :class="{ 'is-live': live }">
    <img
      ref="imgRef"
      class="liquid-logo__image"
      :src="src"
      :alt="alt"
      :style="{ objectFit: fit }"
      draggable="false"
      @load="onImageLoad"
    />
    <canvas ref="canvasRef" class="liquid-logo__canvas" aria-hidden="true"></canvas>
  </span>
</template>

<script lang="ts" setup>
/**
 * LiquidLogo —— 会起水纹的品牌 Logo。
 *
 * <p>把 Logo 画进一张纹理；GPU 用两张 ping-pong 波高图记录波面：指针划过的线段
 * 往波高图里压一道痕迹，下一帧痕迹向四周传播，显示时按波面斜率挪动取样坐标，
 * 于是 Logo 边缘被水纹轻轻拨弯，手停下波纹还会往外走一段再慢慢平静。</p>
 *
 * <p>WebGL2 / 浮点渲染目标不可用、纹理跨域、或系统偏好减少动态效果时，
 * 自动退回普通 &lt;img&gt;（波纹层不显示，Logo 照常可见）。</p>
 */
import { onBeforeUnmount, onMounted, ref } from "vue";

const props = withDefaults(
  defineProps<{
    src: string;
    alt?: string;
    /** 折射强度，1 为默认 */
    strength?: number;
    /** 指针划过的波纹半径（UV 比例） */
    radius?: number;
    /** 与 <img> 的 object-fit 一致：Logo 比例与方框不同时决定填充方式 */
    fit?: "contain" | "cover";
  }>(),
  { alt: "", strength: 1, radius: 0.16, fit: "contain" },
);

/** 波高图分辨率：Logo 本身只有几十像素，128 足够 */
const SIM = 128;
/** 停顿多久后停止渲染（此时波纹已基本平息） */
const IDLE_MS = 4500;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_WAVE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uState;
uniform vec2 uTexel;
uniform vec2 uFrom;
uniform vec2 uTo;
uniform float uRadius;
uniform float uBrush;
void main() {
  float current = texture(uState, vUv).r;
  float previous = texture(uState, vUv).g;
  float neighbors =
    texture(uState, vUv + vec2(uTexel.x, 0.0)).r +
    texture(uState, vUv - vec2(uTexel.x, 0.0)).r +
    texture(uState, vUv + vec2(0.0, uTexel.y)).r +
    texture(uState, vUv - vec2(0.0, uTexel.y)).r;
  float next = (neighbors * 0.5 - previous) * 0.984;
  if (uBrush > 0.0001) {
    vec2 ab = uTo - uFrom;
    float t = clamp(dot(vUv - uFrom, ab) / max(dot(ab, ab), 0.000001), 0.0, 1.0);
    float distanceToStroke = length(vUv - uFrom - ab * t);
    next += exp(-pow(distanceToStroke / max(uRadius, 0.0001), 2.0) * 3.0) * uBrush;
  }
  next = clamp(next, -1.0, 1.0);
  outColor = vec4(next, current, 0.0, 1.0);
}`;

const FRAG_POSTER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uState;
uniform sampler2D uPoster;
uniform vec2 uTexel;
uniform float uStrength;
void main() {
  float left = texture(uState, vUv - vec2(uTexel.x, 0.0)).r;
  float right = texture(uState, vUv + vec2(uTexel.x, 0.0)).r;
  float down = texture(uState, vUv - vec2(0.0, uTexel.y)).r;
  float up = texture(uState, vUv + vec2(0.0, uTexel.y)).r;
  vec2 slope = vec2(right - left, up - down);
  // 位移量按 UV 比例算，太大会把 Logo 撕成花屏，上限 0.08
  vec2 offset = slope * (1.6 * uStrength);
  float over = length(offset) / 0.08;
  if (over > 1.0) offset /= over;
  vec2 spread = offset * 0.35;
  vec2 limit = vec2(0.001);
  vec4 color = texture(uPoster, clamp(vUv - offset, limit, 1.0 - limit));
  color.r = texture(uPoster, clamp(vUv - offset + spread, limit, 1.0 - limit)).r;
  color.b = texture(uPoster, clamp(vUv - offset - spread, limit, 1.0 - limit)).b;
  float shade = clamp(1.0 + dot(slope, vec2(-0.4, 0.4)) * 1.6 * uStrength, 0.82, 1.2);
  outColor = vec4(color.rgb * shade, color.a);
}`;

interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
}

interface Stroke {
  from: [number, number];
  to: [number, number];
  brush: number;
}

const hostRef = ref<HTMLSpanElement | null>(null);
const imgRef = ref<HTMLImageElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const live = ref(false);

let gl: WebGL2RenderingContext | null = null;
let waveProgram: WebGLProgram | null = null;
let posterProgram: WebGLProgram | null = null;
let waveUniforms: Record<string, WebGLUniformLocation | null> = {};
let posterUniforms: Record<string, WebGLUniformLocation | null> = {};
let targets: [Target, Target] | null = null;
let readIndex = 0;
let posterTexture: WebGLTexture | null = null;
let frameId = 0;
let pending: Stroke | null = null;
let lastStrokeAt = 0;
let previousUv: [number, number] | null = null;
let observer: ResizeObserver | null = null;
let hintTimer = 0;
let destroyed = false;
/** 环境不支持（无 WebGL2 / 浮点目标 / 减少动态）后不再重试 */
let unsupported = false;
/** 记录因跨域等原因失败过的地址：换图时允许重试一次 */
let failedSrc = "";

function compile(type: number, source: string): WebGLShader | null {
  if (!gl) return null;
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("[LiquidLogo] shader 编译失败", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function link(vertexSource: string, fragmentSource: string): WebGLProgram | null {
  if (!gl) return null;
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("[LiquidLogo] program 链接失败", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function uniformsOf(program: WebGLProgram, names: string[]): Record<string, WebGLUniformLocation | null> {
  const result: Record<string, WebGLUniformLocation | null> = {};
  if (!gl) return result;
  names.forEach((name) => {
    result[name] = gl!.getUniformLocation(program, name);
  });
  return result;
}

function createTarget(): Target | null {
  if (!gl) return null;
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, SIM, SIM, 0, gl.RG, gl.HALF_FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) {
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(framebuffer);
    return null;
  }
  return { texture, framebuffer };
}

/** 把 Logo 画进离屏画布，作为海报纹理（位图按 contain 不裁切；SVG 直接铺满方框，避免 viewBox 被二次缩放） */
function buildPoster(image: HTMLImageElement, src: string): HTMLCanvasElement | null {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const isSvg = /\.svg(?:[?#]|$)/i.test(src) || /^data:image\/svg\+xml/i.test(src);
  const iw = image.naturalWidth || 0;
  const ih = image.naturalHeight || 0;
  if (isSvg || !iw || !ih) {
    ctx.drawImage(image, 0, 0, size, size);
    return canvas;
  }
  const scale = Math.min(size / iw, size / ih);
  const width = iw * scale;
  const height = ih * scale;
  ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return canvas;
}

function uploadPoster(canvas: HTMLCanvasElement): boolean {
  if (!gl) return false;
  if (posterTexture) {
    gl.deleteTexture(posterTexture);
    posterTexture = null;
  }
  const texture = gl.createTexture();
  if (!texture) return false;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  } catch (error) {
    // 跨域 Logo（无 CORS 头）会污染画布，这里退回普通 img
    console.warn("[LiquidLogo] 纹理上传失败，退回静态 Logo", error);
    gl.deleteTexture(texture);
    return false;
  } finally {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  posterTexture = texture;
  return true;
}

function simulate(stroke: Stroke | null) {
  if (!gl || !waveProgram || !targets) return;
  const read = targets[readIndex];
  const write = targets[1 - readIndex];
  gl.useProgram(waveProgram);
  gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
  gl.viewport(0, 0, SIM, SIM);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, read.texture);
  gl.uniform1i(waveUniforms.uState, 0);
  gl.uniform2f(waveUniforms.uTexel, 1 / SIM, 1 / SIM);
  gl.uniform2f(waveUniforms.uFrom, stroke ? stroke.from[0] : 0, stroke ? stroke.from[1] : 0);
  gl.uniform2f(waveUniforms.uTo, stroke ? stroke.to[0] : 0, stroke ? stroke.to[1] : 0);
  gl.uniform1f(waveUniforms.uRadius, props.radius);
  gl.uniform1f(waveUniforms.uBrush, stroke ? stroke.brush : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  readIndex = 1 - readIndex;
}

function drawPoster() {
  if (!gl || !posterProgram || !targets || !posterTexture || !canvasRef.value) return;
  const canvas = canvasRef.value;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(posterProgram);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, targets[readIndex].texture);
  gl.uniform1i(posterUniforms.uState, 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, posterTexture);
  gl.uniform1i(posterUniforms.uPoster, 1);
  gl.uniform2f(posterUniforms.uTexel, 1 / SIM, 1 / SIM);
  gl.uniform1f(posterUniforms.uStrength, props.strength);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function frame() {
  frameId = 0;
  if (destroyed) return;
  simulate(pending);
  pending = null;
  drawPoster();
  if (!live.value) live.value = true;
  if (performance.now() - lastStrokeAt < IDLE_MS) {
    frameId = requestAnimationFrame(frame);
  }
}

function kick() {
  lastStrokeAt = performance.now();
  if (!frameId && !destroyed) frameId = requestAnimationFrame(frame);
}

function resize() {
  const host = hostRef.value;
  const canvas = canvasRef.value;
  if (!host || !canvas || !gl) return;
  const rect = host.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(rect.width * ratio));
  const height = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  if (live.value) kick();
}

function pointerUv(event: PointerEvent): [number, number] | null {
  const host = hostRef.value;
  if (!host) return null;
  const rect = host.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const x = (event.clientX - rect.left) / rect.width;
  const y = 1 - (event.clientY - rect.top) / rect.height;
  return [Math.min(Math.max(x, 0), 1), Math.min(Math.max(y, 0), 1)];
}

function queueStroke(from: [number, number], to: [number, number], brush: number) {
  if (pending) {
    pending.to = to;
    pending.brush = Math.max(pending.brush, brush);
  } else {
    pending = { from, to, brush };
  }
  kick();
}

function onPointerMove(event: PointerEvent) {
  if (!live.value) return;
  const uv = pointerUv(event);
  if (!uv) return;
  if (previousUv) queueStroke(previousUv, uv, 0.42);
  previousUv = uv;
}

function onPointerDown(event: PointerEvent) {
  if (!live.value) return;
  const uv = pointerUv(event);
  if (!uv) return;
  previousUv = uv;
  queueStroke(uv, uv, 1);
}

function onPointerLeave() {
  previousUv = null;
}

function onVisibilityChange() {
  if (document.hidden) {
    if (frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  } else if (live.value) {
    kick();
  }
}

/** WebGL 上下文丢失：退回静态 Logo，避免显示空白 */
function onContextLost(event: Event) {
  event.preventDefault();
  teardown();
}

function start() {
  if (destroyed || gl || unsupported) return;
  const canvas = canvasRef.value;
  const image = imgRef.value;
  if (!canvas || !image) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    unsupported = true;
    return;
  }

  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    depth: false,
    stencil: false,
    // 停帧后要保留最后一帧（否则部分浏览器会显示为空白）
    preserveDrawingBuffer: true,
  });
  if (!context) {
    unsupported = true;
    return;
  }
  if (!context.getExtension("EXT_color_buffer_float")) {
    unsupported = true;
    return;
  }
  gl = context;

  waveProgram = link(VERT, FRAG_WAVE);
  posterProgram = link(VERT, FRAG_POSTER);
  if (!waveProgram || !posterProgram) {
    markUnsupported();
    return;
  }
  waveUniforms = uniformsOf(waveProgram, ["uState", "uTexel", "uFrom", "uTo", "uRadius", "uBrush"]);
  posterUniforms = uniformsOf(posterProgram, ["uState", "uPoster", "uTexel", "uStrength"]);

  const first = createTarget();
  const second = createTarget();
  if (!first || !second) {
    markUnsupported();
    return;
  }
  targets = [first, second];
  readIndex = 0;

  const poster = buildPoster(image, props.src);
  if (!poster || !uploadPoster(poster)) {
    failTexture();
    return;
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  resize();
  // 先画一帧静态画面，成功后才隐藏原始 img
  simulate(null);
  drawPoster();
  live.value = true;
  lastStrokeAt = performance.now();
  frameId = requestAnimationFrame(frame);

  canvas.addEventListener("webglcontextlost", onContextLost, false);

  // 一次性提示波纹，让用户知道这里可以划
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => {
    if (destroyed || !live.value) return;
    queueStroke([0.5, 0.5], [0.5, 0.5], 0.5);
  }, 420);

  document.addEventListener("visibilitychange", onVisibilityChange);
}

function prepare() {
  const host = hostRef.value;
  if (!host || destroyed || unsupported) return;
  if (failedSrc && failedSrc === props.src) return;
  const rect = host.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return;
  start();
}

/** 图片加载完成：未启动则初始化，已启动则换纹理 */
function onImageLoad() {
  if (unsupported) return;
  // 同一地址曾因跨域污染失败过就不再重试；换图才重试
  if (failedSrc && failedSrc === props.src) return;
  if (failedSrc) failedSrc = "";
  if (gl) refreshPoster();
  else prepare();
}

/** 纹理上传失败（跨域污染等）：退回静态 Logo，换图后允许再试 */
function failTexture() {
  failedSrc = props.src;
  teardown();
}

function markUnsupported() {
  unsupported = true;
  teardown();
}

/** Logo 地址变化时重建海报纹理（画布与波高图无需重建） */
function refreshPoster() {
  const image = imgRef.value;
  if (!gl || !image) return;
  const poster = buildPoster(image, props.src);
  if (!poster || !uploadPoster(poster)) {
    failTexture();
    return;
  }
  kick();
}

function teardown() {
  if (frameId) {
    cancelAnimationFrame(frameId);
    frameId = 0;
  }
  window.clearTimeout(hintTimer);
  hintTimer = 0;
  document.removeEventListener("visibilitychange", onVisibilityChange);
  canvasRef.value?.removeEventListener("webglcontextlost", onContextLost);
  if (gl) {
    if (targets) targets.forEach((target) => {
      gl!.deleteFramebuffer(target.framebuffer);
      gl!.deleteTexture(target.texture);
    });
    if (posterTexture) gl.deleteTexture(posterTexture);
    if (waveProgram) gl.deleteProgram(waveProgram);
    if (posterProgram) gl.deleteProgram(posterProgram);
  }
  targets = null;
  posterTexture = null;
  waveProgram = null;
  posterProgram = null;
  gl = null;
  live.value = false;
  pending = null;
  previousUv = null;
}

onMounted(() => {
  const host = hostRef.value;
  if (!host) return;
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointerleave", onPointerLeave);
  observer = new ResizeObserver(() => {
    if (!live.value) prepare();
    else resize();
  });
  observer.observe(host);
  if (imgRef.value?.complete) prepare();
});

onBeforeUnmount(() => {
  destroyed = true;
  const host = hostRef.value;
  if (host) {
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerdown", onPointerDown);
    host.removeEventListener("pointerleave", onPointerLeave);
  }
  observer?.disconnect();
  observer = null;
  teardown();
});
</script>

<style scoped>
.liquid-logo {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  line-height: 0;
}

.liquid-logo__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: inherit;
  transition: opacity 0.2s var(--ease-out);
}

.liquid-logo.is-live .liquid-logo__image {
  opacity: 0;
}

.liquid-logo__canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  opacity: 0;
  transition: opacity 0.2s var(--ease-out);
  pointer-events: none;
}

.liquid-logo.is-live .liquid-logo__canvas {
  opacity: 1;
}
</style>
