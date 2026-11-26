export type Surface = 'chat' | 'models' | 'knowledge' | 'plugins' | 'usage' | 'settings'

export const surfaces: { id: Surface; label: string; icon: string; description: string }[] = [
  { id: 'chat', label: '会话', icon: 'chat', description: '把问题交给 AI，把过程留在工作区。' },
  { id: 'models', label: '模型管理', icon: 'model', description: '先选渠道，再查看模型、连接与可用状态。' },
  { id: 'knowledge', label: '知识库', icon: 'book', description: '从原始资料到可追溯的回答。' },
  { id: 'plugins', label: '插件与能力', icon: 'grid', description: '在同一处管理工具、MCP、技能与角色。' },
  { id: 'usage', label: '用量管理', icon: 'chart', description: '了解请求、消耗与费用发生在哪里。' },
  { id: 'settings', label: '配置中心', icon: 'settings', description: '个人偏好与平台配置，各有清晰的位置。' },
]

export const directions = [
  { id: 'clear', name: '清简工作台', short: '清简', tag: '日常使用', title: '让工作自然展开', description: '常用导航、会话列表与内容各守一列。轻背景、清楚的分隔和适度留白，适合长期使用的默认工作台。', signature: '常用功能常驻，工作过程按需展开', type: '正文 14px，标题 26px，均衡层级', color: '品牌色只用于主操作和选中态', motion: '内容轻入场，操作立即响应' },
  { id: 'columns', name: '双栏导航台', short: '双栏', tag: '多功能平台', title: '所有能力，井然有序', description: '沿用 Koi 已有的窄一级栏和二级菜单栏。先选工作领域，再处理领域里的对象，适合模型、渠道和配置都经常使用的用户。', signature: '一级领域 + 二级对象的稳定双栏', type: '小标题强化，层级紧凑', color: '一级栏使用中性底，品牌色标识当前领域', motion: '二级内容淡入，导航位置稳定' },
  { id: 'focus', name: '专注对话', short: '专注', tag: '内容创作', title: '留一张安静的工作桌', description: '收起常驻会话列表，把中心空间交还给内容。历史会话和能力入口通过明确按钮展开，适合写作、阅读与长时间对话。', signature: '宽阅读画布与底部独立输入区', type: '标题 32px，正文 15px，阅读节奏更舒展', color: '大面积容器底，弱化色块', motion: '抽屉承接次要内容，支持减少动态效果' },
  { id: 'horizon', name: '全宽导航', short: '横向', tag: '团队协作', title: '从全局，一步进入工作', description: '顶部导航全宽贴边，内容区只保留当前工作需要的对象栏。会话、知识和管理页面共用同一条全局路径，适合宽屏办公。', signature: '全宽直角顶部导航，没有悬浮外壳', type: '顶部中等字重，正文层次平直', color: '页底与内容面区分，品牌色下划线标识当前位置', motion: '顶部固定，内容切换淡入' },
  { id: 'compact', name: '紧凑操作台', short: '紧凑', tag: '高频管理', title: '少一次寻找，多一步推进', description: '将常用动作、对象状态与工作区并排组织。表格更紧凑，侧栏更明确，适合大量渠道、工具与任务的高频维护。', signature: '命令条 + 对象清单 + 右侧检查器', type: '正文 13px，数字等宽，标题 22px', color: '较强分隔，中性底承载高密度信息', motion: '以即时反馈为主，不添加装饰动画' },
] as const

/** 仅用于独立设计稿，所有数值均为示例，不进入真实应用。 */
export const sessions = [
  { title: '梳理产品发布说明', time: '10:42', group: '今天' },
  { title: '知识库检索方案对比', time: '09:18', group: '今天' },
  { title: '分析接口响应与重试策略', time: '昨天', group: '最近' },
  { title: '为团队整理接入指南', time: '昨天', group: '最近' },
  { title: '长文档：从需求到交付的完整流程与边界说明', time: '周二', group: '最近' },
]
export const modelRows = [
  { name: 'GPT-4.1', id: 'gpt-4.1', kind: '文本 · 工具调用', context: '1M', price: '$2.00 / $8.00', enabled: true },
  { name: 'GPT-4.1 mini', id: 'gpt-4.1-mini', kind: '文本 · 多模态', context: '1M', price: '$0.40 / $1.60', enabled: true },
  { name: 'GPT-4.1 nano', id: 'gpt-4.1-nano', kind: '文本 · 轻量', context: '1M', price: '$0.10 / $0.40', enabled: true },
  { name: 'o3', id: 'o3', kind: '文本 · 推理', context: '200K', price: '$2.00 / $8.00', enabled: true },
  { name: 'o4-mini', id: 'o4-mini', kind: '文本 · 推理', context: '200K', price: '$1.10 / $4.40', enabled: false },
]
export const providers = ['OpenAI', 'Anthropic', 'DeepSeek', 'Google', 'OpenRouter', '本地 ONNX']
export const documents = [
  { name: '产品需求说明.pdf', type: 'PDF', size: '2.4 MB', state: '已就绪', chunks: 128 },
  { name: 'API 接入指南.md', type: 'MD', size: '84 KB', state: '已就绪', chunks: 46 },
  { name: '团队操作手册.docx', type: 'DOCX', size: '1.1 MB', state: '处理中', chunks: 0 },
  { name: '部署与回滚检查清单.md', type: 'MD', size: '26 KB', state: '已就绪', chunks: 18 },
]
export const tools = [
  { name: '文件系统', category: '本地工具', icon: 'folder', description: '读取工作目录中的文件与内容', status: '已启用' },
  { name: '网页检索', category: 'MCP', icon: 'globe', description: '检索公开页面并返回可追溯来源', status: '已连接' },
  { name: '代码审查', category: 'Skills', icon: 'code', description: '检查变更、发现回归并整理审查结论', status: '已安装' },
  { name: '需求分析助手', category: '角色', icon: 'person', description: '梳理目标、约束与可验收的需求', status: '可使用' },
  { name: '数据库查询', category: 'MCP', icon: 'database', description: '使用已授权的数据源进行只读查询', status: '未连接' },
  { name: '文档整理', category: 'Skills', icon: 'book', description: '将资料整理成结构清晰的文档', status: '已安装' },
]
export const settingsGroups = [
  { name: '个人偏好', items: ['通用', '外观', '显示', '浏览器', '连接', '账号安全'] },
  { name: '会话与能力', items: ['默认模型', '会话配置', '会话分组', '已归档会话', 'Skills 配置'] },
  { name: '平台管理', items: ['模型管理', '渠道管理', 'Agent 配置', '服务配置', '告警规则', '菜单管理'] },
]
export const capabilityGroups = [
  { name: '创作与协作', items: ['角色与助手', '机器人', '酒馆', '世界模拟', '任务调度'] },
  { name: '图像能力', items: ['图像生成', '人脸识别', '人脸重识别', '以图搜图', '图像上色', 'OCR 识别', 'AI 检测'] },
  { name: '我的底库', items: ['图像库', '人脸库', '人脸重识别库'] },
  { name: '音频与集成', items: ['音频识别', '语音合成', '连接器', '服务管理', '模型价格', '路由'] },
]
