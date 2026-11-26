/** 独立设计原型专用示例，禁止由 apps/pages 业务入口引用。无 API、无写入。 */
export type Subject = 'hosts' | 'tasks' | 'logs';
export type Tone = 'success' | 'warning' | 'danger' | 'neutral';
export interface Specimen {
  id: string;
  name: string;
  subtitle: string;
  status: string;
  tone: Tone;
  group: string;
  time: string;
  tags: string[];
  metrics: { label: string; value: string; percent?: number }[];
  fields: { label: string; value: string }[];
  message: string;
  actions: string[];
}
export const directions = [
  { id: 'atelier', name: '折叠工作台', en: 'ATELIER', tagline: '对象在左，工作在右。', description: '目录、对象索引、工作区三个纵向层次。把反复开关弹窗改成持续可见的详情，适合频繁切换对象的管理工作。', signature: '一条清晰的选择线，贯穿对象与详情', structure: '目录 / 索引 / 工作区', emphasis: '品牌色只标记当前对象与主要动作', type: '紧凑索引 + 28px 对象标题', motion: '详情轻移入场', change: '原列表字段归入右侧详情；操作贴近当前对象，统计收进目录。' },
  { id: 'matrix', name: '信号矩阵', en: 'SIGNAL', tagline: '让密集信息变得清晰。', description: '以精确的行列对齐建立秩序，指标直接嵌进行。筛选和详情保持在同一视野，适合高频检索与批量核对。', signature: '表格里的微型指标和底部检视器', structure: '过滤器 / 数据矩阵 / 检视器', emphasis: '中性色铺底，语义色只用于状态', type: '等宽数据 + 紧凑行距', motion: '行选中即时反馈', change: '资源占用变成行内条形指标；完整字段下沉到固定检视区。' },
  { id: 'lanes', name: '状态泳道', en: 'CURRENT', tagline: '先看到状态，再决定行动。', description: '以状态组织对象，让需要处理的内容自然浮出。不同密度的纵向泳道保持稳定位置，适合任务调度、设备和告警页面。', signature: '状态色贯穿一整条泳道', structure: '三条状态泳道 / 按需详情', emphasis: '状态令牌建立分区，品牌色保留给操作', type: '大泳道名称 + 小对象信息', motion: '沿泳道顺序入场', change: '按现有状态分组展示，不新增业务状态；选中后展开原有详情字段。' },
  { id: 'timeline', name: '时间透镜', en: 'TRACE', tagline: '把每一次变化连起来。', description: '用时间脊线组织阅读顺序，将消息、运行与检测放回发生的时刻。侧边过滤器保持轻量，适合日志、执行记录与审计。', signature: '沿时间脊线展开的连续记录', structure: '时间概览 / 连续记录 / 筛选侧栏', emphasis: '留白控制节奏，状态点提供视觉锚点', type: '时间等宽 + 消息正文优先', motion: '按时间顺序渐显', change: '时间成为主索引；主机使用已有最近端口检测时间，完整数据仍在详情中。' },
  { id: 'gallery', name: '焦点展台', en: 'FOCUS', tagline: '每个对象，都值得看清。', description: '让当前对象占据主视野，其余对象成为紧凑目录。用尺度差而非装饰制造主次，适合资产、数据源与渠道管理。', signature: '主对象的大尺度轮廓与资源剖面', structure: '焦点对象 / 紧凑对象目录', emphasis: '品牌浅底承托主体，语义色显示异常', type: '38px 主名称 + 克制的小标签', motion: '主对象轻微淡入', change: '当前对象优先展示资源与连接动作；其余信息通过展开完整资料访问。' },
  { id: 'compare', name: '横向对照', en: 'PRISM', tagline: '差异，在同一条线上。', description: '把对象横向展开，共享一套纵向字段坐标。无需来回打开详情便能逐项比较，适合主机资源、执行结果与连接质量核对。', signature: '固定字段轴与并排对象列', structure: '固定字段轴 / 横向对象列', emphasis: '选中列使用品牌浅底，其余留白', type: '统一字段节奏 + 醒目差异值', motion: '列焦点平滑切换', change: '原有字段按统一顺序对齐；长字段在列内换行，未隐藏任何详情入口。' },
] as const;

