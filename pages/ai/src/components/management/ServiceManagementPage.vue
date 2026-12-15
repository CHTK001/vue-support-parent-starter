<template>
  <div class="svc" data-page="service" :class="{ 'is-focus': focusConsole }">
    <!-- ==================== 00 页头 ==================== -->
    <!-- 统一用 RePageHead（全站共用一份页面头实现） -->
    <RePageHead v-if="!embedded" title="服务管理">
      <template #sub>
        <b>{{ instances.length }}</b> 个实例 · <b>{{ runningCount }}</b> 个运行中
        <template v-if="downCount > 0"> · <b class="svc-sub-warn">{{ downCount }}</b> 个启动失败</template>
        <template v-if="runningPorts"> · 对外端口 {{ runningPorts }}</template>
      </template>
      <template #actions>
        <!-- 统计窗口：左栏 6 格读数与实例折线共用同一窗口，避免两处口径打架；日志窗口独立标注 -->
        <el-select v-model.number="statsWindowHours" class="svc-select svc-select--fixed" aria-label="指标统计窗口">
          <ReOption label="指标近 24 小时" :value="24" />
          <ReOption label="指标近 7 天" :value="168" />
          <ReOption label="指标近 30 天" :value="720" />
        </el-select>
        <!-- 静默轮询的「数据新鲜度」信号：6px 圆点 + 等宽时间戳，不遮罩正在读的那行 -->
        <span class="svc-stamp" :class="{ 'is-live': runtimeLoading }">
          <i class="svc-stamp__dot" aria-hidden="true"></i>更新于 <b>{{ lastSyncText }}</b>
        </span>
        <ReButton class="svc-btn" @click="openGatewayPrompt">网关提示词</ReButton>
        <ReButton class="svc-btn" @click="loadAll" :loading="instLoading">
          <el-icon v-if="!instLoading" class="svc-btn__icon" aria-hidden="true"><RefreshIcon /></el-icon>
          全部刷新
        </ReButton>
        <ReButton type="primary" @click="showCreateDialog = true">
          <el-icon class="svc-btn__icon" aria-hidden="true"><AddIcon /></el-icon>
          新建服务实例
        </ReButton>
      </template>
    </RePageHead>
    <div v-else class="svc-embedded-actions">
      <el-select v-model.number="statsWindowHours" class="svc-select svc-select--fixed" aria-label="统计窗口">
        <ReOption label="近 24 小时" :value="24" />
        <ReOption label="近 7 天" :value="168" />
        <ReOption label="近 30 天" :value="720" />
      </el-select>
      <ReButton @click="openGatewayPrompt">网关提示词</ReButton>
      <ReButton @click="loadAll" :loading="instLoading">全部刷新</ReButton>
      <ReButton type="primary" @click="showCreateDialog = true">新建服务实例</ReButton>
    </div>

    <!-- ==================== 三联屏：左指标与实例 / 中日志 / 右台账 ==================== -->
    <div class="svc-tri">
      <aside class="svc-rail" aria-label="实例与指标">
        <!-- 近 N 小时汇总：格子只做读数，不带任何强调底色 -->
        <section class="svc-metrics svc-metrics--rail" aria-label="服务健康概览">
          <div class="svc-metric">
            <b>{{ formatCompact(instanceCalls) }}</b>
            <i>请求 · 近 {{ statsWindowHours }}h</i>
          </div>
          <div class="svc-metric" :class="{ 'is-danger': instanceErrors > 0 }">
            <b>{{ instanceSuccessRate }}<template v-if="instanceCalls">%</template></b>
            <i>成功率 · 失败 {{ instanceErrors }}</i>
          </div>
          <div class="svc-metric">
            <b>{{ formatCompact(instanceTokens) }}</b>
            <i>Token 合计</i>
          </div>
          <div class="svc-metric">
            <b>{{ instanceAvgLatency }}</b>
            <i>平均耗时</i>
          </div>
          <div class="svc-metric">
            <b>{{ instanceP95 }}</b>
            <i>P95 · 最慢实例</i>
          </div>
          <div class="svc-metric" :class="{ 'is-danger': keyStats.atRisk > 0 }">
            <b>{{ keyStats.atRisk }}</b>
            <i>AppKey 风险</i>
          </div>
        </section>

        <!-- 实例区自成一张卡：与汇总读数、中栏日志、右栏台账同一套卡面，
             否则实例清单直接铺在页底色上，和其余两块不像一组 -->
        <section class="svc-inst" aria-label="服务实例">
        <div class="svc-rail__head">
          <b>服务实例</b>
          <span>{{ runningCount }} / {{ instances.length }} 运行中</span>
        </div>

        <div class="svc-rail__list" aria-label="服务实例列表">
      <!-- 内联错误条：旧数据不清空（实例卡片继续可读） -->
      <div class="svc-alert is-danger" v-if="instError">
        <span class="svc-alert__text">服务实例加载失败：{{ instError }}</span>
        <button class="svc-alert__act" @click="loadInstances">重试</button>
      </div>

      <!-- 首屏骨架：3 片，不遮罩 -->
      <div v-if="instLoading && !instances.length" class="svc-tiles">
        <div v-for="n in 3" :key="'skel' + n" class="svc-tile is-skeleton" aria-hidden="true">
          <span class="svc-tile__state"></span>
          <div class="svc-tile__body">
            <div class="svc-tile__line"><b class="svc-skel" style="width: 120px; height: 15px"></b></div>
            <div class="svc-tile__meta"><b class="svc-skel" style="width: 96px; height: 14px"></b></div>
          </div>
        </div>
      </div>

      <!-- 空态：虚线框 + 引导 CTA -->
      <div class="svc-empty" v-else-if="!instances.length">
        <span class="svc-empty__mark" aria-hidden="true"></span>
        <b>还没有服务实例</b>
        <i>创建后即可对外提供 OpenAI / Claude / Gemini 兼容接口</i>
        <ReButton type="primary" class="svc-btn" style="margin-top: 6px" @click="showCreateDialog = true">
          <el-icon class="svc-btn__icon" aria-hidden="true"><AddIcon /></el-icon>
          新建服务实例
        </ReButton>
      </div>

      <!-- 实例卡：一列排开，选中项展开 24 桶折线；动作收到左栏底部 -->
      <div v-else class="svc-tiles">
        <div v-for="t in instances" :key="t.id"
            class="svc-tile"
            :class="{ 'is-active': isActive(t), 'is-ok': t.running === true, 'is-down': isDown(t), 'is-flash': flashId === t.id }"
            tabindex="0" role="button"
            :aria-current="isActive(t) ? 'true' : undefined"
            :aria-label="`${t.name} 端口 ${t.port}，${statusBadgeText(t)}，回车查看该实例的访问日志`"
            @click="selectInstance(t.id)"
            @keydown.enter.prevent="selectInstance(t.id)"
            @keydown.space.prevent="selectInstance(t.id)">
          <span class="svc-tile__state" aria-hidden="true"></span>
          <div class="svc-tile__body">
            <div class="svc-tile__line">
              <b class="svc-tile__name" :title="t.name">{{ t.name }}</b>
              <span class="svc-badge" :class="statusBadgeClass(t)"><i aria-hidden="true"></i>{{ statusBadgeText(t) }}</span>
            </div>
            <div class="svc-tile__portline">
              <span>:{{ t.port }}</span>
              <span class="svc-tile__last">最近 {{ t.lastAt ? toClock(t.lastAt) : '—' }}</span>
            </div>
            <div class="svc-tile__meta">
              <span class="svc-tile__protos">
                <span class="svc-chip is-protocol" v-if="t.enableChat">CHAT</span>
                <span class="svc-chip is-protocol" v-if="t.enableResponses">RESP</span>
                <span class="svc-chip is-protocol" v-if="t.enableClaude">CLAUDE</span>
                <span class="svc-chip is-protocol" v-if="t.enableSystemone">ONE</span>
                <span class="svc-chip is-protocol" v-if="t.enableGemini">GEMINI</span>
                <span class="svc-chip is-protocol" v-if="t.enableModels">MODELS</span>
                <span class="svc-chip is-protocol" v-if="t.enablePricing">PRICE</span>
                <span class="svc-chip is-empty" v-if="!protoCount(t)">无接口</span>
              </span>
              <span class="svc-tile__usage">用量 {{ t.logUsage ? '开' : '关' }}</span>
            </div>
            <!-- 请求量迷你折线：每卡常显（无样本画平线占位），窗口口径与页头统计窗口一致 -->
            <div class="svc-tile__spark" aria-hidden="true" :title="`近 ${statsWindowHours} 小时请求量`">
              <svg viewBox="0 0 100 26" preserveAspectRatio="none">
                <polyline :points="sparkPoints(t.spark?.length ? t.spark : [0,0,0,0])" />
              </svg>
            </div>
            <!-- 近 N 小时的真实读数（后端按 instance_id 聚合）；无样本显示「—」 -->
            <div class="svc-tile__metrics">
              <span><b>{{ t.calls == null ? '—' : formatCompact(t.calls) }}</b><i>请求</i></span>
              <span><b>{{ t.tokens == null ? '—' : formatCompact(t.tokens) }}</b><i>Token</i></span>
              <span :class="{ 'is-err': (t.errors || 0) > 0 }"><b>{{ t.errors == null ? '—' : t.errors }}</b><i>失败</i></span>
              <span><b>{{ t.p95Ms == null ? '—' : formatLatency(t.p95Ms) }}</b><i>P95</i></span>
            </div>
          </div>
        </div>
      </div>
        </div>

        <!-- 底部动作：跟着列表里的选中项走，不在每张卡上重复四个图标 -->
        <div class="svc-rail__acts" v-if="activeInstance">
          <button class="svc-railbtn" :disabled="busy[activeInstance.id] === true"
                  @click="toggleInstance(activeInstance)">
            <el-icon><component :is="activeInstance.running === true ? StopIcon : PlayIcon" /></el-icon>
            {{ activeInstance.running === true ? '停止' : '启动' }}
          </button>
          <button class="svc-railbtn" @click="copyEndpoint(activeInstance)">
            <el-icon><CopyIcon /></el-icon>复制地址
          </button>
          <button class="svc-railbtn" :disabled="testing[activeInstance.id] === true" @click="testInstance(activeInstance)">
            <el-icon><component :is="testing[activeInstance.id] ? StopIcon : PlayIcon" /></el-icon>
            {{ testing[activeInstance.id] ? '测试中' : '连通测试' }}
          </button>
          <button class="svc-railbtn" @click="openSnippet(activeInstance)">
            <el-icon><TagIcon /></el-icon>接入片段
          </button>
          <button class="svc-railbtn" @click="openEndpoints(activeInstance)">
            <el-icon><TagIcon /></el-icon>接口开关
          </button>
          <button class="svc-railbtn is-danger"
                  :disabled="activeInstance.running === true || busy[activeInstance.id] === true"
                  :title="activeInstance.running === true ? '请先停止该实例，再删除' : '删除该实例'"
                  @click="deleteInstance(activeInstance)">
            <el-icon><DeleteIcon /></el-icon>删除
          </button>
        </div>
        </section>
      </aside>

      <!-- ---------- 中：日志工作区（访问日志 / 运行日志 二元切换） ---------- -->
      <section class="svc-mid" aria-label="日志工作区">
        <header class="svc-mid__head">
          <div class="svc-mid__title">
            <b>{{ activeInstance ? activeInstance.name : '全部实例' }}</b>
            <span class="svc-mid__port" v-if="activeInstance">:{{ activeInstance.port }}</span>
            <i class="svc-mid__stat" v-if="activeTab === 'access'">{{ logHoursLabel }} · {{ filteredLogs.length }} 条</i>
            <i class="svc-mid__stat" v-else>{{ runtimeLogLines.length }} 行 · {{ runtimeSource === 'out' ? 'stdout' : 'stderr' }}</i>
          </div>
          <div class="svc-seg svc-seg--solid" role="tablist" aria-label="工作区切换">
            <button class="svc-seg__btn" role="tab" :aria-selected="activeTab === 'access'"
                    :class="{ 'is-active': activeTab === 'access' }" @click="activeTab = 'access'">访问日志</button>
            <button class="svc-seg__btn" role="tab" :aria-selected="activeTab === 'runtime'"
                    :class="{ 'is-active': activeTab === 'runtime' }" @click="activeTab = 'runtime'">运行日志</button>
          </div>
        </header>

        <div class="svc-pane svc-pane--console" v-if="activeTab === 'runtime'">
              <div class="svc-toolbar">
                <el-select v-model="runtimeSource" class="svc-select svc-select--fixed">
                  <ReOption label="标准输出" value="out" />
                  <ReOption label="标准错误" value="err" />
                </el-select>
                <el-select v-model.number="runtimeLines" class="svc-select svc-select--fixed">
                  <ReOption label="最近 200 行" :value="200" />
                  <ReOption label="最近 500 行" :value="500" />
                  <ReOption label="最近 1000 行" :value="1000" />
                </el-select>
                <div class="svc-seg" role="group" aria-label="日志级别过滤">
                  <button v-for="lv in LEVELS" :key="lv.v" class="svc-seg__btn"
                          :class="{ 'is-active': levelFilter === lv.v }"
                          :aria-pressed="levelFilter === lv.v" @click="levelFilter = lv.v">{{ lv.t }}</button>
                </div>
                <el-input v-model="runtimeKeyword" class="svc-search" placeholder="过滤日志文本" clearable />
                <label class="svc-switch"><el-switch v-model="runtimeAutoRefresh" size="small" /> 自动</label>
                <el-select v-model.number="pollMs" class="svc-select svc-select--fixed" :disabled="!runtimeAutoRefresh">
                  <ReOption label="3 秒" :value="3000" />
                  <ReOption label="5 秒" :value="5000" />
                  <ReOption label="10 秒" :value="10000" />
                  <ReOption label="30 秒" :value="30000" />
                </el-select>
                <button ref="focusBtnRef" class="svc-ico" :title="focusConsole ? '退出聚焦 (Esc)' : '聚焦日志 (F)'"
                        :aria-label="focusConsole ? '退出聚焦 (Esc)' : '聚焦日志 (F)'"
                        :aria-pressed="focusConsole" @click="toggleFocus">
                  <el-icon><component :is="focusConsole ? MinimizeIcon : FullscreenIcon" /></el-icon>
                </button>
                <ReButton class="svc-btn" @click="refreshRuntimeNow">刷新</ReButton>
              </div>

              <!-- 作用域提示条：明确「这份进程日志对应哪个实例」，且声明它不按实例过滤 -->
              <div class="svc-scope" v-if="activeInstance">
                <span class="svc-scope__tag">正在排查</span>
                <b>{{ activeInstance.name }}</b>
                <span class="svc-scope__port">:{{ activeInstance.port }}</span>
                <span class="svc-scope__dot">·</span>
                <span class="svc-scope__text">{{ failedForActive }} 次失败请求</span>
                <span class="svc-scope__dot">·</span>
                <span class="svc-scope__text">进程级日志，不按实例过滤</span>
              </div>
              <p class="svc-panel__back" role="button" tabindex="0"
                 @click="toggleFocus" @keydown.enter.prevent="toggleFocus">← 返回服务配置</p>

              <!-- meta 条：路径（JS 中段截断）+ 文件状态 + 新鲜度 + 行数 -->
              <div class="svc-console__meta">
                <span class="svc-path" :title="runtimePath">{{ midTruncate(runtimePath, 18, 26) }}</span>
                <span class="svc-chip is-danger" v-if="runtimeLoaded && runtimeExists === false">文件未生成</span>
                <span class="svc-chip is-warn" v-if="runtimeTruncated">已截断</span>
                <span class="svc-meta">更新 <b>{{ lastSyncText }}</b></span>
                <span class="svc-meta">{{ runtimeLogLines.length }} 行</span>
                <span class="svc-meta" v-if="filteredRuntimeLines.length !== runtimeLogLines.length">
                  命中 {{ filteredRuntimeLines.length }}
                </span>
              </div>

              <!-- 深色代码面 -->
              <div ref="consoleRef" class="svc-console" :class="{ 'is-busy': runtimeActive }"
                   tabindex="0" role="log" aria-live="off" aria-label="运行日志内容"
                   @scroll="onConsoleScroll">
                <span class="svc-scanline" v-if="runtimeActive" aria-hidden="true"></span>
                <!-- R4：后端非管理员返 200 + {ok:false}，必须与「暂无日志」区分 -->
                <div class="svc-console__denied" v-if="runtimeDenied">{{ runtimeDenied }}</div>
                <div class="svc-console__empty" v-else-if="!runtimeLogLines.length">
                  <span class="svc-empty__mark" aria-hidden="true"></span>
                  <b>{{ runtimeLoaded && runtimeExists === false ? '日志文件尚未生成' : '暂无日志输出' }}</b>
                  <i>{{ runtimeLoaded && runtimeExists === false ? '检查服务启动配置是否写入了日志路径' : '该文件存在但没有可用内容' }}</i>
                  <code v-if="runtimePath">{{ runtimePath }}</code>
                </div>
                <div class="svc-empty" v-else-if="!filteredRuntimeLines.length">
                  <span class="svc-empty__mark" aria-hidden="true"></span>
                  <b>无匹配行</b><i>共 {{ runtimeLogLines.length }} 行中 0 行命中</i>
                  <button class="svc-alert__act" @click="clearRuntimeFilter">清除过滤</button>
                </div>
                <template v-else>
                  <div v-for="(l, idx) in filteredRuntimeLines" :key="idx"
                       class="svc-line" :class="levelClass(l.level)">
                    <span class="svc-line__no">{{ idx + 1 }}</span>
                    <span class="svc-line__lv" :class="levelClass(l.level)">{{ levelText(l.level) }}</span>
                    <span class="svc-line__raw">{{ l.raw }}</span>
                  </div>
                </template>
              </div>

              <!-- 静默跟随：用户上滚后不硬拽回底，浮出「N 行新日志」药丸 -->
              <button v-show="!pinned && pendingLines > 0" class="svc-jump"
                      @click="jumpToBottom">↓ {{ pendingLines }} 行新日志</button>
        </div>

        <div class="svc-pane svc-pane--access" v-else>
              <div class="svc-toolbar">
                <el-select v-model="logInstanceId" class="svc-select" @change="onScopeChange" aria-label="日志作用域">
                  <ReOption label="全部实例" value="" />
                  <ReOption v-for="i in instances" :key="i.id" :label="`${i.name} :${i.port}`" :value="i.id" />
                </el-select>
                <el-select v-model.number="logHours" class="svc-select svc-select--fixed" aria-label="日志时间窗">
                  <ReOption label="日志最近 1 小时" :value="1" />
                  <ReOption label="日志最近 6 小时" :value="6" />
                  <ReOption label="日志最近 24 小时" :value="24" />
                  <ReOption label="日志最近 7 天" :value="168" />
                </el-select>
                <div class="svc-seg" role="group" aria-label="按结果过滤">
                  <button class="svc-seg__btn" :class="{ 'is-active': !logOnlyFailed }"
                          :aria-pressed="!logOnlyFailed" @click="logOnlyFailed = false">全部</button>
                  <button class="svc-seg__btn" :class="{ 'is-active': logOnlyFailed }"
                          :aria-pressed="logOnlyFailed" @click="logOnlyFailed = true">仅失败</button>
                </div>
                <el-input v-model="logKeyword" class="svc-search" placeholder="过滤端点 / 模型" clearable />
                <span class="svc-count"><b>{{ filteredLogs.length }}</b> 条</span>
                <ReButton class="svc-btn" @click="loadLogs">刷新</ReButton>
              </div>

              <div class="svc-alert is-danger" v-if="logsError">
                <span class="svc-alert__text">访问日志加载失败：{{ logsError }}（该实例可能已停止）</span>
                <button class="svc-alert__act" @click="loadLogs">重试</button>
              </div>

              <div ref="logTableEl" class="svc-tablewrap" :class="{ 'is-busy': logsLoading }"
                   :style="{ '--svc-xbar-left': xbarLeft + 'px', '--svc-xbar-w': xbarWidth + 'px' }"
                   @pointerdown="onXbarPointerDown">
                <!-- 顶部 2px 扫描条替代 v-loading 遮罩：旧数据保持可读 -->
                <span class="svc-scanline" v-if="logsLoading" aria-hidden="true"></span>

                <!-- 首屏骨架：6 行灰条（ReTable 无骨架插槽，置于表外同尺寸占位） -->
                <div class="svc-skelrows" v-if="logsLoading && !logs.length" aria-hidden="true">
                  <div class="svc-skelrow" v-for="n in 6" :key="'r' + n">
                    <b class="svc-skel svc-skelcell" style="width: 108px"></b>
                    <b class="svc-skel svc-skelcell"></b>
                    <b class="svc-skel svc-skelcell" style="width: 52px"></b>
                    <b class="svc-skel svc-skelcell" style="width: 92px"></b>
                    <b class="svc-skel svc-skelcell" style="width: 78px"></b>
                  </div>
                </div>

                <ReTable v-else
                         :data="filteredLogs" :columns="logColumns"
                         :layout-table="{ maxHeight: 460 }"
                         :settings="{ border: false, stripe: true }"
                         :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
                         row-key="logId" class="svc-table">
                  <template #col-callTime="{ row }">
                    <div class="svc-time">
                      <b class="svc-time__main">{{ timeMain(row.callTime) }}</b>
                      <i class="svc-time__sub">{{ timeSub(row.callTime) }}</i>
                    </div>
                  </template>
                  <template #col-endpoint="{ row }">
                    <!-- 行悬浮详情：补 Token 拆分 / 耗时 / AppKey / 路由组，logId 可一键复制 -->
                    <el-tooltip placement="top" :disabled="!hasDetail(row)" :show-after="180">
                      <template #content>
                        <div class="svc-logdetail">
                          <div><span class="svc-logdetail__k">端点</span>{{ row.endpoint }}</div>
                          <div><span class="svc-logdetail__k">方法</span>{{ row.method }}</div>
                          <div><span class="svc-logdetail__k">协议</span>{{ row.protocol || '—' }}</div>
                          <div><span class="svc-logdetail__k">来源</span>{{ row.clientIp }}</div>
                          <div><span class="svc-logdetail__k">用户</span>{{ row.userId }}</div>
                          <div><span class="svc-logdetail__k">AppKey</span>{{ row.appKey || '—' }}</div>
                          <div><span class="svc-logdetail__k">路由组</span>{{ row.routerGroup || '—' }}</div>
                          <div><span class="svc-logdetail__k">Token</span>{{ rowTotalTokens(row) }}（{{ row.promptTokens ?? '—' }} / {{ row.completionTokens ?? '—' }}）</div>
                          <div><span class="svc-logdetail__k">耗时</span>{{ formatLatency(row.latency) }}</div>
                          <div><span class="svc-logdetail__k">logId</span>{{ row.logId }}
                            <button type="button" class="svc-logdetail__copy" @click.stop="copyLogId(row.logId)">复制</button>
                          </div>
                        </div>
                      </template>
                      <div class="svc-ep">
                        <span class="svc-ep__method">{{ row.method || '—' }}</span>
                        <span class="svc-ep__path" :title="row.endpoint">{{ tailPath(row.endpoint) }}</span>
                      </div>
                    </el-tooltip>
                  </template>
                  <template #col-protocol="{ row }">
                    <span class="svc-chip is-protocol" v-if="row.protocol">{{ protoLabel(row.protocol) }}</span>
                  </template>
                  <template #col-model="{ row }">
                    <span class="svc-model" :title="row.model">{{ row.model || '—' }}</span>
                  </template>
                  <template #col-status="{ row }">
                    <span class="svc-status" :class="httpClass(row.status)">
                      <b>{{ row.status == null || row.status === 0 ? '—' : row.status }}</b><i>{{ httpText(row.status) }}</i>
                    </span>
                  </template>
                  <template #col-totalTokens="{ row }">
                    <div class="svc-tok">
                      <b>{{ rowTotalTokens(row) }}</b>
                      <i v-if="row.promptTokens != null">{{ row.promptTokens }} / {{ row.completionTokens ?? 0 }}</i>
                    </div>
                  </template>
                  <template #col-latency="{ row }">
                    <span class="svc-num">{{ formatLatency(row.latency) }}</span>
                  </template>
                  <template #empty>
                    <div class="svc-empty">
                      <span class="svc-empty__mark" aria-hidden="true"></span>
                      <b>{{ emptyAccessText }}</b>
                      <i>{{ emptyAccessHint }}</i>
                    </div>
                  </template>
                </ReTable>
              </div>
        </div>

        <footer class="svc-mid__foot">
          <span class="svc-mid__footline">
            运行日志最近一条
            <template v-if="lastRuntimeLine">
              <b :class="levelClass(lastRuntimeLine.level)">{{ levelText(lastRuntimeLine.level) }}</b>
              <span class="svc-mid__raw">{{ lastRuntimeText }}</span>
            </template>
            <template v-else>{{ lastRuntimeText }}</template>
          </span>
          <span class="svc-mid__footmeta">
            {{ runtimePath ? midTruncate(runtimePath, 12, 18) : '日志文件未生成' }} · {{ runtimeTruncated ? '已截断' : '未截断' }}
          </span>
        </footer>
      </section>

      <!-- ---------- 右：AppKey 台账 / 运行日志尾部 / 分组 ---------- -->
      <aside class="svc-right" aria-label="台账与尾部">
        <section class="svc-sidecard svc-right__keys">
          <div class="svc-sidecard__h">
            <b>AppKey 台账</b>
            <span>{{ keyStats.total }} 把 · {{ keyStats.usable }} 可用</span>
          </div>
          <div class="svc-keys" v-if="keyStats.items.length">
            <button v-for="k in keyStats.items" :key="k.id" class="svc-keyrow" :title="`打开台账查看 ${k.name}`" @click="openSheet('keys')">
              <span class="svc-keyrow__top">
                <b class="svc-keyrow__name" :title="k.name">{{ k.name }}</b>
                <i class="svc-keyrow__status" :class="k.statusCls">{{ k.statusText }}</i>
              </span>
              <span class="svc-keyrow__token">{{ k.shortKey }}</span>
              <span class="svc-keyrow__gauge" :class="'is-' + k.tone">
                <i :style="{ width: k.remainPct + '%' }"></i>
              </span>
              <span class="svc-keyrow__meta">
                <b>{{ k.remainText }}</b>
                <i>{{ k.groupName || '未分组' }} · {{ k.models.length ? k.models.join(' / ') : '不限模型' }}</i>
              </span>
            </button>
          </div>
          <p class="svc-sidecard__note" v-else-if="keyLoaded">Key 台账还没有数据。</p>
          <p class="svc-sidecard__note" v-else>Key 台账加载中…</p>
          <div class="svc-sidecard__foot">
            <span class="svc-riskflag" v-if="keyStats.atRisk">{{ keyStats.atRisk }} 把需处理</span>
            <button class="svc-linkbtn" @click="openSheet('keys')">管理台账 →</button>
          </div>
        </section>

        <section class="svc-sidecard svc-right__tail">
          <div class="svc-sidecard__h">
            <b>运行日志尾部</b>
            <span>{{ runtimeSource }} · {{ runtimeAutoRefresh ? pollMs / 1000 + 's' : '手动' }}</span>
          </div>
          <div class="svc-tail" v-if="runtimeTail.length">
            <div v-for="(l, i) in runtimeTail" :key="i" class="svc-tail__line" :class="levelClass(l.level)">
              <i>{{ levelText(l.level) }}</i>
              <span>{{ l.raw }}</span>
            </div>
          </div>
          <p class="svc-sidecard__note" v-else>{{ runtimeExists === false ? '日志文件尚未生成。' : '暂无日志输出。' }}</p>
          <button class="svc-linkbtn" @click="activeTab = 'runtime'">打开运行日志 →</button>
        </section>

        <section class="svc-sidecard">
          <div class="svc-sidecard__h">
            <b>分组</b>
            <span>{{ groupStats.total }} 个</span>
          </div>
          <div class="svc-grps" v-if="groupStats.items.length">
            <button v-for="g in groupStats.items" :key="g.id" class="svc-grps__row" @click="openSheet('groups')">
              <span class="svc-grps__name" :title="g.name">{{ g.name }}</span>
              <span class="svc-grps__role" v-if="g.roleName" :title="`默认角色：${g.roleName}`">{{ g.roleName }}</span>
              <span class="svc-grps__meta">{{ g.models }} 模型 · {{ g.members }} Key</span>
            </button>
          </div>
          <p class="svc-sidecard__note" v-else>还没有分组。</p>
          <button class="svc-linkbtn" @click="openSheet('groups')">管理分组 →</button>
        </section>
      </aside>
    </div>

    <!-- 台账弹层：两个台账常驻挂载（关着也照常拉数、回传 stats），
         只是不可见时不做命中与读屏，打开后同一份实例直接可见 —— 不重新挂载。 -->
    <div class="svc-sheet" :class="{ 'is-open': sheet !== '' }" :aria-hidden="sheet === ''"
         :inert="sheet === ''" @click.self="closeSheet">
      <div class="svc-sheet__panel" role="dialog" aria-modal="true"
           :aria-label="sheet === 'keys' ? 'AppKey 台账' : '分组台账'">
        <header class="svc-sheet__head">
          <b>{{ sheet === 'keys' ? 'AppKey 台账' : '分组台账' }}</b>
          <span class="svc-sheet__sub">
            {{ sheet === 'keys' ? `${keyStats.total} 把 · ${keyStats.usable} 可用` : `${groupStats.total} 个分组` }}
          </span>
          <button class="svc-ico" aria-label="关闭" @click="closeSheet">✕</button>
        </header>
        <div class="svc-sheet__body">
          <!-- 两个台账都常驻挂载（右栏 stats 靠它们回传），未激活的那个只做
               不可见 + 退出文档流，不卸载、不 display:none，避免 el-table 零宽塌陷 -->
          <ServiceKeyLedger :class="{ 'is-sheet-hidden': sheet !== 'keys' }" :refresh-key="keyRefreshKey"
                            @stats="onKeyStats" @changed="onKeyChanged"
                            @open-groups="openSheet('groups')" />
          <ServiceGroupLedger :class="{ 'is-sheet-hidden': sheet !== 'groups' }" :refresh-key="groupRefreshKey"
                              @stats="onGroupStats" @changed="onGroupChanged" />
        </div>
      </div>
    </div>

    <!-- 新建实例对话框 -->
    <ReDialog v-model="showCreateDialog" title="新建服务实例" width="min(500px, 92vw)" append-to-body>
      <div class="svc">
        <el-form :model="newInstance" label-width="100px" class="svc-form">
          <!-- 名称 / 端口是后端唯一真校验的两项，星号不能省：没有标记时用户会先点「创建」再吃一次报错 -->
          <ReFormItem label="名称" required>
            <el-input v-model="newInstance.name" placeholder="如：我的AGNES服务" maxlength="40" show-word-limit />
          </ReFormItem>
          <ReFormItem label="端口" required>
            <ReNumberInput v-model="newInstance.port" :min="8000" :max="9999" />
            <span class="svc-form__hint">8000–9999，同一台机器上不可重复</span>
          </ReFormItem>
          <!-- 端点级开关：一个接口一个开关。关掉后该路径返回 404 endpoint_disabled -->
          <ReFormItem label="接口开关">
            <div class="svc-eps">
              <label v-for="ep in ENDPOINTS" :key="ep.key" class="svc-eps__row">
                <el-switch v-model="(newInstance as any)[endpointField(ep.key)]" />
                <span class="svc-eps__name">{{ ep.label }}</span>
                <code class="svc-eps__path">{{ ep.path }}</code>
              </label>
            </div>
            <span class="svc-form__hint">至少开一个，否则没有客户端能对接；关闭的接口返回 404</span>
          </ReFormItem>
          <ReFormItem label="记录用量">
            <el-switch v-model="newInstance.logUsage" />
          </ReFormItem>
        </el-form>
      </div>
      <template #footer>
        <ReButton @click="showCreateDialog = false">取消</ReButton>
        <ReButton type="primary" :loading="creating" @click="createInstance">创建</ReButton>
      </template>
    </ReDialog>

    <!-- 网关提示词：所有经实例转发的请求都会追加到 system 位 -->
    <ReDialog v-model="showPromptDialog" title="网关提示词" width="min(560px, 92vw)" append-to-body>
      <div class="svc">
        <p class="svc-eps__lead">影响面：当前 {{ instances.length }} 个实例（{{ runningCount }} 个运行中）下一次请求即生效；留空表示不注入。</p>
        <el-form label-position="top" class="svc-form">
          <ReFormItem label="提示词">
            <el-input v-model="gatewayPromptDraft" type="textarea" :rows="8" maxlength="8000" show-word-limit
                      placeholder="留空表示不注入">
              <template #suffix>
                <el-tooltip placement="top" :show-after="200"
                  content="填写后，所有经本网关实例转发的请求（OpenAI / Claude / Gemini / Responses / System One，含 WebSocket 多轮）都会把这段提示词追加到 system 位；调用方自带的 system 会被保留，提示词追加在其后。保存后运行中的实例在下一次请求即生效，无需重启。">
                  <ReButton text circle size="small" native-type="button" :icon="QuestionFilled" :icon-size="20" class="svc-prompt-help"
                    tip="网关提示词说明" aria-label="网关提示词说明" />
                </el-tooltip>
              </template>
            </el-input>
            <span class="svc-form__hint" :class="{ 'is-warn': promptRemain < 500 }">还可输入 {{ promptRemain }} 字（上限 8000）</span>
          </ReFormItem>
        </el-form>
      </div>
      <template #footer>
        <ReButton @click="showPromptDialog = false">取消</ReButton>
        <ReButton type="primary" :loading="savingPrompt" @click="saveGatewayPrompt">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 接口开关：一个接口一个开关，保存后运行中的实例立即生效（无需重启） -->
    <ReDialog v-model="showEndpointDialog" title="接口开关" width="min(520px, 92vw)" append-to-body>
      <div class="svc">
        <p class="svc-eps__lead" v-if="endpointInstance">
          {{ endpointInstance.name }} <span class="svc-eps__port">:{{ endpointInstance.port }}</span>
        </p>
        <div class="svc-eps">
          <label v-for="ep in ENDPOINTS" :key="ep.key" class="svc-eps__row">
            <el-switch v-model="endpointDraft[ep.key]" />
            <span class="svc-eps__name">{{ ep.label }}</span>
            <code class="svc-eps__path">{{ ep.path }}</code>
          </label>
        </div>
        <p class="svc-eps__note">关闭的接口返回 404 <code>endpoint_disabled</code>；保存后立即生效。</p>
      </div>
      <template #footer>
        <ReButton @click="showEndpointDialog = false">取消</ReButton>
        <ReButton type="primary" :loading="savingEndpoints" @click="saveEndpoints">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 接入片段：只按该实例已启用的端点生成，不猜模型；Key 用占位符 -->
    <ReDialog v-model="showSnippetDialog" title="接入片段" width="min(640px, 94vw)" append-to-body>
      <div class="svc">
        <p class="svc-eps__lead" v-if="snippetInstance">
          {{ snippetInstance.name }} <span class="svc-eps__port">:{{ snippetInstance.port }}</span>
          <span class="svc-eps__note">把 YOUR_APP_KEY 换成台账中的 AppKey</span>
        </p>
        <div class="svc-seg" role="group" aria-label="选择接入片段类型">
          <button
            v-for="s in SNIPPETS"
            :key="s.key"
            class="svc-seg__btn"
            :class="{ 'is-active': snippetType === s.key }"
            :aria-pressed="snippetType === s.key"
            @click="snippetType = s.key"
          >{{ s.label }}</button>
        </div>
        <pre class="svc-snippet">{{ snippetText }}</pre>
        <p class="svc-eps__note" v-if="!snippetInstance?.endpoint">服务端尚未提供接入地址，请刷新实例列表</p>
      </div>
      <template #footer>
        <ReButton @click="showSnippetDialog = false">关闭</ReButton>
        <ReButton type="primary" :disabled="!snippetText" @click="copySnippet">复制片段</ReButton>
      </template>
    </ReDialog>

    <!-- 连通测试结果：真实探测该实例当前登录态，不伪造上游结论 -->
    <ReDialog v-model="showTestDialog" title="连通测试" width="min(560px, 94vw)" append-to-body>
      <div class="svc">
        <p class="svc-eps__lead" v-if="testInstanceRef">{{ testInstanceRef.name }} <span class="svc-eps__port">:{{ testInstanceRef.port }}</span></p>
        <p class="svc-eps__note" v-if="testResult">{{ testResultText }}</p>
        <div class="svc-alert is-danger" v-if="testError">{{ testError }}</div>
      </div>
      <template #footer>
        <ReButton @click="showTestDialog = false">关闭</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { message } from '@repo/core'
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { createClient, v2Http } from '@/framework/context'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'
import ReDialog from '@repo/ui/re-dialog'
import ReNumberInput from '@repo/ui/re-input-number'
import RePageHead from '@/components/ui/RePageHead.vue'
import ServiceKeyLedger from './ServiceKeyLedger.vue'
import ServiceGroupLedger from './ServiceGroupLedger.vue'
import { ReOption, ReFormItem } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
defineProps<{ embedded?: boolean }>()
import {
  Play20Regular, Stop20Regular, Delete20Regular,
  ArrowMaximize20Regular, ArrowMinimize20Regular,
  ArrowClockwise20Regular, Add24Regular, Copy24Regular, Tag20Regular,
} from '@vicons/fluent'
import { QuestionFilled } from '@element-plus/icons-vue'

