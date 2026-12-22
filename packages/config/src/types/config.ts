/**
 * 应用配置类型（app.yaml schema）
 *
 * 所有 AppConfig 子项接口定义，运行时默认值与解析逻辑见 ../config.ts
 */

/** ConfigConfig 配置中心 */
export interface ConfigConfig {
  /** 是否启用远程配置拉取（true=启动时按 http.baseUrl + url.setting 拉取远端配置；false=仅使用本地配置） */
  enable: boolean;
}

/** AppConfig 系统信息 */
export interface AppSystemConfig {
  /** 系统名称 */
  title: string;
  /** 平台版本号 */
  version: string;
  /** 平台标识码（storage 存储前缀，防止多个 app 共用同一 key） */
  systemCode: string;
  /** 是否开启鉴权 */
  openAuth: boolean;
  /** 品牌 Logo 地址（标题栏/侧边栏展示；可空，回退内置默认） */
  logoUrl?: string;
  /** 大尺寸品牌 Logo（欢迎页横幅、关于面板；缺省时依次回退 logoUrl → favicon） */
  logoLargeUrl?: string;
  /** 浏览器 favicon 地址（可空，回退内置默认） */
  favicon?: string;
  /**
   * wasm 加密模块不可用时是否允许降级启动（默认 false）。
   *
   * <p>仅供验收/弱设备环境显式开启：为 true 时 wasm 加载失败不阻断挂载，改为关闭存储加密、
   * 请求加密与签名，并在页面角标提示「加密未启用」。生产保持 false（失败即抛系统异常）。</p>
   */
  cryptoOptional?: boolean;
}

/** HttpConfig 请求配置 */
export interface HttpConfig {
  /** 远程 API 地址（后端接口基础路径） */
  baseUrl: string;
  /** 模块独立后端基础路径（如 device→/api/device，spider→/api/spider；缺省回退 baseUrl） */
  moduleBaseUrl: Record<string, string>;
  /** API 版本号（拼到请求 query，如 ?version=v1） */
  apiVersion: string;
  /** 是否启用请求配置 */
  enable: boolean;
  /** 请求是否加密 */
  encrypt: boolean;
  /** 请求超时时间（毫秒） */
  timeout: number;
  /** 重试次数 */
  retryCount: number;
  /** 重试间隔（毫秒） */
  retryDelay: number;
  /**
   * 请求时是否驱动顶部进度条（默认 false：请求静默，由页面内部动画表达加载态）。
   *
   * <p>兼容两种 yaml 写法：布尔值，或 `{ enable: boolean }` 能力开关写法。
   * 读取时请统一走 `resolveHttpShowLoading()` 归一化 —— 直接把对象塞进条件判断
   * 会得到「恒为真」，`{ enable: false }` 也会把进度条打开。</p>
   */
  showLoading: boolean | { enable?: boolean };
  /** 是否启用 x-sign 防重放签名（默认 false，未配置签名头时后端跳过） */
  sign: boolean;
  /** 签名密钥（与后端 NonceSignProperties secretKey 一致） */
  signSecret: string;
  /** 401/403 时弹出确认框还是直接跳转（confirm=弹出确认框，redirect=直接跳转，默认 confirm） */
  authFailAction: "confirm" | "redirect";
  /** 响应错误提示配置（yaml 可覆盖） */
  toast: HttpToastConfig;
  /** 后端 codec 协议请求体加密配置（对齐后端 plugin.api.decode：access-control-origin-key + AES/keylog） */
  requestCodec?: HttpRequestCodecConfig;
  /**
   * 离线缓冲与断网队列（默认关闭，显式 `enable: true` 才生效）。
   *
   * <p>开启后：GET/HEAD 成功响应写入 IndexedDB，网络不可用时回读最近一次成功结果；
   * 写请求在网络不可用时入队，浏览器恢复网络后自动重放。请求级可用
   * `http.get(url).buffer(false)` / `http.post(url).offlineQueue(false)` 关闭。</p>
   */
  offline?: HttpOfflineConfig;
}

/**
 * HTTP 离线缓冲与断网队列配置（app.yaml `httpConfig.offline`）。
 *
 * <p>字段全部可省略，缺省值见 `defaultAppConfig`。总开关为 {@link enable}。</p>
 */
export interface HttpOfflineConfig {
  /** 总开关（默认 false：不注册监听、不读写 IndexedDB，行为与未接入时一致） */
  enable?: boolean;
  /** 查询缓冲：GET/HEAD 成功响应落库，网络失败时回读（默认 true） */
  buffer?: boolean;
  /** 断网队列：写请求在确定断开（断网/连接被拒）时入队，联网后自动重放（默认 true） */
  queue?: boolean;
  /** 落盘加密：缓存响应体与队列请求体 AES 加密后写 IndexedDB（默认 true；无 wasm 桥/key 时拒绝落盘） */
  encrypt?: boolean;
  /** 查询缓存有效期（毫秒，0 = 不过期，默认 24 小时） */
  bufferTtl?: number;
  /** 查询缓存条数上限（默认 200，超出按最旧淘汰） */
  maxBufferEntries?: number;
  /** 断网队列条数上限（默认 100，超出丢弃最旧） */
  maxQueueSize?: number;
  /** 单条请求重放失败次数上限（默认 3，超过移出队列） */
  maxRetries?: number;
  /** 网络恢复后延迟多久开始重放（毫秒，默认 1000） */
  drainDelay?: number;
  /** IndexedDB 库名（缺省按应用 systemCode 生成） */
  dbName?: string;
}

/** HttpRequestCodecConfig 请求体编解码配置 */
export interface HttpRequestCodecConfig {
  /** 是否启用（配置 key 后按需开启；默认 false） */
  enable: boolean;
  /** 编解码密钥（与后端 plugin.api.decode.codec-request-key 一致） */
  key: string;
  /** 传输加解密类型：aes（共享密钥）或 keylog（每请求密钥交换） */
  type: "aes" | "keylog";
}

/** 响应错误提示配置 */
export interface HttpToastConfig {
  /** 是否启用统一错误提示（默认 true） */
  enable: boolean;
  /** 成功状态码（默认 "00000"，匹配即视为成功） */
  successCode: string;
  /** 校验字段：code=仅查 code，success=仅查 success，both=两者均查（默认 both） */
  field: "code" | "success" | "both";
  /** 不弹提示但依然 reject 的错误码列表（如 "session expired" 由 401 拦截器静默处理） */
  skipCodeList: string[];
}

/** StorageConfig 缓存与存储配置 */
export interface StorageConfig {
  /** 是否开启缓存加密（需同时配置 key 非空才真正加密；仅 encode=true 而 key 为空时退化为明文存储） */
  encode: boolean;
  /** 缓存加密密钥（encode 开启时必填；同时作为 prefix 为空时的命名空间前缀） */
  key: string;
  /** 存储命名空间前缀（为空时依次取 storage.key / app.systemCode，最后兜底 "system"） */
  prefix: string;
  /** 指定不添加前缀的 key（跨应用共享） */
  noPrefixKeys: string[];
  /**
   * 指定按用户隔离的 key（不同登录账号各自独立一份，不互相串数据）。
   *
   * 适用场景：
   *   - tabs / layout / user-config：用户偏好
   *   - double-second-fixed / weather-location / ai-character-messages：用户状态
   *   - map-toolbar-collapsed / re-progress-history：用户工具状态
   *   - field-history：按子 key 动态拼的业务前缀（如 `field-history:env`），
   *     加进列表即可让字段历史按账号隔离；不加则同应用同浏览器共享一份
   *
   * 拼接规则（与 prefix 配合）：
   *   - 命中 userScopeKeys 的 key → ${prefix}:${userId}:${name}
   *   - 未命中则走原规则 → ${prefix}:${name}
   *
   * 条目可为**完整 key** 或**业务前缀**：完整 key 精确匹配；前缀条目以冒号接子 key 命中
   *（`field-history` → `field-history:env`），不会让 `tab` 误命中 `tabs`。
   *
   * 未登录时 userId 取 "anonymous"，所有游客共用一份；登录后自动隔离。
   */
  userScopeKeys: string[];
}

