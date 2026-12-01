/**
 * Web 浏览器推理 · T5 Unigram 分词器（SentencePiece 兼容）
 *
 * 移植自 MiniT2I Imagine Demo 的 tokenizer.ts（MIT）。vocab.json 是
 * `[piece, score]` 数组，前 3 个 id 固定为 PAD/EOS/UNK；编码使用 Viterbi
 * 选最高分切分，连续 UNK 合并，最后补 EOS。
 *
 * 只被 /web-chat/imagine.js 使用，不依赖任何第三方库。
 */

const PAD_ID = 0
const EOS_ID = 1
const UNK_ID = 2
const FIRST_PIECE_ID = 3

export class T5Tokenizer {
  /**
   * @param {Array<[string, number]>} vocab `[piece, score]` 数组
   */
  constructor(vocab) {
    this.pieces = new Map()
    let maxLength = 0
    let minScore = 0
    vocab.forEach(([piece, score], id) => {
      if (id < FIRST_PIECE_ID) return
      this.pieces.set(piece, [id, score])
      maxLength = Math.max(maxLength, piece.length)
      minScore = Math.min(minScore, score)
    })
    this.maxPieceLength = maxLength
    this.unkScore = minScore - 10
  }

  /**
   * 编码为 token id（含 EOS）。
   *
   * @param {string} text 提示词
   * @returns {number[]} token id
   */
  encode(text) {
    const words = String(text || '').normalize('NFKC').split(/\s+/).filter(Boolean)
    const ids = words.flatMap((word) => this.encodeWord('▁' + word))
    ids.push(EOS_ID)
    return ids
  }

  /**
   * 编码并补齐/截断到固定长度，返回 ORT 需要的 BigInt64Array。
   *
   * @param {string} text 提示词
   * @param {number} length 固定长度（模型要求 256）
   * @returns {{ids: BigInt64Array, mask: BigInt64Array}} 输入 id 与 attention mask
   */
  encodePadded(text, length) {
    let tokens = this.encode(text)
    if (tokens.length > length) {
      tokens = [...tokens.slice(0, length - 1), EOS_ID]
    }
    const ids = new BigInt64Array(length).fill(BigInt(PAD_ID))
    const mask = new BigInt64Array(length)
    tokens.forEach((token, i) => {
      ids[i] = BigInt(token)
      mask[i] = 1n
    })
    return { ids, mask }
  }

  /**
   * Viterbi 切分单个词（已加 ▁ 前缀）。
   *
   * @param {string} word 词
   * @returns {number[]} token id
   */
  encodeWord(word) {
    const n = word.length
    const best = new Array(n + 1).fill(-Infinity)
    const back = new Array(n + 1)
    best[0] = 0
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue
      let hasSingleChar = false
      for (let len = 1; len <= this.maxPieceLength && i + len <= n; len++) {
        const entry = this.pieces.get(word.slice(i, i + len))
        if (!entry) continue
        if (len === 1) hasSingleChar = true
        const score = best[i] + entry[1]
        if (score > best[i + len]) {
          best[i + len] = score
          back[i + len] = [i, entry[0]]
        }
      }
      if (!hasSingleChar && best[i] + this.unkScore > best[i + 1]) {
        best[i + 1] = best[i] + this.unkScore
        back[i + 1] = [i, UNK_ID]
      }
    }
    const out = []
    for (let j = n; j > 0; j = back[j][0]) out.push(back[j][1])
    out.reverse()
    // SentencePiece 会合并连续 UNK
    return out.filter((id, k) => !(id === UNK_ID && out[k - 1] === UNK_ID))
  }
}
