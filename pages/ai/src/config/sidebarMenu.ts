import { ref, type Component } from 'vue'
import {
  AddSquare20Regular, ContactCard20Regular, ChatMultiple24Regular, BookSearch20Regular,
  Apps20Regular, Image20Regular, Person20Regular, ImageSearch20Regular,
  ImageMultiple20Regular,
  DocumentText20Regular, DesktopSpeaker24Regular, Headphones24Regular, BrainCircuit20Regular,
  DataBarVertical20Regular, PlugConnected20Regular, Fingerprint24Regular,
  ArrowRouting20Regular, Server24Regular,
  Earth24Regular,
  ScanText24Regular,
  Money20Regular,
} from '@vicons/fluent'

/**
 * 侧栏菜单项的**唯一清单**。
 *
 * <p>为什么抽出来：菜单既要在侧栏渲染（GlobalSidebar），又要在「配置中心 → 菜单管理」
 * 里列出并逐项开关（MenuDisplaySettings）。两处各写一份必然漂移——加了新菜单却忘了
 * 加开关，用户就永远关不掉它。这里做单一数据源。</p>
 *
 * <p>{@code showKey} 是 localStorage {@code menuDisplaySettings} 里的键；
 * 没有 showKey 的项恒显示（{@code alwaysShow} 仅作例外，目前只有会话）。</p>
 */
export interface SidebarMenuItem {
  /** 稳定标识 */
  key: string
  /** 显示名（可能是 i18n 结果） */
  label: string
  /** 图标组件 */
  icon?: Component
  /** 分组标题（缺省归入「主导航」） */
  section?: string
  /** 显示控制的 localStorage 键；缺省表示不可关闭 */
  showKey?: string
  /** 恒显示（不提供开关） */
  alwaysShow?: boolean
  /** 仅管理员可见 */
  adminOnly?: boolean
  /** 快捷键提示 */
  shortcut?: string
  /** 状态徽标（未配置 / 未注册） */
  badge?: string
  /** 徽标说明 */
  badgeTip?: string
  /** 子项（可折叠分组） */
  children?: SidebarMenuItem[]
}

/**
 * 构建菜单清单所需的上下文。
 */
export interface SidebarMenuContext {
  /** i18n 函数 */
  t: (key: string) => string
  /** 是否 Electron 壳（决定快捷键文案） */
  isElectron: boolean
  /** 模型门禁 store（提供各能力就绪状态） */
  modelConfig: {
    faceReady: boolean
    /** 人脸模型清单接口是否失败（与「未配置」区分） */
    faceModelsError: boolean
    imageReady: boolean
    colorizeReady: boolean
    ocrReady: boolean
    asrReady: boolean
    ttsReady: boolean
    unregisteredConfigured: unknown[]
  }
}

/**
 * 菜单显示配置在 localStorage 里的键。
 */
const STORAGE_KEY = 'menuDisplaySettings'

/**
 * 变更版本号：写配置后自增，侧栏 computed 依赖它即可即时刷新（无需整页重载）。
 */
export const menuDisplayVersion = ref(0)

/**
 * 读取菜单显示配置（默认全部显示）。
 *
 * @returns showKey → 是否显示
 */
export function readMenuSettings(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * 设置某个菜单的显示状态并持久化。
 *
 * @param showKey 菜单显示键
 * @param visible 是否显示
 */
export function setMenuVisible(showKey: string, visible: boolean): void {
  const settings = readMenuSettings()
  settings[showKey] = visible
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // 隐私模式等写不进去：本次仍生效（版本号递增），只是刷新后回退
  }
  menuDisplayVersion.value += 1
}

/**
 * 构建侧栏菜单清单。
 *
 * @param ctx 上下文（i18n / electron / 模型门禁）
 * @returns 菜单项数组
 */