/** 水印配置 */
export interface WatermarkConfig {
  /** 是否开启全局水印 */
  enable: boolean;
  /** 水印文案（支持多行数组） */
  text?: string | string[];
  /** 水印颜色（hex，如 #409EFF；亮色主题） */
  color?: string;
  /** 暗色主题水印颜色（缺省沿用 color） */
  darkColor?: string;
  /** 图片水印地址（配置后优先于文字水印；亮色主题） */
  image?: string;
  /** 暗色主题图片水印地址（缺省沿用 image） */
  imageDark?: string;
  /** 图片水印显示宽度（px），高度等比缩放，缺省 120 */
  imageWidth?: number;
  /** 透明度 0~1 */
  alpha?: number;
  /** 旋转角度（度） */
  rotate?: number;
  /** 字号（px），缺省 20 */
  fontSize?: number;
  /** 字体族，缺省「宋体」 */
  fontFamily?: string;
  /** 瓦片横向间距（px），缺省 60 */
  gapX?: number;
  /** 瓦片纵向间距（px），缺省 50 */
  gapY?: number;
  /** 层级，缺省 9999 */
  zIndex?: number;
  /** 是否拼入溯源信息（当前用户/生成时间），缺省 true */
  trace?: boolean;
}

/** 安全配置 */
export interface SecurityConfig {
  /** 百度 js 反调试（开启调试模式直接跳走） */
  baiduJs: BaiduJsConfig;
  /** 动态字体加密（防止 OCR 识别） */
  dynamicFont: {
    /** 是否启用 */
    enable: boolean;
  };
  /** OCR 混淆（页面文本混淆，防止抓取） */
  ocrObfuscation: {
    /** 是否启用 */
    enable: boolean;
  };
  /** 全局水印（默认关闭；后端 Watermark* 设置变更后由热重载联动） */
  watermark: WatermarkConfig;
}

/** 百度 js 反调试配置 */
export interface BaiduJsConfig {
  /** 是否启用 */
  enable: boolean;
  /** 外部反调试脚本地址（可选；配置后动态注入 <script> 加载，与内置监听互补） */
  url?: string;
  /** 调试模式动作：clear=清空页面 / redirect=跳转 */
  action?: "clear" | "redirect";
  /** 调试模式跳转地址（action=redirect 且为空时跳首页） */
  jumpUrl: string;
}

/** 权限配置 */
export interface PermissionConfig {
  /** 超级管理员角色标识（前端据此判断用户是否 superadmin） */
  superadmin: string;
  /** 管理员角色标识列表（命中其一即视为管理员；默认含 superadmin，保证超管同时具备管理权限） */
  admin: string[];
}

/** 令牌配置 */
export interface TokenConfig {
  /** 是否启用 token 刷新（总开关，false 时手动 refresh() 与定时刷新均不生效） */
  refresh: boolean;
  /** 是否开启 token 定时刷新（需 refresh 开启且 url.refreshToken 非空） */
  autoRefresh: boolean;
  /** accessToken 存储 key */
  accessTokenKey: string;
  /** refreshToken 存储 key */
  refreshTokenKey: string;
  /** userInfo 存储 key */
  userInfoKey?: string;
  /** 刷新间隔（毫秒） */
  refreshInterval: number;
  /** 提前刷新时间（毫秒，在过期前多久刷新） */
  advanceRefresh: number;
}

/** 国际化配置 */
export interface I18nConfig {
  /** 默认语言 */
  defaultLocale: string;
  /** 支持的语言列表 */
  locales: string[];
}

/** 用户布局配置 */
export interface LayoutConfig {
  /** 是否启用布局保存（false=不保存布局，只读模式） */
  enable?: boolean;
  /** 配置来源（local: 本地 / remote: 远程，仅 enable=true 时生效） */
  source: "local" | "remote";
}

/** 菜单配置 */
export interface MenuConfig {
  /** 父菜单只有单个子菜单时是否折叠到父级（默认 true） */
  collapseSingleChild: boolean;
  /**
   * 单根炸开：当顶级只有一个一级分组菜单时，是否把它的子菜单提升为顶级显示（默认 false）。
   * 例如顶级仅有「系统管理」时，开启后其下子菜单直接作为一级菜单，不再包一层分组。
   */
  flattenSingleRoot?: boolean;
  /** 菜单缺省图标：菜单未配置 icon 时兜底显示，避免图标位空白（默认 koi-text-menu） */
  defaultIcon?: string;
  /**
   * 折叠时整个菜单是否收缩为一个按钮（默认 false）。
   *
   * - false：折叠后显示 mini 图标菜单条（Element Plus 默认行为）
   * - true：折叠后不渲染菜单，只保留一个「展开菜单」按钮，点击恢复完整菜单
   *
   * 仅垂直布局（layout=vertical）生效；支持 app.yaml 与顶部设置抽屉（可持久化）。
   */
  collapseToButton?: boolean;

  /**
   * 菜单折叠形态（app.yaml menuConfig.collapse，仅垂直布局生效；迭代自 collapseToButton）。
   *
   * - `showButton`：菜单折叠后是否显示「展开菜单」按钮。
   * - `showBar`：菜单折叠后是否保留迷你条（yes=迷你侧边栏，当前默认；no=菜单区不渲染，
   *   让出整条 56px 宽度，主内容区可以铺满）。
   *
   * 与 `collapseToButton` 的映射：
   *   collapseToButton=true    → collapse.showButton=true, collapse.showBar=no
   *   collapseToButton=false   → collapse.showButton=false, collapse.showBar=yes
   */
  collapse?: MenuCollapseConfig;

  /**
   * 分组导航增强：是否启用「分组标题排版 + 子项图标 + 底部设置条目」这套样式（默认 true）。
   *
   * - true：分组标题按分区标题排版（加大字号、加粗、深色），子项带图标；
   *   纵向布局底部显示带文字的「设置」条目（图标 + 文字 + 上方分隔线）
   * - false：分组标题回退为小号灰色弱化样式，纵向布局底部只保留纯图标按钮
   *
   * 仅纵向布局（vertical / classic / columns / double / optimum / group）生效。
   * 可在 app.yaml 的 menuConfig.groupNav 与 main.ts 的 createContextApp({ defaults }) 两处配置，
   * app.yaml 优先级更高；两处都不配置时取默认 true。
   */

  groupNav?: boolean;

  /**
   * 侧边栏底部入口（设置 / 帮助 / 关于…）。
   *
   * <p>一个条目时直接渲染成按钮（与历史行为一致）；多个条目时主按钮弹出菜单。
   * 每个条目可选两种模式：{@code route} 跳路由、{@code dialog} 打开弹框。</p>
   */
  footer: MenuFooterConfig;
}

/**
 * 菜单折叠形态配置（app.yaml menuConfig.collapse）。
 *
 * 与 `collapseToButton` 正交且可映射（统一的配置真相，旧 key 可向下兼容）：
 *   collapseToButton=true    → collapse.showButton=true, collapse.showBar=no
 *   collapseToButton=false   → collapse.showButton=false, collapse.showBar=yes
 *
 * - showButton=false + showBar=yes   → 折叠后只显示 mini 图标菜单条（当前默认）
 * - showButton=true  + showBar=no    → 折叠后菜单区只保留一个「展开菜单」按钮
 * - showButton=true  + showBar=yes   → mini 菜单条 + 展开按钮（两者都留）
 * - showButton=false + showBar=no    → 折叠后侧边栏整体隐藏（主内容区铺满）
 */
export interface MenuCollapseConfig {
  /** 折叠后是否显示「展开菜单」按钮（默认 false） */
  showButton?: boolean;
  /** 折叠后是否显示迷你侧边栏（yes=迷你条，当前默认；no=菜单区不渲染，让出整条宽度） */
  showBar?: "yes" | "no";
}

/**
 * 入口条目的弹出类型（顶部入口与底部入口通用）。
 *
 * - `route`（底部默认）：当前应用内跳 path；
 * - `page`（顶部默认）：新浏览器标签打开 path（目标为 meta.standalone 无壳页时即「独立页面」，靠共享登录态放行、不被守卫套壳/跳登录）；
 * - `dialog`：当前页弹框展示 description + children；
 * - `menu`：弹出 popover 菜单列出 children，子项各自再按自己的 mode 递归执行。
 */
export type MenuFooterEntryMode = "route" | "dialog" | "page" | "menu";

