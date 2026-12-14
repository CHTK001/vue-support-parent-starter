<template>
  <div class="dpv">
    <div class="dpv-body">
      <!-- ==================== 顶：厂商切换（置顶常驻，2026-11 改版） ==================== -->
      <header class="dpv-top">
        <div class="dpv-top__main">
          <span class="dpv-bar" />
          <span class="dpv-top__title">提供商</span>
          <span class="dpv-count">{{ vendors.length }}</span>
          <span class="dpv-top__desc">按厂商归档 AK/SK，同一厂商可按区域配多套账号</span>
          <span class="dpv-grow" />
          <span class="dpv-top__stats">
            <span class="dpv-live" />{{ enabledCount }} 启用
            <span class="dpv-sep" />
            {{ defaultCount }} 默认
            <span class="dpv-sep" />
            <span class="dpv-health" :title="healthSummaryTitle">
              <i class="dpv-health__dot is-ok" />{{ okCount }}
              <i class="dpv-health__dot is-fail" />{{ failCount }}
              <template v-if="untestedCount">
                <i class="dpv-health__dot is-idle" />{{ untestedCount }}
              </template>
            </span>
          </span>
          <ReButton icon="Timer" size="small" :show-text="true" :disabled="!vendors.length" @click="openThresholdDialog">
            离线阈值
          </ReButton>
          <ReButton
            icon="Plus"
            size="small"
            type="primary"
            :show-text="true"
            :disabled="!vendors.length"
            @click="openCreate()"
          >
            新增凭据
          </ReButton>
        </div>

        <!-- 厂商切换：顶部收敛为单个下拉（2026-11-23 定版，替代原横向胶囊条） -->
        <div class="dpv-vendorpick">
          <el-select
            v-model="credentialFilter"
            class="dpv-vendorpick__select"
            size="small"
            placeholder="全部厂商"
            :disabled="!vendors.length"
            aria-label="按厂商过滤凭据"
          >
            <ReOption label="全部厂商" value="" />
            <ReOption
              v-for="vendor in vendors"
              :key="vendor.vendor"
              :label="vendor.name"
              :value="vendor.vendor"
            >
              <span class="dpv-vendorpick__opt">
                <span class="dpv-chip__tile dpv-chip__tile--sm">{{ monogram(vendor.name) }}</span>
                <span class="dpv-vendorpick__opt-name">{{ vendor.name }}</span>
                <span class="dpv-chip__caps" :title="capabilityTitle(vendor)">
                  <i v-for="cap in CAP_ORDER" :key="cap" :class="{ 'is-on': vendor.capabilities.includes(cap) }" />
                </span>
                <span class="dpv-vendorpick__opt-meta">{{ credentialsOf(vendor.vendor).length }}</span>
              </span>
            </ReOption>
          </el-select>

          <!-- 悬停查看当前厂商的平台能力覆盖与同步效果（原胶囊条 popover 收敛到这里） -->
          <el-popover
            v-if="activeVendor"
            placement="bottom-start"
            :width="384"
            trigger="hover"
            popper-class="dpv-pop"
          >
            <template #reference>
              <button type="button" class="dpv-vendorpick__info" aria-label="当前厂商能力与同步详情">
                <ReIcon name="InfoFilled" :size="14" />
              </button>
            </template>

            <!-- 悬停 = 看当前厂商全部同步效果（按实例独立，未开启不出现） -->
            <div class="dpv-pop__body" :data-vendor-pop="activeVendor.vendor">
              <header class="dpv-pop__head">
                <span class="dpv-chip__tile">{{ monogram(activeVendor.name) }}</span>
                <b>{{ activeVendor.name }}</b>
                <span class="dpv-pop__count">{{ credentialsOf(activeVendor.vendor).length }} 套凭据</span>
              </header>

              <!-- 平台能力：厂商并集只能粗判，这里按平台摊开覆盖率与缺口 -->
              <div v-if="activeVendor.platforms.length" class="dpv-pop__plats">
                <div class="dpv-pop__plats-title">平台能力覆盖</div>
                <div v-for="platform in activeVendor.platforms" :key="platform.code" class="dpv-pop__plat">
                  <span class="dpv-pop__pname" :title="platform.name">{{ platform.name }}</span>
                  <span class="dpv-pop__pbar">
                    <i
                      :class="{ 'is-gap': briefOf(activeVendor.vendor, platform.code).todo > 0 }"
                      :style="{ width: `${briefOf(activeVendor.vendor, platform.code).coverage}%` }"
                    />
                  </span>
                  <span class="dpv-pop__ppct">{{ briefOf(activeVendor.vendor, platform.code).coverage }}%</span>
                  <span
                    class="dpv-pop__pgap"
                    :class="{ 'is-clear': !briefOf(activeVendor.vendor, platform.code).todo }"
                  >
                    {{
                      briefOf(activeVendor.vendor, platform.code).declared
                        ? briefOf(activeVendor.vendor, platform.code).todo
                          ? `${briefOf(activeVendor.vendor, platform.code).todo} 项待实现`
                          : '无缺口'
                        : '未登记'
                    }}
                  </span>
                </div>
                <button
                  type="button"
                  class="dpv-pop__more"
                  @click="openCapabilityMatrix(activeVendor.vendor)"
                >
                  查看完整能力矩阵 →
                </button>
              </div>

              <div class="dpv-pop__list">
                <div
                  v-for="item in vendorEffects(activeVendor.vendor)"
                  :key="item.key"
                  class="dpv-pop__row"
                >
                  <span class="dpv-pop__label">{{ item.label }}</span>
                  <span class="dpv-pop__value" :class="{ 'is-off': !item.on }">{{ item.value }}</span>
                </div>
              </div>
              <p class="dpv-pop__foot">每套凭据各跑各的，未开启的能力不产生任务也不产生记录。</p>
            </div>
          </el-popover>

          <p v-if="!vendors.length" class="dpv-vendors__empty">
            未发现已注册的设备厂商，请确认后端 device 模块已启用。
          </p>
        </div>
      </header>

      <!-- ==================== 右：凭据表 + 底部条 ==================== -->
      <section class="dpv-work">
        <header class="dpv-work__head">
          <span class="dpv-bar" />
          <span class="dpv-work__title">接入凭据</span>
          <span class="dpv-count">{{ filteredCredentials.length }}</span>
          <span class="dpv-grow" />
          <ReButton
            icon="Key"
            size="small"
            :show-text="true"
            tip="告警 / 门禁 / 过车 / 考勤 webhook 入站的 appKey 管理"
            @click="openAppKeys"
          >
            Webhook 密钥
          </ReButton>
          <ReButton
            icon="Grid"
            size="small"
            :show-text="true"
            tip="平台能力矩阵：按平台查看支持 / 待实现的能力位与缺口原因"
            @click="openCapabilityMatrix()"
          >
            平台能力
            <span v-if="gapPlatformCount" class="dpv-gapbadge" :title="`${gapPlatformCount} 个平台还有待实现能力`">
              {{ gapPlatformCount }}
            </span>
          </ReButton>
          <ReButton
            icon="Connection"
            size="small"
            :show-text="true"
            :disabled="!filteredCredentials.length"
            :loading="testingAll"
            tip="按当前厂商过滤逐条探测连通性（最多 50 条）"
            @click="testAllCredentials"
          >
            全部检测
          </ReButton>
          <ReButton icon="Refresh" layout="square" size="small" tip="刷新" :loading="loading" @click="refreshAll" />
          <ReButton icon="Monitor" layout="square" size="small" tip="设备台账" @click="goLedger" />
        </header>

        <ReErrorBar v-if="loadError" :message="loadError" retryText="重试" :retry-loading="loading" @retry="fetchCredentials" />

        <div class="dpv-panes">
          <div class="dpv-table-wrap">
            <ReTable
            class="dpv-table"
            table-id="device-provider-credentials"
            :data="tableRows"
            :columns="columns"
            :loading="loading"
            :pagination="true"
            :page-size="20"
            :page-sizes="[10, 20, 50, 100]"
            :toolbar="false"
            row-key="deviceCredentialId"
            :layout-table="{ fill: true }"
            :settings="{ highlightCurrentRow: true }"
            stripe
            @row-click="onRowClick"
          >
            <template #col-rowNo="{ row }">
              <span class="dpv-no">{{ rowIndexOf(row) }}</span>
            </template>

            <template #col-credential="{ row }">
              <div class="dpv-cred">
                <div class="dpv-cred__top">
                  <span class="dpv-cred__name" :title="String(row.deviceCredentialName || '')">
                    {{ row.deviceCredentialName }}
                  </span>
                  <ReTag v-if="row.deviceCredentialIsDefault" size="small" effect="plain" type="warning">默认</ReTag>
                </div>
                <div class="dpv-cred__remark">{{ row.deviceCredentialRemark || '未填写备注' }}</div>
              </div>
            </template>

            <template #col-vendor="{ row }">
              <div class="dpv-cell dpv-cell--vendor">
                <span class="dpv-chip__tile dpv-chip__tile--sm" :data-vendor="row.deviceCredentialVendor">
                  {{ monogram(vendorLabel(String(row.deviceCredentialVendor || ''))) }}
                </span>
                <span class="dpv-cell__body">
                  <span class="dpv-cell__main">{{ vendorLabel(String(row.deviceCredentialVendor || '')) }}</span>
                  <span class="dpv-cell__sub">
                    <span class="dpv-cell__plat">
                      {{
                        platformLabel(
                          String(row.deviceCredentialVendor || ''),
                          row.deviceCredentialPlatformType as string | undefined
                        )
                      }}
                    </span>
                    <span
                      v-if="briefOf(String(row.deviceCredentialVendor || ''), row.deviceCredentialPlatformType as string | undefined).declared"
                      class="dpv-cov"
                      :class="{ 'is-gap': briefOf(String(row.deviceCredentialVendor || ''), row.deviceCredentialPlatformType as string | undefined).todo > 0 }"
                      :title="coverageTitle(String(row.deviceCredentialVendor || ''), row.deviceCredentialPlatformType as string | undefined)"
                    >
                      覆盖 {{ briefOf(String(row.deviceCredentialVendor || ''), row.deviceCredentialPlatformType as string | undefined).coverage }}%
                    </span>
                  </span>
                </span>
              </div>
            </template>

            <template #col-ak="{ row }">
              <span class="dpv-mono" :title="String(row.deviceCredentialAppKey || '')">
                {{ row.deviceCredentialAppKey || '—' }}
              </span>
            </template>

            <template #col-status="{ row }">
              <ReTag :type="row.deviceCredentialEnabled ? 'success' : 'info'" size="small" effect="plain">
                {{ row.deviceCredentialEnabled ? '启用' : '停用' }}
              </ReTag>
            </template>

            <template #col-health="{ row }">
              <span class="dpv-health-cell">
                <ReTag
                  v-if="row.deviceCredentialLastTestOk == null"
                  type="info"
                  size="small"
                  effect="plain"
                >
                  未检测
                </ReTag>
                <ReTag
                  v-else
                  :type="row.deviceCredentialLastTestOk ? 'success' : 'danger'"
                  size="small"
                  effect="plain"
                >
                  {{ row.deviceCredentialLastTestOk ? '正常' : '失败' }}
                </ReTag>
                <span class="dpv-time dpv-health-cell__at">
                  {{ formatDateTime(row.deviceCredentialLastTestAt as string | undefined) }}
                </span>
              </span>
            </template>

            <template #col-lastSync="{ row }">
              <span class="dpv-lastsync">
                <template v-if="lastSyncOf(row)">
                  <ReTag
                    :type="lastSyncMeta(lastSyncOf(row)!.deviceSyncRecordStatus).tag"
                    size="small"
                    effect="plain"
                  >
                    {{ lastSyncMeta(lastSyncOf(row)!.deviceSyncRecordStatus).label }}
                  </ReTag>
                  <span class="dpv-time dpv-lastsync__meta">
                    {{ lastSyncPhaseText(lastSyncOf(row)!.deviceSyncRecordPhase) }}
                    · {{ formatDateTime(lastSyncOf(row)!.deviceSyncRecordStartedAt as string | undefined) }}
                  </span>
                </template>
                <span v-else class="dpv-time">未同步</span>
              </span>
            </template>

            <template #col-updated="{ row }">
              <span class="dpv-time">
                {{ formatDateTime(row.updateTime as string | undefined) }}
              </span>
            </template>

            <template #col-actions="{ row }">
              <span class="dpv-ops" @click.stop>
                <ReButton
                  layout="square"
                  type="primary"
                  size="small"
                  icon="Tickets"
                  tip="任务列表"
                  @click="openTaskDrawer(asCredential(row))"
                />
                <ReButton
                  layout="square"
                  type="primary"
                  size="small"
                  icon="Connection"
                  :loading="testingId === row.deviceCredentialId"
                  tip="测试连接"
                  @click="testCredential(asCredential(row))"
                />
                <ReButton
                  layout="square"
                  type="primary"
                  size="small"
                  icon="Document"
                  tip="API 目录 / 探活"
                  @click="openCatalog(asCredential(row))"
                />
                <ReButton
                  layout="square"
                  :type="row.deviceCredentialEnabled ? 'warning' : 'primary'"
                  size="small"
                  :icon="row.deviceCredentialEnabled ? 'TurnOff' : 'Open'"
                  :loading="togglingId === row.deviceCredentialId"
                  :tip="row.deviceCredentialEnabled ? '停用该凭据' : '启用该凭据'"
                  @click="toggleEnabled(asCredential(row))"
                />
                <ReButton
                  layout="square"
                  type="primary"
                  size="small"
                  icon="EditPen"
                  tip="编辑"
                  @click="openEdit(asCredential(row))"
                />
                <ReButton
                  layout="square"
                  type="danger"
                  size="small"
                  icon="Delete"
                  tip="删除"
                  @click="removeCredential(asCredential(row))"
                />
              </span>
            </template>

            <template #empty>
              <div class="dpv-ghost">
                <span class="dpv-ghost__icon"><ReIcon name="Connection" :size="20" /></span>
                <span class="dpv-ghost__title">
                  {{ credentialFilter ? '该厂商还没有接入凭据' : '还没有接入凭据' }}
                </span>
                <span class="dpv-ghost__text">
                  {{
                    credentialFilter
                      ? '同一厂商可以配置多套账号，按区域分别同步设备与组织。'
                      : '登记厂商平台的 AK/SK 后，就能同步设备、组织与通道。'
                  }}
                </span>
                <ReButton
                  icon="Plus"
                  size="small"
                  type="primary"
                  :show-text="true"
                  :disabled="!vendors.length"
                  @click="openCreate(credentialFilter || undefined)"
                >
                  新增凭据
                </ReButton>
              </div>
            </template>
          </ReTable>
        </div>

        <footer class="dpv-foot">
          <template v-if="activeCredential">
            <span class="dpv-foot__name" :title="activeCredential.deviceCredentialName">
              {{ activeCredential.deviceCredentialName }}
            </span>
            <ReTag v-if="activeCredential.deviceCredentialIsDefault" size="small" effect="plain" type="warning">默认</ReTag>
            <ReTag :type="activeCredential.deviceCredentialEnabled ? 'success' : 'info'" size="small" effect="plain">
              {{ activeCredential.deviceCredentialEnabled ? '启用' : '停用' }}
            </ReTag>
            <span class="dpv-foot__sep" />
            <span class="dpv-foot__item">
              <span class="dpv-foot__k">AK</span>
              <span class="dpv-mono">{{ activeCredential.deviceCredentialAppKey || '—' }}</span>
            </span>
            <span class="dpv-foot__item">
              <span class="dpv-foot__k">SK</span>
              <span class="dpv-mono">{{ secretText(activeCredential) }}</span>
            </span>
            <span class="dpv-foot__item dpv-foot__item--url">
              <span class="dpv-foot__k">Base URL</span>
              <span class="dpv-mono">{{ activeCredential.deviceCredentialBaseUrl || '平台默认' }}</span>
            </span>
            <span class="dpv-foot__item">
              <span class="dpv-foot__k">阈值</span>
              <span>{{ activeCredential.deviceCredentialOfflineThreshold ?? '—' }} 秒</span>
            </span>
            <span class="dpv-grow" />
            <!-- 底部动作条：全部收成同一套「小方形图标按钮 + tip」，
                 与凭据行的操作列同款；不再混用文字按钮和方形按钮。 -->
            <span class="dpv-foot__tools">
              <ReButton
                v-if="syncEntry.device"
                layout="square"
                size="small"
                icon="Refresh"
                :loading="credSyncLoading('device')"
                tip="同步设备"
                @click="syncCredential('device')"
              />
              <ReButton
                v-if="syncEntry.org"
                layout="square"
                size="small"
                icon="Grid"
                :loading="credSyncLoading('org')"
                tip="同步组织"
                @click="syncCredential('org')"
              />
              <ReButton
                v-if="syncEntry.person"
                layout="square"
                size="small"
                icon="User"
                :loading="credSyncLoading('person')"
                tip="同步人员"
                @click="syncCredential('person')"
              />
              <span class="dpv-foot__tools-sep" />
              <ReButton
                layout="square"
                size="small"
                icon="Connection"
                :loading="testingId === activeCredential.deviceCredentialId"
                tip="测试连接"
                @click="testCredential(activeCredential)"
              />
              <ReButton
                layout="square"
                size="small"
                icon="EditPen"
                tip="编辑凭据"
                @click="openEdit(activeCredential)"
              />
              <ReButton
                layout="square"
                size="small"
                icon="Setting"
                tip="编辑能力"
                @click="openCapability(activeCredential)"
              />
              <ReButton
                layout="square"
                size="small"
                icon="Plus"
                tip="新增凭据（沿用当前厂商）"
                @click="openCreate(activeCredential.deviceCredentialVendor)"
              />
            </span>
          </template>

          <template v-else>
            <span class="dpv-foot__name">共 {{ credentials.length }} 套凭据</span>
            <span class="dpv-foot__sep" />
            <span class="dpv-foot__item">启用 {{ enabledCount }}</span>
            <span class="dpv-foot__item">默认 {{ defaultCount }}</span>
            <span class="dpv-foot__item">厂商 {{ vendors.length }}</span>
            <span class="dpv-grow" />
            <span class="dpv-foot__hint">点选一条凭据，在这里查看 AK / SK / Base URL 与阈值</span>
            <ReButton icon="Plus" size="small" :show-text="true" type="primary" @click="openCreate()">
              新增凭据
            </ReButton>
          </template>
        </footer>
        </div>
      </section>
    </div>

    <!-- ==================== 凭据表单 ==================== -->
    <ReDialog
      v-model="dialogVisible"
      :title="editingCredentialId ? '编辑凭据' : '新增凭据'"
      width="640px"
      destroy-on-close
    >
      <!-- 四段式：选厂商 → 账号凭据 → 能力 → 任务（2026-11 改版） -->
      <ol class="dpv-steps" aria-label="凭据步骤">
        <li
          v-for="(step, i) in STEPS"
          :key="step.key"
          class="dpv-step"
          :class="{ 'is-active': stepIndex === i, 'is-done': stepIndex > i }"
          :data-step="i + 1"
        >
          <span class="dpv-step__idx">{{ i + 1 }}</span>
          <span class="dpv-step__label">{{ step.label }}</span>
        </li>
      </ol>

      <el-form :model="form" label-position="top" class="dpv-form">
        <!-- 第 1 段：厂商 / 平台 / 名称 —— 先定"接的是谁"，后面字段才有意义 -->
        <div v-show="stepIndex === 0" class="dpv-step-pane" data-pane="vendor">
        <div class="dpv-form__grid">
          <ReFormItem label="厂商" required>
            <el-select v-model="form.deviceCredentialVendor" class="dpv-w" placeholder="选择厂商" @change="onVendorChange">
              <ReOption
                v-for="vendor in vendors"
                :key="vendor.vendor"
                :label="vendor.name"
                :value="vendor.vendor"
              />
            </el-select>
          </ReFormItem>
          <ReFormItem label="平台">
            <el-select
              v-model="form.deviceCredentialPlatformType"
              class="dpv-w"
              placeholder="SDK 直连"
              @change="onPlatformChange"
            >
              <ReOption
                v-for="platform in currentPlatforms"
                :key="platform.code"
                :label="platform.name"
                :value="platform.code"
              />
            </el-select>
          </ReFormItem>
        </div>

        <ReFormItem label="凭据名称" required>
          <el-input v-model="form.deviceCredentialName" maxlength="64" placeholder="例如：华东区域主账号" @keyup.enter="submit" />
        </ReFormItem>
        </div>

        <!-- 第 2 段：账号凭据（字段由厂商描述符驱动） -->
        <div v-show="stepIndex === 1" class="dpv-step-pane" data-pane="secret">
        <div class="dpv-form__grid">
          <ReFormItem
            v-for="field in currentCredentialFields"
            :key="field.key"
            :label="field.label"
            :required="fieldFormRequired(field)"
          >
            <!-- 密钥字段：掩码与「修改 / 取消」都收在输入框内（2026-11-07 反馈：按钮不要挂在框外）。
                 编辑态直接显示后端回传的掩码，不留空：空框会被当成「值丢了」。要换值再点框内的「修改」。 -->
            <div v-if="secretReadonly(field)" class="dpv-secret">
              <el-input
                :model-value="secretMaskText(field)"
                readonly
                class="dpv-w dpv-secret__mask"
                title="出于安全只显示掩码，点框内「修改」可填写新值"
              >
                <template #suffix>
                  <span class="dpv-secret__tag">已配置</span>
                  <button type="button" class="dpv-secret__act" @mousedown.prevent @click="startSecretEdit(field)">
                    修改
                  </button>
                </template>
              </el-input>
            </div>
            <div v-else class="dpv-secret">
              <el-input
                :model-value="fieldFormValue(field)"
                @update:model-value="(v: string) => form[fieldFormKey(field)] = v"
                :type="field.secret ? 'password' : 'text'"
                :show-password="field.secret"
                :maxlength="256"
                :placeholder="fieldPlaceholder(field)"
                @keyup.enter="submit"
                :class="['dpv-w', { 'dpv-secret__edit': field.secret && editingCredentialId }]"
              >
                <template v-if="field.secret && editingCredentialId" #suffix>
                  <button type="button" class="dpv-secret__act is-cancel" @mousedown.prevent @click="cancelSecretEdit(field)">
                    取消
                  </button>
                </template>
              </el-input>
            </div>
          </ReFormItem>
        </div>
        <p class="dpv-form__hint">凭证由后端加密存储，接口不回传明文，编辑时显示的是掩码；点「修改」填写新值才会覆盖。字段由厂商描述符（credentialFields）驱动，新增厂商无需改前端。</p>

        <ReFormItem v-if="isBaseUrlEditable" label="Base URL">
          <el-input v-model="form.deviceCredentialBaseUrl" maxlength="255" placeholder="留空使用平台默认地址" />
        </ReFormItem>
        <p v-else class="dpv-form__hint">平台地址固定（官方网关），无需填写；综合安防（私有部署）、ISUP、GB28181 可自定义网关地址。</p>
        </div>

        <!-- 第 3 段：能力（04 配方 · 先选配方，再逐项微调） -->
        <div v-show="stepIndex === 2" class="dpv-step-pane" data-pane="capability">
          <div class="cap-recipes">
            <button
              v-for="recipe in CAP_RECIPES"
              :key="recipe.key"
              type="button"
              class="cap-recipe"
              :class="{ 'is-on': activeRecipe === recipe.key }"
              :data-recipe="recipe.key"
              @click="applyRecipe(recipe.key)"
            >
              <span class="cap-recipe__name">{{ recipe.name }}</span>
              <span class="cap-recipe__desc">{{ recipe.desc }}</span>
              <span class="cap-recipe__chips">
                <span v-for="cap in recipe.caps" :key="cap" class="cap-chip">{{ recipeCapLabel(cap) }}</span>
              </span>
            </button>
          </div>

          <ul class="cap-list">
            <li
              v-for="cap in CAP_ROWS"
              :key="cap.key"
              class="cap-row"
              :class="{ 'is-off': !capSupported(cap.key) }"
              :data-cap="cap.key"
            >
              <el-switch
                v-if="cap.enabledKey"
                :model-value="capEnabled(cap.key)"
                size="small"
                :disabled="!capSupported(cap.key)"
                @update:model-value="(value: string | number | boolean) => setCapability(cap.key, Boolean(value))"
              />
              <!-- 门禁记录抽取是全局时间轮任务（按全部凭据扫最近 10 分钟），
                   不属于单套凭据，因此不给开关，避免出现「拨了也不生效」的假开关 -->
              <span
                v-else
                class="cap-row__global"
                title="全局任务：由全局时间轮按 10 分钟时间窗抽取，不挂在单套凭据上"
              >
                全局
              </span>
              <span class="cap-row__text">
                <span class="cap-row__name">{{ cap.name }}</span>
                <span class="cap-row__desc">{{ cap.desc }}</span>
              </span>
              <span
                v-if="!capSupported(cap.key)"
                class="cap-row__na"
                :title="capabilityGapNote(cap)"
              >
                {{ capabilityGapNote(cap) }}
              </span>
              <code v-else class="cap-row__code">{{ cap.code }}</code>
            </li>
          </ul>

          <p class="cap-count">{{ enabledCapCount }} / {{ supportedCapCount }} 项能力已开启</p>
        </div>

        <!-- 第 4 段：任务（只列已开启的能力；圆圈倒计时是这一版的身份） -->
        <div v-show="stepIndex === 3" class="dpv-step-pane" data-pane="tasks">
          <div class="task-policy">
            <span class="task-policy__label">离线阈值</span>
            <el-input-number
              v-model="form.deviceCredentialOfflineThreshold"
              :min="5"
              :max="86400"
              :step="5"
              size="small"
              controls-position="right"
              class="task-policy__num"
            />
            <span class="task-policy__unit">秒</span>
            <span class="task-policy__sep" />
            <el-checkbox v-model="form.deviceCredentialIsDefault">设为厂商默认</el-checkbox>
            <el-checkbox v-model="form.deviceCredentialEnabled">启用</el-checkbox>
          </div>

          <div v-if="taskCards.length" class="task-grid">
            <article
              v-for="task in taskCards"
              :key="task.key"
              class="task-card"
              :class="{ 'is-running': task.running }"
              :data-task="task.key"
            >
              <div
                class="task-card__dial"
                :class="{ 'is-due': task.progress >= 1, 'is-idle': !task.hasRun }"
                :data-progress="task.progress.toFixed(2)"
                role="img"
                :aria-label="`${task.name} 间隔 ${task.interval} 秒`"
              >
                <svg class="task-card__svg" viewBox="0 0 96 96" aria-hidden="true">
                  <circle class="task-card__track" cx="48" cy="48" r="40" />
                  <circle
                    class="task-card__bar"
                    cx="48"
                    cy="48"
                    r="40"
                    :stroke-dasharray="DIAL_CIRC"
                    :stroke-dashoffset="taskOffset(task)"
                  />
                </svg>
                <span class="task-card__center">
                  <b>{{ task.interval }}</b>
                  <span class="task-card__unit">秒</span>
                </span>
              </div>

              <h4 class="task-card__name">{{ task.name }}</h4>
              <code class="task-card__code" :title="task.code">{{ task.code }}</code>

              <div class="task-card__step">
                <button type="button" class="task-step__btn" aria-label="减少间隔" @click="bumpInterval(task.key, -10)">−</button>
                <input
                  class="task-step__input"
                  type="number"
                  min="1"
                  max="86400"
                  :value="task.interval"
                  @change="onIntervalInput(task.key, ($event.target as HTMLInputElement).value)"
                />
                <button type="button" class="task-step__btn" aria-label="增加间隔" @click="bumpInterval(task.key, 10)">+</button>
              </div>

              <button
                type="button"
                class="task-card__run"
                :disabled="!editingCredentialId || task.running"
                :title="editingCredentialId ? '立即执行一次' : '保存后即可立即执行'"
                @click="runTaskNow(task)"
              >
                {{ task.running ? '执行中…' : '立即执行' }}
              </button>
              <span class="task-card__hint">{{ task.lastText }}</span>
            </article>
          </div>

          <p v-if="offTaskNames.length" class="task-note">
            未开启或不支持：{{ offTaskNames.join('、') }}。这些能力没有任务配置，也不会产生同步记录。
            <button type="button" class="task-note__link" @click="stepIndex = 2">去第 3 步调整</button>
          </p>

          <ReFormItem label="备注">
            <el-input
              v-model="form.deviceCredentialRemark"
              type="textarea"
              :rows="2"
              maxlength="255"
              show-word-limit
              placeholder="选填，例如使用范围"
            />
          </ReFormItem>
        </div>
      </el-form>

      <template #footer>
        <div class="dpv-wiz-foot">
          <span class="dpv-wiz-foot__step">第 {{ stepIndex + 1 }} / {{ STEPS.length }} 段 · {{ STEPS[stepIndex].label }}</span>
          <span class="dpv-grow" />
          <ReButton @click="dialogVisible = false">取消</ReButton>
          <ReButton v-if="stepIndex > 0" @click="stepIndex -= 1">上一步</ReButton>
          <ReButton v-if="stepIndex < STEPS.length - 1" type="primary" @click="nextStep">下一步</ReButton>
          <ReButton v-else type="primary" :loading="submitting" @click="submit">
            {{ editingCredentialId ? '保存' : '创建' }}
          </ReButton>
        </div>
      </template>
    </ReDialog>

    <!-- ==================== 厂商任务抽屉（行操作「任务列表」） ==================== -->
    <ReDrawer v-model="taskDrawerVisible" :title="taskDrawerTitle" size="780px" footer-hidden>
      <ReVendorTaskPanel
        v-if="taskDrawerVendor"
        :vendors="vendors"
        :credentials="credentials"
        :vendor="taskDrawerVendor"
      />
    </ReDrawer>

    <!-- ==================== 平台能力矩阵抽屉 ==================== -->
    <ReDrawer v-model="capabilityVisible" title="平台能力矩阵" size="1040px" footer-hidden>
      <div v-if="capabilityLoading" class="dpv-cap-loading">
        <span class="dpv-cap-loading__bar" />
        正在读取平台能力矩阵…
      </div>
      <RePlatformCapabilityPanel
        v-else
        :vendors="vendors"
        :matrix="capabilityMatrix"
        :dictionary="capabilityDictionary"
        :focus-vendor="capabilityFocusVendor"
        @create="onCapabilityCreate"
      />
    </ReDrawer>

    <!-- ==================== Webhook appKey 管理抽屉 ==================== -->
    <ReDrawer v-model="appKeyVisible" title="Webhook 密钥（appKey）" size="760px" footer-hidden>
      <div class="dpv-appkey">
        <p class="dpv-appkey__desc">
          第三方系统推送门禁 / 告警 / 过车 / 考勤 webhook 时，用 appKey + secret 做入站鉴权；
          secret 只在创建时显示一次，请妥善保存。
        </p>
        <div class="dpv-appkey__ops">
          <ReButton icon="Plus" size="small" type="primary" :show-text="true" @click="openAppKeyCreate">
            新建 appKey
          </ReButton>
          <span class="dpv-grow" />
          <ReButton icon="Refresh" layout="square" size="small" tip="刷新" :loading="appKeyLoading" @click="loadAppKeys" />
        </div>

        <div v-if="appKeyLoading && !appKeys.length" class="dpv-appkey__empty">加载中…</div>
        <div v-else-if="!appKeys.length" class="dpv-appkey__empty">还没有 appKey，点「新建 appKey」创建一个。</div>
        <table v-else class="dpv-appkey__table">
          <thead>
            <tr>
              <th>名称</th>
              <th>appKey</th>
              <th>允许主题</th>
              <th>状态</th>
              <th>过期时间</th>
              <th>最近使用</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in appKeys" :key="item.id">
              <td class="dpv-appkey__name">{{ item.name }}</td>
              <td><code class="dpv-appkey__code">{{ item.appKey }}</code></td>
              <td class="dpv-appkey__scopes">{{ scopeLabel(item.scopes) }}</td>
              <td>
                <span class="dpv-appkey__state" :class="item.enabled ? 'is-on' : 'is-off'">
                  {{ item.enabled ? '启用' : '停用' }}
                </span>
              </td>
              <td>{{ item.expiresAt ? formatDateTime(item.expiresAt) : '永久' }}</td>
              <td>{{ item.lastUsedAt ? formatDateTime(item.lastUsedAt) : '—' }}</td>
              <td>
                <ReButton
                  v-if="item.enabled"
                  layout="square"
                  icon="CirclePause"
                  tip="停用"
                  @click="disableAppKey(item)"
                />
                <ReButton
                  v-else
                  layout="square"
                  icon="Play"
                  tip="启用"
                  @click="enableAppKey(item)"
                />
                <ReButton
                  layout="square"
                  type="danger"
                  icon="Delete"
                  tip="删除"
                  class="dpv-appkey__del"
                  @click="removeAppKey(item)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </ReDrawer>

    <!-- ==================== 新建 appKey 弹窗（secret 仅此一次） ==================== -->
    <ReDialog v-model="appKeyCreateVisible" title="新建 Webhook appKey" width="540px">
      <el-form label-width="96px">
        <ReFormItem label="名称" required>
          <el-input
            v-model="appKeyForm.name"
            maxlength="64"
            show-word-limit
            placeholder="例如：门禁推送-东门（同时作为推送数据来源名）"
          />
        </ReFormItem>
        <ReFormItem label="允许主题">
          <el-checkbox-group v-model="appKeyForm.scopeList">
            <el-checkbox value="access">门禁</el-checkbox>
            <el-checkbox value="alarm">告警</el-checkbox>
            <el-checkbox value="vehicle">过车</el-checkbox>
            <el-checkbox value="attendance">考勤</el-checkbox>
          </el-checkbox-group>
        </ReFormItem>
        <ReFormItem label="过期时间">
          <ReDatePicker
            v-model="appKeyForm.expiresAt"
            type="datetime"
            placeholder="留空表示永久有效"
            format="YYYY-MM-DD HH:mm:ss"
            value-format="YYYY-MM-DD HH:mm:ss"
          />
        </ReFormItem>
      </el-form>

      <div v-if="createdAppKey" class="dpv-appkey__secret">
        <p class="dpv-appkey__secret-title">创建成功，secret 只显示这一次，请立即保存：</p>
        <div class="dpv-appkey__secret-row">
          <code>{{ createdAppKey.secret }}</code>
          <ReButton icon="CopyDocument" size="small" :show-text="true" @click="copySecret">复制</ReButton>
        </div>
        <p class="dpv-appkey__secret-key">appKey：<code>{{ createdAppKey.appKey }}</code></p>
      </div>

      <template #footer>
        <div class="dpv-wiz-foot">
          <span class="dpv-grow" />
          <ReButton @click="appKeyCreateVisible = false">关闭</ReButton>
          <ReButton v-if="!createdAppKey" type="primary" :loading="appKeyCreating" @click="submitAppKeyCreate">
            创建
          </ReButton>
        </div>
      </template>
    </ReDialog>

    <!-- 厂商离线检测阈值：按厂商统一调整（设备级可在设备详情页单独覆盖） -->
    <ReDialog v-model="thresholdVisible" title="离线检测阈值（按厂商）" width="480px">
      <div class="dpv-threshold">
        <p class="dpv-threshold__hint">设备超过该秒数无心跳即按离线处理，后端实际生效区间为 30 ~ 3600 秒；单个设备可在设备详情页另行覆盖。</p>
        <div v-for="vendor in vendors" :key="vendor.vendor" class="dpv-threshold__row">
          <span class="dpv-threshold__name">{{ vendor.name }}</span>
          <el-input-number
            v-model="thresholdDrafts[vendor.vendor]"
            :min="30"
            :max="3600"
            :step="30"
            step-strictly
            size="small"
          />
          <span class="dpv-threshold__unit">秒</span>
        </div>
      </div>
      <template #footer>
        <div class="dpv-wiz-foot">
          <span class="dpv-grow" />
          <ReButton @click="thresholdVisible = false">取消</ReButton>
          <ReButton type="primary" :loading="thresholdSaving" @click="saveThresholds">保存</ReButton>
        </div>
      </template>
    </ReDialog>

    <!-- 平台接口目录 / 探活：按凭据查看平台开放接口清单，做只读探活与调试调用 -->
    <el-dialog
      v-model="catalogVisible"
      :title="`平台接口目录${catalogCred?.deviceCredentialName ? ' · ' + catalogCred.deviceCredentialName : ''}`"
      width="920px"
      top="6vh"
      append-to-body
    >
      <div v-loading="catalogLoading" class="dpv-catalog">
        <template v-if="catalog">
          <div class="dpv-catalog__meta">
            <ReTag size="small" effect="plain">{{ catalog.platform }}</ReTag>
            <span class="dpv-catalog__sdk">{{ catalog.officialSdk }} · API v{{ catalog.apiVersion }}</span>
            <ReTag size="small" :type="catalog.verified ? 'success' : 'warning'" effect="plain">
              {{ catalog.verified ? '已实测核验' : '按官方文档登记' }}
            </ReTag>
            <span class="dpv-catalog__total">共 {{ catalog.total }} 个接口</span>
            <a v-if="catalog.docUrl" class="dpv-catalog__doc" :href="catalog.docUrl" target="_blank" rel="noopener">
              官方文档 ↗
            </a>
          </div>
          <div class="dpv-catalog__ops">
            <el-select v-model="catalogDomain" size="small" style="width: 170px" placeholder="全部能力域" clearable>
              <ReOption v-for="d in catalogDomains" :key="d" :label="`${d}（${catalog.domains[d] ?? 0}）`" :value="d" />
            </el-select>
            <el-input
              v-model="invokeParamsText"
              size="small"
              style="width: 280px"
              placeholder="调试参数 JSON，如 {&quot;pageNo&quot;:1}"
              clearable
            />
            <ReButton size="small" type="primary" :loading="probing" @click="runProbe">只读接口探活</ReButton>
          </div>
          <ReTable
            :data="catalogApiRows"
            :columns="catalogColumns"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 430 }"
            :settings="{ border: true, size: 'small' }"
            row-key="code"
            table-id="device-platform-api-catalog"
            empty-text="暂无接口"
          >
            <template #col-probe="{ row }">
              <span
                v-if="probeMap[String(row.code)]"
                class="dpv-catalog__probe"
                :class="probeMap[String(row.code)].ok ? 'is-ok' : 'is-bad'"
              >
                {{
                  probeMap[String(row.code)].ok
                    ? probeMap[String(row.code)].empty
                      ? '通·无数据'
                      : '可用'
                    : '失败'
                }}
                · {{ probeMap[String(row.code)].elapsedMs }}ms
              </span>
              <span v-else class="dpv-catalog__probe is-idle">未探测</span>
            </template>
            <template #col-actions="{ row }">
              <ReButton layout="square" size="small" type="primary" icon="Tools" tip="调试" :loading="invokingCode === String(row.code)" @click="invokeApi(row as unknown as PlatformApiSpec)" />
            </template>
          </ReTable>
          <p class="dpv-catalog__hint">探活只打只读接口（查询 / 列表类），写操作接口不探测，避免产生副作用；调试调用按填写的参数透传执行一次。</p>
        </template>
      </div>
      <template #footer>
        <ReButton @click="catalogVisible = false">关闭</ReButton>
      </template>
    </el-dialog>

    <!-- 调试调用原始返回 -->
    <el-dialog v-model="invokeResultVisible" title="调试调用返回" width="640px" append-to-body>
      <pre class="dpv-catalog__raw">{{ invokeResult || '（空返回）' }}</pre>
      <template #footer>
        <ReButton @click="invokeResultVisible = false">关闭</ReButton>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 提供商配置（Deck 布局，对齐设备资产页）
 *
 * 左侧厂商导轨按厂商归档凭据，右侧 ReTable 列出接入凭据；底部常驻条展示
 * 选中凭据的 AK / SK / Base URL / 阈值，并就近提供「测试连接 / 编辑」。
 *
 * 交互约定：
 *   - 点厂商只切换过滤（点「全部厂商」清空），不重新请求；
 *   - 点凭据行只选中，底部条跟随；每行仍有测试 / 编辑 / 删除；
 *   - 厂商能力用 12 点阵表示（设备 / 通道 / 视频 / 录像 / 云台 / 事件 / 门禁 / 组织 / 人员 / 抓图 / 指标 / 停车），
 *     悬停有完整清单与「按平台」的能力覆盖率（厂商并集只能粗判）；
 *
 * 数据仍是一次性全量拉取 + 前端过滤：厂商数、凭据数、启用 / 默认计数在过滤态下
 * 也必须稳定，交给后端过滤会让左栏统计随筛选跳变。
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import ReDialog from '@repo/ui/re-dialog'
import ReDrawer from '@repo/ui/re-drawer'
import ReErrorBar from '@repo/ui/re-error-bar'
import ReIcon from '@repo/ui/re-icon'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'
import ReTag from '@repo/ui/re-tag'
import RePlatformCapabilityPanel from '../components/RePlatformCapabilityPanel.vue'
import ReVendorTaskPanel from '../components/ReVendorTaskPanel.vue'

