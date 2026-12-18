/**
 * 邮箱服务商「开启 SMTP / IMAP(POP3)」的官方入口与操作步骤。
 *
 * <p>为什么需要这份映射：邮箱账号能不能收信，取决于服务商侧有没有开启
 * 客户端服务（SMTP 发信、IMAP/POP3 收信）并生成授权码；只填地址口令
 * 不会自动收信。这里按登录名域名（其次厂商、服务地址）推断服务商，
 * 给出官网入口与三步操作，用户不必自己找设置在哪。</p>
 *
 * <p>链接只给该服务商稳定存在的入口页（网页版邮箱 / 帮助中心根），
 * 不拼深链——深链随版本改版必然 404。取不到服务商时给通用步骤，不给链接。</p>
 */

/** 一个服务商的开通指引 */
export interface MailProviderSetup {
  /** 服务商标识 */
  key: string;
  /** 展示名 */
  title: string;
  /** 开启客户端服务的官方入口（空串 = 没有可给的入口） */
  enableUrl: string;
  /** 入口按钮文案 */
  enableLabel: string;
  /** 官方帮助 / 文档入口（可空） */
  helpUrl?: string;
  /** 需要用户在该页完成的事 */
  steps: string[];
}

/** 未知服务商的通用步骤（不含链接，避免把人引到无关站点） */
const CUSTOM_SETUP: MailProviderSetup = {
  key: 'custom',
  title: '邮箱服务商',
  enableUrl: '',
  enableLabel: '',
  steps: [
    '登录该邮箱的网页版，进入「设置 / 账户与安全」一类页面',
    '开启 SMTP（发信）与 IMAP 或 POP3（收信）服务',
    '按提示生成「授权码 / 应用专用密码」，本表单的敏感凭据填它，不是登录密码',
  ],
};

/** 各服务商的开通指引 */
const SETUPS: Record<string, MailProviderSetup> = {
  netease: {
    key: 'netease',
    title: '网易邮箱（163 / 126 / yeah.net）',
    enableUrl: 'https://mail.163.com/',
    enableLabel: '打开网易邮箱设置页',
    helpUrl: 'https://help.mail.163.com/',
    steps: [
      '登录网页版，进入「设置 → POP3/SMTP/IMAP」',
      '开启「IMAP/SMTP 服务」，按提示完成短信验证并获取「授权码」',
      '敏感凭据填授权码；开启后本系统才能同步收件箱与发信',
    ],
  },
  qq: {
    key: 'qq',
    title: 'QQ 邮箱 / Foxmail',
    enableUrl: 'https://mail.qq.com/',
    enableLabel: '打开 QQ 邮箱设置页',
    helpUrl: 'https://service.mail.qq.com/',
    steps: [
      '登录网页版，进入「设置 → 账号」',
      '在「POP3/IMAP/SMTP/Exchange/CardDAV/CalDAV 服务」里开启 IMAP/SMTP',
      '生成「授权码」，填到本表单的敏感凭据里',
    ],
  },
  gmail: {
    key: 'gmail',
    title: 'Gmail',
    enableUrl: 'https://mail.google.com/mail/u/0/#settings/fwdandpop',
    enableLabel: '打开 Gmail 转发与 POP/IMAP 设置',
    helpUrl: 'https://support.google.com/mail/answer/7126229',
    steps: [
      '先在账号安全里开启两步验证',
      '在同一页生成「应用专用密码」（Gmail 不收账号登录密码）',
      '在「转发和 POP/IMAP」里启用 IMAP；敏感凭据填应用专用密码',
    ],
  },
  outlook: {
    key: 'outlook',
    title: 'Outlook / Microsoft 365',
    enableUrl: 'https://outlook.live.com/mail/0/options/mail/accounts',
    enableLabel: '打开 Outlook 账号设置',
    steps: [
      '登录后进入「设置 → 邮件 → 同步电子邮件」',
      '开启「允许设备和应用使用 POP/IMAP」',
      '企业 / 学校账号还需管理员开启「经过身份验证的 SMTP」',
    ],
  },
  aliyun: {
    key: 'aliyun',
    title: '阿里邮箱',
    enableUrl: 'https://mail.aliyun.com/',
    enableLabel: '打开阿里邮箱设置页',
    steps: [
      '登录网页版，进入「设置 → 客户端设置」',
      '开启 IMAP/SMTP 服务并生成客户端专用密码',
      '敏感凭据填专用密码',
    ],
  },
  sina: {
    key: 'sina',
    title: '新浪邮箱',
    enableUrl: 'https://mail.sina.com.cn/',
    enableLabel: '打开新浪邮箱设置页',
    steps: [
      '登录网页版，进入「设置 → 客户端 POP/IMAP/SMTP」',
      '开启对应服务（部分账号需先开通手机绑定）',
      '敏感凭据填登录密码或页面提示的独立密码',
    ],
  },
  cmcc: {
    key: 'cmcc',
    title: '139 邮箱',
    enableUrl: 'https://mail.10086.cn/',
    enableLabel: '打开 139 邮箱设置页',
    steps: [
      '登录网页版，进入设置里的「客户端 / 协议」相关项',
      '开启 IMAP/SMTP 或 POP3/SMTP',
      '敏感凭据填页面提示的客户端密码',
    ],
  },
  telecom: {
    key: 'telecom',
    title: '189 邮箱',
    enableUrl: 'https://webmail30.189.cn/',
    enableLabel: '打开 189 邮箱设置页',
    steps: [
      '登录网页版，进入「设置 → 账户」',
      '开启 IMAP/SMTP 或 POP3/SMTP 服务',
      '敏感凭据填客户端授权码',
    ],
  },
};