/**
 * 侧边栏底部的一个入口条目。
 *
 * <p>三种模式：</p>
 * <ul>
 *   <li>{@code route}（默认）：点击在当前应用内跳 {@code path}；目标路由未注册时该条目整体隐藏
 *       （各应用按需装配路由树，留一个必然 404 的死链比隐藏更糟）；</li>
 *   <li>{@code page}：点击在<b>新浏览器标签页</b>打开 {@code path}（内部路由或 http(s) 外链均可）；
 *       内部路由未注册且非外链时该条目隐藏；</li>
 *   <li>{@code dialog}：点击打开弹框；弹框内容优先渲染 {@code children} 子项列表，
 *       没有子项时只显示 {@code description} 文案。</li>
 * </ul>
 */
export interface MenuFooterEntry {
  /** 唯一键（多条目时用于 v-for key） */
  key: string;
  /** 条目文案 */
  label: string;
  /** 图标名（ReIcon 可识别的名称，如 Setting / anim:tabler:settings） */
  icon?: string;
  /** 行为模式，缺省 route */
  mode?: MenuFooterEntryMode;
  /** route / page 模式的目标路由（page 亦可为 http(s) 外链） */
  path?: string;
  /** dialog 模式的说明文案 */
  description?: string;
  /** dialog / menu 模式下列出的子项（点继续走各自模式，可再嵌套 menu/dialog） */
  children?: MenuFooterEntry[];
  /** 是否仅管理员可见（默认 false） */
  admin?: boolean;
}

/** 侧边栏底部入口配置（app.yaml menuConfig.footer） */
export interface MenuFooterConfig {
  /**
   * 是否显示底部入口（默认 true，保持历史行为）。
   *
   * <p>即便为 true，条目也会按「路由是否注册 / 是否管理员」再过滤；
   * 全部条目都不可用时整块不渲染。</p>
   */
  enable: boolean;
  /** 主按钮文案（单条目时就是该按钮；多条目时是入口按钮名） */
  label: string;
  /** 主按钮图标 */
  icon: string;
  /** 条目列表：1 个=直接按钮，多个=弹层菜单 */
  entries: MenuFooterEntry[];
}

/** 上传配置 */
export interface UploadConfig {
  /** 是否启用上传（false=关闭上传能力） */
  enable: boolean;
  /** 单个文件大小上限（字节） */
  maxSize: number;
  /** 允许的文件扩展名 */
  accept: string[];
}

/** UrlConfig 接口地址（集中管理，改接口只改这里，调用方无需感知实现） */
export interface UrlConfig {
  /** 登录接口 */
  login: string;
  /** 登出接口 */
  logout: string;
  /** 当前用户信息接口；空字符串关闭启动时的用户资料刷新 */
  me: string;
  /** 刷新 token 接口 */
  refreshToken: string;
  /** 验证码接口 */
  captcha: string;
  /** 默认配置接口（登录页/首页拉取后端配置合并到 getConfig） */
  setting: string;
  /** 远程菜单接口 */
  menu: string;
  /** 用户布局接口（GET/PUT /v2/user/layout，获取/保存用户布局并缓存） */
  layout: string;
  /** 文件上传接口（GET/POST，如 /v2/file/upload） */
  upload: string;
  /** 短信验证码发送接口 */
  smsSend: string;
  /** 短信验证码登录接口 */
  smsLogin: string;
  /** 邮箱验证码发送接口 */
  emailSend: string;
  /** 邮箱验证码登录接口 */
  emailLogin: string;
  /**
   * 调度治理接口前缀（pages/job 整包用）。
   *
   * <p>同一份 pages/job 被两个宿主复用，出口不同：采集控制台没有平台统一认证，
   * 用 job-starter 那个带 {@code @Ignore} 的控制台出口 {@code /v2/scheduler}；
   * 系统管理应用有平台认证，直接用 job-starter 自带的 {@code /v2/job}。
   * 写死任何一个都会让另一个宿主的调度页全 404，故交由各应用配置。</p>
   */
  jobApi: string;
  /** 头像框字典接口（GET，如 /v2/avatar-frame/list） */
  avatarFrameList: string;
  /** 头像框解锁记录接口（GET，如 /v2/avatar-frame/user） */
  avatarFrameUser: string;
  /** 头像框解锁接口（POST，如 /v2/avatar-frame/acquire） */
  avatarFrameAcquire: string;
  /** 壁纸预设目录接口（GET，如 /v2/wallpaper/list） */
  wallpaperList: string;
  /** 我的壁纸设置接口（GET/PUT，如 /v2/wallpaper/mine） */
  wallpaperMine: string;
  /** 壁纸上传记录接口（GET/POST/DELETE，如 /v2/wallpaper/uploads） */
  wallpaperUploads: string;
  /** 饰品目录接口（GET，如 /v2/ornament/list） */
  ornamentList: string;
  /** 我的饰品佩戴接口（GET/PUT，如 /v2/ornament/mine） */
  ornamentMine: string;
  /** 饰品领取记录接口（GET，如 /v2/ornament/grants） */
  ornamentGrants: string;
  /** 饰品领取接口（POST，如 /v2/ornament/acquire） */
  ornamentAcquire: string;
  /** 我的搭配方案保存/删除接口（PUT/DELETE，如 /v2/ornament/outfit） */
  ornamentOutfit: string;
  /** 我的搭配方案列表接口（GET，如 /v2/ornament/outfit/list） */
  ornamentOutfitList: string;
}

/** 环境配置 */
export interface EnvConfig {
  /** 当前环境（dev / test / prod） */
  env: "dev" | "test" | "prod";
}

/** 系统配置 */
export interface SystemConfig {
  /** 是否显示消息组件 */
  showMessage: boolean;
  /** 是否显示配置组件 */
  showConfig: boolean;
  /** 是否显示日志组件 */
  showLog: boolean;
  /** 是否显示监控组件 */
  showMonitor: boolean;
}

/** 加密配置 */
export interface CryptoConfig {
  /** wasm 加密模块地址 */
  wasmUrl: string;
  /** 默认加密算法（aes / sm2 / sm3） */
  algorithm: string;
}

/** 登录页功能特性标签 */
export interface LoginFeatureTag {
  /** icon 名称（element-plus / unocss icon） */
  icon: string;
  /** 显示文案 */
  text: string;
}

/**
 * 滑块验证方式标签（登录页滑块验证的交互形态）。
 *
 * - simple：从零拖动滑块（目前 koi 登录页的「向右滑动完成验证」）
 * - puzzle：图片拼图：底图缺一块，用户把从原图抠出的拼图块拖回缺口即通过
 */
export type SliderVerifyType = "simple" | "puzzle";

/**
 * 图片拼图验证配置（app.yaml loginConfig.sliderPuzzle）。
 *
 * <p>不配图片时使用内置默认插画，插画加载失败再回退 Canvas 渐变占位图，开箱即用。</p>
 */
export interface PuzzleVerifyConfig {
  /** 拼图底图（可选；不配用内置默认图，登录页同款插画） */
  image?: string;
  /** 判定通过的容差（px，拼图块与缺口的横向对齐误差，默认 8） */
  tolerance?: number;
  /** 干扰拼图块数量（底图上叠加的白色半透明假块，增加辨识难度；0=关闭，默认 2） */
  interferenceCount?: number;
}

/**
 * 第三方人机验证（行为验证码）配置（app.yaml login.thirdPartyCaptcha）。
 *
 * <p>配置 {@code provider} 后，登录页用它替代本地滑块/拼图：前端加载服务商 widget，
 * 用户通过后拿到一次性凭证，随登录/发信请求以 {@code X-Captcha-Token} 头提交；
 * 服务端用后端 {@code plugin.captcha.third-party.*} 的密钥换真实结论。
 * 这里只放公开参数（场景 ID / sitekey），密钥只配在后端。</p>
 *
 * <p>未配置 {@code provider} 或缺少该服务商必需的公开参数时，登录页回落到本地滑块。</p>
 */
export interface ThirdPartyCaptchaConfig {
  /**
   * 服务商别名：aliyun=阿里云验证码 2.0 / geetest=极验 4 代 /
   * tencent=腾讯云验证码 / turnstile=Cloudflare Turnstile。
   */
  provider?: "aliyun" | "geetest" | "tencent" | "turnstile" | (string & {});
  /** 阿里云：验证码场景 SceneId（控制台「验证码场景」） */
  sceneId?: string;
  /** 阿里云：接入前缀 prefix（控制台实例详情给出，缺失时 widget 无法初始化） */
  prefix?: string;
  /** 阿里云：地域（默认 cn） */
  region?: string;
  /** 极验：验证码 ID（gt4 captchaId） */
  captchaId?: string;
  /** 极验：展示形态，float=浮动弹层（默认） / popup=居中弹窗 / bind=绑定容器 */
  product?: "float" | "popup" | "bind";
  /** 腾讯云：验证码应用 ID（CaptchaAppId） */
  appId?: string;
  /** Cloudflare Turnstile：站点密钥 sitekey */
  siteKey?: string;
  /** 语言（服务商支持时透传，默认 zh-CN） */
  language?: string;
}

