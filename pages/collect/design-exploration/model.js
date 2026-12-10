export const variants = [
  { id: 'A', name: '工作台流', caption: '从采集器出发，一处完成运行与诊断。', signature: '目录、工作区、运行上下文并列。', description: '高频操作处于同一视线，适合日常维护。运行与结果紧邻流程，减少跨页往返。' },
  { id: 'B', name: '监控分屏', caption: '先看运行，再定位需要处理的流程。', signature: '运行泳道与下方诊断台。', description: '按状态组织运行，让失败与正在执行的工作先被看见。日志、质量与回放落在下方。' },
  { id: 'C', name: '资源目录', caption: '看清数据从哪里来，又投递到哪里。', signature: '数据源目录与横向采集链。', description: '沿数据源、流程、目标建立联系，适合跨系统采集。连接状态先于技术参数，详细操作保留在资源面板。' },
  { id: 'D', name: '编排画布', caption: '让流程本身成为工作界面。', signature: '可选节点、属性检视与运行时间线。', description: '画布占据主体，配置与运行围绕节点展开。条件与异常路径分开呈现，运行后逐步回放。' },
  { id: 'E', name: '检索分析', caption: '从结果发现问题，回到产生它的流程。', signature: '宽幅结果表与来源检视。', description: '以检索和结果为入口，让动态字段有足够空间。来源、质量和流程图留在侧栏，适合数据检查。' },
];
export const scenes = [['normal', '综合场景'], ['running', '正在运行'], ['failure', '节点失败'], ['empty', '首次使用'], ['long', '长名称'], ['unknown', '质量未知'], ['direct', '数据库直写']];
export const statusLabels = { SUCCESS: '成功', FAILURE: '失败', RUNNING: '运行中', STOPPED: '已停止', SKIPPED: '已跳过', READY: '就绪' };

export function createModel(scene = 'normal') {
  const names = ['供应商商品同步', '门店库存快照', '行业资讯归档', '价格变更监测', '订单对账采集', '知识库文档入湖', '产品基础资料', '字形与笔顺数据'];
  const flows = names.map((name, index) => ({
    id: index + 1, name, code: `COLLECT_${String(index + 1).padStart(3, '0')}`, category: index < 3 ? '业务采集' : '数据服务',
    enabled: index !== 4, status: ['SUCCESS', 'RUNNING', 'FAILURE', 'SUCCESS', 'SKIPPED', 'SUCCESS', 'STOPPED', 'SUCCESS'][index],
    cron: '0 0/30 * * * ?', concurrency: 2, threads: 4, executions: 126 + index * 19, records: 23840 + index * 428,
    last: '2026-12-10 13:30:00', next: '2026-12-10 14:00:00', nodes: 7, edges: 7,
    remark: '每半小时同步增量数据，按商品编码去重；字段缺失时保留原值。', sourceId: index % 3 + 1,
    creator: '采集管理员', created: '2026-11-28 09:20:00', updated: '2026-12-10 11:45:00', direct: false,
    headers: [{ name: 'Accept', value: 'application/json', description: '读取接口数据' }], cookies: [], variables: [{ name: 'pageSize', value: '100', description: '每页记录数' }],
    recent: ['SUCCESS', 'SUCCESS', index === 2 ? 'FAILURE' : 'SUCCESS', 'SUCCESS', ['SUCCESS', 'RUNNING', 'FAILURE'][index % 3]],
  }));
  if (scene === 'long') flows[0].name = '华东区域供应商商品与多仓库存增量同步（含规格、价格、图片与跨区域归档）';
  if (scene === 'running') flows[0].status = 'RUNNING';
  if (scene === 'failure') flows[0].status = 'FAILURE';
  if (scene === 'direct') { flows[0].direct = true; flows[0].records = 0; flows[0].remark = '直接写入数据库目标表，平台结果表为空属于正常情况。'; }
  const runs = Array.from({ length: 12 }, (_, index) => {
    const flow = flows[index % flows.length];
    const status = index === 0 ? flow.status : ['SUCCESS', 'FAILURE', 'RUNNING', 'SUCCESS', 'STOPPED', 'SKIPPED'][index % 6];
    return { id: 2410 + index, no: `RUN-20261210-${String(128 - index).padStart(4, '0')}`, flowId: flow.id, flowName: flow.name, status,
      trigger: index % 3 ? 'CRON' : 'MANUAL', begin: `2026-12-10 13:${String(30 - index).padStart(2, '0')}:00`,
      end: status === 'RUNNING' ? null : '2026-12-10 13:30:18', cost: status === 'RUNNING' ? null : 18420 + index * 713,
      nodes: 7, requests: 24 + index, records: flow.direct ? 0 : status === 'FAILURE' ? 82 : 360 + index * 13,
      error: status === 'FAILURE' ? '价格字段未匹配，请检查抽取表达式。' : null, executor: 'monitor-collect-8082 / node-01',
      params: { pageSize: '100', region: '华东' }, quality: scene === 'unknown' || index === 4 ? null : status === 'FAILURE' ? 68 : 98,
      newRecords: scene === 'unknown' ? null : 342, duplicates: scene === 'unknown' ? null : 18, insertRate: scene === 'unknown' ? null : 95,
    };
  });
  const records = Array.from({ length: 18 }, (_, index) => ({ id: 8600 + index, flowId: index < 9 ? 1 : 2, taskId: 2410, nodeId: 'extract', key: `SKU-${21080 + index}`, url: `https://supplier.example.com/products/${21080 + index}`,
    cells: { 商品名称: ['轻量折叠收纳箱', '便携保温杯 · 雾白', '桌面多口充电座'][index % 3], 商品编码: `SKU-${21080 + index}`, 价格: (89.9 + index * 3).toFixed(2), 库存: String(246 - index * 5), 地区: '华东', 采集状态: '有效' },
    created: '2026-12-10 13:30:15', updated: '2026-12-10 13:30:18', hanzi: index === 17 ? '采' : null,
  }));
  const model = { flows, runs, records, ...createResources(scene) };
  if (scene === 'empty') { model.flows = []; model.runs = []; model.records = []; }
  if (scene === 'direct') model.records = model.records.filter(record => record.flowId !== 1);
  return model;
}