import { deviceApi } from '../api/deviceApi'
import { formatDateTime } from '../utils/deviceFormat'
import { ReOption, ReFormItem } from '@repo/ui/re-kit'
import ReDatePicker from '@repo/ui/re-date-picker'
import type {
  CapabilityCell,
  CredentialFieldDescriptor,
  DeviceCapability,
  DeviceSyncRecord,
  DeviceVendorDescriptor,
  PlatformApiCatalog,
  PlatformApiProbeResult,
  PlatformApiSpec,
  PlatformCapabilityMatrix,
  ProviderCredential,
  SyncResult,
  WebhookAppKey
} from '../types/device'

const router = useRouter()

/** 能力固定顺序：厂商胶囊点阵的列位与 tooltip 文案都按它来；共 12 位（6×2 点阵） */
const CAP_ORDER: DeviceCapability[] = [
  'DEVICE',
  'CHANNEL',
  'MEDIA',
  'RECORD',
  'PTZ',
  'EVENT',
  'ACCESS',
  'ORG',
  'PERSON',
  'CAPTURE',
  'METRIC',
  'PARKING'
]

const vendors = ref<DeviceVendorDescriptor[]>([])
/** 全量凭据（不再带 vendor 查参，过滤在前端做，统计才稳定） */
const credentials = ref<ProviderCredential[]>([])
const credentialFilter = ref('')
const loading = ref(false)
/** 接入凭据加载失败文案（空串表示正常）；失败时常驻错误条而非只弹 toast 后清空 */
const loadError = ref('')

