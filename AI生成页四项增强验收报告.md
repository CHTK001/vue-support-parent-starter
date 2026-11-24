# AI 生成页四项增强验收报告

- 被测对象：`pages/ai` 生成模块（`src/components/generate/ImageGeneratePage.vue`）四项前端增强——多选批量 ZIP、搜索维度扩展、模型能力徽标、失败原因展开
- 验收日期：2026-11-24（models / search / zip / void 四段实测），2026-11-25 完成库表复核与清场
- 被测文件：`vue-support-parent-starter/pages/ai/src/components/generate/ImageGeneratePage.vue`
- 文件 SHA256：`BF936E8B8434171198F227F1C148E43985FCAACC8AEDB81CBA57A7BD94EA2D33`
- 文件规模：`BYTES=351352 / LINES=9953 / BOM=0 / REPLACEMENT_CHAR=0`
- 提交状态：四项功能内容随 `09e36e066`（`chore(sync)` 同步清扫）入库，样式令牌化收尾为 `db69d8fd9`；验收时 `git status --porcelain -- <路径>` 为空，`git hash-object` = `git rev-parse HEAD:<路径>` = `b4f6e564cb24db5f3d00891e4704811b6034f582`（工作区与 HEAD 字节一致，`HEAD=67731c888`）
- 验收方式：真实浏览器（Playwright + Edge）+ 真实 194 后端 `http://172.16.9.194:8787` + 真实任务数据，**无 mock / 无假数据**

---

## 一、结论摘要

| 项 | 内容 | 代码落地 | 类型检查 | 浏览器验收 |
|---|---|---|---|---|
| 1 | 多选批量打包下载（ZIP） | 已落地 | 零新增错误 | **11/11 PASS**（真实 ZIP，`PK` 魔数，条目=勾选数） |
| 2 | 搜索维度扩展（种子 / 任务号 / 供应商 / 负向词） | 已落地 | 零新增错误 | **10/10 PASS**（多维命中 + 无效词归零 + 清空还原） |
| 3 | 模型能力徽标 | 已落地 | 零新增错误 | **9/9 PASS**（6 个模型行、22 个徽标，与后端 `config` 字段一致） |
| 4 | 失败原因展开 | 已落地 | 零新增错误 | **8 PASS / 3 SKIP**（门控与 3 行截断已验；展开态因无超阈值真实数据未实测） |

合计断言 **41 项：38 PASS / 3 SKIP / 0 FAIL**。

项 4 的 3 项 SKIP 属**门控正确导致不可触发**，不是缺陷：后端全部真实失败路径的文案最长 42 字符，低于 `voidReason.length > 60` 的展开阈值（详见第五节）。

---

## 二、验收环境与方法

### 环境

| 项 | 值 |
|---|---|
| 前端 | 私有 vite 实例 `http://127.0.0.1:19098`（真身 `vite.config.ts` + `--strictPort`，根 base） |
| 后端 | `AI_API_TARGET=http://172.16.9.194:8787`（194 AI 控制台 webacc，pid 20636） |
| 数据库 | `192.168.50.192:3307/monitordb`（Docker `monitor-mysql`） |
| 浏览器 | Playwright + Microsoft Edge，复用登录态 storageState |
| 探针 | 工作区 `D:\ch\project\test\ai-console\gen-enhance\v2-seg.mjs`（`E2E_SEG` 选段），`test/` 整体 gitignore，不入库 |
| 结果快照 | 运行时落工作区 `D:\ch\project\temp\gen-enhance\out\result-<seg>.json`，本文逐条转录；该临时目录已在收尾清场删除，脚本保留可复跑再生 |

