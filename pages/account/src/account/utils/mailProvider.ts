/**
 * 邮箱服务商标识（统一收件箱里区分「这封信属于哪个邮箱」）。
 *
 * <p>只做展示：按账号登录名（邮箱地址）的域名与厂商字段推导服务商，
 * 图标取该服务商邮箱站点的 favicon（浏览器直连，取不到时回落首字符徽标），
 * 不维护任何第三方图片代理，也不臆造品牌图标。</p>
 */

/** 服务商标识 */
export interface MailBrand {
  /** 稳定标识（用于 key / class） */
  key: string;
  /** 展示名（悬浮提示） */
  title: string;
  /** 徽标短名（1~2 个字符，图标取不到时显示） */
  short: string;
  /** 官方邮箱站点 favicon 地址（可空） */
  icon?: string;
}

/** 域名片段 → 服务商（按后缀匹配，长后缀优先） */
const DOMAIN_BRANDS: Array<{ suffix: string; brand: MailBrand }> = [
  { suffix: 'vip.163.com', brand: { key: 'netease', title: '网易 VIP 邮箱', short: 'V', icon: 'https://mail.163.com/favicon.ico' } },
  { suffix: '163.com', brand: { key: 'netease', title: '网易邮箱', short: '163', icon: 'https://mail.163.com/favicon.ico' } },
  { suffix: '126.com', brand: { key: 'netease', title: '网易邮箱', short: '126', icon: 'https://mail.163.com/favicon.ico' } },
  { suffix: 'yeah.net', brand: { key: 'netease', title: '网易邮箱', short: 'Y', icon: 'https://mail.163.com/favicon.ico' } },
  { suffix: 'qq.com', brand: { key: 'qq', title: 'QQ 邮箱', short: 'QQ', icon: 'https://mail.qq.com/favicon.ico' } },
  { suffix: 'foxmail.com', brand: { key: 'qq', title: 'Foxmail 邮箱', short: 'Q', icon: 'https://mail.qq.com/favicon.ico' } },
  { suffix: 'gmail.com', brand: { key: 'gmail', title: 'Gmail', short: 'G', icon: 'https://mail.google.com/favicon.ico' } },
  { suffix: 'googlemail.com', brand: { key: 'gmail', title: 'Gmail', short: 'G', icon: 'https://mail.google.com/favicon.ico' } },
  { suffix: 'outlook.com', brand: { key: 'outlook', title: 'Outlook', short: 'O', icon: 'https://outlook.live.com/favicon.ico' } },
  { suffix: 'hotmail.com', brand: { key: 'outlook', title: 'Outlook', short: 'O', icon: 'https://outlook.live.com/favicon.ico' } },
  { suffix: 'live.com', brand: { key: 'outlook', title: 'Outlook', short: 'O', icon: 'https://outlook.live.com/favicon.ico' } },
  { suffix: 'msn.com', brand: { key: 'outlook', title: 'Outlook', short: 'O', icon: 'https://outlook.live.com/favicon.ico' } },
  { suffix: 'aliyun.com', brand: { key: 'aliyun', title: '阿里邮箱', short: 'A', icon: 'https://mail.aliyun.com/favicon.ico' } },
  { suffix: 'alibaba.com', brand: { key: 'aliyun', title: '阿里邮箱', short: 'A', icon: 'https://mail.aliyun.com/favicon.ico' } },
  { suffix: 'sina.com', brand: { key: 'sina', title: '新浪邮箱', short: 'S', icon: 'https://mail.sina.com.cn/favicon.ico' } },
  { suffix: 'sina.cn', brand: { key: 'sina', title: '新浪邮箱', short: 'S', icon: 'https://mail.sina.com.cn/favicon.ico' } },
  { suffix: 'sohu.com', brand: { key: 'sohu', title: '搜狐邮箱', short: 'S', icon: 'https://mail.sohu.com/favicon.ico' } },
  { suffix: '139.com', brand: { key: 'cmcc', title: '139 邮箱', short: '139', icon: 'https://mail.10086.cn/favicon.ico' } },
  { suffix: '189.cn', brand: { key: 'telecom', title: '189 邮箱', short: '189', icon: 'https://webmail30.189.cn/favicon.ico' } },
  { suffix: 'yahoo.com', brand: { key: 'yahoo', title: 'Yahoo 邮箱', short: 'Y', icon: 'https://mail.yahoo.com/favicon.ico' } },
  { suffix: 'icloud.com', brand: { key: 'icloud', title: 'iCloud 邮箱', short: 'i', icon: 'https://www.icloud.com/favicon.ico' } },
  { suffix: 'proton.me', brand: { key: 'proton', title: 'Proton Mail', short: 'P', icon: 'https://mail.proton.me/favicon.ico' } },
];

/** 厂商字段（vendor / channelKey）→ 服务商 */
const VENDOR_BRANDS: Record<string, MailBrand> = {
  netease: { key: 'netease', title: '网易邮箱', short: '163', icon: 'https://mail.163.com/favicon.ico' },
  '163': { key: 'netease', title: '网易邮箱', short: '163', icon: 'https://mail.163.com/favicon.ico' },
  qq: { key: 'qq', title: 'QQ 邮箱', short: 'QQ', icon: 'https://mail.qq.com/favicon.ico' },
  gmail: { key: 'gmail', title: 'Gmail', short: 'G', icon: 'https://mail.google.com/favicon.ico' },
  outlook: { key: 'outlook', title: 'Outlook', short: 'O', icon: 'https://outlook.live.com/favicon.ico' },
  aliyun: { key: 'aliyun', title: '阿里邮箱', short: 'A', icon: 'https://mail.aliyun.com/favicon.ico' },
  smtp: { key: 'smtp', title: '自建 SMTP 邮箱', short: '@' },
  imap: { key: 'imap', title: '自建 IMAP 邮箱', short: '@' },
};

/**
 * 取账号的服务商标识。
 *
 * @param account 账号（只需 username / vendor / name）
 * @returns 服务商标识；无法识别时按域名首字符生成中性徽标
 */
export function brandOf(account?: { username?: string; vendor?: string; channelKey?: string; name?: string } | null): MailBrand {
  const vendor = String(account?.vendor || account?.channelKey || '').trim().toLowerCase().split('.').pop() || '';
  const mapped = VENDOR_BRANDS[vendor];
  const host = String(account?.username || '').split('@')[1]?.toLowerCase() || '';
  if (host) {
    const hit = DOMAIN_BRANDS.find(item => host === item.suffix || host.endsWith('.' + item.suffix));
    if (hit) return hit.brand;
  }
  if (mapped) return mapped;
  const label = String(account?.username || account?.name || '').trim();
  const short = (label.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '')[0] || '@').toUpperCase();
  return {
    key: host || 'custom',
    title: host || label || '邮箱',
    short,
  };
}