/* ==================== 平台能力矩阵（平台 × 能力位，四态） ==================== */
/** 能力矩阵抽屉：从顶部工具条打开，或从某个厂商的胶囊进入时预选该厂商 */
const capabilityVisible = ref(false)
const capabilityFocusVendor = ref('')
const capabilityLoading = ref(false)
/** 平台标识（vendor.platform）→ 能力矩阵 */
const capabilityMatrix = ref<Record<string, PlatformCapabilityMatrix>>({})
/** 能力位字典（后端给编码 + 展示名） */
const capabilityDictionary = ref<Array<{ code: DeviceCapability; name: string }>>([])

const dialogVisible = ref(false)
const submitting = ref(false)
const testingId = ref('')
const editingCredentialId = ref('')

/** 任务抽屉：按行操作打开，只显示该厂商自己的任务 */
const taskDrawerVisible = ref(false)
const taskDrawerVendor = ref('')
const taskDrawerTitle = computed(() => {
  const name = vendors.value.find((item) => item.vendor === taskDrawerVendor.value)?.name
  return name ? `「${name}」任务列表` : '任务列表'
})

/**
 * 新增 / 编辑凭据的四段式步骤（2026-11 改版）。
 *
 * <p>第 3 段定「这台实例开哪些能力」，第 4 段只为已开启的能力配任务；
 * 没开启的能力不生成任务配置，也不产生同步记录。</p>
 */
const STEPS = [
  { key: 'vendor', label: '厂商与平台' },
  { key: 'secret', label: '账号凭据' },
  { key: 'capability', label: '能力' },
  { key: 'tasks', label: '任务' }
] as const

/** 当前段位（0 起），打开弹窗时回到第 1 段 */
const stepIndex = ref(0)

/** 底部条跟随的凭据 */
const activeCredentialId = ref('')

/** 凭据表单：描述符字段通过索引签名回填到同一 object 里 */
interface FormPayload extends ProviderCredential {
  [key: string]: unknown
}

const form = reactive<FormPayload>({
  deviceCredentialVendor: '',
  deviceCredentialPlatformType: '',
  deviceCredentialName: '',
  deviceCredentialAppKey: '',
  deviceCredentialAppSecret: '',
  deviceCredentialBaseUrl: '',
  deviceCredentialProductCode: '',
  deviceCredentialProjectId: '',
  deviceCredentialGroupNo: '',
  deviceCredentialOfflineThreshold: 60,
  deviceCredentialIsDefault: false,
  deviceCredentialEnabled: true,
  deviceCredentialOfflineDetectEnabled: false,
  deviceCredentialOfflineDetectInterval: 30,
  deviceCredentialEventPollEnabled: false,
  deviceCredentialEventPollInterval: 60,
  deviceCredentialDeviceSyncEnabled: false,
  deviceCredentialDeviceSyncInterval: 300,
  deviceCredentialOrgSyncEnabled: false,
  deviceCredentialOrgSyncInterval: 600,
  deviceCredentialMetricCollectEnabled: false,
  deviceCredentialMetricCollectInterval: 60,
  deviceCredentialRemark: ''
})

/* ==================== 能力（第 3 段） ==================== */
/** 能力行：开关绑定的表单字段 + 依托的厂商能力位 + 任务名前缀 */
type CapKey = 'offline' | 'event' | 'deviceSync' | 'orgSync' | 'metric' | 'access'

interface CapRow {
  key: CapKey
  name: string
  desc: string
  capability: DeviceCapability
  code: string
  enabledKey?: keyof FormPayload
  intervalKey?: keyof FormPayload
  taskPrefix?: string
  defaultInterval?: number
}

