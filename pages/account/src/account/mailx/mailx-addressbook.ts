import { getUserInfo } from '@repo/utils';

/**
 * 写信地址簿：把「真正发出去过」的收件人 / 抄送人按当前用户存在本机，写信时按输入片段补全。
 *
 * <p>只存地址、使用次数与最近使用时间，不存任何邮件内容；按用户隔离（同一浏览器
 * 换人登录互不可见），容量上限 {@link MAX_ENTRIES} 条，超出淘汰最久未使用的。</p>
 *
 * <p>存储不可用（隐私模式 / 配额满）时静默降级：补全不出现，但写信本身不受影响。</p>
 */

/** 一条地址簿记录 */
export interface AddressEntry {
  /** 邮箱地址 */
  address: string;
  /** 展示名（当前没有名片库，界面只在有值时显示） */
  name?: string;
  /** 累计使用次数（补全排序用） */
  count: number;
  /** 最近使用时间（毫秒） */
  lastUsed: number;
}

/** 存储键前缀（后面接用户标识） */
const KEY_PREFIX = 'koi-account-mailx-addressbook:';

/** 最多保留多少条地址 */
const MAX_ENTRIES = 300;

/** 地址形态：必须带 @ 且不含分隔符，避免把昵称当地址存进去 */
const ADDRESS_RE = /^[^\s@,;，；]+@[^\s@,;，；&]+\.[^\s@,;，；]+$/;

/**
 * 当前用户的存储后缀。
 *
 * @returns 用户标识；取不到时回落 anonymous（仍可读写，只是不跨用户区分）
 */
function userIdSuffix(): string {
  try {
    const info = getUserInfo<{ userId?: string | number; sysUserId?: string | number }>();
    return String(info?.userId ?? info?.sysUserId ?? 'anonymous');
  } catch {
    return 'anonymous';
  }
}

/** 地址簿存储键 */
function storeKey(): string {
  return `${KEY_PREFIX}${userIdSuffix()}`;
}

/**
 * 把「收件人 / 抄送」输入串拆成地址列表。
 *
 * <p>支持逗号、分号、中文逗号分号与空白分隔；`Name <a@b.c>` 会剥掉尖括号，
 * 只保留真实地址（昵称本身不参与地址簿）。</p>
 *
 * @param raw 输入串或地址数组
 * @returns 地址列表（可能含非法项，由调用方过滤）
 */
export function splitAddresses(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out: string[] = [];
  for (const item of list) {
    for (const token of String(item).split(/[,;，；\s]+/)) {
      const trimmed = token.trim().replace(/^[<"']+/, '').replace(/[>"']+$/, '');
      if (trimmed) out.push(trimmed);
    }
  }
  return out;
}

/**
 * 读取地址簿（按最近使用倒序）。
 *
 * @returns 地址列表；存储不可用或内容损坏时返回空数组
 */
export function loadAddressBook(): AddressEntry[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storeKey());
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .filter(item => typeof item.address === 'string' && ADDRESS_RE.test(item.address))
      .map(item => ({
        address: String(item.address),
        name: typeof item.name === 'string' && item.name ? item.name : undefined,
        count: Number(item.count) > 0 ? Number(item.count) : 1,
        lastUsed: Number(item.lastUsed) > 0 ? Number(item.lastUsed) : 0,
      }))
      .sort((left, right) => right.lastUsed - left.lastUsed);
  } catch {
    return [];
  }
}

/**
 * 记住本次发信 / 存草稿用到的地址（去重累加次数）。
 *
 * @param raw 地址串或地址数组（收件人与抄送各调一次即可）
 */
export function rememberAddresses(raw?: string | string[] | null): void {
  const tokens = splitAddresses(raw).filter(item => ADDRESS_RE.test(item));
  if (!tokens.length) return;
  const book = loadAddressBook();
  const index = new Map(book.map(item => [item.address.toLowerCase(), item]));
  const now = Date.now();
  for (const token of tokens) {
    const key = token.toLowerCase();
    const hit = index.get(key);
    if (hit) {
      hit.count += 1;
      hit.lastUsed = now;
    } else {
      index.set(key, { address: token, count: 1, lastUsed: now });
    }
  }
  const next = [...index.values()]
    .sort((left, right) => right.lastUsed - left.lastUsed)
    .slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(storeKey(), JSON.stringify(next));
  } catch {
    /* 存储不可用时放弃记忆，不影响发信 */
  }
}

/**
 * 按输入片段补全。
 *
 * @param query 当前正在输入的片段（最后一个分隔符之后的部分）
 * @param limit 最多返回几条
 * @returns 命中的地址（次数多者优先）
 */
export function suggestAddresses(query: string, limit = 6): AddressEntry[] {
  const keyword = (query || '').trim().toLowerCase();
  if (!keyword) return [];
  return loadAddressBook()
    .filter(item =>
      item.address.toLowerCase().includes(keyword)
      || String(item.name || '').toLowerCase().includes(keyword))
    .sort((left, right) => (right.count - left.count) || (right.lastUsed - left.lastUsed))
    .slice(0, Math.max(1, limit));
}
