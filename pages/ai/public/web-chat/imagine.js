/**
 * Web 浏览器推理 · 文生图（MiniT2I Imagine）
 *
 * 模型：MiniT2I-B/16 Mean Flow，int8 量化 + WebGPU ONNX（约 314MB，MIT）。
 * 推理完全在浏览器本地完成：T5 分词 → 单次 ONNX 前向（图内 4 步 Mean Flow）
 * → CHW[-1,1] 转 RGB → Markdown 图片回显。
 *
 * 与其它 web-chat 脚本同一契约：
 *   export default function createClient(modelInfo) {
 *     return { load?, chat, dispose? }
 *   }
 *
 * 权重源（可用 js_path 查询参数覆盖）：
 *   /web-chat/imagine.js?model=https://hf-mirror.com/<repo>/resolve/main/
 *   /web-chat/imagine.js?model=cfahlgren1/MiniT2I-B-16-MF-compact-webgpu-int8
 *
 * 依赖：onnxruntime-web@1.22（CDN ESM，WebGPU 优先、WASM 兜底），
 * 首次加载会把 minit2i.onnx / minit2i.onnx.data / vocab.json 写入 Cache Storage。
 */

import { importFirst, lastUserText } from './_shared.js'
import { T5Tokenizer } from './_t5.js'

const IMAGE_SIZE = 512
const PROMPT_LENGTH = 256
const NOISE_SCALE = 2
const CACHE_NAME = 'minit2i-onnx-v2'
const FILES = ['minit2i.onnx', 'minit2i.onnx.data', 'vocab.json']
const ORT_VERSION = '1.22.0'
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`
const ORT_CANDIDATES = [
  `${ORT_BASE}ort.webgpu.bundle.min.mjs`,
  `https://unpkg.com/onnxruntime-web@${ORT_VERSION}/dist/ort.webgpu.bundle.min.mjs`,
]
const DEFAULT_MODEL_BASE =
  'https://hf-mirror.com/cfahlgren1/MiniT2I-B-16-MF-compact-webgpu-int8/resolve/main/'

/** 模型会话缓存：同一模型基址跨消息/跨实例复用 */
const sessionCache = new Map()
/** 正在加载的会话：并发消息共用同一次下载 */
const inflight = new Map()

/**
 * 解析脚本 URL 上的 ?model= 参数。
 *
 * 支持两种写法：完整基址（以 / 结尾最佳）或 Hugging Face 仓库 id。
 *
 * @returns {string} 模型文件基址
 */
function resolveModelBase() {
  let raw = ''
  try {
    const url = new URL(import.meta.url, (typeof location !== 'undefined' && location.href) || 'http://localhost/')
    raw = String(url.searchParams.get('model') || '').trim()
  } catch {
    raw = ''
  }
  if (!raw) return DEFAULT_MODEL_BASE
  if (raw.startsWith('/')) return raw.endsWith('/') ? raw : raw + '/'
  if (/^https?:\/\//i.test(raw)) return raw.endsWith('/') ? raw : raw + '/'
  return `https://hf-mirror.com/${raw.replace(/^\/+|\/+$/g, '')}/resolve/main/`
}

/**
 * 动态加载 onnxruntime-web（WebGPU bundle）。
 *
 * @returns {Promise<any>} ORT 命名空间
 */
let ortPromise = null
async function loadOrt() {
  if (!ortPromise) {
    ortPromise = importFirst(ORT_CANDIDATES)
      .then((mod) => {
        const ort = mod && mod.default ? mod.default : mod
        if (!ort || typeof ort.InferenceSession !== 'function') {
          throw new Error('onnxruntime-web 未导出 InferenceSession')
        }
        ort.env.wasm.numThreads = 1
        ort.env.wasm.wasmPaths = ORT_BASE
        ort.env.logLevel = 'error'
        return ort
      })
      .catch((e) => {
        ortPromise = null
        throw e
      })
  }
  return ortPromise
}

/** 打开模型缓存；隐私模式/配额异常时返回 null，不阻断下载 */
async function openCache() {
  try {
    for (const name of await caches.keys()) {
      if (name.startsWith('minit2i-onnx-') && name !== CACHE_NAME) {
        await caches.delete(name)
      }
    }
    return await caches.open(CACHE_NAME)
  } catch {
    return null
  }
}

/**
 * 读取文件大小：缓存命中读 content-length，否则 HEAD。
 *
 * @param {string} url 文件地址
 * @param {AbortSignal} [signal] 取消信号
 * @returns {Promise<number>} 字节数；未知时 0
 */
async function cachedSize(url, signal) {
  const cache = await openCache()
  const hit = cache ? await cache.match(url) : null
  if (hit) return Number(hit.headers.get('content-length') || 0)
  try {
    const head = await fetch(url, { method: 'HEAD', signal })
    if (!head.ok) return 0
    return Number(head.headers.get('content-length') || 0)
  } catch {
    return 0
  }
}

/**
 * 下载并缓存一个模型文件，边下边回报字节数。
 *
 * @param {string} url 文件地址
 * @param {(n:number)=>void} onBytes 已下载字节
 * @param {AbortSignal} [signal] 取消信号
 * @returns {Promise<Uint8Array>} 文件内容
 */
async function fetchCached(url, onBytes, signal) {
  const cache = await openCache()
  const hit = cache ? await cache.match(url) : null
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer())
    onBytes(bytes.length)
    return bytes
  }
  const res = await fetch(url, { signal })
  if (!res.ok || !res.body) {
    throw new Error(`模型下载失败：${url}（HTTP ${res.status}）`)
  }
  const expected = Number(res.headers.get('content-length') || 0)
  const reader = res.body.getReader()
  let buffer = new Uint8Array(expected || 1 << 20)
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (signal && signal.aborted) throw new Error('aborted')
    if (!value) continue
    if (length + value.length > buffer.length) {
      const grown = new Uint8Array(Math.max(buffer.length * 2, length + value.length))
      grown.set(buffer.subarray(0, length))
      buffer = grown
    }
    buffer.set(value, length)
    length += value.length
    onBytes(length)
  }
  const bytes = length === buffer.length ? buffer : buffer.slice(0, length)
  try {
    await cache?.put(url, new Response(bytes, {
      headers: { 'content-length': String(bytes.length) },
    }))
  } catch (e) {
    console.warn('[imagine] 模型缓存失败，下次会重新下载:', e)
  }
  return bytes
}

