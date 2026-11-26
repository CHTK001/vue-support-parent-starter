/** 所有方案共用的设计样本，不进入 pages/collect，也不代表线上数据。 */
export type Tone = 'success' | 'danger' | 'warning' | 'neutral' | 'brand';
export type Surface = 'collectors' | 'runs' | 'results' | 'capacity' | 'settings';
export interface Specimen {
  id: number; name: string; code: string; category: string; source: string;
  destination: string; status: string; tone: Tone; enabled: boolean;
  schedule: string; cron: string; next: string; last: string; records: number;
  totalRuns: number; nodes: number; edges: number; concurrency: number;
  threads: number; task: string; taskId: number; trigger: string; cost: string;
  produced: number; requests: number; error: string; owner: string;
  created: string; updated: string; remark: string;
}
export const directions = [
  { id: 'focus', name: '清晰工作台', en: 'Focus', line: '把常用操作放回一张清晰的工作台。', description: '紧凑清单与右侧上下文并排，运行和设计直接可见；调度、诊断与版本在详情中展开。适合每天维护大量采集器，减少横向滚动与跳页。', signature: '选择一行，右侧立即给出下一步。', tradeoff: '主表收起节点数、编码与并发等低频字段，完整资料集中在详情。', typography: '16px 标题 / 13px 清单 / 等宽数字', emphasis: '中性表面，品牌色仅强调当前选择', motion: '详情轻淡入' },
  { id: 'guide', name: '轻松开始', en: 'Guide', line: '从一个来源地址，走到第一次有效产出。', description: '首屏以来源、字段、去向、试跑四步引导建立采集器，下方按业务分类列出现有采集器。复杂节点仍可进入完整流程设计。', signature: '四步完成首次配置，先见样本再启用。', tradeoff: '引导占用首屏空间；适合新用户和常规采集，复杂编排多一次进入设计器。', typography: '28px 引导标题 / 15px 步骤 / 13px 内容', emphasis: '品牌浅底引导区，中性资源区', motion: '步骤内容切换' },
  { id: 'ops', name: '运行现场', en: 'Operations', line: '先看到异常，再看到下一步怎么处理。', description: '按需要处理、正在运行、运行正常组织采集器，错误原因随采集器显示。吞吐、积压和写入错误在独立容量页解释，避免把配置线程数误当实际处理能力。', signature: '异常原因与处理入口在同一行。', tradeoff: '以运行态而非业务分类作为首屏顺序；完整属性与历史仍在共同详情中。', typography: '22px 现场标题 / 14px 状态 / 12px 运行信息', emphasis: '告警语义色集中在问题区域', motion: '状态区域轻淡入，尊重减少动态设置' },
  { id: 'space', name: '采集空间', en: 'Workspace', line: '选中一个采集器，所有工作都在这里完成。', description: '分类目录、采集器清单和工作区构成三级结构，设计、运行、数据与调度共用对象上下文。适合长时间维护同一组采集器。', signature: '同一工作区切换流程、运行、数据和调度。', tradeoff: '桌面效率高，窄屏依次折叠目录和清单；首屏全局态势弱于运行现场。', typography: '18px 对象标题 / 13px 目录 / 12px 辅助信息', emphasis: '容器分区与当前行，减少整块着色', motion: '工作区内容切换' },
  { id: 'pipeline', name: '数据路径', en: 'Data path', line: '让来源、处理和去向一眼读懂。', description: '每个采集器展示从来源到处理再到去向的数据路径，异常直接落在对应环节。点开后进入同一份完整工作区，保留图编排和高级能力。', signature: '来源 → 处理 → 去向的横向路径。', tradeoff: '相同数据比清单占用更多高度，适合异构采集与理解链路；未展示的节点归入完整流程图。', typography: '18px 路径名称 / 14px 环节 / 12px 元数据', emphasis: '节点语义色，其他区域保持安静', motion: '路径展开，无持续流光' },
] as const;