const CAP_ROWS: CapRow[] = [
  {
    key: 'offline',
    name: '在离线检测',
    desc: '按间隔探测设备连通性，掉线即标记离线并尝试重连。',
    capability: 'DEVICE',
    code: 'DEVICE',
    enabledKey: 'deviceCredentialOfflineDetectEnabled',
    intervalKey: 'deviceCredentialOfflineDetectInterval',
    taskPrefix: 'offlineDetect',
    defaultInterval: 30
  },
  {
    key: 'event',
    name: '事件轮询',
    desc: '从厂商会话拉取移动侦测、报警等事件并落库。',
    capability: 'EVENT',
    code: 'EVENT',
    enabledKey: 'deviceCredentialEventPollEnabled',
    intervalKey: 'deviceCredentialEventPollInterval',
    taskPrefix: 'eventPoll',
    defaultInterval: 60
  },
  {
    key: 'deviceSync',
    name: '设备同步',
    desc: '拉取厂商设备目录，按外部 ID 幂等写入设备台账。',
    capability: 'DEVICE',
    code: 'DEVICE',
    enabledKey: 'deviceCredentialDeviceSyncEnabled',
    intervalKey: 'deviceCredentialDeviceSyncInterval',
    taskPrefix: 'deviceSync',
    defaultInterval: 300
  },
  {
    key: 'orgSync',
    name: '组织同步',
    desc: '拉取厂商组织树与人员，落到组织与人员表。',
    capability: 'ORG',
    code: 'ORG',
    enabledKey: 'deviceCredentialOrgSyncEnabled',
    intervalKey: 'deviceCredentialOrgSyncInterval',
    taskPrefix: 'orgSync',
    defaultInterval: 600
  },
  {
    key: 'metric',
    name: '环境指标采集',
    desc: '按间隔读取气象站/传感器节点，更新最新指标快照。',
    capability: 'METRIC',
    code: 'METRIC',
    enabledKey: 'deviceCredentialMetricCollectEnabled',
    intervalKey: 'deviceCredentialMetricCollectInterval',
    taskPrefix: 'metricCollect',
    defaultInterval: 60
  },
  {
    key: 'access',
    name: '门禁记录抽取',
    desc: '按时间窗抽取门禁出入记录，补进门禁记录台账。',
    capability: 'ACCESS',
    code: 'ACCESS'
  }
]

/** 预设配方：先选一个常见组合，再逐项微调 */
const CAP_RECIPES: Array<{ key: string; name: string; desc: string; caps: CapKey[] }> = [
  { key: 'basic', name: '基础台账', desc: '只把设备接进来，并保持在线状态。', caps: ['offline', 'deviceSync'] },
  { key: 'org', name: '台账 + 组织', desc: '设备与组织一起同步，人员挂到组织下。', caps: ['offline', 'deviceSync', 'orgSync'] },
  { key: 'full', name: '全量巡检', desc: '设备、组织、事件一起跑，适合值守场景。', caps: ['offline', 'event', 'deviceSync', 'orgSync'] },
  { key: 'climate', name: '气象采集', desc: '气象/传感器设备按间隔采集环境指标。', caps: ['offline', 'deviceSync', 'metric'] }
]

const DIAL_CIRC = 2 * Math.PI * 40

/** 当前平台是否具备某能力位（不具备的开关置灰，且不生成任务） */
function capSupported(key: CapKey): boolean {
  const row = CAP_ROWS.find((item) => item.key === key)
  if (!row) return false
  return platformCapabilities.value.includes(row.capability)
}

/**
 * 能力不可用的原因，直接取能力矩阵的 note。
 *
 * <p>比「当前平台未开通X接口」有用：能说清是官方没有（云睿无视频套件）、
 * 还是接口存在但字段未取证。矩阵还没加载时退回通用文案。</p>
 *
 * @param row 能力行
 * @returns 展示文案
 */
function capabilityGapNote(row: CapRow): string {
  const vendor = form.deviceCredentialVendor
  const platform = form.deviceCredentialPlatformType
  const cell: CapabilityCell | undefined =
    vendor && platform ? capabilityMatrix.value[`${vendor}.${platform}`]?.cells?.[row.capability] : undefined
  if (cell && (cell.support === 'TODO' || cell.support === 'NO') && cell.note) return cell.note
  return `当前平台未开放${row.name}接口`
}

/** 能力开关的当前值 */
function capEnabled(key: CapKey): boolean {
  const row = CAP_ROWS.find((item) => item.key === key)
  if (!row?.enabledKey) return false
  return Boolean(form[row.enabledKey])
}

/** 点开关：不支持的能力不允许开；开启时把间隔补成该能力的默认值 */
function setCapability(key: CapKey, value: boolean): void {
  const row = CAP_ROWS.find((item) => item.key === key)
  if (!row?.enabledKey || !capSupported(key)) return
  form[row.enabledKey] = value
  if (value && row.intervalKey && row.defaultInterval) {
    const current = Number(form[row.intervalKey] || 0)
    if (!Number.isFinite(current) || current <= 0) form[row.intervalKey] = row.defaultInterval
  }
}

/** 当前配方（开关集合与某个预设完全一致时高亮） */
const activeRecipe = computed<string>(() => {
  const enabled = new Set(CAP_ROWS.filter((row) => capEnabled(row.key)).map((row) => row.key))
  const hit = CAP_RECIPES.find(
    (recipe) => recipe.caps.length === enabled.size && recipe.caps.every((key) => enabled.has(key))
  )
  return hit?.key || ''
})

/** 套用配方：只动当前厂商支持的能力，避免把不支持的能力打开 */
function applyRecipe(key: string): void {
  const recipe = CAP_RECIPES.find((item) => item.key === key)
  if (!recipe) return
  for (const row of CAP_ROWS) {
    if (!row.enabledKey) continue
    const shouldOn = recipe.caps.includes(row.key) && capSupported(row.key)
    form[row.enabledKey] = shouldOn
    if (shouldOn && row.intervalKey && row.defaultInterval) {
      const current = Number(form[row.intervalKey] || 0)
      if (!Number.isFinite(current) || current <= 0) form[row.intervalKey] = row.defaultInterval
    }
  }
}

function recipeCapLabel(key: CapKey): string {
  return CAP_ROWS.find((item) => item.key === key)?.name || key
}

/** 按凭据开启的能力行（门禁记录抽取是全局任务，不参与分母） */
const credentialCapRows = computed(() => CAP_ROWS.filter((row) => row.enabledKey))

const enabledCapCount = computed(() =>
  credentialCapRows.value.filter((row) => capSupported(row.key) && capEnabled(row.key)).length
)
const supportedCapCount = computed(() => credentialCapRows.value.filter((row) => capSupported(row.key)).length)

/** 第 4 段的「未开启或不支持」清单（只列按凭据配的能力） */
const offTaskNames = computed<string[]>(() =>
  credentialCapRows.value
    .filter((row) => !capSupported(row.key) || !capEnabled(row.key))
    .map((row) => (capSupported(row.key) ? row.name : `${row.name}（平台未开放）`))
)

/* ==================== 任务（第 4 段） ==================== */
interface TaskStateRow {
  deviceTaskStateName: string
  deviceTaskStateRunning: boolean
  deviceTaskStateLastRunAt?: string
  deviceTaskStateInterval?: number
}

const taskStates = ref<TaskStateRow[]>([])
const now = ref(Date.now())
const runningTask = ref('')
let ticker: ReturnType<typeof setInterval> | undefined

interface TaskCard {
  key: CapKey
  name: string
  code: string
  taskName: string
  interval: number
  running: boolean
  hasRun: boolean
  progress: number
  lastText: string
}

/** 任务卡：只出现已开启且厂商支持的能力；未保存的凭据没有真实任务名 */
const taskCards = computed<TaskCard[]>(() => {
  const credId = editingCredentialId.value
  return CAP_ROWS.filter((row) => row.taskPrefix && row.intervalKey && capSupported(row.key) && capEnabled(row.key)).map(
    (row) => {
      const taskName = credId ? `${row.taskPrefix}_${credId}` : ''
      const state = taskName ? taskStates.value.find((item) => item.deviceTaskStateName === taskName) : undefined
      const interval = Number(form[row.intervalKey as keyof FormPayload] || row.defaultInterval || 30)
      const last = state?.deviceTaskStateLastRunAt
      let progress = 0
      if (state?.deviceTaskStateRunning) progress = 1
      else if (last) {
        const lastMs = new Date(last).getTime()
        if (Number.isFinite(lastMs)) progress = Math.min(1, Math.max(0, (now.value - lastMs) / (interval * 1000)))
      }
      return {
        key: row.key,
        name: row.name,
        code: taskName || `${row.taskPrefix}_（保存后生成）`,
        taskName,
        interval,
        running: Boolean(state?.deviceTaskStateRunning) || runningTask.value === row.key,
        hasRun: Boolean(last),
        progress,
        lastText: last ? `上次 ${formatDateTime(last)}` : '尚未执行'
      }
    }
  )
})

function taskOffset(card: TaskCard): number {
  return DIAL_CIRC * (1 - card.progress)
}

/** 间隔步进：夹在 1 ~ 86400 秒 */
function setIntervalByKey(key: CapKey, value: number): void {
  const row = CAP_ROWS.find((item) => item.key === key)
  if (!row?.intervalKey) return
  const next = Math.min(86400, Math.max(1, Math.round(Number(value) || 0)))
  form[row.intervalKey] = next
}

function bumpInterval(key: CapKey, delta: number): void {
  const card = taskCards.value.find((item) => item.key === key)
  if (!card) return
  setIntervalByKey(key, card.interval + delta)
}

function onIntervalInput(key: CapKey, raw: string): void {
  setIntervalByKey(key, Number(raw))
}

async function runTaskNow(card: TaskCard): Promise<void> {
  if (!card.taskName) return
  runningTask.value = card.key
  try {
    const ok = await deviceApi.runTask(card.taskName)
    if (ok) message.success(`已触发「${card.name}」`)
    else message.warning(`「${card.name}」没有对应的执行入口或执行失败`)
    await fetchTaskStates()
  } catch (err) {
    message.error('立即执行失败：' + errorText(err))
  } finally {
    runningTask.value = ''
  }
}

/* ==================== 厂商同步效果（悬停 popover） ==================== */
const vendorStats = reactive<Record<string, { total: number; online: number }>>({})

function vendorLastRun(vendor: string, prefix: string): string | undefined {
  const credIds = new Set(credentialsOf(vendor).map((item) => item.deviceCredentialId || ''))
  let latest = 0
  for (const state of taskStates.value) {
    if (!state.deviceTaskStateName.startsWith(`${prefix}_`)) continue
    const credId = state.deviceTaskStateName.slice(prefix.length + 1)
    if (!credIds.has(credId) || !state.deviceTaskStateLastRunAt) continue
    const ms = new Date(state.deviceTaskStateLastRunAt).getTime()
    if (Number.isFinite(ms) && ms > latest) latest = ms
  }
  return latest ? new Date(latest).toISOString() : undefined
}

function vendorEffects(vendor: string): Array<{ key: string; label: string; on: boolean; value: string }> {
  const descriptor = vendors.value.find((item) => item.vendor === vendor)
  const caps = descriptor?.capabilities || []
  const stats = vendorStats[vendor]
  const out: Array<{ key: string; label: string; on: boolean; value: string }> = []
  const push = (key: string, label: string, prefix: string) => {
    const last = vendorLastRun(vendor, prefix)
    out.push({
      key,
      label,
      on: Boolean(last),
      value: last ? `上次 ${formatDateTime(last)}` : '未开启'
    })
  }
  if (caps.includes('DEVICE')) {
    push('offline', '在离线检测', 'offlineDetect')
    out.push({
      key: 'devices',
      label: '设备同步',
      on: Boolean(stats),
      value: stats ? `${stats.total} 台 · 在线 ${stats.online}` : '未同步'
    })
  }
  if (caps.includes('EVENT')) push('event', '事件轮询', 'eventPoll')
  if (caps.includes('ORG')) push('org', '组织同步', 'orgSync')
  if (caps.includes('METRIC')) push('metric', '环境指标', 'metricCollect')
  return out
}

async function fetchTaskStates(): Promise<void> {
  try {
    taskStates.value = (await deviceApi.listTaskStates()) as unknown as TaskStateRow[]
  } catch {
    taskStates.value = []
  }
}

async function fetchVendorStats(): Promise<void> {
  for (const vendor of vendors.value) {
    try {
      const stats = await deviceApi.stats({ vendor: vendor.vendor })
      vendorStats[vendor.vendor] = { total: stats.total, online: stats.online }
    } catch {
      // 统计失败不影响主流程，popover 里显示「未同步」
    }
  }
}

/** 行内「任务列表」→ 只显示该厂商的任务 */
function openTaskDrawer(row: ProviderCredential): void {
  taskDrawerVendor.value = row.deviceCredentialVendor
  taskDrawerVisible.value = true
}

const currentVendor = computed(() =>
  vendors.value.find((item) => item.vendor === form.deviceCredentialVendor)
)
const currentPlatforms = computed(() => currentVendor.value?.platforms || [])
/** 当前选中的平台描述符：能力开关必须按平台判断，不能按厂商并集判断 */
const currentPlatform = computed(() =>
  currentPlatforms.value.find((item) => item.code === form.deviceCredentialPlatformType)
)
/**
 * 当前平台支持的能力位。
 *
 * <p>优先取平台级 capabilities（后端由能力矩阵派生）；旧数据没有该字段时才回退到
 * 厂商级并集。平台级是空数组也是有效值 —— 那表示该平台一项都还没实现，
 * 不能因为「空」就退回厂商并集，否则会把别的平台的能力借过来。</p>
 */
const platformCapabilities = computed<DeviceCapability[]>(() => {
  const platform = currentPlatform.value
  if (platform && Array.isArray(platform.capabilities)) return platform.capabilities
  return currentVendor.value?.capabilities || []
})

/** 描述符字段 key → form 属性名（字段名以 deviceCredential 为前缀） */
const CREDENTIAL_FIELD_BIND: Record<string, string> = {
  appKey: 'deviceCredentialAppKey',
  appSecret: 'deviceCredentialAppSecret',
  productCode: 'deviceCredentialProductCode',
  projectId: 'deviceCredentialProjectId',
  groupNo: 'deviceCredentialGroupNo',
  baseUrl: 'deviceCredentialBaseUrl'
}

/** 描述符字段 → form 中绑定的属性名 */
function fieldFormKey(field: CredentialFieldDescriptor): string {
  return CREDENTIAL_FIELD_BIND[field.key]
    ?? `deviceCredential${field.key.charAt(0).toUpperCase() + field.key.slice(1)}`
}

/** 字段的只读值 */
function fieldFormValue(field: CredentialFieldDescriptor): string {
  return String(form[fieldFormKey(field)] ?? '')
}

/** 字段占位文案：编辑态点开「修改」后提示填新值，新建时用描述符自带的提示 */
function fieldPlaceholder(field: CredentialFieldDescriptor): string {
  if (field.secret && editingCredentialId.value) return `输入新的${field.label}`
  return field.placeholder || ''
}

/** 正在改写的密钥字段（key → true）；未点「修改」时显示掩码 */
const secretEditing = reactive<Record<string, boolean>>({})

/**
 * 密钥字段是否处于「显示掩码」的只读态。
 *
 * <p>编辑已有凭据时，密钥框直接显示 {@code sn****nkfV} 这样的掩码，而不是空框——
 * 空框会被当成「值丢了」（2026-11-07 反馈）。点「修改」才切成可输入。</p>
 *
 * @param field 描述符字段
 * @returns true 表示只读展示掩码
 */
function secretReadonly(field: CredentialFieldDescriptor): boolean {
  if (!field.secret || !editingCredentialId.value) return false
  if (secretEditing[field.key]) return false
  return !!secretMaskText(field)
}

/**
 * 只读态展示的掩码文本。
 *
 * @param field 描述符字段
 * @returns 掩码；后端只给了「已配置」标记时退化为该标记
 */
function secretMaskText(field: CredentialFieldDescriptor): string {
  const masked = String((form as Record<string, unknown>).deviceCredentialAppSecretMasked ?? '')
  if (masked) return masked
  return form.deviceCredentialAppSecretConfigured ? '已配置（不显示明文）' : ''
}

/** 点「修改」：清空输入框，切成可编辑 */
function startSecretEdit(field: CredentialFieldDescriptor): void {
  form[fieldFormKey(field)] = ''
  secretEditing[field.key] = true
}

/** 点「取消」：丢掉输入，回到掩码展示（不提交即保持原值） */
function cancelSecretEdit(field: CredentialFieldDescriptor): void {
  form[fieldFormKey(field)] = ''
  secretEditing[field.key] = false
}

/** 重置所有密钥字段的「修改中」标记（打开弹窗时调用，避免上一次的编辑态残留） */
function resetSecretEditing(): void {
  for (const key of Object.keys(secretEditing)) delete secretEditing[key]
}