const http = createClient(v2Http, { unwrap: false })

const PlayIcon = Play20Regular
const StopIcon = Stop20Regular
const DeleteIcon = Delete20Regular
const FullscreenIcon = ArrowMaximize20Regular
const MinimizeIcon = ArrowMinimize20Regular
const RefreshIcon = ArrowClockwise20Regular
const AddIcon = Add24Regular
const CopyIcon = Copy24Regular
const TagIcon = Tag20Regular

// ============================================================================
// §4.3 六个纯函数（无副作用、不碰接口字段、可独立单测）
// ============================================================================

const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const pad2 = (n: number) => (n < 10 ? '0' + n : String(n))

/**
 * 路径中段截断：头 n 字符 + … + 尾 m 字符。
 * 替掉现状 `.runtime-log-meta` 的 `direction: rtl` hack —— 它对 `/` 开头的
 * POSIX 路径会把分隔符的视觉顺序打乱，看起来像路径写错了。
 */
function midTruncate(s: unknown, head = 18, tail = 26): string {
  const str = s == null ? '' : String(s)
  if (!str) return ''
  if (str.length <= head + tail) return str
  return str.slice(0, head) + '…' + str.slice(-tail)
}

/** 取路径尾两段（?query 与 #hash 一律丢弃），用于访问日志端点列 */
function tailPath(p: unknown): string {
  if (p == null) return '—'
  let s = String(p).trim()
  if (!s) return '—'
  const h = s.indexOf('#')
  if (h >= 0) s = s.slice(0, h)
  const q = s.indexOf('?')
  if (q >= 0) s = s.slice(0, q)
  const segs = s.split('/').filter(Boolean)
  if (segs.length <= 2) return s || '—'
  return '/' + segs.slice(-2).join('/')
}