（本报告位于前端仓根目录；上文 `test/`、`temp/` 均指工作区根 `D:\ch\project\` 下的目录，非本仓内同名目录。）

**为什么用 19098**：共享 15689 vite 已被其它会话占用（base=`/system/`），不抢占他会话实例；19098 在 `port-watchdog` 白名单外，故只在单次取证窗口内起停、用完即杀（实测收尾后 `netstat` 已无 19098 监听）。pages/ai 的 `vite.config.ts` 在 vite 8 下不能被 wrapper 包裹（必炸），必须用真身配置 + `--strictPort`。

### 断言三态口径

探针 `check(id, name, ok, detail)` 输出三态，避免把「不可触发」误记成通过：

- **PASS**：真实数据下断言成立
- **FAIL**：断言不成立（真缺陷）
- **SKIP**：设计门控使该分支在真实数据下不出现，**明确标为未实测**

### 页面就绪判定

不用「`.wg-empty` 出现」这类否定式信号，而是**等 `/v2/ai/generate/tasks` 的 200 响应落定后再读 DOM**，避免加载中把空态误判成「无数据」。页面默认时间筛选为「今天」，所有基线与命中数均以页面可见卡片数为准。

### E1（页面 JS 异常）噪声归类

`ws://172.16.9.194:29612/socket.io` 的 WebSocket 连接失败被归为**环境噪声**并记入 `NOISE` 正则排除：29612 属 194 上 monitor 8082（pid 17316）的 socket 端口，本页 socket 走 29622。该项在 `probe` 段（首次摸底、正则尚未收敛时执行）记为 `ok=false`，在 models / search / void / zip 四段均 PASS。

---

## 三、证据链

### 1. 编码校验（当前文件实测）

```text
BYTES=351352
SHA256=BF936E8B8434171198F227F1C148E43985FCAACC8AEDB81CBA57A7BD94EA2D33
BOM=0
FFFD=0
LINES=9953
```

### 2. 定向类型检查（vue-tsc 2.2.12 / typescript 5.9.3）

```text
node vue-support-parent-starter/node_modules/.pnpm/vue-tsc@2.2.12_typescript@5.9.3/node_modules/vue-tsc/bin/vue-tsc.js -p temp/gen-enhance/tsconfig.json --noEmit   # 命令在工作区根 D:\ch\project 下执行

EXIT=2
ERRCOUNT=1
vue-support-parent-starter/pages/ai/src/components/icons/index.ts(1,36): error TS7016: Could not find a declaration file for module './Loading.vue'.
HITS(ImageGeneratePage)=0
```

唯一错误为既有基线噪声（`icons/index.ts` 缺 `Loading.vue` 声明），与被测文件无关；被测文件相关错误 **0 条**。

### 3. 四项锚点定位（行号为当前文件实测，`HEAD=67731c888`）

| 项 | 锚点 | 行号 |
|---|---|---|
| 1 | `const selectZipBusy` | 4878 |
| 1 | `const downloadSelected` | 4888 |
| 1 | 模板「下载选中」按钮（`:disabled="!selectedIds.size \|\| selectZipBusy"`） | 292-301 |
| 2 | `const haystack = [`（命中维度：提示词/最终提示词/负向词/模型/任务号/种子） | 3270-3280 |
| 2 | 供应商回查模型目录（`providerName` / `alias`） | 3284-3289 |
| 3 | `const capabilityTags` | 2706（`slice(0, 4)` 在 2737） |
| 3 | 模板徽标行 `.wg-menu-caps` / `.wg-menu-cap` | 1607 / 1608 |
| 3 | 样式 `.wg-menu-caps` / `.wg-menu-cap` | 6696 / 6703 / 6713 |
| 4 | `const voidReason` | 3824 |
| 4 | `const expandedVoidIds` / `const toggleVoidReason` | 3832 / 3834 |
| 4 | 模板「展开原因」按钮（`v-if="(voidReason(row.task) \|\| '').length > 60"`） | 1386-1393 |
| 4 | 样式 `.wg-void.is-reason-open` / `.wg-void-err.is-expanded` / `.wg-void-more` | 8387 / 8426 / 8434 |

---

## 四、分段明细（真实结果快照，逐条转录）

### 1. models 段 —— 项 3 模型能力徽标：9/9 PASS