export function createSidebarMenuItems(ctx: SidebarMenuContext): SidebarMenuItem[] {
  const { t, isElectron, modelConfig } = ctx
  return [
    {
      key: 'chat',
      label: '会话',
      icon: AddSquare20Regular,
      shortcut: isElectron ? 'Ctrl N' : 'Ctrl Alt N',
      alwaysShow: true,
    },
    {
      // 会话管理：只读查看已持久化会话与消息。本人默认可见（含已归档），
      // 管理员可在页内切到「全部用户」；不提供任何写入入口。
      key: 'session-management',
      label: '会话管理',
      icon: ChatMultiple24Regular,
      showKey: 'showSessionManagementMenu',
    },
    {
      key: 'characters',
      label: t('ui.sidebar.navCharacters'),
      icon: ContactCard20Regular,
      showKey: 'showCharactersMenu',
    },
    {
      key: 'tavern',
      label: '酒馆',
      icon: ChatMultiple24Regular,
      showKey: 'showTavernMenu',
    },
    {
      key: 'world-sim',
      label: '模拟',
      icon: Earth24Regular,
      showKey: 'showWorldSimMenu',
    },
    {
      key: 'knowledge-base',
      label: t('ui.sidebar.navKnowledgeBase'),
      icon: BookSearch20Regular,
      showKey: 'showKnowledgeBaseMenu',
    },
    {
      key: 'plugins',
      label: t('ui.sidebar.navPlugins'),
      icon: Apps20Regular,
      showKey: 'showPluginsMenu',
    },
    {
      // AI 检测：文本 / 图片「是否 AI」检测。纯启发式 + 元数据分析，
      // 不依赖模型配置，因此不走模型门禁（不在 GATED_TABS 里），配好菜单即可用。
      key: 'ai-detect',
      label: 'AI 检测',
      icon: ScanText24Regular,
      showKey: 'showAiDetectMenu',
    },
    // 图像类不再做成二级菜单：与「音频」同款扁平分组（section 标题 + 平级菜单项）。
    // 折叠父项多一次点击、且父项本身不可达，用户明确要求不要二级菜单。
    {
      key: 'image-generate',
      label: '图像生成',
      icon: Image20Regular,
      section: '图像',
      showKey: 'showImageGenerateMenu',
    },
    {
      key: 'face-search',
      label: '人脸识别',
      icon: Person20Regular,
      section: '图像',
      showKey: 'showFaceSearchMenu',
      // 底库按账号隔离，不再标 adminOnly；模型配置仍是全局的（仅管理员可改）
      badge: modelConfig.faceModelsError ? '异常'
        : modelConfig.unregisteredConfigured.length ? '未注册'
          : modelConfig.faceReady ? '' : '未配置',
      badgeTip: modelConfig.faceModelsError
        ? '人脸模型清单接口异常（读取失败），无法确认是否可用；先看服务端日志，别按「未配置」去改模型'
        : modelConfig.unregisteredConfigured.length
          ? '人脸检测/特征模型已配置但未在后端注册，识别与登记不可用'
          : '人脸检测模型 / 人脸特征模型未配置，识别不可用',
    },
    {
      // 人脸重识别：与人脸识别并列的另一条业务 —— 跨摄像头/跨帧追踪同一个人。
      // 徽标沿用模型门禁：检测/特征模型没配时同样不可用。
      key: 'face-reid',
      label: '人脸重识别',
      icon: Fingerprint24Regular,
      section: '图像',
      showKey: 'showFaceReidMenu',
      badge: modelConfig.faceModelsError ? '异常'
        : modelConfig.unregisteredConfigured.length ? '未注册'
          : modelConfig.faceReady ? '' : '未配置',
      badgeTip: modelConfig.faceModelsError
        ? '人脸模型清单接口异常（读取失败），无法确认重识别是否可用；先看服务端日志，别按「未配置」去改模型'
        : modelConfig.unregisteredConfigured.length
          ? '人脸检测/特征模型已配置但未在后端注册，重识别不可用'
          : '人脸检测模型 / 人脸特征模型未配置，重识别不可用',
    },
    {
      key: 'image-search',
      label: '以图搜图',
      icon: ImageSearch20Regular,
      section: '图像',
      showKey: 'showImageSearchMenu',
      badge: modelConfig.imageReady ? '' : '未配置',
      badgeTip: '图像特征模型未配置，以图搜图不可用',
    },
    {
      // ── 底库（用户口径 2026-11-16）：图像库 / 人脸库 / 人脸重识别库单独成组 ──
      //
      // 为什么从「图像」里独立出来：这三个是同一类东西 —— **按账号隔离的本地底库**
      // （台账、增删、分组），检索/识别在「以图搜图 / 人脸识别 / 人脸重识别」那三项里。
      // 混在「图像」里时，识别页和改库页隔着好几项，用户找不到「我的人脸库在哪」。
      // 三者排在一起后，「找库 → 改库」是一条直线，与设置中心「底库」分组同口径。
      key: 'image-library',
      label: '图像库',
      icon: ImageMultiple20Regular,
      section: '底库',
      showKey: 'showImageLibraryMenu',
      badge: modelConfig.imageReady ? '' : '未配置',
      badgeTip: '图像特征模型未配置，入库与检索都不可用',
    },
    {
      // 人脸库：与人脸识别页共用同一底库（分组隔离），这里只做库管理。
      // 原先只有「设置中心 → 底库 → 人脸底库」一个入口，主页侧栏找不到。
      key: 'face-library',
      label: '人脸库',
      icon: ContactCard20Regular,
      section: '底库',
      showKey: 'showFaceLibraryMenu',
      badge: modelConfig.faceModelsError ? '异常'
        : modelConfig.unregisteredConfigured.length ? '未注册'
          : modelConfig.faceReady ? '' : '未配置',
      badgeTip: modelConfig.faceModelsError
        ? '人脸模型清单接口异常（读取失败），无法确认登记是否可用'
        : modelConfig.unregisteredConfigured.length
          ? '人脸检测/特征模型已配置但未在后端注册，登记不可用'
          : '人脸检测模型 / 人脸特征模型未配置，登记不可用',
    },
    {
      // 人脸重识别库：存「观测过的人」（每行两套向量），与重识别页是「看结果 / 管原始数据」的分工。
      key: 'reid-library',
      label: '人脸重识别库',
      icon: Fingerprint24Regular,
      section: '底库',
      showKey: 'showReidLibraryMenu',
      badge: modelConfig.faceModelsError ? '异常'
        : modelConfig.unregisteredConfigured.length ? '未注册'
          : modelConfig.faceReady ? '' : '未配置',
      badgeTip: modelConfig.faceModelsError
        ? '人脸模型清单接口异常（读取失败），无法确认重识别库是否可用'
        : modelConfig.unregisteredConfigured.length
          ? '人脸检测/特征模型已配置但未在后端注册，重识别库不可用'
          : '人脸检测模型 / 人脸特征模型未配置，重识别库不可用',
    },
    {
      key: 'image-colorize',
      label: '图像上色',
      icon: Image20Regular,
      section: '图像',
      showKey: 'showImageColorizeMenu',
      badge: modelConfig.colorizeReady ? '' : '未配置',
      badgeTip: '上色模型未配置，图像上色不可用',
    },
    {
      key: 'ocr',
      label: 'OCR 识别',
      icon: DocumentText20Regular,
      section: '图像',
      showKey: 'showOcrMenu',
      badge: modelConfig.ocrReady ? '' : '未配置',
      badgeTip: '文字检测模型或文字识别模型未配置，OCR 不可用',
    },
    {
      key: 'audio-recognition',
      label: '音频识别',
      icon: DesktopSpeaker24Regular,
      section: '音频',
      showKey: 'showAudioRecognitionMenu',
      badge: modelConfig.asrReady ? '' : '未配置',
      badgeTip: 'ASR 默认模型未配置，音频识别不可用',
    },
    {
      key: 'text-to-speech',
      label: '语音合成',
      icon: Headphones24Regular,
      section: '音频',
      showKey: 'showTextToSpeechMenu',
      badge: modelConfig.ttsReady ? '' : '未配置',
      badgeTip: 'TTS 默认模型未配置，语音合成不可用',
    },
    {
      // 服务管理：对外实例 / AppKey / 分组 / 访问日志 / 运行日志。
      // 系统核心页，提到一级菜单；「系统设置」里仍保留同一组件的入口，供设置动线使用。
      //
      // 仅管理员：这一页能新建/停启实例、看到全部分组的 AppKey 与访问日志，
      // 普通账号既没有可管的服务，也不该看到别人的 Key 台账。入口按角色隐藏，
      // 和「配置中心 → 服务配置」保持同一道门槛。
      key: 'services',
      label: '服务管理',
      icon: Server24Regular,
      section: 'AI 配置',
      showKey: 'showServicesMenu',
      adminOnly: true,
    },
    {
      key: 'models',
      label: '模型管理',
      icon: BrainCircuit20Regular,
      section: 'AI 配置',
      showKey: 'showModelsMenu',
      // 不设 adminOnly：模型管理对所有登录用户开放。
      // 此前因为「ONNX 只能管理员增删改」把整个入口藏了，代价是普通用户
      // 看不到自己有哪些模型、也进不去「配置中心 → 模型管理」。
      // 越权由服务端 @Permission("admin") 逐条拦住（增删改供应商/模型），
      // 前端不再用「看不见」代替「没权限」。
    },
    {
      // 模型价格：跨模型/跨提供商比价卡片墙（数据源：指标库 + 定价表 USD 行）。
      // 只读页面，无需模型门禁，所有登录用户可看——选模型时比价是普遍诉求。
      key: 'model-pricing',
      label: '模型价格',
      icon: Money20Regular,
      section: 'AI 配置',
      showKey: 'showModelPricingMenu',
    },
    {
      // 路由：入站 AppKey → 路由组 → 上游成员的实时拓扑，属于网关侧的系统配置。
      // 仅管理员：拓扑暴露上游地址与分组构成，普通账号只用自己的会话/模型，
      // 不参与路由编排。
      key: 'route',
      label: '路由',
      icon: ArrowRouting20Regular,
      section: 'AI 配置',
      showKey: 'showRouteMenu',
      adminOnly: true,
    },
    {
      key: 'usage',
      label: '用量管理',
      icon: DataBarVertical20Regular,
      section: '用量统计',
      showKey: 'showUsageMenu',
    },
    {
      key: 'connectors',
      label: '连接器',
      icon: PlugConnected20Regular,
      section: '集成',
      showKey: 'showConnectorsMenu',
    },
  ]
}

