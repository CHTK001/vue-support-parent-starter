/**
 * 公钥指纹与 Randomart 可视化（@pages/generator）。
 *
 * <p>从上游 Fechin/ssh-key-generator `src/crypto/utils/fingerprint.ts` 照搬，
 * 哈希由 `@noble/hashes` 改走包内的 `sha2`/`md5` 纯 TypeScript 实现（零新增依赖，
 * 且不把「WebCrypto Ed25519 无签名API」等浏览器差异引入密钥生成）。</p>
 */
import { sha256 } from './sha2'
import { md5 } from './md5'
import { bytesToBase64, base64ToBytes } from './encoding'

export function calculateFingerprint(publicKeyBase64: string): string {
  const publicKeyBytes = base64ToBytes(publicKeyBase64)
  const hash = sha256(publicKeyBytes)
  return `SHA256:${bytesToBase64(hash).replace(/=+$/, '')}`
}

export function calculateFingerprintMd5(publicKeyBase64: string): string {
  const publicKeyBytes = base64ToBytes(publicKeyBase64)
  const hash = md5(publicKeyBytes)
  const hexParts: string[] = []
  for (let i = 0; i < hash.length; i++) {
    hexParts.push(hash[i].toString(16).padStart(2, '0'))
  }
  return hexParts.join(':')
}

export function generateRandomart(publicKeyBase64: string, keyType: string): string {
  const publicKeyBytes = base64ToBytes(publicKeyBase64)
  const hash = sha256(publicKeyBytes)

  const width = 17
  const height = 9
  const board: number[][] = Array.from({ length: height }, () => Array(width).fill(0))

  let x = Math.floor(width / 2)
  let y = Math.floor(height / 2)

  const chars = ' .o+=*BOX@%&#/^SE'

  for (const byte of hash) {
    for (let shift = 0; shift < 8; shift += 2) {
      const direction = (byte >> shift) & 3
      const dx = (direction & 1) ? 1 : -1
      const dy = (direction & 2) ? 1 : -1

      x = Math.max(0, Math.min(width - 1, x + dx))
      y = Math.max(0, Math.min(height - 1, y + dy))

      board[y][x]++
    }
  }

  const startX = Math.floor(width / 2)
  const startY = Math.floor(height / 2)

  const lines: string[] = []
  const topBorder = `+---[${keyType}]`.padEnd(width + 1, '-') + '+'
  lines.push(topBorder)

  for (let row = 0; row < height; row++) {
    let line = '|'
    for (let col = 0; col < width; col++) {
      if (row === startY && col === startX) {
        line += 'S'
      } else if (row === y && col === x) {
        line += 'E'
      } else {
        const value = Math.min(board[row][col], chars.length - 1)
        line += chars[value]
      }
    }
    line += '|'
    lines.push(line)
  }

  lines.push('+' + '-'.repeat(width) + '+')

  return lines.join('\n')
}