| id | 断言 | 结果 | 实测 |
|---|---|---|---|
| L1 | 登录成功 | PASS | `http://127.0.0.1:19098` |
| M1 | 生成页挂载 | PASS | 卡片=11，计数=共 11 个任务，apiCount=11，empty=false |
| M0 | 后端返回模型目录（徽标数据源） | PASS | count=6，status=200 |
| M2 | 模型菜单渲染能力徽标 | PASS | 菜单行=6，徽标组=6，徽标总数=22 |
| M3 | 徽标为真实能力短语 | PASS | 标签=`负向词/种子/1档尺寸/参考图` |
| M4 | 徽标与后端 config 字段一致 | PASS | 页面=`负向词/种子/1档尺寸/参考图`；后端推导=`负向/种子/风格/参考图`；命中=`种子/参考图` |
| M5 | 参考图徽标数量与目录一致 | PASS | 目录需参考图模型=4 |
| E1 | 无页面 JS 异常（噪声已排除） | PASS | — |
| E2 | 本页业务接口无 4xx/5xx | PASS | — |

**徽标数据源核对**：`capabilityTags(cfg)` 只读后端 `GenerateModelConfig` 真实字段，无推断：`referenceImage` → 参考图、`negativePrompt` → 负向词、`seed` → 种子、`maxCount>1` → `≤N张`、`stepsMax != null` → 步数、`sizes.length` → `N档尺寸`、`durations.length` → `N档时长`、`style !== false && styles.length` → `N种风格`，末尾 `slice(0, 4)` 限 4 枚。M4 的「风格」一项后端为 `style:true` 但 `styles:[]`，按实现不产生徽标，属**设计正确**而非不一致（命中断言按 ≥2 项判断）。

### 2. search 段 —— 项 2 搜索维度扩展：10/10 PASS

测试数据为真实提交产生的 13 条任务（提示词前缀 `ZBQ7X`），页面基线 11 条（默认「今天」筛选下可见）。

| id | 断言 | 结果 | 实测 |
|---|---|---|---|
| L1 | 登录成功 | PASS | `http://127.0.0.1:19098` |
| S0 | 生成页挂载并加载真实任务 | PASS | 卡片=11，计数=共 11 个任务 |
| S1 | 按提示词搜索命中 | PASS | 关键词 `ZBQ7X`：页面=11，后端应命中=11，基线=11 |
| S2 | 按任务号搜索命中 | PASS | 后缀 `94258bfc`：页面=1，后端应命中=1 |
| S3 | 按种子搜索命中 | PASS | 种子 `1000000000000000000`：页面=1，后端应命中=1 |
| S4 | 按负向提示词搜索命中 | PASS | 负向词 `ZBQ7X负向乙`：页面=1，后端应命中=1 |
| S5 | 无效关键词返回空结果（过滤生效） | PASS | 结果卡=0 |
| S6 | 清空关键词恢复全部记录 | PASS | 恢复后=11，基线=11 |
| E1 | 无页面 JS 异常 | PASS | — |
| E2 | 本页业务接口无 4xx/5xx | PASS | — |

S2/S3/S4 均为**新增维度**：任务号与种子原先不参与搜索，现在可「翻到某条记录后按号回查」「按种子复现同一批」。命中数与原值逐个对上，不是仅「有结果」的弱断言。

**供应商维度说明**：任务行本身不带供应商名，实现按 `task.model` 回查模型目录，`providerName` 或 `alias` 任一包含关键词即命中（同一模型可能有多条供应商记录）。S1-S6 未单独构造供应商关键词用例（渠道名与提示词存在重叠，无法给出唯一可辨的命中集），该维度**未单独实测**，其代码路径（L3284-3289）在 S1 的模型维度链路中被执行到。

### 3. zip 段 —— 项 1 多选批量 ZIP：11/11 PASS