/** 后端协议值 → 显示词：openai→GPT / cc→CC / gemini→GEMINI / 其他→大写原值 */
function protoLabel(v: unknown): string {  const s = v == null ? '' : String(v).trim()
  if (!s) return ''
  const k = s.toLowerCase()
  if (k === 'openai') return 'GPT'
  if (k === 'cc' || k === 'claude') return 'CC'
  if (k === 'gemini') return 'GEMINI'
  return s.toUpperCase()
}

/** 耗时：<1ms / 842ms / 1.28s（等宽渲染，禁止出现 NaN/undefined） */
function formatLatency(ms: unknown): string {
  if (ms == null || ms === '') return '—'
  const n = Number(ms)
  if (!isFinite(n) || n < 0) return '—'
  if (n < 1) return '<1ms'
  if (n < 1000) return Math.round(n) + 'ms'
  return (n / 1000).toFixed(2) + 's'
}

/** 12345 → 12.3k；1.2e6 → 1.2M。状态带用，避免长数字把 24px 等宽格撑破 */
function formatCompact(n: unknown): string {
  const v = Number(n)
  if (!isFinite(v) || v <= 0) return '0'
  if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'
  if (v >= 1e4) return (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'k'
  return String(Math.round(v))
}

/**
 * 请求量分桶序列 → SVG polyline 点串。
 *
 * <p>固定 viewBox 100×26、上下各留 2px：后端窗口是 24h/7d/30d 但桶数恒为 24，
 * 所以三个窗口的折线形状可比，不会因为点多点少而「看起来抖」。</p>
 *
 * @param values 桶数组（0 表示该时段没有请求）
 * @returns {@code "x,y x,y …"}
 */
function sparkPoints(values: number[]): string {
  const list = values && values.length ? values : [0]
  const max = Math.max(...list, 1)
  const step = list.length > 1 ? 96 / (list.length - 1) : 96
  return list
    .map((v, i) => {
      const x = (2 + i * step).toFixed(1)
      const y = (24 - (Math.max(Number(v) || 0, 0) / max) * 20).toFixed(1)
      return `${x},${y}`
    })
    .join(' ')
}

/** 时间戳 → HH:mm:ss；超过 60s 改为「N 分前 / N 小时前 / N 天前」 */
function toClock(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  if (isNaN(d.getTime())) return '—'
  const diff = Date.now() - ms
  if (diff > 60000) {
    const m = Math.floor(diff / 60000)
    if (m < 60) return m + ' 分前'
    const h = Math.floor(m / 60)
    if (h < 24) return h + ' 小时前'
    return Math.floor(h / 24) + ' 天前'
  }
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
}

// ============================================================================
// R3：无时区 LocalDateTime 解析
// ============================================================================

/**
 * 解析后端 `LocalDateTime`（形如 "2026-12-28 14:03:11.123"）。
 * ⚠️ 绝不 `new Date(str)`：Chrome 能解析带空格的变体，Firefox / Safari 会给
 * Invalid Date（实测坑）。这里按 `yyyy-MM-dd HH:mm:ss[.SSS]` 手动 split 后
 * 用数字构造本地 Date，解析失败返回 null，由调用方降级为「原样显示 + 次行 —」。
 */
function parseLocalDateTime(raw: unknown): Date | null {
  if (raw == null) return null
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw
  const s = String(raw).trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0)
  return isNaN(d.getTime()) ? null : d
}