/** 字段是否必填（编辑时密钥留空即不修改） */
function fieldFormRequired(field: CredentialFieldDescriptor): boolean {
  if (!field.required) return false
  if (editingCredentialId.value && field.secret) return false
  return true
}

/** 当前平台描述符驱动的字段（不再写死 AK / SK） */
const currentCredentialFields = computed<CredentialFieldDescriptor[]>(
  () =>
    currentVendor.value?.platforms.find((item) => item.code === form.deviceCredentialPlatformType)
      ?.credentialFields || []
)

/**
 * 是否允许自定义网关地址。
 *
 * 平台的官方网关是固定地址，放开改写会直接打断调用，所以只对「综合安防」
 * （私有部署，需要填自己的 artemis 网关 IP/域名）展示 Base URL 输入框，
 * 其余平台一律锁定为官方地址。
 */
const isBaseUrlEditable = computed(() => {
  const platform = form.deviceCredentialPlatformType
  return (
    platform === 'secure-platform' ||
    platform === 'isup' ||
    platform === 'gb28181' ||
    platform === 'sennor-cloud'
  )
})

/** 凭据维度同步的加载态（device / org / person） */
const syncLoading = reactive({ device: false, org: false, person: false })

/** 当前过滤的厂商（「全部」时为 null） */
const activeVendor = computed(() =>
  vendors.value.find((item) => item.vendor === credentialFilter.value) || null
)

/** 过滤后的凭据（列表与底部条取值的唯一来源） */
const filteredCredentials = computed<ProviderCredential[]>(() => {
  if (!credentialFilter.value) return credentials.value
  return credentials.value.filter((item) => item.deviceCredentialVendor === credentialFilter.value)
})

const activeCredential = computed<ProviderCredential | null>(
  () => credentials.value.find((item) => item.deviceCredentialId === activeCredentialId.value) || null
)

const enabledCount = computed(() => credentials.value.filter((item) => item.deviceCredentialEnabled !== false).length)
const defaultCount = computed(() => credentials.value.filter((item) => item.deviceCredentialIsDefault).length)

/* ==================== 连通性健康（单条测试 / 全部检测共用留痕） ==================== */
const testingAll = ref(false)

/** 当前过滤范围内的健康分布：正常 / 失败 / 未检测 */
const okCount = computed(
  () => filteredCredentials.value.filter((item) => item.deviceCredentialLastTestOk === true).length
)
const failCount = computed(
  () => filteredCredentials.value.filter((item) => item.deviceCredentialLastTestOk === false).length
)
const untestedCount = computed(
  () => filteredCredentials.value.filter((item) => item.deviceCredentialLastTestOk == null).length
)
const healthSummaryTitle = computed(
  () => `连通性：正常 ${okCount.value} · 失败 ${failCount.value} · 未检测 ${untestedCount.value}`
)

/* ==================== 凭据表（ReTable） ==================== */
/** ReTable 只收 Record 数组，真实结构是 ProviderCredential */
const tableRows = computed<Array<Record<string, unknown>>>(
  () => filteredCredentials.value as unknown as Array<Record<string, unknown>>
)

const columns: ReTableColumn[] = [
  { prop: 'rowNo', label: '序号', slot: 'rowNo', width: 66, align: 'center' },
  { prop: 'deviceCredentialName', label: '凭据名称', slot: 'credential', minWidth: 230 },
  { prop: 'deviceCredentialVendor', label: '厂商 / 平台', slot: 'vendor', minWidth: 190 },
  { prop: 'deviceCredentialAppKey', label: 'AK', slot: 'ak', minWidth: 160 },
  {
    prop: 'deviceCredentialOfflineThreshold',
    label: '阈值',
    width: 84,
    align: 'center',
    formatter: (row) =>
      row.deviceCredentialOfflineThreshold == null ? '—' : `${row.deviceCredentialOfflineThreshold} 秒`
  },
  { prop: 'deviceCredentialEnabled', label: '状态', slot: 'status', width: 84 },
  { prop: 'deviceCredentialHealth', label: '健康', slot: 'health', minWidth: 132 },
  { prop: 'deviceCredentialLastSync', label: '最近同步', slot: 'lastSync', minWidth: 158 },
  { prop: 'updateTime', label: '更新时间', slot: 'updated', minWidth: 140 },
  { prop: 'deviceCredentialActions', label: '操作', slot: 'actions', width: 158, fixed: 'right' }
]

function asCredential(row: Record<string, unknown>): ProviderCredential {
  return row as unknown as ProviderCredential
}

/** 行的全局序号：按当前筛选后的顺序连续编号（分页后仍然连续） */
function rowIndexOf(row: Record<string, unknown>): number {
  const index = filteredCredentials.value.findIndex(
    (item) => item.deviceCredentialId === row.deviceCredentialId
  )
  return index < 0 ? 0 : index + 1
}

function onRowClick(row: Record<string, unknown>): void {
  activeCredentialId.value = String(row.deviceCredentialId || '')
}

/** 过滤变化 / 刷新后把选中态落回列表里的第一条，避免底部条指向不存在的行 */
function syncActiveCredential(): void {
  const list = filteredCredentials.value
  if (list.some((item) => item.deviceCredentialId === activeCredentialId.value)) return
  activeCredentialId.value = list[0]?.deviceCredentialId || ''
}

watch(credentialFilter, syncActiveCredential)

/* ==================== 展示辅助 ==================== */
function capabilityLabel(cap: DeviceCapability): string {
  const labels: Record<DeviceCapability, string> = {
    DEVICE: '设备',
    DEVICE_WRITE: '设备写',
    CHANNEL: '通道',
    MEDIA: '视频',
    RECORD: '录像',
    PTZ: '云台',
    EVENT: '事件',
    ACCESS: '门禁',
    ACCESS_WRITE: '门禁写',
    ORG: '组织',
    ORG_WRITE: '组织写',
    PERSON: '人员',
    PERSON_WRITE: '人员写',
    CAPTURE: '抓图',
    METRIC: '指标',
    PARKING: '停车'
  }
  return labels[cap] || cap
}

/** 厂商首字（中文取首字，英文取首字母） */
function monogram(name?: string): string {
  const text = (name || '').trim()
  return text ? text.slice(0, 1) : '?'
}

/** 12 点阵的悬浮清单：支持 / 不支持都写清楚，避免只靠颜色猜 */
function capabilityTitle(vendor: DeviceVendorDescriptor): string {
  return CAP_ORDER.map((cap) => `${capabilityLabel(cap)}${vendor.capabilities.includes(cap) ? ' ✓' : ' ✗'}`).join(
    ' · '
  )
}

function vendorLabel(vendor?: string): string {
  if (!vendor) return '—'
  return vendors.value.find((item) => item.vendor === vendor)?.name || vendor
}

function platformLabel(vendor: string, platform?: string): string {
  if (!platform) return 'SDK 直连'
  const descriptor = vendors.value.find((item) => item.vendor === vendor)
  return descriptor?.platforms.find((item) => item.code === platform)?.name || platform
}

function credentialsOf(vendor: string): ProviderCredential[] {
  return credentials.value.filter((item) => item.deviceCredentialVendor === vendor)
}

function secretText(row: ProviderCredential): string {
  if (row.deviceCredentialAppSecretMasked) return row.deviceCredentialAppSecretMasked
  return row.deviceCredentialAppSecretConfigured ? '已配置' : '未配置'
}

/* ==================== 数据 ==================== */
/** 平台能力摘要：覆盖率与缺口数，供厂商 popover 与凭据表复用 */
interface PlatformBrief {
  /** 是否在能力矩阵里登记过 */
  declared: boolean
  /** 已实现（支持 + 未验证）占「官方支持能力」的百分比 */
  coverage: number
  /** 已验证支持格数 */
  yes: number
  /** 已实现未验证格数 */
  unverified: number
  /** 待实现格数 */
  todo: number
}

const EMPTY_BRIEF: PlatformBrief = { declared: false, coverage: 0, yes: 0, unverified: 0, todo: 0 }

/** 平台标识 → 摘要（矩阵不变就不重算） */
const platformBriefs = computed<Map<string, PlatformBrief>>(() => {
  const map = new Map<string, PlatformBrief>()
  for (const [key, entry] of Object.entries(capabilityMatrix.value)) {
    let yes = 0
    let unverified = 0
    let todo = 0
    for (const cell of Object.values(entry.cells || {})) {
      if (!cell) continue
      if (cell.support === 'YES') yes += 1
      else if (cell.support === 'IMPLEMENTED_UNVERIFIED') unverified += 1
      else if (cell.support === 'TODO') todo += 1
    }
    const supported = yes + unverified + todo
    map.set(key, {
      declared: true,
      coverage: supported ? Math.round(((yes + unverified) / supported) * 100) : 0,
      yes,
      unverified,
      todo
    })
  }
  return map
})

/** 取某条凭据所属平台的摘要（SDK 直连没有平台矩阵，返回未登记） */
function briefOf(vendor: string, platform?: string | null): PlatformBrief {
  if (!vendor || !platform) return EMPTY_BRIEF
  return platformBriefs.value.get(`${vendor}.${platform}`) || EMPTY_BRIEF
}

/** 覆盖率悬浮说明：把三档拆开，避免只看一个百分比 */
function coverageTitle(vendor: string, platform?: string | null): string {
  const brief = briefOf(vendor, platform)
  if (!brief.declared) return ''
  return `能力覆盖 ${brief.coverage}%：已验证支持 ${brief.yes} · 已实现未验证 ${brief.unverified} · 待实现 ${brief.todo}`
}

/** 顶部工具条的缺口角标：还有待实现能力的平台数 */
const gapPlatformCount = computed(() => {
  let count = 0
  for (const entry of Object.values(capabilityMatrix.value)) {
    if (Object.values(entry.cells || {}).some((cell) => cell?.support === 'TODO')) count += 1
  }
  return count
})

/** 拉取平台能力矩阵与能力位字典 */
async function fetchCapabilityMatrix(): Promise<void> {
  capabilityLoading.value = true
  try {
    const [matrix, dictionary] = await Promise.all([
      deviceApi.listCapabilityMatrix(),
      deviceApi.listCapabilityDictionary()
    ])
    capabilityMatrix.value = matrix || {}
    capabilityDictionary.value = dictionary || []
  } catch (err) {
    capabilityMatrix.value = {}
    capabilityDictionary.value = []
    message.warning('平台能力矩阵加载失败：' + errorText(err))
  } finally {
    capabilityLoading.value = false
  }
}

/**
 * 打开能力矩阵抽屉。
 *
 * @param vendor 预选厂商（从厂商胶囊进入时传入；缺省沿用当前过滤）
 */
function openCapabilityMatrix(vendor?: string): void {
  capabilityFocusVendor.value = vendor || credentialFilter.value || ''
  capabilityVisible.value = true
  if (!Object.keys(capabilityMatrix.value).length) void fetchCapabilityMatrix()
}

async function fetchVendors() {
  try {
    vendors.value = (await deviceApi.listVendors()) || []
  } catch (err) {
    vendors.value = []
    message.error('加载厂商列表失败：' + errorText(err))
  }
}

async function fetchCredentials() {
  loading.value = true
  loadError.value = ''
  try {
    credentials.value = (await deviceApi.listCredentials()) || []
    syncActiveCredential()
    await refreshLatestSync()
  } catch (err) {
    credentials.value = []
    activeCredentialId.value = ''
    loadError.value = '加载接入凭据失败：' + errorText(err)
  } finally {
    loading.value = false
  }
}

/* ==================== 最近同步（凭据维度最新一条同步记录） ==================== */
/** 凭据 ID → 最近一条同步记录（/sync-records/latest 批量查询） */
const latestSyncMap = ref<Record<string, DeviceSyncRecord>>({})

/** 拉取全部凭据的最近同步记录；失败静默（列显示「未同步」），返回当前映射 */
async function refreshLatestSync(): Promise<Record<string, DeviceSyncRecord>> {
  const ids = credentials.value
    .map((c) => c.deviceCredentialId)
    .filter((id): id is string => !!id)
  if (!ids.length) {
    latestSyncMap.value = {}
    return latestSyncMap.value
  }
  try {
    latestSyncMap.value = (await deviceApi.latestSyncRecords(ids)) || {}
  } catch {
    latestSyncMap.value = {}
  }
  return latestSyncMap.value
}

function lastSyncOf(row: Record<string, unknown>): DeviceSyncRecord | undefined {
  const id = String(row.deviceCredentialId || '')
  return id ? latestSyncMap.value[id] : undefined
}

/** 同步状态 → 展示（ReTag 类型 + 中文） */
function lastSyncMeta(status: string): { label: string; tag: 'success' | 'warning' | 'danger' | 'info' | 'primary' } {
  switch (status) {
    case 'success':
      return { label: '成功', tag: 'success' }
    case 'partial':
      return { label: '部分失败', tag: 'warning' }
    case 'failed':
      return { label: '失败', tag: 'danger' }
    case 'running':
      return { label: '进行中', tag: 'primary' }
    default:
      return { label: status || '—', tag: 'info' }
  }
}

/** 同步阶段 → 中文 */
function lastSyncPhaseText(phase: string): string {
  switch (phase) {
    case 'devices':
      return '设备目录'
    case 'organizations':
      return '组织'
    case 'persons':
      return '人员'
    default:
      return phase || '—'
  }
}

/* ==================== 厂商离线检测阈值 ==================== */
const thresholdVisible = ref(false)
const thresholdSaving = ref(false)
/** 厂商 vendor → 阈值秒数（弹窗内草稿） */
const thresholdDrafts = ref<Record<string, number>>({})

/** 打开阈值弹窗：各厂商以当前生效阈值作为初始值 */
function openThresholdDialog(): void {
  const drafts: Record<string, number> = {}
  for (const vendor of vendors.value) {
    drafts[vendor.vendor] = vendor.defaultOfflineThreshold ?? 60
  }
  thresholdDrafts.value = drafts
  thresholdVisible.value = true
}

/** 保存：只提交相对当前生效值有变化的厂商，成功后刷新厂商列表 */
async function saveThresholds(): Promise<void> {
  const changed = vendors.value.filter((vendor) => {
    const draft = thresholdDrafts.value[vendor.vendor]
    return Number.isFinite(draft) && draft !== vendor.defaultOfflineThreshold
  })
  if (!changed.length) {
    thresholdVisible.value = false
    return
  }
  thresholdSaving.value = true
  try {
    for (const vendor of changed) {
      await deviceApi.updateProviderConfig(vendor.vendor, Math.round(thresholdDrafts.value[vendor.vendor]))
    }
    message.success(`已更新 ${changed.length} 个厂商的离线阈值`)
    thresholdVisible.value = false
    await fetchVendors()
  } catch (err) {
    message.error('保存离线阈值失败：' + errorText(err))
  } finally {
    thresholdSaving.value = false
  }
}

function resetForm() {
  form.deviceCredentialVendor = vendors.value[0]?.vendor || ''
  form.deviceCredentialPlatformType = vendors.value[0]?.platforms[0]?.code || ''
  form.deviceCredentialName = ''
  form.deviceCredentialAppKey = ''
  form.deviceCredentialAppSecret = ''
  form.deviceCredentialAppSecretMasked = ''
  form.deviceCredentialAppSecretConfigured = false
  resetSecretEditing()
  form.deviceCredentialBaseUrl = vendors.value[0]?.platforms[0]?.defaultBaseUrl || ''
  form.deviceCredentialProductCode = ''
  form.deviceCredentialProjectId = ''
  form.deviceCredentialGroupNo = ''
  form.deviceCredentialOfflineThreshold = vendors.value[0]?.defaultOfflineThreshold ?? 60
  form.deviceCredentialIsDefault = false
  form.deviceCredentialEnabled = true
  form.deviceCredentialOfflineDetectEnabled = false
  form.deviceCredentialOfflineDetectInterval = 30
  form.deviceCredentialEventPollEnabled = false
  form.deviceCredentialEventPollInterval = 60
  form.deviceCredentialDeviceSyncEnabled = false
  form.deviceCredentialDeviceSyncInterval = 300
  form.deviceCredentialOrgSyncEnabled = false
  form.deviceCredentialOrgSyncInterval = 600
  form.deviceCredentialMetricCollectEnabled = false
  form.deviceCredentialMetricCollectInterval = 60
  form.deviceCredentialRemark = ''
}