| id | 断言 | 结果 | 实测 |
|---|---|---|---|
| L1 | 登录成功 | PASS | `http://127.0.0.1:19098` |
| Z0 | 生成页挂载 | PASS | 卡片=11 |
| Z1 | 存在带作品的真实任务 | PASS | 可下载记录=2/11 |
| Z2 | 进入多选模式（勾选框 + 已选计数） | PASS | 勾选框=11，计数=`已选 0 / 11` |
| Z3 | 勾选记录后计数更新 | PASS | 勾选=2，带作品卡=2，计数=`已选 2 / 11` |
| Z4 | 「下载选中」按钮可用 | PASS | 卡片总数=11 |
| Z5 | 下载产物为真实 ZIP | PASS | `generate-selected-1795530867841.zip`，size=1632908，magic=`PK` |
| Z6 | ZIP 含每个任务的独立目录条目 | PASS | 条目数=2 |
| Z7 | 打包条目数与勾选记录数相符 | PASS | 勾选=2，条目=2 |
| E1 | 无页面 JS 异常 | PASS | — |
| E2 | 本页业务接口无 4xx/5xx | PASS | — |

Z5 是**真实浏览器下载事件**捕获：文件名、1.59MB 体积、`PK` 魔数三项齐备，不是只断言「按钮点了没报错」。Z6/Z7 说明 ZIP 内按任务分目录（`<提示词前缀>_<任务号后6位>/`），条目数与勾选数一对一。

**勾选判据**：用 `.wg-card.is-result` 识别可下载卡片。不用「任务号后缀匹配 `card.textContent`」——卡片不展示任务号，那样匹配恒落空。

### 4. void 段 —— 项 4 失败原因展开：8 PASS / 3 SKIP

| id | 断言 | 结果 | 实测 |
|---|---|---|---|
| L1 | 登录成功 | PASS | `http://127.0.0.1:19098` |
| V0 | 生成页挂载 | PASS | 卡片=12 |
| V1 | 后端存在失败/取消任务（原因数据源） | PASS | 失败或取消=10，其中带原因=10 |
| V2 | 失败卡渲染真实原因文本 | PASS | 占位块=10，带原因=10，最长=42 字符 |
| V7 | 失败原因块应用 3 行截断（展开前基座） | PASS | 带原因=10，`line-clamp=3` 的元素=10，取值=3 |
| V3 | 展开按钮按 60 字符阈值出现 | PASS | 按钮=0，后端超阈值=0，真实最长原因=42 字符 |
| V4 | 点击展开解除 3 行截断 | **SKIP** | 未实测：真实原因均未超过 60 字符阈值（最长 42），按钮按设计不出现 |
| V5 | 展开后按钮变「收起」 | **SKIP** | 未实测：同上，无超阈值原因 |
| V6 | 收起恢复截断 | **SKIP** | 未实测：同上 |
| E1 | 无页面 JS 异常 | PASS | — |
| E2 | 本页业务接口无 4xx/5xx | PASS | — |

V3 按三态判定：`按钮=0` 且「后端确实不存在超阈值原因」→ 门控**正确**，记 PASS；若后端有超阈值数据而按钮没出现，才是 FAIL。V7 用 computed style 读 `-webkit-line-clamp` 实际取值 3，确认截断基座真实生效。

---

## 五、项 4 的 3 项 SKIP：为什么无法用真实数据触发

**阈值 60 是设计值，不为验收改动**。为确认「展开态」在真实链路下能否出现，做了两层取证：

### 1. 全库失败原因长度分布

`monitordb.sys_ai_generate_task_error`（错误内容列名是 `sys_ai_generate_task_error`，非 `error_message`）实测分布：

```text
42(1)  35(1)  32(1)  31(3)  27(1)  17(5)  NULL(2)  14(42)
> 60 的记录数 = 0
```

### 2. 长文案路径核对

最长 42 字符来自 account 侧 `FreeChannelImageClient`：「免费渠道下没有可用的出图渠道声明模型: `<model>`」。该文案在**异步执行期**写入，字符数随模型名增长；真实渠道最长模型名 `gemini-2.5-flash-image`（22 字符）代入后恰好 42。

