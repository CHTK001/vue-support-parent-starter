# 链路追踪 Span 调用拓扑方案（设计稿，未实施）

> 状态：**仅方案，未动代码**。2026-11-24 随「日志管理·链路追踪」双视图增强一并规划。
> 关联页面：`pages/logger/src/views/TraceView.vue`；关联后端：`spring-support-logger-starter`。

---

## 1. 背景与现状

- 现有 `LoggerEvent` 顶层只有 `traceId` 关联（`LoggerEvent.java` L62），**没有 spanId / parentSpanId**；`GET /v2/logger/traces` 按 traceId 聚合摘要，`GET /v2/logger/events?traceId=` 取事件明细。
- 当前「流程图」视图是**时间时序近似**：按事件发生顺序连边（蛇形铺开），页面已明示「非服务调用拓扑」。它能回答「这条链路先后发生了什么」，回答不了「谁调用了谁、耗时花在哪一跳」。
- 目标：让一条链路能呈现**调用树（谁调用谁）**与**瀑布火焰图（时间嵌套）**，同时不破坏现有时间轴 / 流程图与旧数据兼容。

## 2. 数据模型扩展（兼容式，两步走）

### 2.1 目标字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `spanId` | string | 链路内唯一；建议 `app#instance#seq` 或 UUID |
| `parentSpanId` | string | 父 span；根 span 可缺省或等于自身 |
| `spanName` | string | 展示名（如 `GET /api/order`、`UserService.query`） |
| `spanKind` | string | `client` / `server` / `internal` / `producer` / `consumer` |
| `durationMs` | number | span 耗时；火焰图必需，缺失则该 span 退化为时间点 |

### 2.2 承载方式：过渡期用 mdc，正式化再升顶层

- **过渡期（零后端改动）**：把 `spanId` / `parentSpanId` / `spanName` / `durationMs` 放进现有 `mdc`（`Map<String,String>`，任意键都收）。采集端只改埋点，服务端 / 存储 / 查询接口完全不动；前端从 `event.mdc` 提取。
- **正式化（第二步）**：升级为顶层字段。注意历史实证——TCP 采集协议曾因报文含未知字段整批静默丢弃（见 `test/logger/logger-lib.mjs` 头注释）；当前 `LoggerEvent` 已带 `@JsonIgnoreProperties(ignoreUnknown = true)`（L23），但 TCP 入口的实际反序列化路径是否直接落到该类、KV 存储是否透传新字段，**实施时必须先用探针验证**（发 1 条带顶层 spanId 的事件 → /events 能否原样取回），再放量。

## 3. 采集侧埋点（三选一，可演进）

| 方案 | 做法 | 成本 | 精度 |
|---|---|---|---|
| A. MDC 手工埋点 | 在调用边界（HTTP client 拦截器 / RPC 客户端 / MQ 生产者）`mdc.put("spanId",…)`、跨进程透传 parent | 低 | 到代码位置 |
| B. javaagent 字节码插桩 | 复用 / 扩展现有 runtime-agent，自动在调用边界生成 span | 高 | 到框架调用栈 |
| C. OpenTelemetry 桥接 | 宿主已有 OTel 时，把 span 导出为 logger 事件（traceId/spanId 同源） | 中 | 与 APM 一致 |

**推荐**：先 A（mdc 过渡）打通前端视图与真实链路，再评估 B/C 正式化。

## 4. 服务端聚合（可选，前端可先行）

- 前端拿 `GET /events?traceId=` 已能自行建树；服务端可暂不加接口。
- 若事件量大，再加 `GET /v2/logger/trace-tree?traceId=` 服务端建树返回节点 + 边，避免前端拉全量明细。

### 建树算法（前端 / 服务端同口径）

1. 同 traceId 事件按 `spanId` 建节点；`parentSpanId` 连边；
2. `parentSpanId` 缺省或等于 `spanId` 的事件为根；
3. `parentSpanId` 不在链路内（孤儿）挂到虚拟根并标记「父 span 缺失」；
4. 防环：建树时做访问标记，成环节点挂虚拟根并告警；
5. 同一 spanId 多事件（如一条 span 多条日志）取第一条为节点主体，其余作为节点附属日志。

## 5. 前端视图改造（第三形态 `viewMode = "tree"`）

- **调用树**：复用 `@repo/ui/re-flow-graph`（X6），Dagre 自上而下布局；节点 = span（服务 / 方法，按 `spanKind` 配色），边 = 调用关系（标注次数与累计耗时）；错误 span 沿用 `--log-level-error` 红色，错误传播路径标红。
- **瀑布火焰图**：按 span 起止时间画嵌套横条（`durationMs` 必需）；无时长的 span 退化为时间轴既有形态。
- **入口收敛**：`viewMode` 三态 `timeline / flow / tree`；**事件不含 spanId 时自动隐藏 tree 入口**（feature detect），旧链路零感知。
- **详情**：复用 `TraceEventDetail`，增加 span 字段格（spanId / parent / kind / 耗时）。
- **容量**：树节点上限（建议 200），超出折叠并提示，与现有 `FLOW_MAX_NODES` 同口径。

## 6. 兼容与回退

- 旧链路（无 spanId）：timeline / flow 照常，tree 入口不出现；
- `parentSpanId` 环 / 重复 spanId：防御性断环，不抛错；
- 顶层字段升级后，mdc 承载的旧数据仍可读（前端两处都取，顶层优先）。

## 7. 实施后验收口径（备忘）

1. 真实多服务链路：TCP 注入带 `mdc.spanId/parentSpanId` 的事件 → 调用树层级正确、火焰图嵌套正确；
2. 错误传播：子 span ERROR → 根到该节点路径标红；
3. 旧链路回退：无 spanId 链路不出现 tree 入口，timeline/flow 不回归；
4. 顶层字段升级探针：带顶层 `spanId` 事件经 TCP 落库并从 /events 原样取回（先单条验证 Jackson 兼容，再放量）。