/**
 * 加载模型并创建 ORT 会话（进程内按模型基址缓存）。
 *
 * @param {(s:string)=>void} emit 状态输出
 * @param {AbortSignal} [signal] 取消信号
 * @returns {Promise<{ort:any, session:any, tokenizer:T5Tokenizer, ep:string, base:string}>}
 */
async function ensureSession(emit, signal) {
  const base = resolveModelBase()
  const cached = sessionCache.get(base)
  if (cached) {
    emit(`✅ 复用已加载模型（${cached.ep.toUpperCase()}）\n`)
    return cached
  }
  if (inflight.has(base)) {
    emit('⏳ 模型正在由其它消息加载，等待复用…\n')
    return inflight.get(base)
  }
  const task = (async () => {
    const ort = await loadOrt()
    const sizes = await Promise.all(FILES.map((f) => cachedSize(base + f, signal)))
    const total = sizes.reduce((a, b) => a + b, 0)
    const loaded = new Array(FILES.length).fill(0)
    let lastPercent = -1
    const report = () => {
      const sum = loaded.reduce((a, b) => a + b, 0)
      if (total > 0) {
        const percent = Math.min(100, Math.floor((sum * 100) / total))
        if (percent === lastPercent || (percent % 10 !== 0 && percent !== 100)) return
        lastPercent = percent
        emit(`⬇️ 下载模型 ${percent}%（${mb(sum)}/${mb(total)}）\n`)
      } else if (sum > 0 && (sum >> 25) !== (lastPercent >> 25)) {
        lastPercent = sum
        emit(`⬇️ 下载模型 ${mb(sum)}…\n`)
      }
    }
    emit('⬇️ 首次使用需下载约 314MB 模型，之后从浏览器缓存直接加载…\n')
    const [graph, weights, vocabBytes] = await Promise.all(
      FILES.map((f, i) => fetchCached(base + f, (n) => { loaded[i] = n; report() }, signal)),
    )
    if (signal && signal.aborted) throw new Error('aborted')
    const parsed = JSON.parse(new TextDecoder().decode(vocabBytes))
    if (!Array.isArray(parsed)) {
      throw new Error('vocab.json 格式不正确（期望 [piece, score] 数组）')
    }
    const tokenizer = new T5Tokenizer(parsed)
    const hasGpu = typeof navigator !== 'undefined' && !!navigator.gpu
    if (!hasGpu) emit('⚠️ 未检测到 WebGPU，回退 WASM；512×512 生成会明显变慢。\n')
    const providers = hasGpu ? ['webgpu', 'wasm'] : ['wasm']
    let session
    let ep = hasGpu ? 'webgpu' : 'wasm'
    try {
      session = await ort.InferenceSession.create(graph, {
        executionProviders: providers,
        externalData: [{ path: 'minit2i.onnx.data', data: weights }],
      })
    } catch (e) {
      if (!hasGpu) throw e
      emit('⚠️ WebGPU 会话创建失败，回退 WASM…\n')
      session = await ort.InferenceSession.create(graph, {
        executionProviders: ['wasm'],
        externalData: [{ path: 'minit2i.onnx.data', data: weights }],
      })
      ep = 'wasm'
    }
    const built = { ort, session, tokenizer, ep, base }
    sessionCache.set(base, built)
    emit(`✅ 模型就绪（${ep.toUpperCase()}）\n\n`)
    return built
  })().finally(() => inflight.delete(base))
  inflight.set(base, task)
  return task
}