/** 时间列主行：12-28 14:03:11；解析失败 → 原文；null → — */
function timeMain(raw: unknown): string {
  if (raw == null || raw === '') return '—'
  const d = parseLocalDateTime(raw)
  if (!d) return String(raw)
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
}

/** 时间列次行：12月28日 周一；解析失败 → —；null → 空（省略该行） */
function timeSub(raw: unknown): string {
  if (raw == null || raw === '') return ''
  const d = parseLocalDateTime(raw)
  if (!d) return '—'
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEK_CN[d.getDay()]
}

// ============================================================================
// 数据映射
// ============================================================================

const toBool = (v: any) => v === 1 || v === true
/** 三态布尔：字段缺失返回 null（走 is-unknown 徽标），不猜默认值 */
const toBoolOrNull = (v: any) => (v == null ? null : v === 1 || v === true || v === '1')

function asList(payload: any, key: string): any[] {
  if (Array.isArray(payload)) return payload
  if (payload && Array.isArray(payload[key])) return payload[key]
  if (payload && Array.isArray(payload.records)) return payload.records
  return []
}

function mapInstance(r: any) {
  const num = (v: any) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v))
  return {
    id: r.instanceId ?? r.id,
    name: r.instanceName ?? r.name,
    port: r.port,
    endpoint: typeof r.endpoint === 'string' ? r.endpoint : '',
    // 端点级开关（一个接口一个开关）：null = 后端未配置该列，按「开」显示，
    // 与运行期判定（null 视为开启）同口径，避免升级后老实例被显示成全关
    enableChat: toBool(r.chatEnabled ?? 1),
    enableResponses: toBool(r.responsesEnabled ?? 1),
    enableClaude: toBool(r.claudeEnabled ?? 1),
    enableSystemone: toBool(r.systemoneEnabled ?? 1),
    enableGemini: toBool(r.geminiEnabled ?? 1),
    enableModels: toBool(r.modelsEnabled ?? 1),
    enablePricing: toBool(r.pricingEnabled ?? 1),
    logUsage: toBool(r.recordUsage ?? r.logUsage),
    // R6：`enabled` 是数据库里的「期望启用」，`running` 是实时探测结果，两者语义不同。
    // 现状写 `enabled: toBool(r.enabled ?? 1)` —— 字段缺失时默认 1，会把「主动停掉的实例」
    // 误判成「未启动」。这里保留 null，由 statusBadgeClass 走 is-unknown。
    running: toBoolOrNull(r.running),
    enabled: toBoolOrNull(r.enabled),
    // 近 24 小时聚合（后端按 instance_id 从访问日志算出来）。
    // 缺字段一律 null：卡片画「—」，不把「没有数据」伪装成 0。
    calls: num(r.calls),
    successCalls: num(r.successCalls),
    errors: num(r.errors),
    tokens: num(r.tokens),
    avgLatencyMs: num(r.avgLatencyMs),
    p95Ms: num(r.p95Ms),
    spark: Array.isArray(r.spark) ? r.spark.map((v: any) => Number(v) || 0) : null,
    lastAt: num(r.lastAt),
  }
}