/**
 * 登录类型（app.yaml loginConfig.types 的一项）
 *
 * <p>一个登录类型 = 登录页上的一张选择卡片 + 登录时使用的一套后端地址。
 * 数组顺序即卡片顺序；只配一项时登录页不显示切换器。</p>
 */
export interface LoginTypeConfig {
  /** 类型标识（web / tenant 等，自定义，用于日志与埋点） */
  type: string;
  /** 卡片标题（支持 i18n key 或直接写中文） */
  title: string;
  /** 卡片描述（一行说明这个入口适合谁） */
  description?: string;
  /** 卡片图标：Element Plus 图标名（User / OfficeBuilding 等） */
  icon?: string;
  /**
   * 该类型的后端基础地址。
   *
   * <p>留空 = 沿用 app.yaml 的 httpConfig.baseUrl（同源，走 vite/nginx 代理）；
   * 填了绝对地址（如 https://tenant.example.com）则登录与后续请求都发往该地址。</p>
   */
  baseUrl?: string;
  /**
   * 是否需要用户手填租户编码。
   *
   * <p>租户入口的地址若是固定的独立站点，这里保持 false：地址已经决定了租户；
   * 只有「一个地址服务多个租户、按编码分流」时才置 true。</p>
   */
  tenantCode?: boolean;
}

/** 登录页配置 */
export interface LoginConfig {
  /**
   * 登录类型列表（app.yaml loginConfig.types）。不配时等价于只有一项 web 普通登录。
   *
   * <p>登录页按数组顺序渲染卡片与描述；只有一个类型时不显示选择器。</p>
   */
  types: LoginTypeConfig[];
  /** 是否启用图形验证码（默认关闭） */
  captcha: boolean;
  /**
   * 是否显示「短信验证码登录」入口。
   *
   * <p>来自后端配置 {@code OpenSmsLogin}（default 分组，落到 {@code login.smsLogin}）；
   * 入口最终是否出现还要看 {@code other.smsLogin.enable}（短信发信账号是否可用），
   * 两者同时为真才显示。见 {@code ReLoginForm} 的 {@code smsLoginAvailable}。</p>
   */
  smsLogin: boolean;
  /**
   * 短信登录「获取验证码」前是否先弹图片拼图验证（app.yaml loginConfig.smsSlider）。
   *
   * <p>开启后点击发送按钮先弹拼图，拼对才开始发信；同一会话通过一次后不再重复弹出。
   * 服务端 60s 发送间隔（SmsCodeServiceImpl 的 SEND_INTERVAL_SECONDS）始终独立生效。</p>
   */
  smsSlider: boolean;
  /** 是否启用 OTP 动态口令（TOTP，6 位数字） */
  otp: boolean;
  /** 是否启用滑块验证（前端滑动校验） */
  slider: boolean;
  /** 滑块验证方式（simple=普通滑块，puzzle=图片拼图滑块；缺省为 puzzle） */
  sliderType: SliderVerifyType;
  /** 登录认证形态：redirect=命中 401/403 直接跳登录页（默认） / dialog=在当前应用内弹窗强制登录 */
  accessMode: "redirect" | "dialog";
  /** 图片拼图滑块的参数（sliderType=puzzle 时生效；不配则自动生成占位图） */
  sliderPuzzle?: PuzzleVerifyConfig;
  /**
   * 第三方人机验证（行为验证码）配置。
   *
   * <p>配了 {@code provider} 且公开参数齐全时，登录页用它替代本地滑块/拼图；
   * 服务端密钥在 {@code plugin.captcha.third-party.*}，两边服务商必须一致。</p>
   */
  thirdPartyCaptcha?: ThirdPartyCaptchaConfig;
  /** 品牌名（登录页 / 浏览器标题） */
  brandName: string;
  /** 品牌 Logo（登录页左上角/品牌区） */
  logoUrl: string;
  /** 默认用户头像（无头像时使用，GitHub/图床 URL） */
  avatarUrl: string;
  /** 欢迎语 */
  welcome: string;
  /** 主标题 */
  title: string;
  /** 描述（副标题下方） */
  description: string;
  /** 左侧大图（kf 介绍图） */
  imageUrl: string;
  /** 功能特性标签 */
  featureTags: LoginFeatureTag[];
  /** 备案号；为空串则不显示备案区域 */
  beiAnHao: string;
}

/** 路由模式：static=静态路由写死 / module=按 page 模块装配 / remote=后端菜单接口返回 */
export type RouteMode = "static" | "module" | "remote" | "all";

/** 地址栏查询参数加密配置（route.queryCrypto） */
export interface QueryCryptoConfig {
  /** 是否开启（缺省开启） */
  enabled?: boolean;
  /** 加密口令（缺省用内置默认值；建议部署时在 app.yaml 的 route.queryCrypto.key 覆盖） */
  key?: string;
  /** 追加保持明文的参数名（在内置白名单基础上合并，内置见 @repo/utils 的 DEFAULT_QUERY_PLAIN_KEYS） */
  plainKeys?: string[];
}

export interface RouteConfig {
  /** 路由模式（static / module / remote / all） */
  mode: RouteMode;
  /**
   * 远程菜单接口地址（mode=remote 时生效）。
   * 等价于 urlConfig.menu：getMenu() 实际拉取使用 urlConfig.menu（见 core/api）。
   * 此字段冗余保留，两者不一致时以 urlConfig.menu 为准。
   */
  remoteUrl: string;
  /** 远程基础上是否合并本地静态路由（mode=remote 时生效） */
  mergeLocalMenu: boolean;
  /** 本地业务路由模块路径（mode=module 时生效，对应 monorepo pages 模块） */
  modulePaths: string[];
  /** 远程菜单允许的路径前缀白名单（为空不过滤；命中保留，未命中过滤） */
  allowPrefixes: string[];
  /** 无需登录即可访问的路由白名单 */
  whiteList: string[];
  /** 登录页路径 */
  loginPath: string;
  /** 首页路径（layout 重定向目标） */
  homePath: string;
  /** 个人中心路径（layout 子路由，主题提供 mine 组件时生效） */
  personagePath: string;
  /** 404 路径 */
  notFoundPath: string;
  /** 403 路径 */
  forbiddenPath: string;
  /** 500 路径 */
  serverErrorPath: string;
  /** 地址栏查询参数加密：hash 路由 query 里的业务 id（releaseId/hostId/identityId 等）统一脱敏 */
  queryCrypto?: QueryCryptoConfig;
}

/**
 * 业务能力开关表
 *
 * 键为能力 key（见 @repo/core 的 BACKEND_CAPABILITIES 注册表），值为是否启用：
 *   - true / 未配置：启用。前端按注册表探测后台接口，命中走后台，未命中回落三方；
 *   - false：停用。不发探测/不请求后台接口（避免无谓 404），对应入口一并隐藏。
 *
 * 键是开放的：注册表新增能力后 app.yaml 直接写同名键即可，无需改本类型。
 */
export type CapabilityConfig = Record<string, boolean>;

