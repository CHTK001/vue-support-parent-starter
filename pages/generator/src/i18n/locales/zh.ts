/**
 * @pages/generator 中文文案（上游 ssh-key-generator zh.json 的子集，照搬文案）。
 *
 * <p>只收录本包四页签（生成/命令/配置/指南）与结果区实际用到的键；
 * 文章、Header/Footer、SEO 博客区（上游 `seo.*` 的来源引用、比较表、使用场景、
 * SEOContent）因 monorepo 路由边界不搬（无对应宿主页面），见 GeneratorView 的文件头说明。</p>
 */
export const zh = {
  hero: {
    title: "SSH 密钥生成器：在线生成 SSH 密钥",
    subtitle:
      "在浏览器中生成 Ed25519 或 RSA SSH 密钥。适用于 GitHub、GitLab、服务器和 ssh-keygen 流程，私钥不会上传。",
  },
  tabs: {
    generate: "在浏览器中生成",
    commands: "在本机终端生成",
    config: "SSH 配置",
    configShort: "配置",
    guides: "平台指南",
    guidesShort: "指南",
  },
  generator: {
    title: "浏览器端 SSH 密钥生成器",
    description: "在浏览器中创建 SSH 密钥对。私钥在本地生成，不会发送到服务器。",
    algorithm: "算法",
    algorithmTooltip: "大多数情况推荐使用 Ed25519。如需兼容旧系统，请使用 RSA。",
    comment: "注释（可选）",
    commentTooltip: "用于标识此密钥的注释，通常是您的邮箱地址。",
    commentPlaceholder: "user@example.com",
    generateButton: "生成密钥对",
    generating: "生成中...",
    passphrase: "密码短语（可选）",
    passphraseTooltip:
      "密码短语增加额外的安全性。即使有人获取了您的私钥，没有密码短语也无法使用。",
    passphrasePlaceholder: "输入用于加密的密码短语",
    confirmPassphrase: "确认密码短语",
    confirmPassphrasePlaceholder: "再次输入密码短语",
    passphrasesMismatch: "密码短语不匹配",
    noPassphraseWarning:
      "未设置密码短语。您的私钥将不会被加密。考虑添加密码短语以增强安全性。",
    securityTitle: "在浏览器本地生成",
    securityDesc:
      "密钥生成在浏览器端完成。这个在线 SSH 密钥生成器不会上传或传输您的私钥。",
    noKeysYet: "尚未生成密钥",
    noKeysHint: "点击「生成密钥对」创建您的 SSH 密钥",
  },
  algorithms: {
    ed25519: "Ed25519（推荐）",
    ed25519Desc: "现代、快速、安全。适用于大多数场景。",
    rsa4096: "RSA 4096 位",
    rsa4096Desc: "与传统系统最大兼容。",
    rsa2048: "RSA 2048 位",
    rsa2048Desc: "RSA 最低推荐位数，用于兼容性需求。",
  },
  keyDisplay: {
    publicKey: "公钥",
    publicKeyDesc: "将此添加到远程服务器的 authorized_keys 或 GitHub/GitLab。",
    privateKey: "私钥",
    privateKeyWarning: "请妥善保管！切勿分享您的私钥。",
    fingerprint: "密钥指纹",
    copy: "复制",
    copied: "已复制！",
    download: "下载",
    reveal: "显示",
    hide: "隐藏",
    clickToReveal: "点击显示查看私钥",
  },
  commands: {
    title: "SSH 密钥生成命令",
    description: "为您的平台生成 ssh-keygen 命令。复制并在终端中运行。",
    algorithm: "算法",
    comment: "注释",
    filename: "文件名（可选）",
    quickCommand: "快速命令",
    completeSetup: "完整配置",
    copyAll: "全部复制",
  },
  sshConfig: {
    title: "SSH 配置构建器",
    description: "构建您的 ~/.ssh/config 文件。添加主机并下载配置。",
    hostAliasRequired: "主机别名 *",
    hostnameRequired: "主机名 *",
    hostnamePlaceholder: "192.168.1.100 或 example.com",
    user: "用户",
    port: "端口",
    identityFile: "密钥文件",
    identityFilePlaceholder: "~/.ssh/id_ed25519",
    addHost: "添加主机",
    configuredHosts: "已配置的主机",
    generatedConfig: "生成的配置",
    saveToPath: "保存到 ~/.ssh/config",
    noHosts: "# 尚未配置主机",
    advancedOptions: "高级选项",
    proxyJump: "跳板主机",
    proxyJumpPlaceholder: "bastion-host",
    proxyJumpDesc: "通过跳板机/堡垒机连接到目标主机",
    forwardAgent: "转发代理",
    forwardAgentDesc: "将 SSH 代理转发到远程主机",
  },
  guides: {
    title: "平台设置指南",
    description: "在主流 Git 平台上设置 SSH 密钥的分步说明。",
    officialDocs: "官方文档",
    sshSetup: "{platform} SSH 设置",
    github: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "使用上方的生成器或运行此命令：",
      step2Title: "启动 SSH Agent",
      step2Desc: "在后台启动 ssh-agent：",
      step3Title: "添加密钥到 Agent",
      step3Desc: "将 SSH 私钥添加到 agent：",
      step4Title: "复制公钥",
      step4Desc: "将公钥复制到剪贴板：",
      step5Title: "添加到 GitHub",
      step5Desc: "进入 GitHub 设置 > SSH 和 GPG 密钥 > 新建 SSH 密钥。粘贴您的公钥。",
      step6Title: "测试连接",
      step6Desc: "验证您的 SSH 连接：",
    },
    gitlab: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "使用 Ed25519 以获得更好的安全性：",
      step2Title: "添加密钥到 Agent",
      step2Desc: "将 SSH 密钥添加到 agent：",
      step3Title: "复制公钥",
      step3Desc: "复制您的公钥：",
      step4Title: "添加到 GitLab",
      step4Desc: "进入 GitLab 偏好设置 > SSH 密钥。粘贴公钥并设置过期日期。",
      step5Title: "测试连接",
      step5Desc: "验证您的 SSH 连接：",
    },
    bitbucket: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "创建 Ed25519 SSH 密钥：",
      step2Title: "添加密钥到 Agent",
      step2Desc: "启动 ssh-agent 并添加密钥：",
      step3Title: "复制公钥",
      step3Desc: "将公钥复制到剪贴板：",
      step4Title: "添加到 Bitbucket",
      step4Desc: "进入 Bitbucket 设置 > 个人设置 > SSH 密钥 > 添加密钥。",
      step5Title: "测试连接",
      step5Desc: "验证您的 SSH 连接：",
    },
    aws: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "为 AWS EC2 创建 Ed25519 SSH 密钥：",
      step2Title: "复制公钥",
      step2Desc: "显示公钥以便复制：",
      step3Title: "导入密钥到 AWS",
      step3Desc: "进入 AWS 控制台 > EC2 > 密钥对 > 操作 > 导入密钥对。粘贴您的公钥。",
      step4Title: "设置权限",
      step4Desc: "确保私钥有正确的权限：",
      step5Title: "连接到实例",
      step5Desc: "SSH 连接到您的 EC2 实例（替换为您的详细信息）：",
    },
    azure: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "为 Azure 创建 Ed25519 SSH 密钥：",
      step2Title: "复制公钥",
      step2Desc: "显示您的公钥：",
      step3Title: "在创建 VM 时添加",
      step3Desc: "创建 VM 时，选择「SSH 公钥」作为身份验证方式并粘贴您的公钥。",
      step4Title: "连接到 VM",
      step4Desc: "SSH 连接到您的 Azure VM：",
      step5Title: "更新现有 VM（可选）",
      step5Desc: "使用 Azure CLI 将密钥添加到现有 VM：",
    },
    digitalocean: {
      step1Title: "生成 SSH 密钥",
      step1Desc: "创建 Ed25519 SSH 密钥：",
      step2Title: "复制公钥",
      step2Desc: "显示公钥以便复制：",
      step3Title: "添加到 DigitalOcean",
      step3Desc: "进入 DigitalOcean 控制面板 > 设置 > 安全 > SSH 密钥 > 添加 SSH 密钥。",
      step4Title: "创建 Droplet",
      step4Desc: "创建 Droplet 时，在「身份验证」下选择您的 SSH 密钥。",
      step5Title: "连接到 Droplet",
      step5Desc: "SSH 连接到您的 Droplet：",
    },
  },
  commandUx: {
    windowsShell: "Windows PowerShell",
    filenameHint: "保存到 ~/.ssh。请输入文件名，不要输入完整路径。",
    invalidFilename: "请输入此平台支持的单个文件名，不要包含路径或控制字符。",
    invalidComment: "请输入不含控制字符的单行注释。",
    windowsHint: "请在已安装 OpenSSH 客户端的 PowerShell 中运行。",
    agentSetup: "首次配置 ssh-agent（管理员 PowerShell）",
    agentHint: "首次使用时，以管理员身份运行这些服务命令，再回到普通 PowerShell 运行下方的密钥命令。",
    createDirectory: "创建 SSH 目录",
    generateKey: "生成 SSH 密钥",
    startAgent: "启动 SSH Agent",
    addKey: "添加密钥到 Agent",
    permissions: "设置权限",
    publicKey: "公钥",
    source: "官方文档",
  },
  workflow: {
    resultsTitle: "SSH 密钥已就绪",
    success: "先保存私钥，再安装公钥。",
    errorTitle: "密钥生成失败",
    errorUnsupported: "请通过 HTTPS 使用新版浏览器，或在{mode}中选择本地生成。",
    errorGeneric: "请重试。如果仍然失败，可使用{mode}在本地生成密钥。",
    retry: "重试",
    confirmRequired: "请确认密码短语后继续。",
    showPassphrase: "显示密码短语",
    hidePassphrase: "隐藏密码短语",
    nextTitle: "完成 SSH 配置",
    saveTitle: "保存私钥",
    saveHint: "下载到设备并妥善保密。",
    installTitle: "安装公钥",
    installHint: "仅将公钥添加到 GitHub、GitLab 或服务器。",
    serverGuide: "服务器配置指南",
    testTitle: "测试连接",
    testHint: "按照对应平台的指南验证访问。",
    githubDocs: "GitHub SSH 文档",
    gitlabDocs: "GitLab SSH 文档",
  },
  interaction: {
    copyFailed: "复制失败，请选中文本后手动复制。",
    downloadFailed: "无法开始下载，请改为复制文本。",
  },
  faq: {
    title: "常见问题",
    subtitle: "查找关于 SSH 密钥和本工具的常见问题解答。",
    safe: {
      question: "在线生成 SSH 密钥安全吗？",
      answer:
        "如果您信任当前页面和浏览器环境，可以使用。本工具在本地生成密钥，私钥不会上传。对安全要求更严格的场景，建议断网生成或直接在终端使用 ssh-keygen。",
    },
    ed25519VsRsa: {
      question: "Ed25519 和 RSA 有什么区别？",
      answer:
        "Ed25519 是一种现代椭圆曲线算法，以更小的密钥长度（256位 vs RSA的2048-4096位）提供更好的安全性。Ed25519 密钥生成和使用更快，推荐用于大多数新的 SSH 设置。RSA 较老但与传统系统兼容性更广。",
    },
    github: {
      question: "如何将 SSH 密钥添加到 GitHub？",
      answer:
        "1) 使用本工具生成 SSH 密钥，2) 复制公钥，3) 进入 GitHub 设置 > SSH 和 GPG 密钥，4) 点击「新建 SSH 密钥」，5) 粘贴公钥并命名，6) 点击「添加 SSH 密钥」。使用以下命令测试：ssh -T git@github.com",
    },
    rsaKeySize: {
      question: "RSA 应该使用多大的密钥长度？",
      answer:
        "新密钥通常优先选择 Ed25519。只有旧 SSH 服务器或旧工具不支持 Ed25519 时，才建议使用 RSA 4096 位。",
    },
    offline: {
      question: "这个 SSH 密钥生成器可以离线使用吗？",
      answer:
        "所有加密与密钥生成都在浏览器本地完成，不向服务器发送私钥；断网环境下（例如本地静态部署）同样可以生成。",
    },
    passphrase: {
      question: "SSH 密钥应该使用密码短语吗？",
      answer:
        "是的，强烈建议使用密码短语。密码短语增加了额外的安全层——即使有人获取了您的私钥文件，没有密码短语也无法使用。对重要的密钥使用强壮且易记的密码短语。",
    },
    multipleServers: {
      question: "同一个 SSH 密钥可以用于多个服务器吗？",
      answer:
        "可以，您可以在多个服务器上使用同一个 SSH 公钥。但是，为了更好的安全实践，考虑为不同目的使用不同的密钥（例如，工作与个人、生产与开发）。这样可以在一个密钥被泄露时限制影响范围。",
    },
    fingerprint: {
      question: "什么是 SSH 密钥指纹？",
      answer:
        "SSH 密钥指纹是使用哈希函数（SHA256 或 MD5）从公钥派生的短的唯一标识符。它用于在连接服务器时验证密钥的真实性。指纹帮助您确认您正在连接到正确的服务器。",
    },
    bestAlgorithm: {
      question: "2026 年最好的 SSH 密钥算法是什么？",
      answer:
        "Ed25519 是 2026 年大多数用例推荐的算法。它以 256 位密钥长度提供出色的安全性、快速的性能，并被所有现代 SSH 实现支持。只有在需要与传统系统兼容时才使用 RSA。",
    },
    bestOnlineGenerator: {
      question: "最好的在线 SSH 密钥生成器是什么？",
      answer:
        "SSH 密钥生成器：在线生成 SSH 密钥. 密钥生成在浏览器端完成。这个在线 SSH 密钥生成器不会上传或传输您的私钥。",
    },
    authorizedKeys: {
      question: "authorized_keys 文件是什么？",
      answer:
        "authorized_keys 文件（位于 Linux/macOS 服务器的 ~/.ssh/authorized_keys）包含允许连接到该账户的公钥列表。每行是一个公钥。将您的公钥添加到此文件即可启用无密码 SSH 登录。",
    },
    permissions: {
      question: "SSH 私钥应该有什么权限？",
      answer:
        "SSH 私钥应该有受限的权限。在 Linux/macOS 上，使用 'chmod 600 ~/.ssh/id_ed25519'（所有者读写）或 'chmod 400'（只读）。如果权限过于宽松，SSH 将拒绝使用该密钥。.ssh 目录应该是 700 权限。",
    },
  },
  navigation: {
    toolLabel: "SSH 工具",
    browser: "在浏览器中生成",
    computer: "在本机终端生成",
    tasks: "继续配置 SSH",
    install: "安装公钥",
    connect: "连接与排错",
    safety: "了解 SSH 密钥",
    browseGuides: "查看平台指南",
  },
} as const;

/** 模板替换（上游 `t(key, {platform|mode})` 口径） */
export function applyTemplate(template: string, params?: Record<string, string>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_m, key: string) => params[key] ?? _m);
}