function mapLog(r: any) {
  return {
    // R8：现状 mapLog 没映射 logId，而 row-key 默认取 'id' → 全部行 key 为 undefined。
    logId: r.logId ?? r.id ?? null,
    // 带出 instanceId：作用域可能是「全部实例」，此时「正在排查 X 的失败请求」
    // 必须按实例筛，不能把别的实例的失败也算进去。
    instanceId: r.instanceId ?? r.id ?? null,
    callTime: r.createTime ?? r.callTime,
    endpoint: r.endpoint,
    method: r.method,
    protocol: r.protocol,
    model: r.model,
    status: r.status,
    promptTokens: r.promptTokens,
    completionTokens: r.completionTokens,
    totalTokens: r.totalTokens,
    latency: r.latencyMs ?? r.latency,
    clientIp: r.clientIp,
    userId: r.userId,
    appKey: r.appKey,
    routerGroup: r.routerGroup,
  }
}

// ============================================================================
// §4.1 访问日志列：9 列 → 7 列常驻，来源IP/方法/userId/logId 下沉到行悬浮详情
//
// 中栏在三栏布局里只有 400–530px（1280/1440 视口），7 列最小宽合计仍会超出，
// 所以两侧各钉一列：
//   · 时间  fixed:'left'  —— 看日志先看时间
//   · 状态  fixed:'right' —— 502 判断链路通不通，绝不能被横向滚动推到看不见
// 中间 5 列在剩下的宽度里横向滚动。列宽按「够放内容的最小值」压过一轮，
// 把需要滚动的距离从 808→746 收窄，窄屏下不至于一滚就丢掉端点。
// ============================================================================
const logColumns: ReTableColumn[] = [
  { prop: 'callTime', label: '时间', minWidth: 132, fixed: 'left', slot: 'callTime' },
  { prop: 'endpoint', label: '端点', minWidth: 150, slot: 'endpoint' },
  { prop: 'protocol', label: '协议', width: 68, slot: 'protocol' },
  { prop: 'model', label: '模型', minWidth: 100, slot: 'model' },
  { prop: 'totalTokens', label: 'Token', width: 104, align: 'right', slot: 'totalTokens' },
  { prop: 'latency', label: '耗时', width: 76, align: 'right', slot: 'latency' },
  { prop: 'status', label: '状态', width: 116, fixed: 'right', slot: 'status' },
]

// ============================================================================
// 状态
// ============================================================================
const instLoading = ref(false)
const instError = ref('')
const instances = ref<any[]>([])
const busy = ref<Record<string, boolean>>({})
const flashId = ref<any>(null)
const showCreateDialog = ref(false)
const creating = ref(false)
/** 网关提示词弹层：所有经实例转发的请求共用这一段 system 提示词 */
const showPromptDialog = ref(false)
const gatewayPromptDraft = ref('')
const savingPrompt = ref(false)
/** 接口开关弹层：一个接口一个开关，保存后立即生效 */
const showEndpointDialog = ref(false)
const endpointInstance = ref<any>(null)
const endpointDraft = ref<Record<string, boolean>>({})
const savingEndpoints = ref(false)
/** 连通测试与接入片段：测试走后端真实探测，片段只用已启用端点生成 */
const testing = ref<Record<string, boolean>>({})
const showTestDialog = ref(false)
const testInstanceRef = ref<any>(null)
const testResult = ref<any>(null)
const testError = ref('')
const showSnippetDialog = ref(false)
const snippetInstance = ref<any>(null)
const snippetType = ref('curl')
const SNIPPETS = [
  { key: 'curl', label: 'curl' },
  { key: 'openai', label: 'OpenAI JS' },
  { key: 'python', label: 'Python' },
] as const
const activeId = ref<any>(null)
/** 中栏只有两块工作区：访问日志与运行日志。Key / 分组移到右栏与台账弹层 */
const activeTab = ref<'access' | 'runtime'>('access')
/**
 * 台账弹层：'keys' | 'groups' | ''（关闭）。
 * 两个台账组件常驻挂载（不因关闭而卸载），右栏才有 stats 可读。
 */
const sheet = ref<'' | 'keys' | 'groups'>('')
function openSheet(which: 'keys' | 'groups') {
  sheet.value = which
}
defineExpose({ openSheet })
function closeSheet() {
  sheet.value = ''
}

/**
 * 页签：前两个按实例看日志，第三个是全局 Key 台账。
 *
 * <p>Key 台账不再按实例分页签 —— appKey 是服务实例与网关共用的凭证，
 * 同一把 Key 在任何实例端口都能用，按实例切分只会制造「这把 Key 属于哪个实例」的错觉。</p>
 */
const keyRefreshKey = ref(0)
/**
 * Key 台账概览：总量 / 可用 / 有风险 / 已耗 Token，外加最多 3 行风险清单。
 *
 * <p>风险清单由台账组件回传（它已经算好每把 Key 的余量与状态），
 * 这里不重复算一遍额度口径 —— 两份实现必然漂移，用户就会看到
 * 「台账说用尽、右栏说可用」。</p>
 */
const keyStats = ref<{
  total: number
  usable: number
  atRisk: number
  usedTokens: number
  risk: Array<{ id: any; name: string; remainText: string; statusText: string; tone: string }>
  items: Array<{
    id: any
    name: string
    shortKey: string
    remainText: string
    remainPct: number
    tone: string
    statusText: string
    statusCls: string
    groupName: string
    models: string[]
  }>
}>({ total: 0, usable: 0, atRisk: 0, usedTokens: 0, risk: [], items: [] })
/** 台账至少回传过一次 stats 才敢说「没有数据」，避免把加载中写成空态 */
const keyLoaded = ref(false)

function onKeyStats(v: {
  total: number
  usable: number
  atRisk: number
  usedTokens: number
  risk?: Array<{ id: any; name: string; remainText: string; statusText: string; tone: string }>
  items?: Array<{
    id: any
    name: string
    shortKey: string
    remainText: string
    remainPct: number
    tone: string
    statusText: string
    statusCls: string
    groupName: string
    models: string[]
  }>
}) {
  keyStats.value = { ...v, risk: v.risk || [], items: v.items || [] }
  keyLoaded.value = true
}

/**
 * 分组台账与 Key 台账是同一份成员关系的两个视角：
 * 分组里增删成员会改 Key 的分组字段，Key 上改分组会改分组的成员数。
 * 两边一有写操作就互相 bump 刷新键，避免「两个页签说法不一致」。
 */
const groupRefreshKey = ref(0)
const groupStats = ref<{
  total: number
  models: number
  keys: number
  items: Array<{ id: any; name: string; models: number; members: number; roleName: string }>
}>({ total: 0, models: 0, keys: 0, items: [] })

function onGroupStats(v: {
  total: number
  models: number
  keys: number
  items?: Array<{ id: any; name: string; models: number; members: number; roleName: string }>
}) {
  groupStats.value = { ...v, items: v.items || [] }
}

function onGroupChanged() {
  groupRefreshKey.value += 1
  keyRefreshKey.value += 1
}

function onKeyChanged() {
  keyRefreshKey.value += 1
  groupRefreshKey.value += 1
}

/** 中栏标题上的窗口文案：与下拉选项同源，不另写一份数字映射 */
const logHoursLabel = computed(() => {
  const h = logHours.value
  if (h === 1) return '最近 1 小时'
  if (h === 168) return '最近 7 天'
  return `最近 ${h} 小时`
})

const logs = ref<any[]>([])
const logsLoading = ref(false)
const logsError = ref('')
const logInstanceId = ref<any>('')
const logKeyword = ref('')
/** 访问日志时间窗（小时）与「仅失败」过滤：口径与后端 params 一致 */
const logHours = ref(24)
const logOnlyFailed = ref(false)

const lastSyncAt = ref(0)
const lastSyncText = computed(() => toClock(lastSyncAt.value))

/**
 * 接口开关清单：与后端端点一一对应。
 * key 是提交给 /v2/service/instances/{id} 的字段名，label 给人看，path 给排障看。
 */
/** 接口开关清单：与后端端点一一对应。key 是提交字段名，label 给人看，path 给排障看 */
const ENDPOINTS = [
  { key: 'chat', label: 'Chat Completions', path: '/v1/chat/completions' },
  { key: 'responses', label: 'Responses', path: '/v1/responses' },
  { key: 'claude', label: 'Claude Messages', path: '/v1/messages' },
  { key: 'systemone', label: 'System One', path: '/v1/systemone' },
  { key: 'gemini', label: 'Gemini 生成', path: '/v1beta/models/{model}:generateContent' },
  { key: 'models', label: '模型清单', path: '/v1/models' },
  { key: 'pricing', label: '模型价格', path: '/v1/pricing' },
]

/** 端点键 → 新建表单字段名（与编辑弹层草稿同源，避免两份映射） */
function endpointField(key: string): string {
  const map: Record<string, string> = {
    chat: 'enableChat', responses: 'enableResponses', claude: 'enableClaude',
    systemone: 'enableSystemone', gemini: 'enableGemini', models: 'enableModels', pricing: 'enablePricing',
  }
  return map[key] || key
}

const newInstance = ref({
  name: '',
  port: 8790,
  // 端点级开关：新建默认全开，由用户按需关闭（模型清单/价格这类辅助接口常被关掉）
  enableChat: true,
  enableResponses: true,
  enableClaude: true,
  enableSystemone: true,
  enableGemini: true,
  enableModels: true,
  enablePricing: true,
  logUsage: true,
})

// ============================================================================
// 徽标 / 状态映射（形状 + 文字 + 颜色三重编码，颜色永不唯一载体）
// ============================================================================

/** is-down：配置为开机自启（enabled=1）但进程没起来 —— 「配置与现实不一致」 */
function isDown(t: any): boolean {
  return t.running === false && t.enabled === true
}
function statusBadgeClass(t: any): string {
  if (t.running === true) return 'is-ok'
  if (t.running === false && t.enabled === true) return 'is-down'
  if (t.running === false && t.enabled === false) return 'is-stopped'
  return 'is-unknown'
}
function statusBadgeText(t: any): string {
  switch (statusBadgeClass(t)) {
    case 'is-ok': return '运行中'
    case 'is-down': return '未启动'
    case 'is-stopped': return '已停止'
    default: return '状态未知'
  }
}
function protoCount(t: any): number {
  return (t.enableChat ? 1 : 0) + (t.enableResponses ? 1 : 0) + (t.enableClaude ? 1 : 0)
    + (t.enableSystemone ? 1 : 0) + (t.enableGemini ? 1 : 0)
    + (t.enableModels ? 1 : 0) + (t.enablePricing ? 1 : 0)
}
function isActive(t: any): boolean {
  return activeId.value != null && String(t.id) === String(activeId.value)
}