const host = (id: string, name: string, address: string, status: string, tone: Tone, group: string, cpu: number, mem: number, disk: number, time: string, os = 'Ubuntu 24.04 LTS'): Specimen => ({
  id, name, subtitle: address, status, tone, group, time,
  tags: [group, os.startsWith('Windows') ? 'Windows' : 'Linux'],
  metrics: [{ label: 'CPU', value: `${cpu}%`, percent: cpu }, { label: '内存', value: `${mem}%`, percent: mem }, { label: '磁盘', value: `${disk}%`, percent: disk }],
  fields: [{ label: '资产编码', value: id }, { label: '地址 / 端口', value: `${address}:22` }, { label: '操作系统', value: os }, { label: '分组', value: group }, { label: '连接延迟', value: tone === 'danger' ? '不可达' : '12 ms' }, { label: '管理状态', value: '已启用' }, { label: '检测 / 采集', value: '60 秒 / SSH 定时采集' }, { label: '开放端口', value: '22/tcp ssh · 443/tcp https' }, { label: '最近端口检测', value: `2026-11-25 ${time}` }],
  message: tone === 'danger' ? '连接检测未通过。检查网络与凭据后，可再次测试连接。' : tone === 'warning' ? '内存占用较高，建议打开监控详情查看进程分布。' : '连接可用，最近一次采集已完成。可进入远控或查看文件。',
  actions: ['远控', '文件', '测连', '扫端口', '编辑', '更多配置', '删除'],
});
const task = (id: string, name: string, status: string, tone: Tone, trigger: string, time: string, results: string, cost: string): Specimen => ({
  id, name, status, tone, group: trigger, time, subtitle: id, tags: [trigger, '采集任务'],
  metrics: [{ label: '节点', value: '8' }, { label: '请求', value: '128' }, { label: '结果', value: results }],
  fields: [{ label: '运行 ID', value: id }, { label: '采集器', value: name }, { label: '触发方式', value: trigger }, { label: '开始时间', value: `2026-11-25 ${time}` }, { label: '结束时间', value: tone === 'warning' ? '执行中' : `2026-11-25 ${time.slice(0, 6)}58` }, { label: '耗时', value: cost }, { label: '节点 / 请求 / 结果', value: `8 / 128 / ${results}` }, { label: '执行器', value: 'collector-worker-194' }, { label: '错误', value: tone === 'danger' ? '上游请求超时 · Read timed out' : '无' }],
  message: tone === 'danger' ? '请求节点超过等待时间，输出尚未写入。可查看节点日志定位上游响应。' : tone === 'warning' ? '正在执行字段提取，等待当前请求批次完成。' : '采集执行完成，结果已写入。可查看本次结果或回放节点执行。',
  actions: ['回放', '质量报告', '采集结果', '节点日志', ...(tone === 'danger' ? ['重新运行'] : []), '删除'],
});
const log = (id: string, app: string, level: string, tone: Tone, logger: string, message: string, time: string): Specimen => ({
  id, name: app, subtitle: logger, status: level, tone, group: app, time, tags: [app, 'instance-194'], metrics: [], message,
  fields: [{ label: '时间', value: `2026-11-25 ${time}` }, { label: '级别', value: level }, { label: '应用', value: app }, { label: '实例', value: 'instance-194' }, { label: '线程', value: 'http-nio-8082-exec-7' }, { label: 'Logger', value: logger }, { label: 'Trace ID', value: `a19fc38d2e0b${id}` }, { label: '消息', value: message }, { label: '堆栈', value: tone === 'danger' ? 'java.net.SocketTimeoutException: Read timed out\n  at HttpClient.execute(HttpClient.java:128)\n  at CollectorWorker.run(CollectorWorker.java:86)' : '无' }, { label: 'MDC', value: '{ "tenantId": "default", "source": "collector" }' }],
  actions: ['查看链路', '复制消息', '复制堆栈'],
});
export const specimens: Record<Subject, Specimen[]> = {
  hosts: [
    host('SRV-001', '生产应用节点', '172.16.9.194', '在线', 'success', '生产环境', 32, 68, 41, '14:32:08'),
    host('SRV-002', '数据服务节点', '192.168.50.192', '在线', 'success', '数据服务', 18, 42, 56, '14:31:56'),
    host('SRV-003', '边缘计算节点', '172.16.9.201', '在线', 'success', '边缘节点', 76, 89, 63, '14:30:42'),
    host('SRV-004', '测试应用节点', '172.16.9.210', '离线', 'danger', '测试环境', 0, 0, 0, '14:29:18'),
    host('SRV-005', '构建与发布节点', '172.16.9.208', '在线', 'success', '基础设施', 54, 51, 28, '14:28:03', 'Windows Server 2022'),
    host('SRV-006', '文档存储节点', '172.16.9.206', '待检测', 'neutral', '数据服务', 0, 0, 0, '14:26:54'),
  ],
  tasks: [
    task('RUN-20261125-0836', '商品目录增量同步', '成功', 'success', '定时', '14:32:08', '1,286', '12.8 s'),
    task('RUN-20261125-0835', '供应商价格与库存同步', '执行中', 'warning', '手动', '14:31:56', '864', '24.6 s'),
    task('RUN-20261125-0834', '渠道目录每日校验', '失败', 'danger', '定时', '14:30:42', '0', '30.0 s'),
    task('RUN-20261125-0833', '订单状态回传', '成功', 'success', '定时', '14:29:18', '328', '8.4 s'),
    task('RUN-20261125-0832', '产品媒体元数据提取', '成功', 'success', '试运行', '14:28:03', '52', '6.2 s'),
    task('RUN-20261125-0831', '仓储记录归档', '已停止', 'neutral', '手动', '14:26:54', '48', '2.1 s'),
  ],
  logs: [
    log('0836', 'monitor-service', 'INFO', 'success', 'c.chua.monitor.HostCollector', '主机指标采集完成，host=SRV-001，cpu=32%，耗时 128ms。', '14:32:08'),
    log('0835', 'collect-service', 'WARN', 'warning', 'c.chua.collect.RequestNode', '上游响应时间超过阈值：elapsed=2860ms，threshold=2000ms，进入重试等待。', '14:31:56'),
    log('0834', 'collect-service', 'ERROR', 'danger', 'c.chua.collect.CollectorWorker', '请求执行失败：java.net.SocketTimeoutException: Read timed out，requestId=req-0834。', '14:30:42'),
    log('0833', 'account-service', 'INFO', 'success', 'c.chua.account.ChannelCatalog', '渠道目录刷新完成，已发布 ChannelCatalogChangedEvent，version=183。', '14:29:18'),
    log('0832', 'monitor-service', 'INFO', 'success', 'c.chua.monitor.HealthProbe', '服务探活完成，target=172.16.9.194:8082，status=UP。', '14:28:03'),
    log('0831', 'system-service', 'DEBUG', 'neutral', 'c.chua.system.ConfigResolver', '读取租户配置，namespace=system，cache=HIT，tenantId=default。', '14:26:54'),
  ],
};
export const subjects: { id: Subject; name: string; en: string; source: string; job: string }[] = [
  { id: 'hosts', name: '主机资产', en: 'HOST ASSETS', source: 'pages/server · ScHostList.vue', job: '找到主机，看清资源，进入操作' },
  { id: 'tasks', name: '采集任务', en: 'COLLECTION RUNS', source: 'pages/collect · TaskView.vue', job: '看执行状态，定位失败，查看结果' },
  { id: 'logs', name: '日志检索', en: 'LOG EXPLORER', source: 'pages/logger · SearchView.vue', job: '筛选日志，读完整消息，追踪链路' },
];