/** 其它配置 */
export interface OtherConfig {
  /** 主题（default / koi） */
  themeId: string;
  /** 日志级别（trace / debug / info / warn / error，默认 info） */
  logLevel: string;
  /** 主题配置抽屉关闭是否二次确认（默认 false 直接关闭） */
  themeConfigCloseConfirm: boolean;
  /** 状态颜色（与主题色一致的基础色，用于按钮/标签等状态组件） */
  statusColors: StatusColorConfig;
  /** 业务能力开关（app.yaml other.capabilities；关闭后不探测不请求，抽屉里不再显示该项） */
  capabilities: CapabilityConfig;
  /** 框架组件显隐开关（Header 工具栏 / 布局组件） */
  toolbar: ToolbarConfig;
  /** 顶部计时器（@repo/work 定时器 Worker，多时区最多 3 个，UTC ±12） */
  timer: TimerConfig;
  /** 天气配置（Open-Meteo 免费 API，enable 显隐，经纬度定位，默认每小时缓存） */
  weather: WeatherConfig;
  /** 汇率配置（顶栏汇率组件，symbols 决定面板与查询展示的币种对列表） */
  exchangeRate: ExchangeRateConfig;
  /** 贵金属行情配置（首页「贵金属行情」组件，默认关闭） */
  metals: MetalsConfig;
  /** 大屏配置（顶栏入口 + 独立路由 URL，开启后顶栏显示大屏图标、菜单注入大屏路由） */
  bigscreen: BigscreenConfig;
  /** 无障碍配置（读屏优化 / 高对比度 / 语音朗读） */
  accessibility: AccessibilityConfig;
  /** 开发工具配置（标尺 / 网格 / 悬停检查，仅开发/测试环境） */
  devTools: DevToolsConfig;
  /** 热力图配置（用户点击热点覆盖层，仅开发/测试环境） */
  heatmap: HeatmapConfig;
  /** 性能监控配置（FPS / 内存 / CPU 等，实时指标悬浮） */
  performance: PerformanceConfig;
  /** AI 对话配置（webllm 本地推理 / vendor 厂商 API） */
  aiChat: AiChatConfig;
  /** 首页配置 */
  home: HomeConfig;
  /** 头像框配置 */
  avatarFrame: AvatarFrameConfig;
  /** 壁纸配置（个人中心自定义背景） */
  wallpaper: WallpaperConfig;
  /** 饰品配置（个人中心「饰品」页签） */
  ornament: OrnamentConfig;
  /** 加载动画配置（部署侧接管，默认关闭） */
  loaderConfig: LoaderDeployConfig;
  /** 空状态（ReEmpty）默认样式（主题配置里仅 admin 可改） */
  emptyState: EmptyStateConfig;
  /** 多标签页栏（app.yaml other.tabsBar） */
  tabsBar: TabsBarConfig;
  /** 布局显隐开关（app.yaml other.layout；应用入口读它覆盖壳的顶栏/页签显隐） */
  layout?: LayoutToggleConfig;
  /**
   * 邮箱验证码能力（后端派生配置 {@code other.emailVerify.enable}）。
   *
   * <p>服务器邮箱发信通道是否已配置，个人中心「验证邮箱」等入口据此显隐。
   * 未下发时按关闭处理。</p>
   */
  emailVerify?: CapabilitySwitchConfig;
  /**
   * 短信发信能力（后端派生配置 {@code other.smsLogin.enable}）。
   *
   * <p>服务器短信账号是否可用；与 {@code login.smsLogin} 一起决定登录页
   * 「短信验证码登录」入口是否出现。</p>
   */
  smsLogin?: CapabilitySwitchConfig;
}

/** 单项能力开关（后端派生下发，{@code enable} 表示可用） */
export interface CapabilitySwitchConfig {
  /** 能力是否可用 */
  enable: boolean;
}

/**
 * 布局显隐开关（app.yaml `other.layout`）。
 *
 * <p>部署侧定调「这个控制台要不要顶栏 / 页签」：应用入口（main.ts）在 mount 后
 * 读取并写入 global store，未配置的项回退到应用自己的默认值。</p>
 */
export interface LayoutToggleConfig {
  /** 是否显示顶部 header（未配置由应用入口决定） */
  headerShown?: boolean;
  /** 是否显示标签页栏（未配置由应用入口决定） */
  tabsShown?: boolean;
}

/**
 * 多标签页栏配置（app.yaml `other.tabsBar`）。
 *
 * <p>这里只放「部署侧能定调、用户也能改」的项：yaml 给默认值，
 * 主题配置抽屉里改的是本机用户偏好（存 localStorage，与主题色同一档），
 * 两者合起来才是运行时口径（见 theme 的 {@code Tabs/tabsSettings.ts}）。</p>
 *
 * <p>四个行为各自独立，写 false 即整体关掉该行为，与没有这段配置时逐字一致：</p>
 * <ul>
 *   <li>{@code inactiveDimmed}：未激活页签置灰（与激活页签拉开对比）；</li>
 *   <li>{@code wheelSwitch}：鼠标停在页签栏上滚动滚轮即切换页签
 *       （关闭时滚轮只做横向滚动）；</li>
 *   <li>{@code sleep}：未激活页签在延迟到达后释放组件（停止内存占用），
 *       再次点击时按全新页面挂载 —— <b>未保存的表单会丢</b>，需要保活的路由写进 exclude；</li>
 *   <li>{@code memoryTip}：悬浮页签显示该页签的内存占用（估算值，仅 Chromium 有采样）。</li>
 * </ul>
 */
export interface TabsBarConfig {
  /** 未激活页签置灰（默认 true） */
  inactiveDimmed: boolean;
  /**
   * 页签最小宽度（px，默认 96）。
   *
   * <p>短标题（两个字）不至于缩成一个小方块，长标题仍按 max-width 220px 省略。
   * 写 0 表示不限制（宽度完全由标题决定）。</p>
   */
  minWidth: number;
  /** 滚轮切换页签（默认 true；关闭时滚轮保持横向滚动） */
  wheelSwitch: boolean;
  /** 未激活页签自动休眠（释放组件内存） */
  sleep: TabsSleepConfig;
  /** 悬浮显示页签内存占用（估算） */
  memoryTip: TabsMemoryTipConfig;
}

/**
 * 页签自动休眠配置（app.yaml `other.tabsBar.sleep`）。
 *
 * <p>休眠 = 把该页签的组件名从 keep-alive 的 include 里摘掉，Vue 随即卸载组件、
 * 释放其中一切状态（表格数据、表单草稿、定时器）。用户再次点开时按新页面挂载。</p>
 *
 * <p>这是「用状态换内存」的取舍：默认开着，但延迟给到 5 分钟，
 * 且固定页签（isAffix=1）与 exclude 命中的路由永不休眠。</p>
 */
export interface TabsSleepConfig {
  /** 是否启用（默认 true） */
  enable: boolean;
  /**
   * 切走后多久休眠（毫秒，默认 300000 = 5 分钟）。
   *
   * <p>写 0 表示切走即休眠；上限 1 小时（超过按 1 小时算，避免写错单位导致永不触发）。</p>
   */
  delay: number;
  /**
   * 常驻路由（path 前缀匹配，如 {@code /ai/chat}），命中的页签不参与休眠。
   *
   * <p>用于「切走就丢状态代价太大」的页面：长对话、长表单、正在跑任务的页面。</p>
   */
  exclude: string[];
}

/** 页签内存悬浮提示配置（app.yaml `other.tabsBar.memoryTip`） */
export interface TabsMemoryTipConfig {
  /** 是否显示（默认 true） */
  enable: boolean;
}

/**
 * 空状态（ReEmpty）默认样式（app.yaml `other.emptyState`）。
 *
 * <p>只决定「组件没有显式传 layout 时」用哪种样式：显式 prop 永远优先，
 * 所以业务里写死的 {@code <ReEmpty layout="plot">} 不受影响。</p>
 *
 * <ul>
 *   <li>{@code enable: false}：一律回落 el-empty，与没有这段配置时逐字一致；</li>
 *   <li>{@code layout}："el"（el-empty）/ "plot"（hairline 动画图）。</li>
 * </ul>
 *
 * <p>主题配置抽屉里的「空状态样式」仅 admin 可见可改，改动写回 appConfig，
 * 由 config.ts 的持久化 watch 落到用户配置里。</p>
 */
export interface EmptyStateConfig {
  /** 是否启用配置（false 时全部回落 el-empty） */
  enable: boolean;
  /** 未显式传 layout 时使用的样式 */
  layout: "el" | "plot";
  /**
   * 「plot（动画图）」用哪个 hairline 图形（默认 "plot"）。
   *
   * <p>hairline 有三十多个图形，空状态不该写死一款；这里存**键名**，
   * 可选键见 {@code @repo/ui} 的 {@code HAIRLINE_FIGURE_KEYS}，
   * 非法值自动回落 "plot"，不会白屏。</p>
   */
  hairline: string;
}