/** HTTP 状态：码 + 语义文字两段都在，颜色只是第三重编码 */
function httpClass(s: unknown): string {
  const n = Number(s)
  if (s == null || s === '' || !isFinite(n) || n === 0) return 'is-unknown'
  if (n >= 200 && n < 300) return 'is-ok'
  if (n >= 400 && n < 500) return 'is-warn'
  if (n >= 500) return 'is-err'
  return 'is-unknown'
}
function httpText(s: unknown): string {
  const n = Number(s)
  if (s == null || s === '' || !isFinite(n) || n === 0) return ''
  if (n >= 200 && n < 300) return '成功'
  if (n >= 400 && n < 500) return '客户端错误'
  if (n >= 500) return '上游错误'
  return ''
}

function rowTotalTokens(row: any): string {
  const t = Number(row.totalTokens)
  if (isFinite(t) && t > 0) return String(Math.round(t))
  const p = Number(row.promptTokens) || 0
  const c = Number(row.completionTokens) || 0
  const sum = p + c
  return sum > 0 ? String(sum) : '—'
}

/** 悬浮详情：4 字段任一缺失 → 整个 popover 不出现（宁可不显示，不显示半截） */
function hasDetail(row: any): boolean {
  return !!(row.endpoint && row.method && row.clientIp && row.userId != null && row.logId != null)
}

// ============================================================================
// 状态带聚合
// ============================================================================
const runningCount = computed(() => instances.value.filter((i) => i.running === true).length)
const downCount = computed(() => instances.value.filter(isDown).length)
/** 页头副标题里的对外端口：只列正在跑的实例，停了的不该出现在「对外」里 */
const runningPorts = computed(() =>
  instances.value.filter((i) => i.running === true && i.port).map((i) => ':' + i.port).join(' / '))

/**
 * 端口卡统计的窗口（小时）：由后端 `statsWindowHours` 回传，文案与数字同源。
 */
const statsWindowHours = ref(24)

/**
 * 全站汇总：只累加「有数据」的实例。
 *
 * <p>后端按 instance_id 从访问日志聚合，缺失字段是 null；用 0 兜底会让
 * 「没有样本」和「0 次请求」看起来一样，所以成功率为 0 样本时显示「—」。</p>
 */
const instanceCalls = computed(() =>
  instances.value.reduce((s, i) => s + (Number(i.calls) || 0), 0))
const instanceTokens = computed(() =>
  instances.value.reduce((s, i) => s + (Number(i.tokens) || 0), 0))
const instanceErrors = computed(() =>
  instances.value.reduce((s, i) => s + (Number(i.errors) || 0), 0))
const instanceSuccessRate = computed(() => {
  if (!instanceCalls.value) return '—'
  const ok = Math.max(instanceCalls.value - instanceErrors.value, 0)
  return ((ok / instanceCalls.value) * 100).toFixed(2)
})
const instanceAvgLatency = computed(() => {
  // 按调用量加权：不加权会让「1 次请求的实例」和「1 万次请求的实例」等权
  let weight = 0
  let sum = 0
  for (const i of instances.value) {
    const calls = Number(i.calls) || 0
    if (!calls || i.avgLatencyMs == null) continue
    weight += calls
    sum += i.avgLatencyMs * calls
  }
  return weight ? formatLatency(sum / weight) : '—'
})
/**
 * 汇总 P95：取「最慢的那个实例」。
 * 加权平均会把 10 个健康实例的 P95 摊平成一个好看的数字，
 * 运维要的是「现在最差的一路有多慢」，所以这里取最大值并标明口径。
 */
const instanceP95 = computed(() => {
  const vals = instances.value
    .map((i) => Number(i.p95Ms))
    .filter((n) => isFinite(n) && n > 0)
  if (!vals.length) return '—'
  return formatLatency(Math.max(...vals))
})
const filteredLogs = computed(() => {
  const kw = logKeyword.value.trim().toLowerCase()
  if (!kw) return logs.value
  return logs.value.filter((r) =>
    ((r.endpoint || '') + ' ' + (r.model || '')).toLowerCase().includes(kw))
})
const errorCount = computed(() => logs.value.filter((r) => {
  const n = Number(r.status)
  return isFinite(n) && n >= 400
}).length)

/**
 * 访问日志表的横向滚动条：自己画一条。
 *
 * <p>vxe 把滚动容器藏在表格内部（.vxe-table--body-inner-wrapper），并且把它的原生
 * 滚动条关掉了；留给用户的那条 .vxe-table--scroll-x-handle 在 Windows 的
 * Fluent 滚动条下不滚就不显形。结果是：中栏只有 414px、7 列要 746px，
 * 右边的「耗时」永远被裁掉，用户却看不到任何「还能往右」的线索。</p>
 *
 * <p>做法：量出 scrollLeft/scrollWidth，把滑块的位置与宽度写成 CSS 变量挂在
 * .svc-tablewrap 上，由 handle 的 background 画出来 —— 不用往 vxe 的 DOM 里
 * 塞节点，位置天然对齐表格可视宽度。溢出消失时宽度归零，条自然不见。</p>
 */
const logTableEl = ref<HTMLElement | null>(null)
const xbarLeft = ref(0)
const xbarWidth = ref(0)
let logTableResizeObserver: ResizeObserver | null = null
let logScrollEl: HTMLElement | null = null

function paintLogScrollbar() {
  const inner = logScrollEl
  if (!inner) { xbarWidth.value = 0; xbarLeft.value = 0; return }
  const cw = inner.clientWidth
  const sw = inner.scrollWidth
  if (!cw || sw <= cw + 1) { xbarWidth.value = 0; xbarLeft.value = 0; return }
  // 滑块最短 40px：列多时按比例会被压成一根线，反而看不出可拖
  const w = Math.max(Math.round(cw * (cw / sw)), 40)
  const maxLeft = cw - w
  xbarWidth.value = w
  xbarLeft.value = Math.round((inner.scrollLeft / (sw - cw)) * maxLeft)
}

function onLogTableScroll() { paintLogScrollbar() }

/** 点/拖 handle 那 18px 横条即横向定位（原生滚动条不显形时的兜底操作） */
function onXbarPointerDown(e: PointerEvent) {
  const inner = logScrollEl
  const handle = (e.target as HTMLElement | null)?.closest('.vxe-table--scroll-x-handle') as HTMLElement | null
  if (!inner || !handle || inner.scrollWidth <= inner.clientWidth + 1) return
  const rect = handle.getBoundingClientRect()
  const max = inner.scrollWidth - inner.clientWidth
  const seek = (clientX: number) => {
    const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1)
    inner.scrollLeft = Math.round(ratio * max)
  }
  seek(e.clientX)
  const move = (ev: PointerEvent) => seek(ev.clientX)
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  e.preventDefault()
}

function bindLogScrollEl() {
  const inner = logTableEl.value?.querySelector('.vxe-table--body-inner-wrapper') as HTMLElement | null
  if (inner !== logScrollEl) {
    logScrollEl?.removeEventListener('scroll', onLogTableScroll)
    logScrollEl = inner
    logScrollEl?.addEventListener('scroll', onLogTableScroll, { passive: true })
  }
  // 表格是懒渲染的：首帧量到的 scrollWidth 还等于 clientWidth，光看外壳尺寸不会重算。
  // 所以连滚动容器一起观察 —— 列一铺开它就变形，那时才量得准。
  if (inner && logTableResizeObserver) {
    logTableResizeObserver.observe(inner)
  }
  paintLogScrollbar()
}

/** 失败计数的口径必须写清：只看当前作用域这 50 条，不是全量历史 */
const errorCountScopeLabel = computed(() =>
  logInstanceId.value ? '该实例失败请求' : '全部实例失败请求')
const totalTokens = computed(() => logs.value.reduce((sum, r) => {
  const t = Number(r.totalTokens)
  if (isFinite(t) && t > 0) return sum + t
  return sum + (Number(r.promptTokens) || 0) + (Number(r.completionTokens) || 0)
}, 0))
const avgLatency = computed(() => {
  const arr = logs.value.map((r) => Number(r.latency)).filter((n) => isFinite(n) && n > 0)
  if (!arr.length) return '—'
  return formatLatency(arr.reduce((a, b) => a + b, 0) / arr.length)
})
const activeInstance = computed(() =>
  instances.value.find((i) => String(i.id) === String(activeId.value)) || null)
const failedForActive = computed(() => {
  if (activeId.value == null) return 0
  return logs.value.filter((r) => {
    // 作用域是单个实例时 logs 已天然只含它；「全部实例」时才需要按 instanceId 收窄
    if (String(r.instanceId) !== String(activeId.value)) return false
    const n = Number(r.status)
    return isFinite(n) && n >= 400
  }).length
})

const emptyAccessText = computed(() => {
  if (logsError.value) return '访问日志加载失败'
  if (!instances.value.length) return '尚未创建服务实例'
  if (!logs.value.length && activeInstance.value && !activeInstance.value.logUsage) {
    return '该实例未开启用量记录'
  }
  // 作用域是「全部实例」时不能说「该实例」——那是一个不存在的实例
  if (!logInstanceId.value) return '所选时间窗内没有访问记录'
  return '该实例还没有访问记录'
})
const emptyAccessHint = computed(() => {
  if (!instances.value.length) return '创建后即可对外提供 OpenAI / Claude / Gemini 兼容接口'
  if (!logs.value.length && activeInstance.value && !activeInstance.value.logUsage) {
    return '在实例卡片上开启「用量」后才会记录'
  }
  if (!logInstanceId.value) return '放宽时间窗或关掉「仅失败」再看'
  return '请求打进来后会出现在这里'
})

// ============================================================================
// 运行日志（控制台）
// ============================================================================
const runtimeSource = ref<'out' | 'err'>('out')
const runtimeLines = ref(200)
const runtimeAutoRefresh = ref(false)
const pollMs = ref(3000)
const runtimeLoading = ref(false)
/** 用户主动行为（切 source/行数、点刷新）才置灰 + 扫描条；静默轮询两者都不做 */
const runtimeActive = ref(false)
const runtimeLogLines = ref<Array<{ raw: string; level: string | null }>>([])
const runtimePath = ref('')
/** 后端 TailResult 明确区分「文件不存在」(exists=false) 与「文件存在但没内容」 */
const runtimeExists = ref<boolean | null>(null)
const runtimeTruncated = ref(false)
const runtimeLoaded = ref(false)
/** R4：HTTP 200 + {ok:false, error}（非管理员）。空串 = 正常 */
const runtimeDenied = ref('')

const LEVELS = [
  { v: 'all', t: '全部' },
  { v: 'info', t: 'INFO+' },
  { v: 'warn', t: 'WARN+' },
  { v: 'error', t: 'ERROR+' },
]
const levelFilter = ref('all')
const runtimeKeyword = ref('')
const runtimeKeywordDebounced = ref('')
let kwTimer: ReturnType<typeof setTimeout> | null = null