试图用更长模型名构造超阈值文案被**同步拒绝**：提交期返回 `409 该模型未配置可用的图像生成实现…`（31 字固定文案，不含模型名），任务不入库（`GenerateService` 的其它失败分支同样是 31 字固定文案，或透传上游 `errorMessage`，上游最长实测 35 字符）。

**结论**：后端现阶段不存在能产生 >60 字符失败原因的路径，`展开原因` 按钮在真实数据下不可达。

因此如实记录：

- ✅ 门控条件（`> 60`）实现正确，且后端无超阈值数据时按钮确实不出现
- ✅ 展开前 3 行截断基座已实测生效（V7，10/10）
- ❌ 展开/收起交互本身 **未实测**（V4/V5/V6 SKIP），不以造数据代替

若后端后续接入会回传长上游原文的渠道（如某些代理返回整段 JSON），该分支自动可测，届时补测 V4-V6 即可。

---

## 六、测试数据清理

本轮验收向真实后端提交了 13 条任务（提示词前缀 `ZBQ7X`），并因提交并发限制（同用户已有 PENDING/RUNNING 时返回 409）产生 1 条 phantom 行（`sync-0ff8374c-e462-43e5-8573-df2fe5dc947e`，被拒提交仍落库的 PENDING 行），合计 **14 条**。

**清理方式**：按显式 id 清单逐个调用真实接口 `POST /v2/ai/generate/tasks/batch-delete`（清单来自运行时 `created.json` + phantom 行，**不按 id 区间推测删除**）。

```text
14/14 返回 http=200 且删除成功
残留复核 REMAIN_IMAGE=0
```

**数据库复核归零**：

```sql
SELECT COUNT(*) FROM monitordb.sys_ai_generate_task;                              -- 0（空表）
SELECT COUNT(*) FROM monitordb.sys_ai_generate_task WHERE prompt LIKE 'ZBQ7X%';   -- 0
```

环境侧收尾：19098 私有 vite（pwsh 包装 + node）已停，`netstat` 无 19098 监听；`temp/gen-enhance`（约 106MB，含 vite-cache / 下载产物 / 结果快照）整体删除；探针脚本保留在 `test/ai-console/gen-enhance/`（`test/` gitignore，不入库）。下载产物为浏览器临时文件，未落入工作区。

---

## 七、未实测项（如实登记）

| 项 | 状态 | 原因 |
|---|---|---|
| V4/V5/V6：失败原因展开/收起交互 | **未实测** | 后端无 >60 字符失败原因的真实路径，按钮不可达（第五节） |
| 搜索「供应商名」维度单独用例 | **未实测** | 渠道名与提示词无唯一可辨交集，无法构造只命中供应商的用例；实现已按 `task.model` 回查目录的 `providerName`/`alias` |
| 批量 ZIP 在多任务多图（>2 任务、每任务多张）下的目录编排 | **部分实测** | 本轮真实数据仅 2 条可下载记录、各 1 张；条目=2 已验证，多张序号编排未覆盖 |

---

## 八、备注

- 本轮全部断言落在真实任务、真实 `GenerateModelConfig`、真实下载产物上，**不含** mock / 假数据。
- 已排除的既有能力（勿重复实现）：`notifyTaskDone`、`reuseSeed`、单任务 ZIP、批量收藏/批量删除、CSV/JSON 导出、草稿/参数记忆——旧版已存在，不属本轮增量。
- 项 1 的批量 ZIP 是对早期「逐张触发下载」的**升级**（原实现会被浏览器批量拦截、落地文件散乱），改为复用 `fetchMediaBlob` + `buildZipBlob` 打单包，与单任务 ZIP 的 `zipBusyId` 互斥防重复打包。
- SFC 拆分与虚拟滚动属架构级改动，单独立项，不在本次范围。
- 194 环境本次全程可用（8787 = 20636 / 8082 = 17316 / 18170 = 11568 / 19170 = 7736）；中途遇到的 8787 慢窗口（`ModelCatalogChecker` 在 synchronized 锁内触发全量类路径扫描）按既定口径**只等不重启**，等锁释放后继续。