/**
 * 校验某一段的必填项。
 *
 * @param index 段位下标
 * @returns 错误文案；空串表示该段可放行
 */
function stepError(index: number): string {
  if (index === 0) {
    if (!form.deviceCredentialVendor) return '请选择厂商'
    if (!String(form.deviceCredentialName || '').trim()) return '请填写凭据名称'
    return ''
  }
  if (index === 1) {
    for (const field of currentCredentialFields.value) {
      if (fieldFormRequired(field) && !fieldFormValue(field)) return `请填写 ${field.label}`
    }
  }
  return ''
}

/** 下一步：本段没填完就停在原地，并提示缺什么 */
function nextStep(): void {
  const error = stepError(stepIndex.value)
  if (error) {
    message.warning(error)
    return
  }
  stepIndex.value = Math.min(STEPS.length - 1, stepIndex.value + 1)
}

function openCreate(vendor?: string) {
  editingCredentialId.value = ''
  stepIndex.value = 0
  resetForm()
  if (vendor) {
    form.deviceCredentialVendor = vendor
    const descriptor = vendors.value.find((item) => item.vendor === vendor)
    form.deviceCredentialPlatformType = descriptor?.platforms[0]?.code || ''
    form.deviceCredentialBaseUrl = descriptor?.platforms[0]?.defaultBaseUrl || ''
    form.deviceCredentialOfflineThreshold = descriptor?.defaultOfflineThreshold ?? 60
  }
  dialogVisible.value = true
}

/**
 * 从能力矩阵卡片直接新增凭据。
 *
 * <p>厂商、平台、默认网关与离线阈值一次带过去，用户只需要填 AK/SK。</p>
 *
 * @param payload 厂商 + 平台编码
 */
function onCapabilityCreate(payload: { vendor: string; platform: string }): void {
  capabilityVisible.value = false
  openCreate(payload.vendor)
  form.deviceCredentialPlatformType = payload.platform
  form.deviceCredentialBaseUrl =
    currentPlatforms.value.find((item) => item.code === payload.platform)?.defaultBaseUrl || ''
  form.deviceCredentialOfflineThreshold = currentVendor.value?.defaultOfflineThreshold ?? 60
}

function openEdit(row: ProviderCredential) {
  editingCredentialId.value = row.deviceCredentialId || ''
  stepIndex.value = 0
  form.deviceCredentialVendor = row.deviceCredentialVendor
  form.deviceCredentialPlatformType = row.deviceCredentialPlatformType || ''
  form.deviceCredentialName = row.deviceCredentialName
  form.deviceCredentialAppKey = row.deviceCredentialAppKey || ''
  form.deviceCredentialAppSecret = ''
  // 只把掩码带进表单用于展示，真实密钥永远不落到前端
  form.deviceCredentialAppSecretMasked = row.deviceCredentialAppSecretMasked || ''
  form.deviceCredentialAppSecretConfigured = !!row.deviceCredentialAppSecretConfigured
  resetSecretEditing()
  form.deviceCredentialBaseUrl = row.deviceCredentialBaseUrl || ''
  form.deviceCredentialProductCode = row.deviceCredentialProductCode || ''
  form.deviceCredentialProjectId = row.deviceCredentialProjectId || ''
  form.deviceCredentialGroupNo = row.deviceCredentialGroupNo || ''
  form.deviceCredentialOfflineThreshold = row.deviceCredentialOfflineThreshold ?? 60
  form.deviceCredentialIsDefault = !!row.deviceCredentialIsDefault
  form.deviceCredentialEnabled = row.deviceCredentialEnabled !== false
  form.deviceCredentialOfflineDetectEnabled = !!row.deviceCredentialOfflineDetectEnabled
  form.deviceCredentialOfflineDetectInterval = row.deviceCredentialOfflineDetectInterval ?? 30
  form.deviceCredentialEventPollEnabled = !!row.deviceCredentialEventPollEnabled
  form.deviceCredentialEventPollInterval = row.deviceCredentialEventPollInterval ?? 60
  form.deviceCredentialDeviceSyncEnabled = !!row.deviceCredentialDeviceSyncEnabled
  form.deviceCredentialDeviceSyncInterval = row.deviceCredentialDeviceSyncInterval ?? 300
  form.deviceCredentialOrgSyncEnabled = !!row.deviceCredentialOrgSyncEnabled
  form.deviceCredentialOrgSyncInterval = row.deviceCredentialOrgSyncInterval ?? 600
  form.deviceCredentialMetricCollectEnabled = !!row.deviceCredentialMetricCollectEnabled
  form.deviceCredentialMetricCollectInterval = row.deviceCredentialMetricCollectInterval ?? 60
  form.deviceCredentialRemark = row.deviceCredentialRemark || ''
  dialogVisible.value = true
}

/**
 * 直接打开「能力」这一步。
 *
 * <p>从底部条进来时，用户明确是要改能力开关，不应该再点两次「下一步」；
 * 其余字段仍按原值回填，保存时四段一起校验。</p>
 *
 * @param row 当前凭据
 */
function openCapability(row: ProviderCredential) {
  openEdit(row)
  stepIndex.value = 2
}

function onVendorChange() {
  const descriptor = currentVendor.value
  form.deviceCredentialPlatformType = descriptor?.platforms[0]?.code || ''
  form.deviceCredentialBaseUrl = descriptor?.platforms[0]?.defaultBaseUrl || ''
  form.deviceCredentialOfflineThreshold = descriptor?.defaultOfflineThreshold ?? 60
}

function onPlatformChange() {
  const platform = currentPlatforms.value.find((item) => item.code === form.deviceCredentialPlatformType)
  form.deviceCredentialBaseUrl = platform?.defaultBaseUrl || ''
}

async function submit() {
  // 四段式：不论停在哪一段，提交时都要把各段必填过一遍，缺哪段就跳回哪段
  for (let index = 0; index < STEPS.length; index += 1) {
    const error = stepError(index)
    if (error) {
      stepIndex.value = index
      message.warning(error)
      return
    }
  }

  submitting.value = true
  try {
    const payload: Record<string, unknown> = {
      deviceCredentialVendor: form.deviceCredentialVendor,
      deviceCredentialPlatformType: form.deviceCredentialPlatformType || null,
      deviceCredentialName: form.deviceCredentialName.trim(),
      deviceCredentialBaseUrl: String(form.deviceCredentialBaseUrl || '').trim() || null,
      deviceCredentialOfflineThreshold: form.deviceCredentialOfflineThreshold,
      deviceCredentialIsDefault: form.deviceCredentialIsDefault,
      deviceCredentialEnabled: form.deviceCredentialEnabled,
      deviceCredentialOfflineDetectEnabled: !!form.deviceCredentialOfflineDetectEnabled,
      deviceCredentialOfflineDetectInterval: form.deviceCredentialOfflineDetectInterval,
      deviceCredentialEventPollEnabled: !!form.deviceCredentialEventPollEnabled,
      deviceCredentialEventPollInterval: form.deviceCredentialEventPollInterval,
      deviceCredentialDeviceSyncEnabled: !!form.deviceCredentialDeviceSyncEnabled,
      deviceCredentialDeviceSyncInterval: form.deviceCredentialDeviceSyncInterval,
      deviceCredentialOrgSyncEnabled: !!form.deviceCredentialOrgSyncEnabled,
      deviceCredentialOrgSyncInterval: form.deviceCredentialOrgSyncInterval,
      deviceCredentialMetricCollectEnabled: !!form.deviceCredentialMetricCollectEnabled,
      deviceCredentialMetricCollectInterval: form.deviceCredentialMetricCollectInterval,
      deviceCredentialRemark: String(form.deviceCredentialRemark || '').trim() || null
    }
    /** 描述符驱动的字段：非空即回填，未提交的字段不加 key（不传 null） */
    for (const field of currentCredentialFields.value) {
      const value = fieldFormValue(field)
      if (!value) continue
      payload[fieldFormKey(field)] = value
    }

    if (editingCredentialId.value) {
      await deviceApi.updateCredential(editingCredentialId.value, payload)
      message.success('凭据已更新')
    } else {
      await deviceApi.createCredential(payload)
      message.success('凭据已创建')
    }
    dialogVisible.value = false
    await fetchCredentials()
  } catch (err) {
    message.error('保存凭据失败：' + errorText(err))
  } finally {
    submitting.value = false
  }
}

async function testCredential(row: ProviderCredential) {
  if (!row.deviceCredentialId) return
  testingId.value = row.deviceCredentialId
  try {
    const ok = await deviceApi.testCredential(row.deviceCredentialId)
    // 后端会写留痕，这里同步本地行，健康列立刻变（省一次整表刷新）
    row.deviceCredentialLastTestOk = ok
    row.deviceCredentialLastTestAt = new Date().toISOString()
    if (ok) {
      message.success(`「${row.deviceCredentialName}」连接成功`)
    } else {
      message.warning(`「${row.deviceCredentialName}」连接失败，请检查 AK/SK 与平台地址`)
    }
  } catch (err) {
    message.error('连接测试失败：' + errorText(err))
  } finally {
    testingId.value = ''
  }
}

/* ==================== 凭据启用 / 停用 ==================== */
const togglingId = ref('')

/**
 * 启用 / 停用一套凭据（PUT /provider-credential/{id}/enabled）。
 *
 * <p>停用后该凭据维度的时间轮任务与路由都不再使用它；本地同步行状态，省一次刷新。</p>
 */
async function toggleEnabled(row: ProviderCredential) {
  if (!row.deviceCredentialId) return
  const next = !row.deviceCredentialEnabled
  const action = next ? '启用' : '停用'
  try {
    await message.confirm(
      `确定${action}凭据「${row.deviceCredentialName}」？${next ? '' : '停用后该凭据维度的同步任务与调用路由都不再使用它。'}`,
      `${action}凭据`,
      action,
      '取消',
      'warning'
    )
  } catch {
    return
  }
  togglingId.value = row.deviceCredentialId
  try {
    await deviceApi.toggleCredentialEnabled(row.deviceCredentialId, next)
    row.deviceCredentialEnabled = next
    message.success(`已${action}「${row.deviceCredentialName}」`)
  } catch (err) {
    message.error(`${action}失败：` + errorText(err))
  } finally {
    togglingId.value = ''
  }
}

/* ==================== 平台接口目录 / 探活 / 调试调用 ==================== */
const catalogVisible = ref(false)
const catalogLoading = ref(false)
const catalogCred = ref<ProviderCredential | null>(null)
const catalog = ref<PlatformApiCatalog | null>(null)
/** 能力域过滤（空 = 全部） */
const catalogDomain = ref('')
/** 调试参数（JSON 文本，可空） */
const invokeParamsText = ref('')
const probing = ref(false)
/** 探活结果按接口编码索引 */
const probeMap = ref<Record<string, PlatformApiProbeResult>>({})
const invokingCode = ref('')
const invokeResult = ref('')
const invokeResultVisible = ref(false)

/** 能力域字典（带接口数） */
const catalogDomains = computed(() => Object.keys(catalog.value?.domains ?? {}).sort())

/** 按能力域过滤后的接口清单 */
const catalogApis = computed(() => {
  const apis = catalog.value?.apis ?? []
  if (!catalogDomain.value) return apis
  return apis.filter((a) => a.domain === catalogDomain.value)
})

/** ReTable 统一宽类型入口（与原 el-table 同一份接口目录数据，不做分页截断） */
const catalogApiRows = computed<Array<Record<string, unknown>>>(
  () => catalogApis.value as unknown as Array<Record<string, unknown>>
)

/** 接口目录列定义与原 el-table 逐列对齐 */
const catalogColumns: ReTableColumn[] = [
  { prop: 'code', label: '接口编码', minWidth: 150, showOverflowTooltip: true },
  { prop: 'name', label: '接口名', minWidth: 140, showOverflowTooltip: true },
  { prop: 'method', label: '方法', width: 66, align: 'center' },
  { prop: 'path', label: '路径', minWidth: 190, showOverflowTooltip: true },
  { prop: 'version', label: '版本', width: 66, align: 'center' },
  { prop: 'auth', label: '认证', width: 78, align: 'center' },
  { prop: 'probe', label: '探活', slot: 'probe', width: 150 },
  { prop: 'actions', label: '操作', slot: 'actions', width: 76, align: 'center' },
]

/** 打开目录弹窗：拉取该凭据对应平台的接口目录 */
async function openCatalog(row: ProviderCredential) {
  if (!row.deviceCredentialId) return
  catalogCred.value = row
  catalog.value = null
  catalogDomain.value = ''
  invokeParamsText.value = ''
  probeMap.value = {}
  catalogVisible.value = true
  catalogLoading.value = true
  try {
    catalog.value = await deviceApi.listPlatformApis(row.deviceCredentialId)
  } catch (err) {
    message.error('接口目录加载失败：' + errorText(err))
    catalogVisible.value = false
  } finally {
    catalogLoading.value = false
  }
}

/** 只读接口探活：按当前能力域过滤，结果回填到表格 */
async function runProbe() {
  const cred = catalogCred.value
  if (!cred?.deviceCredentialId) return
  probing.value = true
  try {
    const results = (await deviceApi.probePlatformApis(cred.deviceCredentialId, catalogDomain.value || undefined)) ?? []
    const map: Record<string, PlatformApiProbeResult> = {}
    for (const r of results) map[r.code] = r
    probeMap.value = map
    const okCount = results.filter((r) => r.ok).length
    message.success(`探活完成：${okCount}/${results.length} 个只读接口可用`)
  } catch (err) {
    message.error('探活失败：' + errorText(err))
  } finally {
    probing.value = false
  }
}

/** 调试调用：按接口编码透传参数执行一次，弹窗展示原始返回 */
async function invokeApi(spec: PlatformApiSpec) {
  const cred = catalogCred.value
  if (!cred?.deviceCredentialId) return
  let params: Record<string, unknown> = {}
  const text = invokeParamsText.value.trim()
  if (text) {
    try {
      params = JSON.parse(text) as Record<string, unknown>
    } catch {
      message.warning('调试参数不是合法 JSON')
      return
    }
  }
  invokingCode.value = spec.code
  try {
    const data = await deviceApi.invokePlatformApi(cred.deviceCredentialId, spec.code, params)
    invokeResult.value = JSON.stringify(data, null, 2)
    invokeResultVisible.value = true
  } catch (err) {
    message.error(`调用 ${spec.code} 失败：` + errorText(err))
  } finally {
    invokingCode.value = ''
  }
}

/**
 * 全部检测：按当前厂商过滤逐条探测连通性。
 *
 * <p>后端限并发 4、单条超时 20 秒、单次最多 50 条；超量时提示先按厂商收敛，
 * 避免一次把整个池子打满。结果写回每行健康留痕，并汇总成功 / 失败条数。</p>
 */