function levelClass(level: unknown): string {
  const l = level == null ? '' : String(level).toUpperCase()
  if (l === 'ERROR' || l === 'FATAL') return 'is-error'
  if (l === 'WARN') return 'is-warn'
  if (l === 'DEBUG' || l === 'TRACE') return 'is-debug'
  return 'is-muted'
}
function levelText(level: unknown): string {
  const c = levelClass(level)
  if (c === 'is-error') return 'ERR'
  if (c === 'is-warn') return 'WRN'
  if (c === 'is-debug') return 'DBG'
  return '·'
}
function levelPass(level: unknown, filter: string): boolean {
  if (filter === 'all') return true
  const l = level == null ? '' : String(level).toUpperCase()
  const isErr = l === 'ERROR' || l === 'FATAL'
  const isWarn = l === 'WARN'
  if (filter === 'error') return isErr
  if (filter === 'warn') return isWarn || isErr
  return true
}
const filteredRuntimeLines = computed(() => {
  const kw = runtimeKeywordDebounced.value.trim().toLowerCase()
  return runtimeLogLines.value.filter((l) => {
    if (!levelPass(l.level, levelFilter.value)) return false
    if (kw && !String(l.raw ?? '').toLowerCase().includes(kw)) return false
    return true
  })
})

/** 右栏「运行日志尾部」：只看最后 6 行，完整内容留给中栏控制台 */
const runtimeTail = computed(() => runtimeLogLines.value.slice(-6))

/** 中栏页脚那一行：最近一条运行日志的级别 + 单行摘要 */
const lastRuntimeLine = computed(() => runtimeLogLines.value[runtimeLogLines.value.length - 1] || null)
const lastRuntimeText = computed(() => {
  const l = lastRuntimeLine.value
  if (!l) {
    if (runtimeDenied.value) return runtimeDenied.value
    if (runtimeLoaded.value && runtimeExists.value === false) return '日志文件尚未生成'
    return '暂无日志输出'
  }
  const s = String(l.raw ?? '').trim().replace(/\s+/g, ' ')
  return s.length > 76 ? s.slice(0, 76) + '…' : s
})
function clearRuntimeFilter() {
  levelFilter.value = 'all'
  runtimeKeyword.value = ''
  runtimeKeywordDebounced.value = ''
}
watch(runtimeKeyword, (v) => {
  if (kwTimer) clearTimeout(kwTimer)
  kwTimer = setTimeout(() => { runtimeKeywordDebounced.value = v }, 120)
})

const consoleRef = ref<HTMLElement | null>(null)
const focusBtnRef = ref<HTMLElement | null>(null)
const focusConsole = ref(false)
const pinned = ref(true)
const pendingLines = ref(0)
/** 贴底判定阈值 24px：低于它才算「用户还在底部看」 */
const PIN_THRESHOLD = 24

function onConsoleScroll() {
  const el = consoleRef.value
  if (!el) return
  pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_THRESHOLD
  if (pinned.value) pendingLines.value = 0
}
function jumpToBottom() {
  const el = consoleRef.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  pinned.value = true
  pendingLines.value = 0
}

/**
 * 拉一次运行日志。
 * @param force 用户主动行为（切 source / 切行数 / 点刷新）→ 强制贴底。
 *   轮询路径不传 force：用户上滚查历史时，绝不把他硬拽回底部。
 */
async function loadRuntimeLogs(opts?: { force?: boolean }) {
  const force = opts?.force === true
  const prevCount = runtimeLogLines.value.length
  // 只有「用户主动行为」才亮扫描条 + 置灰；静默轮询必须不遮罩、不置灰（规格 §3.3）
  if (force) runtimeActive.value = true
  runtimeLoading.value = true
  try {
    const res = await http.get('/service/runtime-logs', {
      params: { source: runtimeSource.value, lines: runtimeLines.value },
    })
    const d = res.data || {}
    // R4：非管理员返 HTTP 200 + {ok:false, error}。不读 ok 就会渲染成「暂无日志」。
    if (d.ok === false) {
      runtimeDenied.value = d.error || '无权限：仅管理员可查看运行日志'
      runtimeLogLines.value = []
      runtimePath.value = ''
      runtimeExists.value = null
      runtimeTruncated.value = false
      runtimeLoaded.value = true
      lastSyncAt.value = Date.now()
      return
    }
    runtimeDenied.value = ''
    runtimeLogLines.value = Array.isArray(d.lines) ? d.lines : []
    runtimePath.value = d.path || ''
    runtimeExists.value = d.exists === undefined ? true : !!d.exists
    runtimeTruncated.value = d.truncated === true
    runtimeLoaded.value = true
    lastSyncAt.value = Date.now()
    await nextTick()
    const el = consoleRef.value
    if (!el) return
    const grew = runtimeLogLines.value.length - prevCount
    if (force || pinned.value) {
      el.scrollTop = el.scrollHeight
      pendingLines.value = 0
    } else if (grew > 0) {
      pendingLines.value += grew
    }
  } catch (e: any) {
    message.error('加载运行日志失败: ' + (e?.message || e))
  } finally {
    runtimeLoading.value = false
    runtimeActive.value = false
  }
}

/** 用户主动刷新 → 强制贴底 */
function refreshRuntimeNow() {
  loadRuntimeLogs({ force: true })
}

function applyAutoRefresh() {
  if (runtimeTimer) { clearInterval(runtimeTimer); runtimeTimer = null }
  if (!runtimeAutoRefresh.value) return
  runtimeTimer = setInterval(() => {
    // 挂在后台标签页里 3s 一次 tail IO 是纯浪费
    if (typeof document !== 'undefined' && document.hidden) return
    loadRuntimeLogs()
  }, Math.max(1000, pollMs.value))
}

function onVisibilityChange() {
  if (document.hidden) return
  // 回到页面时先补一次实例状态，别让用户对着停更的读数排障
  loadInstances()
  // 恢复可见时补拉一次，别让用户对着停更的日志排查
  if (runtimeAutoRefresh.value) loadRuntimeLogs()
}

function toggleFocus() {
  focusConsole.value = !focusConsole.value
  nextTick(() => {
    if (focusConsole.value) consoleRef.value?.focus()
    else focusBtnRef.value?.focus()
  })
}

function onGlobalKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && sheet.value !== '') {
    e.preventDefault()
    closeSheet()
    return
  }
  if (e.key === 'Escape' && focusConsole.value) {
    e.preventDefault()
    toggleFocus()
    return
  }
  const t = e.target as HTMLElement | null
  const tag = (t?.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (sheet.value !== '') return
  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault()
    toggleFocus()
  }
}

// ============================================================================
// 数据加载
// ============================================================================

let instancesLoadVersion = 0

async function loadInstances() {
  const version = ++instancesLoadVersion
  instLoading.value = true
  instError.value = ''
  try {
    const res = await http.get('/service/instances', { params: { hours: statsWindowHours.value } })
    if (version !== instancesLoadVersion) return
    const list = asList(res.data, 'instances').map(mapInstance)
    instances.value = list
    const hours = Number(res.data?.statsWindowHours)
    if (isFinite(hours) && hours > 0) statsWindowHours.value = hours
    // 选中的实例被删掉 → 作用域回落到第一个（或清空）
    if (list.length && !list.some((i) => String(i.id) === String(activeId.value))) {
      activeId.value = list[0].id
      logInstanceId.value = list[0].id
      loadLogs()
    } else if (!list.length) {
      activeId.value = null
      logInstanceId.value = ''
      logs.value = []
    }
  } catch (e: any) {
    if (version !== instancesLoadVersion) return
    // 旧数据不清空：实例瓦片继续可读，只在区块内加错误条
    instError.value = e?.message || String(e)
  } finally {
    if (version === instancesLoadVersion) instLoading.value = false
  }
}

async function loadLogs() {
  logsLoading.value = true
  logsError.value = ''
  try {
    // 「全部实例」= 不传 instanceId；早先传空串会被后端当成 eq('')，一条都查不到
    const params: Record<string, any> = {
      limit: 100,
      hours: logHours.value,
      onlyFailed: logOnlyFailed.value,
    }
    if (logInstanceId.value) params.instanceId = logInstanceId.value
    const res = await http.get('/service/logs', { params })
    logs.value = asList(res.data, 'logs').map(mapLog)
    lastSyncAt.value = Date.now()
  } catch (e: any) {
    logsError.value = e?.message || String(e)
  } finally {
    logsLoading.value = false
  }
}

function loadAll() {
  loadInstances()
  loadLogs()
  loadRuntimeLogs({ force: true })
  // Key 台账是独立组件，用自己的计数器触发重载（不把 appKey 逻辑塞进这个页面）
  keyRefreshKey.value += 1
}

function onScopeChange() {
  // 手动改作用域不改瓦片选中态：瓦片选中还兼任「正在排查」提示条的来源
  loadLogs()
}

function selectInstance(id: any) {
  activeId.value = id
  logInstanceId.value = id
  loadLogs()
}

// ============================================================================
// 实例操作（R5：必须检查 ok === false，否则会显示「已启动」但其实没启动）
// ============================================================================

async function toggleInstance(t: any) {
  const key = String(t.id)
  if (busy.value[key]) return
  const wasRunning = t.running === true
  const nextRunning = !wasRunning

  // 作废操作前的轮询，避免旧响应把刚确认的状态覆盖回去。
  ++instancesLoadVersion
  busy.value[key] = true

  try {
    const res = await http.post(`/service/instances/${t.id}/${wasRunning ? 'stop' : 'start'}`)
    const d = res.data || {}
    if (d.ok === false) {
      message.error(d.error || '操作失败')
      await loadInstances()
      return
    }
    const current = instances.value.find((item) => String(item.id) === key)
    if (current) {
      current.running = nextRunning
      current.enabled = nextRunning
    }
    await loadInstances()
    message.success(`${nextRunning ? '已启动' : '已停止'} :${t.port}`)
  } catch (e: any) {
    message.error('操作失败: ' + (e?.message || e))
    await loadInstances()
  } finally {
    busy.value[key] = false
  }
}

async function deleteInstance(t: any) {
  try {
    await ElMessageBox.confirm('确定删除该实例？关联的令牌与访问日志会一并清理。', '提示', { type: 'warning' })
    const res = await http.delete(`/service/instances/${t.id}`)
    const d = res.data || {}
    if (d.ok === false) {
      message.warning(d.error || '请先停止该服务实例，再删除')
      return
    }
    message.success('已删除')
    if (String(t.id) === String(activeId.value)) {
      activeId.value = null
      logInstanceId.value = ''
      logs.value = []
    }
    loadInstances()
  } catch (e: any) {
    if (e !== 'cancel' && e !== 'close') message.error('删除失败: ' + (e?.message || e))
  }
}

async function createInstance() {
  const name = newInstance.value.name.trim()
  if (!name) {
    message.warning('请填写实例名称')
    return
  }
  // 端口是后端唯一真校验的必填项：范围与占用都在提交前先拦，省一次「创建失败」
  const port = Number(newInstance.value.port)
  if (!Number.isFinite(port) || port < 8000 || port > 9999) {
    message.warning('端口需在 8000–9999 之间')
    return
  }
  if (instances.value.some((i) => Number(i.port) === port)) {
    message.warning(`端口 ${port} 已被其他实例占用`)
    return
  }
  if (!newInstance.value.enableChat && !newInstance.value.enableResponses
      && !newInstance.value.enableClaude && !newInstance.value.enableSystemone
      && !newInstance.value.enableGemini && !newInstance.value.enableModels
      && !newInstance.value.enablePricing) {
    message.warning('至少启用一个接口，否则没有客户端能对接')
    return
  }
  creating.value = true
  try {
    await http.post('/service/instances', {
      name,
      port,
      chat: newInstance.value.enableChat,
      responses: newInstance.value.enableResponses,
      claude: newInstance.value.enableClaude,
      systemone: newInstance.value.enableSystemone,
      gemini: newInstance.value.enableGemini,
      models: newInstance.value.enableModels,
      pricing: newInstance.value.enablePricing,
      recordUsage: newInstance.value.logUsage,
    })
    message.success('创建成功')
    showCreateDialog.value = false
    newInstance.value = {
      name: '', port: 8790,
      enableChat: true, enableResponses: true, enableClaude: true, enableSystemone: true,
      enableGemini: true, enableModels: true, enablePricing: true, logUsage: true,
    }
    await loadInstances()
    // 新瓦片高亮 600ms + 自动成为 activeId + 自动拉一次访问日志
    const created = instances.value.find((i) => i.name === name)
    if (created) {
      flashId.value = created.id
      selectInstance(created.id)
      setTimeout(() => { flashId.value = null }, 600)
    }
  } catch (e: any) {
    message.error('创建失败: ' + (e?.message || e))
  } finally {
    creating.value = false
  }
}