/** 生成与 Imagine 一致的初始噪声（Box-Muller，scale=2） */
function gaussianNoise(seed) {
  let state = seed >>> 0
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = new Float32Array(3 * IMAGE_SIZE * IMAGE_SIZE)
  for (let i = 0; i < out.length; i += 2) {
    const radius = NOISE_SCALE * Math.sqrt(-2 * Math.log(1 - random()))
    const angle = 2 * Math.PI * random()
    out[i] = radius * Math.cos(angle)
    out[i + 1] = radius * Math.sin(angle)
  }
  return out
}

/** CHW[-1,1] → JPEG dataURL */
function toDataUrl(chw) {
  const plane = IMAGE_SIZE * IMAGE_SIZE
  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_SIZE
  canvas.height = IMAGE_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas 不可用')
  const img = ctx.createImageData(IMAGE_SIZE, IMAGE_SIZE)
  for (let p = 0; p < plane; p++) {
    for (let c = 0; c < 3; c++) {
      const v = Math.max(-1, Math.min(1, chw[c * plane + p])) * 127.5 + 128
      img.data[p * 4 + c] = Math.min(255, Math.floor(v))
    }
    img.data[p * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.92)
}

/** 32 位字符串哈希（给噪声种子增加提示词差异） */
function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 字节 → MB 文本 */
function mb(n) {
  return (n / (1024 * 1024)).toFixed(1) + 'MB'
}

/**
 * 创建 Web 推理客户端。
 *
 * @param {{id:string,name:string,jsPath:string,type?:string}} modelInfo 模型信息
 */
export default function createClient(modelInfo) {
  const name = (modelInfo && modelInfo.name) || 'Imagine'

  return {
    async load() {
      // 权重懒加载放在首帧 chat，便于把下载进度吐进会话
    },

    /**
     * 文生图。
     *
     * @param {Array<{role:string,content:string}>} messages 会话消息
     * @param {{onDelta?:(chunk:string)=>void, signal?:AbortSignal, files?:unknown[]}} opts 选项
     * @returns {Promise<string>} 结果全文（Markdown）
     */
    async chat(messages, opts = {}) {
      const onDelta = typeof opts.onDelta === 'function' ? opts.onDelta : null
      const signal = opts.signal
      const emit = (s) => { if (onDelta) onDelta(s) }
      const prompt = lastUserText(messages)
      if (!prompt) throw new Error('请输入文生图提示词。')
      if (prompt.length > 2000) throw new Error('提示词过长（最多 2000 字符）。')

      const built = await ensureSession(emit, signal)
      if (signal && signal.aborted) throw new Error('aborted')

      const { ids, mask } = built.tokenizer.encodePadded(prompt, PROMPT_LENGTH)
      const seed = (Date.now() ^ hash(prompt)) >>> 0
      const noise = gaussianNoise(seed)
      const feeds = {
        input_ids: new built.ort.Tensor('int64', ids, [1, PROMPT_LENGTH]),
        attention_mask: new built.ort.Tensor('int64', mask, [1, PROMPT_LENGTH]),
        noise: new built.ort.Tensor('float32', noise, [1, 3, IMAGE_SIZE, IMAGE_SIZE]),
      }
      emit(`🎨 生成中（${built.ep.toUpperCase()}，种子 ${seed}）…\n`)
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const results = await built.session.run(feeds)
      const outputName = (built.session.outputNames && built.session.outputNames[0]) || 'image'
      const tensor = results[outputName]
      if (!tensor || !tensor.data) {
        throw new Error('模型未返回图像张量')
      }
      const pixels = tensor.data
      try {
        if (signal && signal.aborted) throw new Error('aborted')
        if (pixels.length !== 3 * IMAGE_SIZE * IMAGE_SIZE) {
          throw new Error('模型输出尺寸不是 512×512×3')
        }
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started)
        const dataUrl = toDataUrl(pixels)
        const head = `🎨 [${name}] 本地生成 512×512，${ms}ms（${built.ep.toUpperCase()}）\n\n`
        const imageMd = `![Imagine 生成](${dataUrl})`
        const tail = '\n\n—— 图像在你的浏览器本地生成，提示词不会上传到服务端；首次使用需下载约 314MB 模型。'
        emit(head)
        emit(imageMd)
        emit(tail)
        return head + imageMd + tail
      } finally {
        for (const key of Object.keys(results)) {
          try { results[key]?.dispose?.() } catch { /* 释放失败不影响结果 */ }
        }
      }
    },

    dispose() {
      // 会话提升为模块级缓存跨消息复用；这里只解除实例引用
    },
  }
}