async function testAllCredentials() {
  const targets = filteredCredentials.value.filter((item) => item.deviceCredentialId)
  if (!targets.length) {
    message.warning('当前没有可检测的凭据')
    return
  }
  if (targets.length > 50) {
    message.warning(`一次最多检测 50 条，当前 ${targets.length} 条，请先按厂商过滤`)
    return
  }
  testingAll.value = true
  try {
    const results = await deviceApi.testAllCredentials(targets.map((item) => item.deviceCredentialId as string))
    const ok = results.filter((item) => item.ok).length
    const fail = results.length - ok
    const at = new Date().toISOString()
    const byId = new Map(results.map((item) => [item.credentialId, item]))
    for (const item of credentials.value) {
      if (!item.deviceCredentialId) continue
      const hit = byId.get(item.deviceCredentialId)
      if (!hit) continue
      item.deviceCredentialLastTestOk = hit.ok
      item.deviceCredentialLastTestAt = at
    }
    if (fail) {
      message.warning(`检测完成：成功 ${ok} · 失败 ${fail}`)
    } else {
      message.success(`检测完成：${ok} 条全部正常`)
    }
  } catch (err) {
    message.error('全部检测失败：' + errorText(err))
  } finally {
    testingAll.value = false
  }
}

async function removeCredential(row: ProviderCredential) {
  if (!row.deviceCredentialId) return
  try {
    await message.confirm(
      `确认删除凭据「${row.deviceCredentialName}」？已绑定该凭据的设备需要重新选择。`,
      '删除凭据',
      '删除',
      '取消',
      'warning'
    )
  } catch {
    return
  }
  try {
    await deviceApi.deleteCredential(row.deviceCredentialId)
    message.success('凭据已删除')
    await fetchCredentials()
  } catch (err) {
    message.error('删除凭据失败：' + errorText(err))
  }
}

/**
 * 某条凭据所属平台是否支持某个同步方向。
 *
 * <p>必须按平台判断：海康同时有云曜与萤石，云曜有组织、萤石没有；
 * 用厂商并集会让萤石凭据也显示「同步组织」，点了才报错。
 * 旧描述符缺平台级能力位时回退厂商级，保证兼容。</p>
 *
 * @param credential 凭据
 * @param kind 同步方向
 * @returns 是否显示该入口
 */
function canSync(credential: ProviderCredential, kind: 'device' | 'org' | 'person'): boolean {
  const descriptor = vendors.value.find((item) => item.vendor === credential.deviceCredentialVendor)
  if (!descriptor) return false
  const platform = descriptor.platforms.find((item) => item.code === credential.deviceCredentialPlatformType)
  const caps: DeviceCapability[] =
    platform && Array.isArray(platform.capabilities) ? platform.capabilities : descriptor.capabilities
  switch (kind) {
    case 'device':
      return caps.includes('DEVICE')
    case 'org':
      return caps.includes('ORG')
    case 'person':
      return caps.includes('PERSON')
    default:
      return false
  }
}

/** 当前凭据可用的同步入口（设备 / 组织 / 人员） */
const syncEntry = computed<{ device: boolean; org: boolean; person: boolean }>(() => {
  const credential = activeCredential.value
  if (!credential || !credential.deviceCredentialVendor) {
    return { device: false, org: false, person: false }
  }
  return {
    device: canSync(credential, 'device'),
    org: canSync(credential, 'org'),
    person: canSync(credential, 'person')
  }
})

/** 凭据维度同步（按该套凭据建连，拉取设备的目录/组织/人员，不触其他厂商） */
async function syncCredential(kind: 'device' | 'org' | 'person') {
  const credential = activeCredential.value
  if (!credential || !credential.deviceCredentialId) {
    message.warning('请先选择一条凭据')
    return
  }
  syncLoading[kind] = true
  try {
    let result: SyncResult
    switch (kind) {
      case 'device':
        result = await deviceApi.syncDevicesByCredential(credential.deviceCredentialId)
        break
      case 'org':
        result = await deviceApi.syncOrgByCredential(credential.deviceCredentialId)
        break
      case 'person':
        result = await deviceApi.syncPersonsByCredential(credential.deviceCredentialId)
        break
      default:
        throw new Error('未知的同步方向')
    }
    const counts = `新增 ${result.created}，更新 ${result.updated}，跳过 ${result.skipped}`
    // fetchCredentials 内部已刷新「最近同步」映射
    await fetchCredentials()
    // 以后端同步记录的最终状态为准（失败不再被误报为「同步完成」）
    const record = credential.deviceCredentialId ? latestSyncMap.value[credential.deviceCredentialId] : undefined
    if (record?.deviceSyncRecordStatus === 'failed') {
      message.error(`「${credential.deviceCredentialName}」同步失败：${record.deviceSyncRecordMessage || '未知原因'}`)
    } else if (record?.deviceSyncRecordStatus === 'partial') {
      message.warning(
        `「${credential.deviceCredentialName}」同步部分成功（${counts}）：${record.deviceSyncRecordMessage || '部分条目未同步上'}`
      )
    } else {
      message.success(`「${credential.deviceCredentialName}」同步完成：${counts}`)
    }
  } catch (err) {
    message.error(`凭据维度同步失败：${errorText(err)}`)
  } finally {
    syncLoading[kind] = false
  }
}

/** 底部条 / 导轨的加载态 */
function credSyncLoading(kind: 'device' | 'org' | 'person'): boolean {
  return syncLoading[kind]
}

function refreshAll() {
  fetchVendors()
  fetchCredentials()
  fetchTaskStates()
  fetchVendorStats()
  fetchCapabilityMatrix()
}

function goLedger() {
  router.push('/device')
}

/* ==================== Webhook appKey 管理 ==================== */

/** appKey 抽屉 */
const appKeyVisible = ref(false)
const appKeyLoading = ref(false)
const appKeys = ref<WebhookAppKey[]>([])

/** 主题字典：与后端 AppKeyCreateRequest 的 scopes 取值一致 */
const APPKEY_SCOPES: Array<{ value: string; label: string }> = [
  { value: 'access', label: '门禁' },
  { value: 'alarm', label: '告警' },
  { value: 'vehicle', label: '过车' },
  { value: 'attendance', label: '考勤' }
]

/** scopes 逗号串 → 中文清单 */
function scopeLabel(scopes?: string): string {
  if (!scopes) return '—'
  return scopes
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => APPKEY_SCOPES.find((scope) => scope.value === item)?.label ?? item)
    .join('、')
}

/** 拉取 appKey 列表（不含 secret） */
async function loadAppKeys(): Promise<void> {
  appKeyLoading.value = true
  try {
    appKeys.value = (await deviceApi.listWebhookAppKeys()) ?? []
  } catch (err) {
    message.error('加载 appKey 失败：' + errorText(err))
  } finally {
    appKeyLoading.value = false
  }
}

/** 打开 appKey 管理抽屉 */
function openAppKeys(): void {
  appKeyVisible.value = true
  void loadAppKeys()
}

/** 新建弹窗 */
const appKeyCreateVisible = ref(false)
const appKeyCreating = ref(false)
const appKeyForm = reactive({ name: '', scopeList: ['access', 'alarm'] as string[], expiresAt: '' })
/** 创建成功的一次性回执（含明文 secret） */
const createdAppKey = ref<WebhookAppKey | null>(null)

/** 打开新建弹窗：每次都重置表单与回执 */
function openAppKeyCreate(): void {
  appKeyForm.name = ''
  appKeyForm.scopeList = ['access', 'alarm']
  appKeyForm.expiresAt = ''
  createdAppKey.value = null
  appKeyCreateVisible.value = true
}

/** 提交创建；成功后展示一次性 secret 并刷新列表 */
async function submitAppKeyCreate(): Promise<void> {
  if (!appKeyForm.name.trim()) {
    message.warning('请填写 appKey 名称')
    return
  }
  appKeyCreating.value = true
  try {
    createdAppKey.value = await deviceApi.createWebhookAppKey({
      name: appKeyForm.name.trim(),
      scopes: appKeyForm.scopeList.join(','),
      expiresAt: appKeyForm.expiresAt || undefined
    })
    await loadAppKeys()
  } catch (err) {
    message.error('创建 appKey 失败：' + errorText(err))
  } finally {
    appKeyCreating.value = false
  }
}

/** 复制明文 secret；剪贴板 API 不可用时降级为选区复制 */
async function copySecret(): Promise<void> {
  const secret = createdAppKey.value?.secret
  if (!secret) return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(secret)
      message.success('secret 已复制到剪贴板')
      return
    }
    throw new Error('clipboard unavailable')
  } catch {
    try {
      const helper = document.createElement('textarea')
      helper.value = secret
      helper.style.position = 'fixed'
      helper.style.opacity = '0'
      document.body.appendChild(helper)
      helper.select()
      document.execCommand('copy')
      document.body.removeChild(helper)
      message.success('secret 已复制到剪贴板')
    } catch {
      message.warning('自动复制失败，请手动选择文本复制')
    }
  }
}

/** 停用 appKey（可再启用，入站推送会被直接拒绝） */
async function disableAppKey(item: WebhookAppKey): Promise<void> {
  try {
    await message.confirm(
      `停用后「${item.name}」将无法再推送数据。确认停用？`,
      '停用 appKey',
      '停用',
      '取消',
      'warning'
    )
  } catch {
    return
  }
  try {
    await deviceApi.disableWebhookAppKey(item.id)
    message.success('已停用')
    await loadAppKeys()
  } catch (err) {
    message.error('停用失败：' + errorText(err))
  }
}

/** 启用 appKey（恢复入站推送） */
async function enableAppKey(item: WebhookAppKey): Promise<void> {
  try {
    await deviceApi.enableWebhookAppKey(item.id)
    message.success('已启用')
    await loadAppKeys()
  } catch (err) {
    message.error('启用失败：' + errorText(err))
  }
}

/** 删除 appKey（不可恢复，第三方推送会被直接拒绝） */
async function removeAppKey(item: WebhookAppKey): Promise<void> {
  try {
    await message.confirm(
      `删除后「${item.name}」的推送将被直接拒绝，且不可恢复。确认删除？`,
      '删除 appKey',
      '删除',
      '取消',
      'warning'
    )
  } catch {
    return
  }
  try {
    await deviceApi.deleteWebhookAppKey(item.id)
    message.success('已删除')
    await loadAppKeys()
  } catch (err) {
    message.error('删除失败：' + errorText(err))
  }
}

function errorText(err: unknown): string {
  const e = err as {
    message?: string
    msg?: string
    code?: string | number
    response?: { status?: number; data?: { message?: string; msg?: string } }
  }
  const fromBody = e?.response?.data?.message || e?.response?.data?.msg || e?.msg
  if (fromBody) return fromBody
  // 框架对 5xx/网络错误弹出通用提示后会清空 message，这里补回可读原因，避免只剩「未知错误」
  if (e?.message) return e.message
  if (e?.code === 'ERR_NETWORK' || e?.code === 'ERR_CANCELED') {
    return e.code === 'ERR_CANCELED' ? '请求已取消' : '网络异常，请确认后端已启动'
  }
  if (e?.response?.status) return `服务端错误（HTTP ${e.response.status}）`
  return '未知错误'
}