/**
 * 打开「接口开关」弹层：用当前实例的开关初始化草稿。
 *
 * @param t 实例
 */
function openEndpoints(t: any) {
  if (!t) return
  endpointInstance.value = t
  endpointDraft.value = {
    chat: t.enableChat === true,
    responses: t.enableResponses === true,
    claude: t.enableClaude === true,
    systemone: t.enableSystemone === true,
    gemini: t.enableGemini === true,
    models: t.enableModels === true,
    pricing: t.enablePricing === true,
  }
  showEndpointDialog.value = true
}

/** 保存接口开关（运行中实例立即生效，不需要重启）。 */
async function saveEndpoints() {
  if (!endpointInstance.value) return
  savingEndpoints.value = true
  const id = endpointInstance.value.id
  try {
    const res = await http.put(`/service/instances/${id}`, endpointDraft.value)
    const d = res.data || {}
    if (d.ok === false) {
      message.error(d.error || '保存失败')
      return
    }
    message.success('接口开关已保存，立即生效')
    showEndpointDialog.value = false
    await loadInstances()
  } catch (e: any) {
    message.error('保存失败: ' + (e?.message || e))
  } finally {
    savingEndpoints.value = false
  }
}

/**
 * 打开「网关提示词」弹层：读取当前配置。
 *
 * 提示词是网关级配置（所有实例共用），读取失败时明确报错并关窗，
 * 不用空串冒充「没配置」——那会让用户以为配置丢了。
 */
async function openGatewayPrompt() {
  gatewayPromptDraft.value = ''
  showPromptDialog.value = true
  try {
    const res = await http.get('/service/gateway-prompt')
    const d = res.data || {}
    // 后端非管理员返 200 + {ok:false}，必须与「未配置」区分
    if (d.ok === false) {
      showPromptDialog.value = false
      message.error(d.error || '读取网关提示词失败')
      return
    }
    gatewayPromptDraft.value = String(d.prompt ?? '')
  } catch (e: any) {
    showPromptDialog.value = false
    message.error('读取网关提示词失败: ' + (e?.message || e))
  }
}

/** 保存网关提示词；空串表示关闭注入。 */
const promptRemain = computed(() => Math.max(0, 8000 - (gatewayPromptDraft.value || '').length))

async function saveGatewayPrompt() {
  if ((gatewayPromptDraft.value || '').length > 8000) {
    message.warning('提示词超过 8000 字上限，请精简后保存')
    return
  }
  savingPrompt.value = true
  try {
    const res = await http.put('/service/gateway-prompt', { prompt: gatewayPromptDraft.value })
    const d = res.data || {}
    if (d.ok === false) {
      message.error(d.error || '保存失败')
      return
    }
    message.success(gatewayPromptDraft.value.trim() ? '已保存，运行中的实例下一次请求即生效' : '已清空，实例请求不再注入提示词')
    showPromptDialog.value = false
  } catch (e: any) {
    message.error('保存失败: ' + (e?.message || e))
  } finally {
    savingPrompt.value = false
  }
}

function openTokens(t: any) {
  // 台账是全局的：这里只把「正在排查的实例」定住，Key 列表本身不按实例过滤
  openSheet('keys')
  if (activeId.value == null || String(activeId.value) !== String(t.id)) {
    activeId.value = t.id
    logInstanceId.value = t.id
  }
}

// ============================================================================
// 接入地址 / 自动刷新
// ============================================================================

/**
 * 复制实例的接入地址（OpenAI 兼容根）。
 *
 * @param t 实例
 */
async function copyEndpoint(t: any) {
  const url = t.endpoint
  if (!url) {
    message.warning('服务端尚未提供接入地址，请刷新实例列表或升级服务端')
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    message.success(`已复制接入地址 ${url}`)
  } catch {
    message.warning(`接入地址：${url}`)
  }
}

async function copyLogId(logId: any) {
  if (logId == null || logId === '') return
  try {
    await navigator.clipboard.writeText(String(logId))
    message.success('已复制 logId')
  } catch {
    message.warning(`logId：${logId}`)
  }
}

/** 连通测试结果文案：后端给状态码与耗时，前端只做可读转写，不臆造上游结论 */
const testResultText = computed(() => {
  const r = testResult.value
  if (!r) return ''
  if (r.ok === false) return `不可达：${r.error || '请求失败'}`
  const parts = [`HTTP ${r.status ?? '—'}`]
  if (r.latencyMs != null) parts.push(`耗时 ${formatLatency(r.latencyMs)}`)
  if (r.endpoint) parts.push(r.endpoint)
  return `可达（${parts.join(' · ')}）`
})

/** 连通测试：真实请求该实例的已启用端点，失败写清原因而不是假装通过 */
async function testInstance(t: any) {
  if (!t || testing.value[t.id] === true) return
  testing.value = { ...testing.value, [t.id]: true }
  testInstanceRef.value = t
  testResult.value = null
  testError.value = ''
  showTestDialog.value = true
  try {
    const res: any = await http.post(`/service/instances/${t.id}/test`, {})
    const d = res?.data ?? res
    if (d?.ok === false) {
      testError.value = d.error || '连通测试失败'
      return
    }
    testResult.value = d
  } catch (e: any) {
    testError.value = '连通测试失败: ' + (e?.message || e)
  } finally {
    testing.value = { ...testing.value, [t.id]: false }
  }
}

function openSnippet(t: any) {
  snippetInstance.value = t
  snippetType.value = 'curl'
  showSnippetDialog.value = true
}

/** 接入片段只用该实例已启用的聊天端点生成；模型名用 ${MODEL} 占位，不猜上游模型 */
const snippetText = computed(() => {
  const t = snippetInstance.value
  const base = String(t?.endpoint || '').replace(/\/$/, '')
  if (!base) return ''
  const on = (key: string) => t?.[`enable${key[0].toUpperCase()}${key.slice(1)}`] === true
  const isChatEnabled = on('chat') || on('responses')
  if (!isChatEnabled) return '该实例未启用 Chat / Responses，未生成接入片段。'
  if (snippetType.value === 'curl') {
    return `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer YOUR_APP_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"YOUR_MODEL","messages":[{"role":"user","content":"你好"}]}'`
  }
  if (snippetType.value === 'openai') {
    return `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${base}",\n  apiKey: "YOUR_APP_KEY",\n});\n\nconst res = await client.chat.completions.create({\n  model: "YOUR_MODEL",\n  messages: [{ role: "user", content: "你好" }],\n});\nconsole.log(res.choices[0].message.content);`
  }
  return `from openai import OpenAI\n\nclient = OpenAI(base_url="${base}", api_key="YOUR_APP_KEY")\n\nres = client.chat.completions.create(\n    model="YOUR_MODEL",\n    messages=[{"role": "user", "content": "你好"}],\n)\nprint(res.choices[0].message.content)`
})

async function copySnippet() {
  if (!snippetText.value) return
  try {
    await navigator.clipboard.writeText(snippetText.value)
    message.success('已复制接入片段')
  } catch {
    message.warning('复制失败，请手动选择片段文本复制')
  }
}

/** 服务页自动刷新：10 秒一次，标签页隐藏时跳过（与运行日志的轮询同一口径） */
let serviceTimer: ReturnType<typeof setInterval> | null = null

function applyServiceAutoRefresh() {
  if (serviceTimer) { clearInterval(serviceTimer); serviceTimer = null }
  serviceTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    loadInstances()
    if (activeTab.value === 'access') loadLogs()
  }, 10000)
}

// ============================================================================
// 生命周期
// ============================================================================

let runtimeTimer: ReturnType<typeof setInterval> | null = null

watch(runtimeAutoRefresh, applyAutoRefresh)
watch(pollMs, applyAutoRefresh)
watch(runtimeSource, () => loadRuntimeLogs({ force: true }))
watch(runtimeLines, () => loadRuntimeLogs({ force: true }))
// 统计窗口 / 日志窗口 / 失败过滤：换条件即重查，不做「改了不生效」
watch(statsWindowHours, () => loadInstances())
watch(logHours, () => loadLogs())
watch(logOnlyFailed, () => loadLogs())

onMounted(() => {
  loadInstances()
  loadRuntimeLogs({ force: true })
  applyServiceAutoRefresh()
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
    document.addEventListener('keydown', onGlobalKey)
  }
})

/* 滚动条：表格挂载 / 换实例 / 换时间窗 / 切页签 / 分页 / 窗口缩放后都要重画。
   ResizeObserver 盯的是表格外壳 —— 三栏比例随视口变化，滑块长度就得跟着变。 */
watch([logTableEl, filteredLogs, activeTab], () => nextTick(bindLogScrollEl), { flush: 'post' })
watch(logTableEl, (el) => {
  logTableResizeObserver?.disconnect()
  if (!el) {
    logScrollEl?.removeEventListener('scroll', onLogTableScroll)
    logScrollEl = null
    return
  }
  if (!logTableResizeObserver) logTableResizeObserver = new ResizeObserver(() => paintLogScrollbar())
  logTableResizeObserver.observe(el)
  bindLogScrollEl()
})

onUnmounted(() => {
  logTableResizeObserver?.disconnect()
  logTableResizeObserver = null
  if (runtimeTimer) clearInterval(runtimeTimer)
  if (serviceTimer) clearInterval(serviceTimer)
  if (kwTimer) clearTimeout(kwTimer)
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    document.removeEventListener('keydown', onGlobalKey)
  }
})
</script>

<style scoped>
/* 全部视觉样式在 pages/ai/src/styles/svc-refactor.css（全局、作用域 .svc）。
   本页刻意不留 scoped 规则 —— 旧 .sm-* / .panel-card / .runtime-* 一整套已随
   DOM 重排删除，避免两套设计层并存。
   仅保留两条 scoped 兜底：内联错误条的外边距，与骨架行的栅格。 */
.svc-alert { margin: 0 0 10px; }
.svc-tablewrap .svc-alert { margin: 10px 16px; }
.svc-embedded-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.svc-skelrows {
  display: flex; flex-direction: column; gap: 10px;
  padding: 12px 16px;
}
.svc-skelrow {
  height: 38px; display: grid;
  grid-template-columns: 108px minmax(0, 1fr) 52px 92px 78px;
  gap: 12px; align-items: center;
}
.svc-skelcell { height: 12px; display: block; }
/* 新建实例后新瓦片的 600ms 高亮闪一下，让用户看到插到哪儿了 */
.svc-tile.is-flash {
  animation: svc-flash 0.6s ease-out;
}
@keyframes svc-flash {
  0%, 100% { box-shadow: none; }
  50% { box-shadow: 0 0 0 3px var(--svc-accent); }
}
</style>