/**
 * 加载动画的部署侧配置（app.yaml `other.loaderConfig`）。
 *
 * <p><b>默认 {@code enable: false}：完全不接管</b> —— 行为与没有这段配置时逐字一致，
 * 用户在主题配置抽屉里自选，选择存在 localStorage。</p>
 *
 * <p>写成 {@code enable: true} 即「部署侧锁定」：动画与主色由本段决定，
 * 主题配置里的选择器置灰、点了也不生效。三处一起跟随：</p>
 * <ul>
 *   <li>首屏 {@code public/loader.js}：启动时把值写进 localStorage，<b>下次刷新</b>生效
 *       （该脚本在 app.yaml 拉取之前就已执行，当次首屏来不及改）；</li>
 *   <li>应用内 {@code ReLoader}：订阅同一个动画键，当次启动即生效；</li>
 *   <li>主题配置预览：与 ReLoader 同一份 HTML/CSS，同一款动画。</li>
 * </ul>
 *
 * <p>{@code size} 只作用于首屏（应用内按各调用点的尺寸档位，本来就不该被统一成
 * 同一个像素值）；{@code color} 与 {@code speed} 首屏与应用内都生效，
 * 保证两处主色与节奏一致。</p>
 */
export interface LoaderDeployConfig {
  /** 是否由部署侧接管（默认 false：不接管，交给用户在主题配置里选） */
  enable: boolean;
  /**
   * 动画键（默认 dots）：
   *   - {@code dots}      三个圆点
   *   - {@code rings}     科技圆圈
   *   - {@code dino}      像素恐龙
   *   - {@code ripple}    水波涟漪
   *   - {@code orbit}     双轨环绕
   *   - {@code bars}      音量柱
   *   - {at code matrix}    点阵
   *   - {at code conveyor}  传送带
   *   - {at code pillars}   柱阵
   *   - {at code cards}     卡片翻动
   *   - {at code none}      无动画（只留遮罩）
   *
   * <p>全部是纯 CSS 动画：首屏与应用内共用同一份定义，填哪个都能在首屏看到。</p>
   *
   * 历史键（default / spin / dinoGame / clock 等）也会被折到最近的现行键，
   * 与 localStorage 的读取规则一致。
   */
  animation: string;
  /**
   * 首屏动画基准边长（px，8~512）。
   *
   * <p>写单个数字（如 {@code 96}）表示宽窄屏同值；写对象则按断点分两档
   * （{@code narrow} < 768px、{@code wide} ≥ 768px）。手机首屏用小尺寸、
   * 桌面用大尺寸，同一份配置就能兼顾。</p>
   */
  size: LoaderDeploySizeConfig | number;
  /** 动画主色（hex / rgb / hsl，默认 #406eeb） */
  color: string;
  /**
   * 速度倍率（0.5~3，默认 1 = 原速）。
   *
   * <p>实现上是 CSS 变量 {@code --sla-rate}：所有动画时长都写成
   * {@code calc(Ns / var(--sla-rate,1))}，所以一处改倍率、全部动画同步变快变慢，
   * 不会出现"某一款还按原速跑"。</p>
   */
  speed: number;
  /**
   * 主色是否跟随主题主色（{@code --el-color-primary}）。
   *
   * <p>为 true 时忽略 {@code color}，动画与系统主题色保持一致（换主题不用重新配 loader）；
   * 为 false 时用 {@code color}。默认 false，与接入前逐字一致。</p>
   */
  adaptColor: boolean;
}

/** 首屏尺寸的两档取值 */
export interface LoaderDeploySizeConfig {
  /** 窄屏（<768px） */
  narrow: number;
  /** 宽屏（≥768px） */
  wide: number;
}

export interface AvatarFrameConfig {
  /** 是否启用头像框功能（默认 false） */
  enable: boolean;
}

/**
 * 壁纸配置（app.yaml `other.wallpaper`）
 *
 * <p>关闭时不渲染壁纸层、不请求任何接口，个人中心的「壁纸」页签一并隐藏。</p>
 * <p>壁纸是「设备级偏好」而非账号级设置：配置存在 localStorage，
 * 与主题色、布局等其它外观偏好同一口径；上传的图片本身才落到服务端文件存储。</p>
 */
export interface WallpaperConfig {
  /** 是否启用壁纸功能（默认 false） */
  enable: boolean;
}

/**
 * 饰品配置（app.yaml `other.ornament`）
 *
 * <p>饰品是「小件装扮」：头像挂件、昵称牌等按槽位佩戴的小元素。
 * 关闭时不请求目录、不渲染任何挂件，个人中心不出现「饰品」页签。</p>
 *
 * <p>与壁纸的区别：壁纸作用于整页背景，饰品只挂在头像 / 昵称上，
 * 因此不需要图片上传链路，素材由服务端目录下发。</p>
 */
export interface OrnamentConfig {
  /** 是否启用饰品功能（默认 false） */
  enable: boolean;
}

/** 首页配置 */
export interface HomeConfig {
  /** 首页右侧自定义布局按钮（默认开启） */
  customLayoutButton: boolean;
}

/** 状态颜色配置 */
export interface StatusColorConfig {
  /** 成功色 */
  success: string;
  /** 警告色 */
  warning: string;
  /** 危险色 */
  danger: string;
  /** 信息色 */
  info: string;
}

/**
 * 顶栏条目声明（app.yaml `other.toolbar.items` 的元素）。
 *
 * <p>用途是让「顶栏有哪些条目、按什么顺序排、窄屏留谁」也变成 yaml 可配，
 * 而不只是逐个布尔关掉。内置条目仍然受 {@code toolbar.<key>} 布尔约束
 * （单一真相），本列表只负责顺序、是否出现在列表里、以及条目私有参数。</p>
 */
export interface ToolbarItemConfig {
  /** 条目键（见 @repo/theme 的 HEADER_ITEMS 注册表） */
  key: string;
  /** 是否启用（默认 true）。false 等价于从列表移除，但保留一行便于临时关闭 */
  visible?: boolean;
  /** 窄屏 / 工具栏折叠时是否保留：high=保留，normal（默认）跟随折叠 */
  priority?: "high" | "normal";
  /** 条目私有参数，由各条目自行解释（如告警级别阈值、节假日前瞻天数） */
  options?: Record<string, unknown>;
}

/** 框架组件显隐开关（Header 工具栏等） */
export interface ToolbarConfig {
  /** 搜索菜单 */
  searchMenu: boolean;
  /** 路由缓存刷新 */
  refresh: boolean;
  /** 明亮/暗黑模式切换 */
  dark: boolean;
  /** 语言翻译切换 */
  language: boolean;
  /** 全屏切换 */
  fullScreen: boolean;
  /** 主题配置入口 */
  themeSetting: boolean;
  /** 用户信息下拉 */
  user: boolean;
  /** 用户下拉子项显隐（个人中心 / 锁屏 / 设置） */
  userMenu: {
    /** 个人中心 */
    personalCenter: boolean;
    /** 锁屏 */
    lock: boolean;
    /** 设置 */
    settings: boolean;
  };
  /** 面包屑导航 */
  breadcrumb: boolean;
  /** 面包屑子级下拉（有子菜单时显示下拉箭头/菜单） */
  breadcrumbDropdown: boolean;
  /** 面包屑显示图标 */
  breadcrumbIcon: boolean;
  /** 标签页（Tabs）显示图标 */
  tabIcon: boolean;
  /** Logo（图片 + 品牌文字）显示 */
  logo: boolean;
  /** 站内消息（铃铛徽标） */
  message: boolean;
  /** 快捷便条（顶栏入口创建悬浮便条） */
  quickNote: boolean;
  /** 关闭便条时是否二次确认（默认开启） */
  quickNoteConfirm?: boolean;
  /** 全局公告条（活跃公告横幅，数据来自平台 /v2/announcement/active） */
  announcement: boolean;
  /** 顶栏天气组件 */
  weather: boolean;
  /** 顶栏汇率组件 */
  exchangeRate: boolean;
  /** 顶栏台风组件 */
  typhoon: boolean;
  /**
   * 顶栏签到入口（`@pages/signin` 安装时注册，key=signin）。
   *
   * <p>配了 `items` 的应用需在 items 里列出 `signin`；写 false 可强制关闭
   * （部署侧 master，用户偏好在其之上，见 toolbarPrefs）。</p>
   */
  signin?: boolean;
  /** 工具栏默认折叠（true=折叠只显示头像，false=展开显示全部图标） */
  collapse: boolean;
  /**
   * 顶栏条目声明式顺序表。
   *
   * <p><b>不写 / 空数组</b>：沿用框架固有顺序 + 各布尔开关（向后兼容，老 app.yaml 无需改动）。</p>
   *
   * <p><b>写了</b>：按数组顺序渲染；未列入的内置条目不再渲染；扩展条目
   * （如 envBadge）必须列入才出现——这样新增组件不会意外出现在存量应用里。</p>
   */
  items: ToolbarItemConfig[];
}