onMounted(() => {
  refreshAll()
  ticker = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

onBeforeUnmount(() => {
  if (ticker) {
    clearInterval(ticker)
    ticker = undefined
  }
})
</script>

<style scoped>
/* ============================================================
   提供商配置（Deck 布局）
   左：厂商导轨（含「全部厂商」）；右：凭据表 + 底部常驻条。
   吃满父容器高度，只有导轨与表格各自滚动；外层不再叠卡片/内边距，
   间距由宿主 .main 与本页 gap 提供。
   ============================================================ */
.dpv {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  /* 与「设备资产」对齐：页面级不再自加内距，四周留白交给宿主，块间只留 8px */
  padding: 0;
  box-sizing: border-box;
  color: var(--el-text-color-primary);
}

.dpv-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 8px;
  min-height: 0;
}

/* ============================================================
   顶部：厂商切换（置顶常驻）
   ============================================================ */
.dpv-top {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px 6px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
  /* 表格内部滚动时厂商切换条始终留在视口顶部 */
  position: sticky;
  top: 0;
  z-index: 6;
}

.dpv-top__main {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.dpv-top__title {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

.dpv-bar {
  width: 4px;
  height: 14px;
  border-radius: 999px;
  background: var(--el-color-primary);
  flex: none;
}

.dpv-count {
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
}

/* 「平台能力」按钮上的缺口角标：数字 = 还有待实现能力的平台数 */
.dpv-gapbadge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--el-color-warning) 18%, transparent);
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dpv-grow {
  flex: 1;
  min-width: 0;
}

.dpv-top__desc {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 厂商切换：顶部单个下拉 + 选中厂商详情入口 */
.dpv-vendorpick {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dpv-vendorpick__select {
  width: 264px;
}

/* 下拉选项：厂商名 + 能力点阵 + 凭据数 */
.dpv-vendorpick__opt {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
}

.dpv-vendorpick__opt-name {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.dpv-vendorpick__opt-meta {
  flex: none;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

/* 选中厂商的详情入口：悬停看平台能力覆盖与同步效果 */
.dpv-vendorpick__info {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}

.dpv-vendorpick__info:hover {
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

/* 厂商首字圆标：下拉选项 / 详情浮层 / 凭据表共用 */
.dpv-chip__tile {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  color: var(--el-color-primary);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

/* 表格里的厂商图标：小一号 */
.dpv-chip__tile--sm {
  width: 20px;
  height: 20px;
  font-size: 10px;
}

/* 能力点阵：12 格（6×2），亮 = 支持；下拉选项里带 title 完整清单 */
.dpv-chip__caps {
  display: grid;
  flex: none;
  grid-template-columns: repeat(6, 4px);
  gap: 2px;
  margin-left: 2px;
}

.dpv-chip__caps i {
  width: 4px;
  height: 4px;
  border-radius: 1px;
  background: var(--el-border-color);
}

.dpv-chip__caps i.is-on {
  background: var(--el-color-primary);
}

.dpv-vendors__empty {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.dpv-top__stats {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 7px;
  padding: 2px 8px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 999px;
}

.dpv-live {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-success);
}

.dpv-sep {
  width: 1px;
  height: 10px;
  background: var(--el-border-color);
}

/* 健康分布：正常 / 失败 / 未检测，颜色点 + 数字，悬停出完整说明 */
.dpv-health {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.dpv-health__dot {
  width: 5px;
  height: 5px;
  margin-left: 3px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}

.dpv-health__dot.is-ok { background: var(--el-color-success); }
.dpv-health__dot.is-fail { background: var(--el-color-danger); }
.dpv-health__dot.is-idle { background: var(--el-color-info); }

.dpv-health-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dpv-health-cell__at {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-lastsync {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dpv-lastsync__meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ============================================================
   右侧：凭据表 + 底部常驻条
   ============================================================ */
.dpv-work {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

.dpv-work__head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.dpv-work__title {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

/* 货架页签：凭据表 / 厂商任务 内嵌页签体 */
.dpv-panes {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.dpv-table-wrap {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
}

/* ReTable 自带卡片外壳与内边距，这里由外层卡片提供壳，故把它的壳抹平，
   避免「卡片套卡片 / 双层 16px 内距」 */
.dpv-table {
  flex: 1 1 0;
  min-height: 0;
  --rt-padding: 0;
  --rt-bg: transparent;
  border: none;
  border-radius: 0;
}

.dpv-table :deep(.re-table__main) {
  padding: 0;
}

/* 序号列：右侧一条竖向分隔线，和凭据名称形成左右两区 */
.dpv-no {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: 26px;
  padding-right: 10px;
  border-right: 1px solid var(--el-border-color-lighter);
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 11.5px;
  color: var(--el-text-color-placeholder);
  font-variant-numeric: tabular-nums;
}

/* 名称列左侧留白，接住序号列的分隔线 */
.dpv-cred {
  padding-left: 10px;
}

.dpv-cred__top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dpv-cred__name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-cred__remark {
  margin-top: 1px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dpv-cell__main {
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-cell__sub {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

/* 平台名可截断，覆盖率徽标不参与截断 */
.dpv-cell__plat {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 平台能力覆盖率：主色实心 = 无缺口，警告色描边 = 还有待实现能力 */
.dpv-cov {
  flex: none;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 26%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--el-color-primary) 7%, transparent);
  color: var(--el-color-primary);
  font-size: 9.5px;
  line-height: 15px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dpv-cov.is-gap {
  border-color: color-mix(in srgb, var(--el-color-warning) 38%, transparent);
  background: color-mix(in srgb, var(--el-color-warning) 9%, transparent);
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
}

.dpv-mono {
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 11.5px;
  color: var(--el-text-color-regular);
}

.dpv-time {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}

.dpv-ops {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

/* 空态：与门禁记录的 ghost 卡同一套（虚线 + 浅底 + 图标块） */
.dpv-ghost {
  display: flex;
  height: 95%;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  margin: 14px;
  padding: 26px 16px;
  border: 1px dashed var(--el-border-color);
  border-radius: var(--el-radius-xl, 16px);
  background: color-mix(in srgb, var(--el-text-color-primary) 2%, transparent);
  text-align: center;
}

.dpv-ghost__icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 14px;
  color: var(--el-text-color-placeholder);
  background: color-mix(in srgb, var(--el-text-color-primary) 6%, transparent);
}

.dpv-ghost__title {
  font-size: 13.5px;
  font-weight: 600;
}

.dpv-ghost__text {
  max-width: 420px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}

/* ============================================================
   底部常驻条
   ============================================================ */
.dpv-foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-height: 40px;
  padding: 5px 10px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  font-size: 12px;
  color: var(--el-text-color-regular);
  overflow: hidden;
}

.dpv-foot__name {
  font-weight: 600;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-foot__sep {
  flex: none;
  width: 1px;
  height: 12px;
  background: var(--el-border-color);
}

.dpv-foot__item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  white-space: nowrap;
}

.dpv-foot__item--url {
  max-width: 260px;
  overflow: hidden;
}

/** 凭据维度的动作条：与行内操作列同款小方形图标按钮，统一高度/圆角/tip */
.dpv-foot__tools {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  border-left: 1px solid var(--el-border-color-lighter);
}

.dpv-foot__tools-sep {
  flex: none;
  width: 1px;
  height: 14px;
  margin: 0 2px;
  background: var(--el-border-color);
}
.dpv-foot__item--url .dpv-mono {
  overflow: hidden;
  text-overflow: ellipsis;
}

.dpv-foot__k {
  font-size: 10.5px;
  color: var(--el-text-color-secondary);
}

.dpv-foot__hint {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}

/* ============================================================
   表单
   ============================================================ */
/* 四段式步骤条：候选顺序 = 用户填表的真实顺序 */
.dpv-steps {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 14px;
  padding: 0;
  list-style: none;
  flex-wrap: wrap;
}

.dpv-step {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 4px 4px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-bg-color);
}

.dpv-step__idx {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--el-fill-color);
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
}

.dpv-step.is-done {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-7);
}

.dpv-step.is-done .dpv-step__idx {
  background: var(--el-color-primary);
  color: var(--el-color-white);
}

.dpv-step.is-active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
  font-weight: 600;
}

.dpv-step.is-active .dpv-step__idx {
  background: var(--el-color-primary);
  color: var(--el-color-white);
}

/* 一段一屏：非当前段 v-show 隐藏，DOM 仍在，切换不丢输入 */
.dpv-step-pane {
  min-height: 240px;
}

.dpv-wiz-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.dpv-wiz-foot__step {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}

.dpv-form__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 14px;
}

.dpv-w {
  width: 100%;
}

.dpv-form__hint {
  margin: -6px 0 10px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

/* 密钥字段：掩码与「修改 / 取消」都收在输入框内（2026-11-07 反馈：按钮不要挂在框外） */
.dpv-secret {
  width: 100%;
}

.dpv-secret__mask :deep(.el-input__wrapper) {
  background: var(--el-fill-color-light);
}

.dpv-secret__mask :deep(.el-input__inner) {
  color: var(--el-text-color-regular);
  font-family: var(--el-font-family-mono, monospace);
  letter-spacing: 0.4px;
  cursor: default;
}

.dpv-secret__mask :deep(.el-input__suffix-inner) {
  gap: 6px;
}

.dpv-secret__tag {
  padding: 0 6px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 18px;
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 12%, transparent);
}

/* 框内动作：链接式小按钮，点击不抢输入框焦点。
   .el-input__suffix 是 pointer-events:none，只有 .el-input__suffix-inner 恢复接收事件；
   这里给按钮再加一道 pointer-events:auto + padding，确保可点且不压住掩码文字。 */
.dpv-secret__act {
  flex: none;
  margin-left: 6px;
  padding: 0 2px;
  border: 0;
  border-radius: 4px;
  background: none;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-color-primary);
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
}

.dpv-secret__act:focus-visible {
  outline: 1px solid var(--el-color-primary);
  outline-offset: 1px;
}

.dpv-secret__act:hover {
  text-decoration: underline;
}

.dpv-secret__act.is-cancel {
  color: var(--el-text-color-secondary);
}

.dpv-secret__act.is-cancel:hover {
  color: var(--el-text-color-primary);
}

.dpv-checks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  min-height: 32px;
}

/* 高级配置：该凭据维度的定时任务开关 + 间隔（默认全部关闭） */
.dpv-adv {
  padding: 14px 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
}

.dpv-adv__head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.dpv-adv__icon {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
  color: var(--el-color-primary);
}

.dpv-adv__title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.dpv-adv__desc {
  margin: 0 0 10px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.dpv-adv__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0 16px;
}

.dpv-adv__row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dpv-adv__row__label {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.dpv-adv__row__input {
  flex: 1;
  width: 0;
}

.dpv-adv__row__unit {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}

@media (max-width: 1100px) {
  .dpv-foot__item--url {
    max-width: 160px;
  }
}

/* ============================================================
   第 3 段：能力（配方卡 + 开关行）
   ============================================================ */
.cap-recipes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.cap-recipe {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  text-align: left;
  font: inherit;
  color: inherit;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.cap-recipe:hover {
  border-color: var(--el-color-primary-light-5);
}
.cap-recipe.is-on {
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 6%, transparent);
  box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}
.cap-recipe__name {
  font-size: 13px;
  font-weight: 600;
}
.cap-recipe__desc {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
.cap-recipe__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.cap-chip {
  padding: 1px 7px;
  font-size: 10.5px;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 9%, transparent);
  border-radius: 999px;
}

.cap-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  overflow: hidden;
}
.cap-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.cap-row:last-child {
  border-bottom: 0;
}
.cap-row.is-off {
  background: var(--el-fill-color-lighter);
}
.cap-row__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.cap-row__name {
  font-size: 12.5px;
  font-weight: 600;
}
.cap-row.is-off .cap-row__name {
  color: var(--el-text-color-regular);
}
.cap-row__desc {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.cap-row__code {
  margin-left: auto;
  padding: 1px 6px;
  font-size: 10.5px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: 5px;
}
.cap-row__global {
  flex: none;
  padding: 0 7px;
  border: 1px solid var(--el-border-color);
  border-radius: 999px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 10.5px;
  line-height: 17px;
}

.cap-row__na {
  margin-left: auto;
  max-width: 52%;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-count {
  margin: 10px 0 0;
  text-align: right;
  font-size: 11.5px;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  color: var(--el-color-primary);
}

/* 第 4 段顶部的策略条：离线阈值与启停放在任务旁边，第 3 段不再重复 */
.task-policy {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  border-radius: 10px;
}
.task-policy__label {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.task-policy__num {
  width: 110px;
}
.task-policy__unit {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}
.task-policy__sep {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: var(--el-border-color);
}

/* ============================================================
   第 4 段：任务圆盘（圆圈倒计时是这一版的身份）
   ============================================================ */
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}
.task-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 12px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 14px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.task-card:hover {
  border-color: var(--el-color-primary-light-7);
  box-shadow: var(--el-box-shadow-light);
}
.task-card.is-running {
  border-color: var(--el-color-primary);
}

.task-card__dial {
  position: relative;
  width: 96px;
  height: 96px;
  flex: none;
}
.task-card__svg {
  width: 96px;
  height: 96px;
  transform: rotate(-90deg);
}
.task-card__track {
  fill: none;
  stroke: var(--el-border-color-lighter);
  stroke-width: 6;
}
.task-card__bar {
  fill: none;
  stroke: var(--el-color-primary);
  stroke-width: 6;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.5s linear;
}
.task-card__dial.is-due .task-card__bar {
  stroke: var(--el-color-success);
}
.task-card__dial.is-idle .task-card__bar {
  stroke: var(--el-border-color);
}
.task-card__center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 1px;
  padding-top: 36px;
  box-sizing: border-box;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
}
.task-card__center b {
  font-size: 20px;
  line-height: 1;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.task-card__unit {
  font-size: 10px;
  color: var(--el-text-color-secondary);
}

.task-card__name {
  margin: 2px 0 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.task-card__code {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  color: var(--el-text-color-secondary);
}

.task-card__step {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-top: 4px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  overflow: hidden;
}
.task-step__btn {
  width: 26px;
  height: 26px;
  font: inherit;
  font-size: 14px;
  line-height: 1;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-lighter);
  border: 0;
  cursor: pointer;
}
.task-step__btn:hover {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, transparent);
}
.task-step__input {
  width: 54px;
  height: 26px;
  padding: 0 4px;
  text-align: center;
  font: inherit;
  font-size: 12px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  border: 0;
  outline: none;
  -moz-appearance: textfield;
}
.task-step__input::-webkit-outer-spin-button,
.task-step__input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.task-card__run {
  width: 100%;
  height: 26px;
  margin-top: 2px;
  font: inherit;
  font-size: 11.5px;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 8%, transparent);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 7px;
  cursor: pointer;
}
.task-card__run:hover:not(:disabled) {
  color: var(--el-color-white);
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.task-card__run:disabled {
  color: var(--el-text-color-placeholder);
  background: var(--el-fill-color-lighter);
  border-color: var(--el-border-color-lighter);
  cursor: not-allowed;
}
.task-card__hint {
  font-size: 10.5px;
  color: var(--el-text-color-secondary);
}

.task-note {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin: 0 0 12px;
  padding: 9px 12px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-lighter);
  border-radius: 9px;
}
.task-note__link {
  padding: 0;
  font: inherit;
  font-size: 11.5px;
  color: var(--el-color-primary);
  background: none;
  border: 0;
  cursor: pointer;
  text-decoration: underline;
}

/* ============================================================
   厂商悬停：同步效果 popover
   ============================================================ */
.dpv-pop__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dpv-pop__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dpv-pop__head b {
  font-size: 13px;
}
.dpv-pop__count {
  margin-left: auto;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

/* 平台能力覆盖：一行一个平台，右侧直接写「N 项待实现」 */
.dpv-pop__plats {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.dpv-pop__plats-title {
  font-size: 10.5px;
  color: var(--el-text-color-secondary);
}

.dpv-pop__plat {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 64px 32px auto;
  align-items: center;
  gap: 6px;
}

.dpv-pop__pname {
  overflow: hidden;
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpv-pop__pbar {
  height: 4px;
  border-radius: 999px;
  background: var(--el-fill-color-dark);
  overflow: hidden;
}

.dpv-pop__pbar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--el-color-primary);
}

.dpv-pop__pbar i.is-gap {
  background: linear-gradient(90deg, var(--el-color-primary-light-5), var(--el-color-warning));
}

.dpv-pop__ppct {
  font-size: 10.5px;
  text-align: right;
  color: var(--el-text-color-regular);
  font-variant-numeric: tabular-nums;
}

.dpv-pop__pgap {
  font-size: 10px;
  white-space: nowrap;
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
}

.dpv-pop__pgap.is-clear {
  color: var(--el-text-color-placeholder);
}

.dpv-pop__more {
  align-self: flex-end;
  margin-top: 2px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--el-color-primary);
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}

.dpv-pop__more:hover {
  text-decoration: underline;
}

/* 能力矩阵抽屉的加载态：抽屉本身已占位，这里只放一条轻量进度条 */
.dpv-cap-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 18px 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.dpv-cap-loading__bar {
  width: 22px;
  height: 3px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--el-color-primary), transparent);
  background-size: 200% 100%;
  animation: dpv-cap-loading 1.1s linear infinite;
}

@keyframes dpv-cap-loading {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .dpv-cap-loading__bar {
    animation: none;
    background: var(--el-color-primary);
  }
}
.dpv-pop__list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--el-border-color-lighter);
}
.dpv-pop__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.dpv-pop__label {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.dpv-pop__value {
  font-size: 11px;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  color: var(--el-color-primary);
}
.dpv-pop__value.is-off {
  color: var(--el-text-color-placeholder);
}
.dpv-pop__foot {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* 表格里的厂商图标 + 名称 */
.dpv-cell--vendor {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.dpv-cell__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

/* ============================================================
   Webhook appKey 管理抽屉 + 新建弹窗
   ============================================================ */
.dpv-appkey {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dpv-appkey__desc {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: var(--el-radius-md, 8px);
}
.dpv-appkey__ops {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dpv-appkey__empty {
  padding: 32px 0;
  text-align: center;
  font-size: 12.5px;
  color: var(--el-text-color-placeholder);
}
.dpv-appkey__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
.dpv-appkey__table th,
.dpv-appkey__table td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.dpv-appkey__table th {
  font-weight: 600;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-lighter);
  white-space: nowrap;
}
.dpv-appkey__table td {
  color: var(--el-text-color-primary);
  vertical-align: middle;
}
.dpv-appkey__table th:nth-child(7),
.dpv-appkey__table td:nth-child(7) {
  width: 96px;
  white-space: nowrap;
}
.dpv-appkey__name {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dpv-appkey__code {
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
  padding: 2px 6px;
  border-radius: 4px;
}
.dpv-appkey__scopes {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-regular);
}
.dpv-appkey__state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}
.dpv-appkey__state::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.dpv-appkey__state.is-on {
  color: var(--el-color-success);
}
.dpv-appkey__state.is-off {
  color: var(--el-text-color-placeholder);
}
.dpv-appkey__del {
  margin-left: 6px;
}
.dpv-appkey__secret {
  margin: 4px 0 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-color-warning-light-7, var(--el-border-color));
  background: var(--el-color-warning-light-9, var(--el-fill-color-light));
  border-radius: var(--el-radius-md, 8px);
}
.dpv-appkey__secret-title {
  margin: 0 0 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
}
.dpv-appkey__secret-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dpv-appkey__secret-row code {
  flex: 1;
  min-width: 0;
  word-break: break-all;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 13px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-lighter);
}
.dpv-appkey__secret-key {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dpv-appkey__secret-key code {
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  color: var(--el-color-primary);
}

/* 厂商离线阈值弹窗 */
.dpv-threshold {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dpv-threshold__hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.dpv-threshold__row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dpv-threshold__name {
  flex: 1 1 auto;
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.dpv-threshold__unit {
  flex: none;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---------- 平台接口目录 / 探活 ---------- */
.dpv-catalog {
  min-height: 180px;
}
.dpv-catalog__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.dpv-catalog__sdk {
  font-size: 12.5px;
  color: var(--el-text-color-regular);
}
.dpv-catalog__total {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dpv-catalog__doc {
  margin-left: auto;
  font-size: 12.5px;
  color: var(--el-color-primary);
  text-decoration: none;
}
.dpv-catalog__doc:hover {
  text-decoration: underline;
}
.dpv-catalog__ops {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.dpv-catalog__probe {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dpv-catalog__probe.is-ok {
  color: var(--el-color-success);
}
.dpv-catalog__probe.is-bad {
  color: var(--el-color-danger);
}
.dpv-catalog__probe.is-idle {
  color: var(--el-text-color-placeholder);
}
.dpv-catalog__hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.dpv-catalog__raw {
  max-height: 420px;
  margin: 0;
  padding: 12px;
  overflow: auto;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-radius: var(--el-radius-md, 8px);
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
