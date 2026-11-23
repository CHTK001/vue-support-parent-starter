/**
 * 平台访问密钥（ONNX / Web 浏览器推理）
 *
 * 后端配置中心提供 platform 分组（仅管理员可配置与查看）：
 *   onnx_app_key / web_app_key，留空 = 该平台不启用访问控制。
 *
 * 前端职责只有两件，安全性校验全部在后端：
 *  ① 把用户输入并经后端验证过的密钥存 localStorage，随受限请求（模型目录、
 *     对话端点）以 X-Onnx-App-Key / X-Web-App-Key 请求头上送，后端逐请求比对；
 *  ② Web 浏览器推理的对话发生在浏览器里，后端无法在对话链路上拦截，因此开聊前
 *     必须先调 POST /v2/platform-keys/verify 由后端校验，通过才启动推理。
 */
import { ElMessageBox } from 'element-plus'
import { api } from '@/framework/context'

/** 受限平台标识 */
export type PlatformKeyPlatform = 'onnx' | 'web'

/** 平台对应的密钥请求头（与后端 PlatformAccessKeyService 对齐） */
export const PLATFORM_KEY_HEADER: Record<PlatformKeyPlatform, string> = {
  onnx: 'X-Onnx-App-Key',
  web: 'X-Web-App-Key',
}

/** localStorage 存储键 */
const STORAGE_KEY: Record<PlatformKeyPlatform, string> = {
  onnx: 'ai_platform_key_onnx',
  web: 'ai_platform_key_web',
}

/** 需要携带平台密钥的请求路径（模型目录 + 后端对话端点；/v2 前缀在 baseURL 里时路径不带它） */
const GATED_URL_PATTERNS: RegExp[] = [
  /\/api\/providers/,
  /\/api\/provider-models/,
  /\/v2\/chat\/stream/,
  /\/v2\/chat\/resume/,
  /\/v2\/chat\/send/,
  /\/chat\/stream/,
  /\/chat\/resume/,
  /\/chat\/send/,
]

/** 读取本地保存的平台密钥（未保存返回空串） */
export function getStoredPlatformKey(platform: PlatformKeyPlatform): string {
  try {
    return String(localStorage.getItem(STORAGE_KEY[platform]) || '')
  } catch {
    return ''
  }
}

/** 保存平台密钥（仅保存「后端校验通过」的值，见 ensurePlatformKeyForModel） */
export function setStoredPlatformKey(platform: PlatformKeyPlatform, key: string): void {
  try {
    localStorage.setItem(STORAGE_KEY[platform], String(key || ''))
  } catch {
    /* 存储不可用时忽略：只影响免重复输入 */
  }
}

/**
 * 模型复合 id（{@code <providerId>:<model>}）→ 受限平台。
 *
 * 与后端 PlatformAccessKeyService#platformOfModel 同口径：前缀 web / onnx 命中，
 * 其它（含裸模型名、数字 providerId、模型名自带冒号）返回 null 不受限。
 */
export function platformOfModel(modelId: unknown): PlatformKeyPlatform | null {
  const raw = String(modelId || '').trim().toLowerCase()
  const idx = raw.indexOf(':')
  if (idx <= 0) return null
  const prefix = raw.slice(0, idx)
  if (prefix === 'onnx' || prefix === 'web') return prefix
  return null
}

/**
 * 命中受限端点时返回应附带的平台密钥请求头。
 *
 * 两个平台的密钥都带上（后端按模型前缀取对应请求头，多带的头无副作用）；
 * 未保存过的平台不带对应头。调用方显式传入的 headers 优先级更高。
 */
export function platformKeyHeadersForUrl(url: string): Record<string, string> {
  const target = String(url || '')
  if (!GATED_URL_PATTERNS.some((re) => re.test(target))) return {}
  const headers: Record<string, string> = {}
  for (const p of ['onnx', 'web'] as PlatformKeyPlatform[]) {
    const key = getStoredPlatformKey(p)
    if (key) headers[PLATFORM_KEY_HEADER[p]] = key
  }
  return headers
}

/**
 * 调后端校验平台密钥。
 *
 * 管理员、以及「平台未配置密钥（未启用访问控制）」时后端恒返回 valid=true。
 */
export async function verifyPlatformKey(
  platform: PlatformKeyPlatform,
  key: string,
): Promise<boolean> {
  try {
    const res: any = await api.post('/platform-keys/verify', { platform, key })
    const data = res?.data ?? res
    return Boolean(data?.valid)
  } catch {
    // 网络/后端异常按未通过处理：宁可让用户重试，不静默放行
    return false
  }
}

/**
 * 确保当前用户可以使用该平台模型（开聊前调用）。
 *
 * 已保存的密钥先经后端校验；平台未启用校验时直接放行；密钥无效则弹窗补录，
 * 输入后仍由后端校验，通过才保存并放行。前端不做任何密钥正确性判定。
 *
 * @returns true=可以继续对话；false=用户取消或三次校验仍未通过（调用方应中止）
 */
export async function ensurePlatformKeyForModel(modelId: unknown): Promise<boolean> {
  const platform = platformOfModel(modelId)
  if (!platform) return true

  const stored = getStoredPlatformKey(platform)
  // 未启用校验的平台（后端未配 key）这里即放行；已启用且存 key 有效也放行
  if (await verifyPlatformKey(platform, stored)) return true

  for (let attempt = 0; attempt < 3; attempt++) {
    let value = ''
    try {
      const ret: any = await ElMessageBox.prompt(
        `使用 ${platform.toUpperCase()} 平台模型需要访问密钥（AppKey），请向管理员获取后输入。`,
        '平台访问密钥',
        {
          confirmButtonText: '验证并继续',
          cancelButtonText: '取消',
          inputValue: stored,
          inputPlaceholder: `请输入 ${platform.toUpperCase()} 平台 AppKey`,
          inputValidator: (v: string) => (String(v || '').trim() ? true : '密钥不能为空'),
        },
      )
      value = String(ret?.value || '').trim()
    } catch {
      return false // 用户取消输入
    }
    if (await verifyPlatformKey(platform, value)) {
      setStoredPlatformKey(platform, value)
      return true
    }
    try {
      await ElMessageBox.alert('密钥校验未通过，请核对后重新输入。', '平台访问密钥', {
        type: 'error',
        confirmButtonText: '重新输入',
      })
    } catch {
      return false // 用户关闭错误提示
    }
  }
  return false
}