/** 顶部计时器配置 */
export interface TimerConfig {
  /** 是否启用顶部计时器（Header 工具栏右侧，@repo/work Worker 驱动） */
  enable: boolean;
  /** 展示时区（UTC 偏移小时，-12 ~ +12，最多 3 个；空数组仅显示本地时间） */
  zones: number[];
}

/** 天气配置 */
export interface WeatherConfig {
  /** 是否启用在头部工具栏显示天气 */
  enable: boolean;
  /** 纬度（0 表示未配置，此时优先使用浏览器定位，定位失败则隐藏天气） */
  latitude: number;
  /** 经度（0 表示未配置，此时优先使用浏览器定位，定位失败则隐藏天气） */
  longitude: number;
  /** 城市名称显示（默认 "本地"） */
  city: string;
}

/**
 * 汇率配置（app.yaml `other.exchangeRate`）
 *
 * <p>`symbols` 决定顶栏汇率面板展示和查询哪些币种对（如 USD/EUR、USD/CNY）。
 * 列表为空时，`@repo/core` 的汇率查询会直接报错，面板进入无数据态。</p>
 */
export interface ExchangeRateConfig {
  /** 关注的币种对列表（如 EUR/USD、USD/CNY），不传取框架默认（一篮子主流货币） */
  symbols: string[];
}

/**
 * 贵金属行情配置（app.yaml `other.metals`）
 *
 * <p>数据源是三方 {@code api.gold-api.com}，不是本项目后台。关闭后：</p>
 * <ul>
 *   <li>首页「贵金属行情」组件库条目不出现；</li>
 *   <li>已经摆在看板上的卡片只显示「未开启」，不发起任何请求。</li>
 * </ul>
 *
 * <p>默认关闭：没显式开放时不该因为一张卡片就去打三方接口。</p>
 */
export interface MetalsConfig {
  /** 是否启用贵金属行情（默认 false） */
  enable: boolean;
}

/**
 * 顶栏大屏入口的弹出类型。
 *
 * - `page`（默认）：点击在新浏览器标签页打开大屏展厅路由（{@link BigscreenConfig.url}）；
 * - `dialog`：点击在当前页弹出层（ReDialog）内展示应用注册的大屏展厅（见 theme 的 bigscreenRegistry）。
 */
export type BigscreenPopupType = "dialog" | "page";

/**
 * 大屏配置（DataV / 业务自建大屏）
 *
 * 开启后：
 *   - 顶栏 Header 在用户具备「监控管理」权限时显示大屏图标入口
 *   - 点击行为由 {@link BigscreenConfig.popupType} 决定：默认新标签页打开展厅路由，
 *     配 `dialog` 则在当前页弹出层内展示应用注册的大屏页面（见 theme 的 bigscreenRegistry）
 */
export interface BigscreenConfig {
  /** 是否启用大屏功能（顶栏入口；还需用户具备「监控管理」权限） */
  enable: boolean;
  /** 大屏路由路径（默认 /bigscreen；可改为子路径如 /datav/main） */
  url: string;
  /** 大屏在新窗口打开时的 windowFeatures（默认 "width=1920,height=1080"） */
  windowFeatures: string;
  /** 弹出类型：page=新标签页打开（默认）/ dialog=当前页弹框 */
  popupType: BigscreenPopupType;
  /** popupType=page 时打开的独立无壳页路由（meta.standalone，不被守卫套壳/跳登录）；默认 /bigscreen-standalone */
  standaloneUrl: string;
}

/** 无障碍配置 */
export interface AccessibilityConfig {
  /** 是否在设置面板显示无障碍分区（默认 true） */
  enable: boolean;
  /** 读屏优化模式：为视障用户优化焦点高亮和可读性 */
  screenReaderMode: boolean;
  /** 高对比度模式：提高文字与背景对比度，独立于深色模式 */
  highContrastMode: boolean;
  /** 语音朗读：焦点移入元素时自动朗读内容（依赖 SpeechSynthesis API） */
  voiceReadEnabled: boolean;
}

/** 开发工具配置（仅开发/测试环境） */
export interface DevToolsConfig {
  /** 是否在设置面板显示 DevTools 分区（默认 true，仅 dev/test 生效） */
  enable: boolean;
  /** 轻量调试总开关：显示标尺、网格和悬停信息等调试辅助 */
  devLiteTools: boolean;
  /** 标尺：在顶部和左侧显示像素标尺 */
  devRuler: boolean;
  /** 网格：显示布局网格辅助对齐 */
  devGrid: boolean;
  /** 悬停检查：悬停显示元素标签、类名和尺寸 */
  devHoverInspector: boolean;
  /** 系统调试：集成 eruda（移动端调试控制台） */
  debugEruda: boolean;
}

/** 热力图配置（仅开发/测试环境） */
export interface HeatmapConfig {
  /** 是否在设置面板显示热点工具分区（默认 true，仅 dev/test 生效） */
  enable: boolean;
  /** 热力图覆盖层：记录用户点击热点，以热力图形式覆盖展示 */
  devHeatmap: boolean;
}

/** 性能监控配置 */
export interface PerformanceConfig {
  /** 是否在设置面板显示性能监控分区（默认 true） */
  enable: boolean;
  /** FPS 监控：衡量页面流畅度，60FPS 为最佳 */
  fpsMonitorEnabled: boolean;
  /** 内存监控：当前页面使用的 JS 堆内存（仅 Chrome/Edge 有效） */
  memoryMonitorEnabled: boolean;
  /** CPU 监控：基于主线程帧间隔估算的负载值（非系统真实 CPU） */
  cpuMonitorEnabled: boolean;
  /** 带宽监控：显示当前页面网络请求的传输速率 */
  bandwidthMonitorEnabled: boolean;
  /** 电池监控：显示电池电量和充电状态 */
  batteryMonitorEnabled: boolean;
  /** 蓝牙监控：显示蓝牙功能可用性 */
  bluetoothMonitorEnabled: boolean;
  /** 屏幕监控：显示屏幕分辨率 */
  screenMonitorEnabled: boolean;
  /** 显示位置 */
  performanceMonitorPosition:
    | "top-left"
    | "top-center"
    | "top-right"
    | "left-center"
    | "right-center"
    | "bottom-left"
    | "bottom-center"
    | "bottom-right";
  /** 内容展示模式：detailed=详细 / simple=简洁 / minimal=极简 */
  performanceMonitorMode: "detailed" | "simple" | "minimal";
  /** 布局模式：merged=合并 / split=分离 */
  performanceMonitorLayout: "merged" | "split";
  /** 布局方向：auto=自动 / vertical=垂直 / horizontal=水平 */
  performanceMonitorDirection: "auto" | "vertical" | "horizontal";
}

/**
 * AI 对话配置。
 *
 * <p>架构口径（2026-11）：主题包只提供通用分区/悬浮组件注册表；AI 分区与悬浮球由
 * {@code @pages/ai} 经注册表注入；webllm 供应商与内置模型清单由 {@code @repo/web-llm}
 * 前端写死导出。模型与凭据的唯一真相源是「模型管理」；当前选中的对话模型持久化在
 * localStorage（{@code ai-chat-selected-model}），不在本配置里。</p>
 *
 * <p>以下字段中，仅 enable / aiChatEnabled / aiChatCharacter / aiChatCompanion /
 * aiChatModelUrl / aiChatCharacterSize / aiChatSkin 仍生效；其余已废弃（保留仅为兼容已发布的
 * app.yaml，运行时不再读取或仅作兜底）。</p>
 */