export const specimens: Specimen[] = [
  { id: 31, name: '商品目录同步', code: 'product_catalog', category: '业务数据', source: 'HTTP API', destination: '商品数据源', status: '运行中', tone: 'brand', enabled: true, schedule: '每 15 分钟', cron: '0 0/15 * * * ?', next: '14:45:00', last: '14:30:00', records: 284620, totalRuns: 1924, nodes: 6, edges: 5, concurrency: 1, threads: 8, task: 'CT20261126143000001A92F', taskId: 1208, trigger: '定时触发', cost: '进行中', produced: 2840, requests: 142, error: '', owner: '陈晓', created: '2026-10-08 10:24:12', updated: '2026-11-26 13:46:08', remark: '按商品更新时间增量同步；以商品编码覆盖既有结果。' },
  { id: 32, name: '公开招投标公告', code: 'public_notices', category: '公开信息', source: '网页抓取', destination: '采集结果库', status: '需处理', tone: 'danger', enabled: true, schedule: '每小时', cron: '0 0 * * * ?', next: '15:00:00', last: '14:00:00', records: 48326, totalRuns: 862, nodes: 8, edges: 8, concurrency: 1, threads: 4, task: 'CT20261126140000002C81B', taskId: 1207, trigger: '定时触发', cost: '38.6s', produced: 0, requests: 4, error: '列表请求返回 HTTP 429，重试后仍失败。', owner: '林溪', created: '2026-09-20 09:00:00', updated: '2026-11-25 17:06:32', remark: '采集公告标题、地区、发布日期和详情链接；需要遵守来源站点的访问限制。' },
  { id: 33, name: '仓储库存快照', code: 'inventory_snapshot', category: '业务数据', source: '数据库查询', destination: '库存分析库', status: '正常', tone: 'success', enabled: true, schedule: '每天 08:00', cron: '0 0 8 * * ?', next: '明天 08:00', last: '08:00:00', records: 1264800, totalRuns: 126, nodes: 5, edges: 4, concurrency: 1, threads: 4, task: 'CT202611260800000030BC2', taskId: 1206, trigger: '定时触发', cost: '12.8s', produced: 8400, requests: 1, error: '', owner: '陈晓', created: '2026-07-23 08:30:00', updated: '2026-11-24 11:42:20', remark: '数据库节点直接写入目标数据源，产出凭证见节点日志，采集结果页不重复保存。' },
  { id: 34, name: '行业资讯与政策更新长标题示例', code: 'industry_updates', category: '公开信息', source: '网页抓取', destination: '采集结果库', status: '正常', tone: 'success', enabled: true, schedule: '每 30 分钟', cron: '0 0/30 * * * ?', next: '15:00:00', last: '14:30:00', records: 9214, totalRuns: 316, nodes: 7, edges: 6, concurrency: 2, threads: 4, task: 'CT20261126143000004D921', taskId: 1205, trigger: '定时触发', cost: '7.2s', produced: 24, requests: 12, error: '', owner: '林溪', created: '2026-10-18 15:20:00', updated: '2026-11-26 09:14:36', remark: '标题可能很长；列表保留完整悬浮说明，详情正常换行。' },
  { id: 35, name: '客户基础资料', code: 'customer_profile', category: '业务数据', source: 'HTTP API', destination: '客户数据源', status: '已停用', tone: 'neutral', enabled: false, schedule: '手动运行', cron: '', next: '—', last: '昨天 18:42', records: 7200, totalRuns: 18, nodes: 4, edges: 3, concurrency: 1, threads: 2, task: 'CT20261125184200005AB82', taskId: 1204, trigger: '手动触发', cost: '4.6s', produced: 400, requests: 8, error: '', owner: '陈晓', created: '2026-11-08 16:30:00', updated: '2026-11-25 18:40:10', remark: '仅停用自动调度，手动运行可用。' },
  { id: 36, name: '新站点采集验证', code: 'new_source_draft', category: '未分类', source: '浏览器渲染', destination: '尚未配置', status: '尚未运行', tone: 'warning', enabled: false, schedule: '尚未配置', cron: '', next: '—', last: '—', records: 0, totalRuns: 0, nodes: 3, edges: 2, concurrency: 1, threads: 4, task: '', taskId: 0, trigger: '—', cost: '—', produced: 0, requests: 0, error: '', owner: '林溪', created: '2026-11-26 14:12:00', updated: '2026-11-26 14:12:00', remark: '配置未完成的空态示例；先试跑检查字段，再配置自动调度。' },
];
export const navigation: { id: Surface; label: string; icon: string }[] = [
  { id: 'collectors', label: '采集器', icon: 'layers' }, { id: 'runs', label: '运行记录', icon: 'clock' },
  { id: 'results', label: '数据结果', icon: 'database' }, { id: 'capacity', label: '运行容量', icon: 'activity' },
  { id: 'settings', label: '资源与设置', icon: 'settings' },
];
export const nodes = [
  { id: 'start', name: '开始', type: 'start', note: '流程参数', icon: 'play', tone: 'neutral' },
  { id: 'request', name: '请求商品列表', type: 'request', note: 'GET · HTTP API', icon: 'globe', tone: 'brand' },
  { id: 'extract', name: '提取商品字段', type: 'extract', note: 'JSONPath · 4 个字段', icon: 'scan', tone: 'brand' },
  { id: 'dedup', name: '按商品编码去重', type: 'dedup', note: 'product_id', icon: 'filter', tone: 'warning' },
  { id: 'output', name: '保存采集结果', type: 'output', note: '同键覆盖', icon: 'database', tone: 'success' },
  { id: 'end', name: '结束', type: 'end', note: '汇总本次运行', icon: 'check', tone: 'neutral' },
];
export const sampleRecords = [
  { id: 'P-10240', name: '便携式温湿度记录仪', price: '268.00', updated: '2026-11-26 14:29:16' },
  { id: 'P-10241', name: '工业网关 · 双网口版本', price: '1,280.00', updated: '2026-11-26 14:28:42' },
  { id: 'P-10242', name: '无线液位传感器', price: '436.00', updated: '2026-11-26 14:28:08' },
];
export const existingRuntime = [
  ['采集流程', '6'], ['已启用', '4'], ['执行任务总数', '3,246'], ['采集结果总数', '1,614,160'],
  ['本机运行中', '1'], ['已登记调度', '4'], ['执行器', 'collect-single:4280'], ['调度分组', 'collect-flow'],
  ['默认线程数', '4'], ['任务超时', '1,800,000 ms'], ['请求超时', '30,000 ms'], ['单任务结果上限', '100,000'],
];
export const schedulerRuntime = [
  ['节点角色', 'SINGLE'], ['Leader', 'collect-single'], ['调度任务总数', '12'], ['启用 / 停用', '9 / 3'],
  ['本地 / 远程', '8 / 4'], ['24 小时失败', '1'], ['未注册处理器', '0'], ['本节点不领取远程作业', '0'],
  ['已注册处理器', '12'], ['扫描周期', '1,000 ms'], ['预读窗口', '5,000 ms'], ['远程派发归属', '本节点'],
];
export const extensions = [
  { name: '有界执行与背压', current: '并行循环一次提交全部迭代；任务池队列没有容量限制。', target: '窗口化派发，队列达到高水位时暂停生产；停止与超时必须唤醒等待者。', metric: '排队数 / 最老等待时间 / 拒绝数' },
  { name: '批量可靠写入', current: '每条结果先查业务键，再单条 insert/update；失败只记日志。', target: '在 collect 自有持久层实现批量写入与幂等；数据库确认成功后才计入已写入。', metric: '写入速率 / 待写条数 / 失败条数' },
  { name: '请求限流与退避', current: '失败请求按固定间隔重试，占用流程工作线程。', target: '复用底层限流契约，按来源预算并发；尊重 Retry-After，退避加抖动。', metric: '429 / 重试次数 / 请求 P95' },
  { name: '可恢复执行', current: '重新运行会创建新任务，当前没有分片断点恢复语义。', target: '持久化分片与游标，定义幂等边界后支持只恢复失败分片。', metric: '分片进度 / 恢复次数 / 重复写入' },
];