/** 域名 → 服务商标识（按后缀匹配，长后缀在前） */
const DOMAIN_KEYS: Array<[RegExp, string]> = [
  [/(^|\.)(vip\.163\.com|163\.com|126\.com|yeah\.net|188\.com)$/i, 'netease'],
  [/(^|\.)(qq\.com|foxmail\.com)$/i, 'qq'],
  [/(^|\.)(gmail\.com|googlemail\.com)$/i, 'gmail'],
  [/(^|\.)(outlook\.com|hotmail\.com|live\.com|msn\.com|office365\.com)$/i, 'outlook'],
  [/(^|\.)(aliyun\.com|alibaba\.com)$/i, 'aliyun'],
  [/(^|\.)(sina\.com|sina\.cn)$/i, 'sina'],
  [/(^|\.)(139\.com|10086\.cn)$/i, 'cmcc'],
  [/(^|\.)(189\.cn)$/i, 'telecom'],
];

/**
 * 从账号地址 / 服务地址里取域名。
 *
 * @param raw 邮箱地址或主机名
 * @returns 小写域名；解析不出返回空串
 */
function hostOf(raw?: string | null): string {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) return '';
  const mailbox = value.includes('@') ? value.split('@').pop() || '' : value;
  const withoutProtocol = mailbox.replace(/^[a-z]+:\/\//, '');
  return withoutProtocol.split('/')[0].split(':')[0];
}

/**
 * 推断某账号的服务商开通指引。
 *
 * <p>判定顺序：邮箱地址域名 → 厂商字段 → 服务地址域名；都认不出时给通用步骤。</p>
 *
 * @param input 账号字段（登录名 / 厂商 / 服务地址）
 * @returns 开通指引
 */
export function providerSetupOf(input: {
  username?: string | null;
  vendor?: string | null;
  endpoint?: string | null;
}): MailProviderSetup {
  const candidates = [hostOf(input.username), hostOf(input.endpoint)];
  for (const host of candidates) {
    if (!host) continue;
    const hit = DOMAIN_KEYS.find(([pattern]) => pattern.test(host));
    if (hit) return SETUPS[hit[1]] ?? CUSTOM_SETUP;
  }
  const vendor = String(input.vendor || '').trim().toLowerCase();
  if (vendor) {
    const byVendor = Object.keys(SETUPS).find(key => vendor === key || vendor.includes(key));
    if (byVendor) return SETUPS[byVendor];
    if (/163|126|yeah|netease|网易/.test(vendor)) return SETUPS.netease;
    if (/qq|foxmail|腾讯/.test(vendor)) return SETUPS.qq;
    if (/gmail|google/.test(vendor)) return SETUPS.gmail;
    if (/outlook|hotmail|microsoft/.test(vendor)) return SETUPS.outlook;
  }
  return CUSTOM_SETUP;
}