export interface AiChatConfig {
  /** 是否在设置面板显示 AI 对话分区（默认 true） */
  enable: boolean;
  /** AI 助手显示开关：控制页面悬浮 AI 助手入口是否显示 */
  aiChatEnabled: boolean;
  /** @deprecated 运行模式已改按模型 platform 分发（webllm=本地，其余=后端）；字段保留兼容旧 yaml */
  aiChatMode: "webllm" | "vendor";
  /** @deprecated 对话模型改由模型管理选定并持久化在 localStorage；字段保留兼容旧 yaml */
  aiChatModel: string;
  /** @deprecated 内置模型清单改由 @repo/web-llm 的 WEBLLM_BUILTIN_MODELS 提供；字段保留兼容旧 yaml */
  webllmModels: { label: string; value: string; image?: string }[];
  /** @deprecated 厂商与凭据统一由模型管理维护；字段保留兼容旧 yaml */
  aiChatVendor: string;
  /** @deprecated API Key 统一由模型管理维护；字段保留兼容旧 yaml */
  aiChatApiKey: string;
  /** @deprecated API URL 统一由模型管理维护；字段保留兼容旧 yaml */
  aiChatApiUrl: string;
  /** @deprecated 推理参数改由各引擎取默认值；字段保留兼容旧 yaml */
  aiChatMaxTokens: number;
  /** @deprecated 推理参数改由各引擎取默认值；字段保留兼容旧 yaml */
  aiChatTemperature: number;
  /** @deprecated 上下文压缩参数已从设置分区移除；字段保留兼容旧 yaml（悬浮球仍按其兜底） */
  aiChatContextLimit: number;
  /** @deprecated 上下文压缩参数已从设置分区移除；字段保留兼容旧 yaml */
  aiChatSummaryThreshold: number;
  /** @deprecated 上下文压缩参数已从设置分区移除；字段保留兼容旧 yaml（悬浮球仍按其兜底） */
  aiChatSummaryEnabled: boolean;
  /** @deprecated 上下文压缩参数已从设置分区移除；字段保留兼容旧 yaml（悬浮球仍按其兜底） */
  aiChatSummaryRetainRounds: number;
  /** AI 助手形象：2d=图标/渐变皮肤，3d=GLB 模型 */
  aiChatCharacter: "2d" | "3d";
  /** AI 悬浮助手伙伴：由 pages/ai 的伙伴卡片选择并持久化 */
  aiChatCompanion?: string;
  /** 3D 形象 GLB 模型地址 */
  aiChatModelUrl: string;
  /** AI 助手形象尺寸（px） */
  aiChatCharacterSize: number;
  /** AI 助手皮肤：default / http(s) 图片 / 预设渐变名（cat/ocean/forest/sunset/night） */
  aiChatSkin?: string;
}

/** Socket 协议类型（多协议统一管理） */
export type SocketProtocol =
  | "socketio"
  | "websocket"
  | "sse"
  | "sse-server"
  | "ndjson"
  | "jsonl";

/** Socket 连接配置 */
export interface SocketConfig {
  /** 是否启用 */
  enable: boolean;
  /** 协议类型（socketio / websocket / sse） */
  protocol: SocketProtocol;
  /** 服务器地址列表（逗号分隔，支持多个；为空时回退到后端 BaseUrl/当前源） */
  urls: string;
  /** Socket.IO 上下文路径（协议=socketio 时生效，默认 /socket.io） */
  context: string;
  /** WebSocket/SSE 路径（协议=websocket/sse 时生效） */
  path: string;
  /** 查询参数（附加到连接 URL） */
  query: Record<string, string>;
  /** 自动连接（默认 true） */
  autoConnect: boolean;
  /** 自动重连（默认 true） */
  reconnection: boolean;
  /** 重连尝试次数（默认 3） */
  reconnectionAttempts: number;
  /** 重连延迟毫秒（默认 1000） */
  reconnectionDelay: number;
  /** 心跳间隔毫秒（WebSocket 专用，默认 30000） */
  heartbeatInterval: number;
  /** 传输方式（socketio 专用，如 ["websocket","polling"]） */
  transports: string[];
}

/** 消息通知配置 */
export interface MessageConfig {
  /**
   * 消息展示位置（旧的单选口径，向后兼容保留）：
   * right-bottom=右下角浮窗 / toolbar=顶栏铃铛 / hidden=全部隐藏。
   * 新配置优先用 toolbarEnabled / floatingEnabled 两个独立开关（可同时开启）；
   * 开关未配置时才按本字段回退。
   */
  position: "right-bottom" | "toolbar" | "hidden";
  /**
   * 顶栏铃铛开关：true=展示 / false=隐藏。
   * 缺省按 position === "toolbar" 回退（即默认展示在顶部）。
   */
  toolbarEnabled?: boolean;
  /**
   * 右下角浮窗开关：true=展示 / false=隐藏。
   * 缺省按 position === "right-bottom" 回退（即默认不展示浮窗）。
   * 与 toolbarEnabled 互不排斥，可同时开启，两处功能完全一致。
   */
  floatingEnabled?: boolean;
  /** 顶栏消息未读数量上限 */
  maxUnread: number;
  /** 是否依赖 Socket 实时推送（false 时仅 HTTP 拉取） */
  socket: boolean;
  /** 是否开启站内消息 HTTP 查询（拉历史/未读/已读）：
   *  - true：开启查询
   *  - false：关闭查询，仅保留 Socket 实时推送
   *  - 缺省（undefined）：跟随 app.openAuth —— openAuth=true（后端正常）时开启，
   *    否则静默跳过，避免未就绪后端拖慢初始化 */
  query?: boolean;
  /** 站内消息查询接口路径 */
  listUrl: string;
  /** 未读数查询接口路径 */
  unreadUrl: string;
  /** 已读（游标）接口路径 */
  readUrl: string;
}

/**
 * 全局异常监控配置 */
export interface MonitorConfig {
  /** 是否启用全局异常监控（false=不采集不上报，跳过监听注册与 Worker 创建） */
  enable: boolean;
  /** 异常上报服务端接口路径（相对路径基于 http.baseUrl；为空=仅本地统计订阅，不上报服务端） */
  reportUrl: string;
  /** 单批上报条数上限（缓冲达到该数量即触发上报） */
  batchSize: number;
  /** 批量上报节流间隔（毫秒，防止高频错误频繁上报） */
  reportInterval: number;
  /** 去重窗口（毫秒，同一窗口内相同错误只记录一次并累计次数） */
  dedupWindow: number;
  /** 采样率 0~1（1=全量采集，用于高峰期降噪） */
  sampleRate: number;
  /** 缓冲上限（超出丢弃最旧，防止内存无限增长） */
  maxBuffer: number;
  /** 采集 JS 运行时异常（window.error / error 事件） */
  captureJsError: boolean;
  /** 采集未处理的 Promise 拒绝（unhandledrejection） */
  captureRejection: boolean;
  /** 采集资源加载失败（script/img/link 等 onerror） */
  captureResource: boolean;
}

/**
 * 深部分配类型。
 *
 * 供 {@code main.ts} 的代码级默认配置（createContextApp/createApp 的 {@code defaults}）使用：
 * 浅层 {@code Partial<AppConfig>} 要求每个嵌套节（如 menu）必须写全，
 * 于是「只想在代码里声明一个键」也被迫把同节其它必填字段（如 menu.collapseSingleChild）重抄一遍，
 * 且这份重抄会与 app.yaml 形成两处真相。改成深偏后，main.ts 可以只写自己关心的键：
 *
 * <pre>{@code
 * defaults: { menu: { groupNav: true } }
 * }</pre>
 *
 * AppConfig 全为纯数据字段（无 Date / 函数 / 数组 / 集合），递归到对象即可，无需额外守卫。
 */
export type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** 应用配置（app.yaml schema） */
export interface AppConfig {
  /** 配置中心（远程配置开关） */
  config: ConfigConfig;
  /** 系统信息 */
  app: AppSystemConfig;
  /** 权限配置 */
  permission: PermissionConfig;
  /** 令牌配置 */
  token: TokenConfig;
  /** 国际化配置 */
  i18n: I18nConfig;
  /** 用户布局配置 */
  layout: LayoutConfig;
  /** 菜单配置 */
  menu: MenuConfig;
  /** 上传配置 */
  upload: UploadConfig;
  /** 接口地址 */
  url: UrlConfig;
  /** 环境配置 */
  env: EnvConfig;
  /** 系统配置 */
  system: SystemConfig;
  /** 请求配置 */
  http: HttpConfig;
  /** 缓存与存储配置 */
  storage: StorageConfig;
  /** 安全配置 */
  security: SecurityConfig;
  /** 加密配置 */
  crypto: CryptoConfig;
  /** 登录页配置 */
  login: LoginConfig;
  /** 路由配置 */
  route: RouteConfig;
  /** Socket 连接配置（多协议统一管理） */
  socket: SocketConfig;
  /** 消息通知配置 */
  message: MessageConfig;
  /** 全局异常监控配置 */
  monitor: MonitorConfig;
  /** 其它配置 */
  other: OtherConfig;
}