function createResources(scene) {
  const specs = [
    ['start', '开始', 28, 162, { url: 'https://supplier.example.com/api/products', outputVariable: 'url' }],
    ['request', '获取商品', 208, 162, { url: '${url}', method: 'GET', timeout: '10000', retry: '2', outputVariable: 'respJson' }],
    ['extract', '抽取字段', 388, 162, { parser: 'JSONPath', outputVariable: 'rows', loopCount: '${respJson.items}', loopParallel: '1' }],
    ['condition', '数据有效？', 568, 162, { expression: '${rows.size() > 0}' }],
    ['output', '写入数据', 748, 66, { datasource: '1', table: 'product_snapshot', batchSize: '500', pipeline: 'product-lake' }],
    ['end', '完成', 928, 162, {}],
    ['script', '记录异常', 748, 274, { script: '{ row -> row }', outputVariable: 'error' }],
  ];
  const nodes = specs.map(([id, name, x, y, params], index) => ({ id, name, shape: id, x, y, params, fields: id === 'extract' ? [{ name: '商品编码', expression: '$.sku', type: 'STRING' }, { name: '价格', expression: '$.price', type: 'DECIMAL' }] : [], status: id === 'extract' && scene === 'failure' ? 'FAILURE' : id === 'extract' && scene === 'running' ? 'RUNNING' : id === 'script' ? 'SKIPPED' : 'SUCCESS', cost: [12, 1240, 320, 8, 460, 1, 0][index] }));
  const links = [['start', 'request', ''], ['request', 'extract', ''], ['extract', 'condition', ''], ['condition', 'output', '有效数据'], ['output', 'end', ''], ['condition', 'script', '空数据'], ['extract', 'script', '异常']];
  const edges = links.map(([from, to, condition], index) => ({ id: `e${index + 1}`, from, to, condition, exceptionFlow: condition === '异常' ? '1' : '2', transmitVariable: condition !== '异常' }));
  return { nodes, edges,
    sources: [
      { id: 1, name: '业务主库', type: 'MySQL', host: 'db.internal.example:3306/products', status: 'SUCCESS', latency: 12, username: 'collect_reader', passwordSet: true, driver: 'com.mysql.cj.jdbc.Driver', remark: '商品与库存增量读取', top: true, tunnel: false, tables: ['product_snapshot', 'inventory_daily', 'supplier_master'] },
      { id: 2, name: '商品接口', type: 'HTTP', host: 'https://supplier.example.com/api', status: 'SUCCESS', latency: 186, username: '应用授权', passwordSet: true, remark: '供应商开放接口', top: false, tunnel: true, tables: ['products', 'categories'] },
      { id: 3, name: '归档数仓', type: 'PostgreSQL', host: 'warehouse.internal.example:5432/lake', status: 'READY', latency: null, username: 'lake_writer', passwordSet: true, remark: '投递目标', top: false, tunnel: false, tables: ['product_lake', 'daily_metrics'] },
    ],
    pipelines: [{ id: 'product-lake', name: '商品结果入湖', target: '归档数仓', type: '数据库', state: '已连接', updated: '2026-12-10 11:20' }, { id: 'notify-failure', name: '失败通知', target: '企业邮箱', type: '通知', state: '已启用', updated: '2026-12-09 18:02' }],
    settings: [{ key: 'max-concurrent-tasks', label: '实例并发任务上限', value: '8', group: '执行', unit: '个', overridden: true, restart: false }, { key: 'task-timeout-ms', label: '单任务最长执行时间', value: '300000', group: '执行', unit: 'ms', overridden: false, restart: false }, { key: 'request-retry-times', label: '请求默认重试次数', value: '2', group: '抓取', unit: '次', overridden: true, restart: false }, { key: 'sql-allow-write', label: '允许 SQL 节点写库', value: '关闭', group: '安全', unit: '', overridden: false, restart: true }],
  };
}
