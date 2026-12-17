<template>
  <el-card
    shadow="never"
    :body-style="{ padding: '20px', display: 'flex', flexDirection: 'column' }"
    class="mine-page-shell m-10px"
  >
  <div class="mine-page">
    <el-row :gutter="20">
      <!-- 左侧：头像 + 用户信息 -->
      <el-col :span="6" :xs="24">
        <el-card class="rounded-md" shadow="never">
          <div class="text-13px text-#303133 dark:text-#E5EAF3">
            <div class="flex flex-justify-center">
              <div class="mine-avatar-frame-box" :style="{ padding: frameSpill(104, 0) + 'px' }">
                <div v-if="mineFrameVisible" class="mine-avatar-frame-layer" :style="mineFrameLayer(104, 0)"></div>
                <span v-else class="koi-avatar-default-frame" :style="defaultFrame(104)"></span>
                <ReAvatarCrop
                  v-model="mineAvatar"
                  :action="avatarUploadUrl"
                  :headers="avatarHeaders"
                  :data="avatarData"
                  :response-url-path="'data.url'"
                  :trigger-text="'更换头像'"
                  :dialog-title="'裁剪头像'"
                  @success="handleAvatarSuccess"
                  @error="handleAvatarError"
                />
                <OrnamentBadge :size="22" :offset="6" />
              </div>
            </div>
            <div class="flex flex-justify-between flex-wrap mt-20px p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><UserFilled /></el-icon>
                <div class="p-l-2px">登录名称</div>
              </div>
              <div v-text="mine.loginName"></div>
            </div>
            <div class="flex flex-justify-between flex-wrap p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><User /></el-icon>
                <div class="p-l-2px">用户名称</div>
              </div>
              <div v-text="mine.nickname"></div>
            </div>
            <div class="flex flex-justify-between flex-wrap p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><Iphone /></el-icon>
                <div class="p-l-2px">手机号码</div>
              </div>
              <div v-text="mine.phone"></div>
            </div>
            <div class="flex flex-justify-between flex-wrap p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><Message /></el-icon>
                <div class="p-l-2px">用户邮箱</div>
              </div>
              <div class="flex flex-items-center flex-wrap gap-6px">
                <span v-text="mine.email || '-'"></span>
                <el-tooltip v-if="mine.emailVerified === 1" :content="`验证于 ${mine.emailVerifyTime || '-'}`" placement="top">
                  <el-tag type="success" effect="plain">已验证</el-tag>
                </el-tooltip>
                <el-button
                  v-else-if="emailVerifyEnabled && mine.email"
                  link
                  type="primary"
                  @click="openEmailVerifyDialog"
                >
                  验证
                </el-button>
                <el-button
                  v-if="mine.email"
                  link
                  type="danger"
                  :loading="emailUnbinding"
                  @click="handleEmailUnbind"
                >
                  解绑
                </el-button>
              </div>
            </div>
            <div class="flex flex-justify-between flex-wrap p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><CreditCard /></el-icon>
                <div class="p-l-2px">身份证</div>
              </div>
              <div v-text="mine.idCard || '-'"></div>
            </div>
            <div class="flex flex-justify-between flex-wrap p-y-12px">
              <div class="flex flex-items-center">
                <el-icon size="15"><Collection /></el-icon>
                <div class="p-l-2px">所属角色</div>
              </div>
              <div v-text="mine.roles"></div>
            </div>
          </div>
        </el-card>
      </el-col>

      <!-- 右侧：基本资料 / 修改密码 -->
      <el-col :span="18" :xs="24">
        <el-card class="rounded-md" shadow="never" :body-style="{ 'padding-top': '6px' }">
          <el-tabs v-model="activeName">
            <!-- 基本资料 -->
            <el-tab-pane name="first">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><UserFilled /></el-icon>
                  <span>基本资料</span>
                </span>
              </template>
              <el-form ref="mineFormRef" :rules="mineRules" :model="mineForm" label-width="80px" status-icon>
                <el-row>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="登录名称" prop="sysUserUsername">
                      <el-input v-model="mineForm.sysUserUsername" placeholder="请输入登录名称" clearable disabled />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="用户名称" prop="sysUserNickname">
                      <el-input v-model="mineForm.sysUserNickname" placeholder="请输入用户名称" clearable />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="手机号码" prop="sysUserPhone">
                      <el-input v-model="mineForm.sysUserPhone" placeholder="请输入手机号码（选填）" clearable />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="邮箱" prop="sysUserEmail">
                      <div class="w-full">
                        <el-input v-model="mineForm.sysUserEmail" placeholder="请输入邮箱（选填）" clearable />
                        <div v-if="emailPendingTip" class="text-12px leading-18px text-[--el-text-color-secondary]">
                          {{ emailPendingTip }}
                        </div>
                      </div>
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="身份证" prop="sysUserCard">
                      <el-input v-model="mineForm.sysUserCard" placeholder="请输入身份证号（选填）" clearable maxlength="18" />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="性别" prop="sysUserSex">
                      <ReRadioGroup v-model="mineForm.sysUserSex">
                        <ReRadio :value="1" border>男</ReRadio>
                        <ReRadio :value="2" border>女</ReRadio>
                        <ReRadio :value="0" border>未知</ReRadio>
                      </ReRadioGroup>
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }" class="mt-6px">
                    <el-form-item>
                      <div class="flex flex-items-center justify-between w-full">
                        <span v-if="!mineUpdateSupported" class="text-12px text-[--el-text-color-secondary]">
                          当前部署未开放资料编辑
                        </span>
                        <span v-else-if="mineDirty" class="text-12px text-[--el-text-color-secondary]">有未保存的修改</span>
                        <span v-else />
                        <div class="flex items-center gap-8px">
                          <el-button type="danger" plain @click="resetMineForm">重置</el-button>
                          <el-button
                            type="primary"
                            plain
                            :loading="mineSaving"
                            :disabled="!mineDirty"
                            @click="handleMineSave"
                          >
                            保存
                          </el-button>
                        </div>
                      </div>
                    </el-form-item>
                  </el-col>
                </el-row>
              </el-form>

              <ReDialog v-model="emailDialogVisible" title="邮箱验证" width="440px">
                <div class="flex flex-column gap-10px">
                  <div class="text-13px text-[--el-text-color-regular]">
                    验证码将发送至
                    <b>{{ maskedEmailTarget || mine.email }}</b>
                    ，请在有效期内填回本页。
                  </div>
                  <div class="flex flex-items-center gap-8px">
                    <el-input
                      v-model="emailCode"
                      class="flex-1 min-w-0"
                      :placeholder="`请输入 ${emailCodeLength} 位验证码`"
                      :maxlength="emailCodeLength"
                      inputmode="numeric"
                      autocomplete="one-time-code"
                      aria-label="邮箱验证码"
                      :disabled="emailSending || emailVerifying"
                      clearable
                      @keyup.enter="handleEmailVerifyConfirm"
                    />
                    <el-button class="shrink-0 whitespace-nowrap" type="primary" plain :loading="emailSending" :disabled="emailCountdown > 0 || emailVerifying" @click="handleSendEmailCode">
                      {{ emailCountdown > 0 ? `${emailCountdown}s` : emailSent ? "重新发送" : "获取验证码" }}
                    </el-button>
                  </div>
                  <div v-if="emailSent" class="text-12px text-[--el-text-color-secondary]">
                    {{ emailPermanent ? "长期有效（使用后即失效）" : emailExpireCountdown > 0 ? `有效期剩余 ${formatCountdown(emailExpireCountdown)}` : "验证码已过期，请重新获取" }}
                  </div>
                </div>
                <template #footer>
                  <el-button @click="emailDialogVisible = false">取消</el-button>
                  <el-button type="primary" :loading="emailVerifying" :disabled="!emailCode || emailSending" @click="handleEmailVerifyConfirm">
                    确认验证
                  </el-button>
                </template>
              </ReDialog>
            </el-tab-pane>

            <!-- 修改密码 -->
            <el-tab-pane name="second">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Key /></el-icon>
                  <span>修改密码</span>
                </span>
              </template>
              <el-form ref="pwdFormRef" :rules="pwdRules" :model="pwdForm" label-width="80px" status-icon>
                <el-row>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="密码" prop="oldPassword">
                      <el-input v-model="pwdForm.oldPassword" placeholder="请输入旧密码" show-password clearable />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="新密码" prop="newPassword">
                      <el-input v-model="pwdForm.newPassword" placeholder="请输入新密码" show-password clearable />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }">
                    <el-form-item label="确认密码" prop="confirmPassword">
                      <el-input v-model="pwdForm.confirmPassword" placeholder="请输入确认密码" show-password clearable />
                    </el-form-item>
                  </el-col>
                  <el-col :sm="{ span: 24 }" :xs="{ span: 24 }" class="mt-6px">
                    <el-form-item>
                      <el-button type="primary" plain :loading="pwdSaving" @click="handlePwdSave">保存</el-button>
                      <el-button type="danger" plain @click="resetPwdForm">重置</el-button>
                    </el-form-item>
                  </el-col>
                </el-row>
              </el-form>
            </el-tab-pane>

            <!-- 账号安全：两步验证 -->
            <el-tab-pane v-if="totpSupported" name="secure">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Iphone /></el-icon>
                  <span>账号安全</span>
                </span>
              </template>
              <div class="secure-panel">
                <div class="secure-panel__header">
                  <div class="secure-panel__icon">
                    <el-icon :size="26"><Iphone /></el-icon>
                  </div>
                  <div class="secure-panel__title">二次验证（短信 / 邮箱 / 动态口令三选一）</div>
                  <div class="secure-panel__desc">
                    登录成功后按你选择的任意一种方式再验一次；全局总闸关闭时全部放行。未选择时仅凭密码即可登录。
                  </div>
                </div>

                <div class="sfpref">
                  <el-radio-group v-model="sfMethod" :disabled="sfSaving">
                    <el-radio value="NONE" border>不开启</el-radio>
                    <el-radio value="SMS" border :disabled="!sfHasPhone">短信验证码</el-radio>
                    <el-radio value="EMAIL" border :disabled="!sfEmailVerified">邮箱验证码</el-radio>
                    <el-radio value="TOTP" border :disabled="!totpEnabled">动态口令（验证器）</el-radio>
                  </el-radio-group>
                  <div class="sfpref__hint">{{ sfHint }}</div>
                  <div class="sfpref__actions">
                    <el-button type="primary" plain size="small" :loading="sfSaving" :disabled="!sfDirty" @click="saveSecondFactorPreference">
                      保存二次验证方式
                    </el-button>
                  </div>
                </div>

                <div class="secure-status" :class="totpEnabled ? 'secure-status--enabled' : 'secure-status--disabled'">
                  <div class="secure-status__badge">
                    <span class="secure-status__dot"></span>
                    {{ totpEnabled ? "已开启" : "未开启" }}
                  </div>
                  <div class="secure-status__text">
                    {{ totpEnabled ? "当前账号已绑定验证器，登录时会校验动态验证码" : "当前账号未绑定验证器，仅凭密码即可登录" }}
                  </div>
                  <div class="secure-actions">
                    <el-button v-if="!totpEnabled" type="primary" :loading="totpLoading" @click="openTotpBind">
                      开启两步验证
                    </el-button>
                    <el-button v-else type="danger" plain :loading="totpUnbinding" @click="handleTotpUnbind">
                      关闭两步验证
                    </el-button>
                  </div>
                </div>
              </div>

              <ReDialog v-model="totpDialogVisible" title="开启两步验证" width="520px" @closed="handleTotpDialogClosed">
                <div class="totp-bind">
                  <ReRadioGroup v-model="totpBindMode" class="totp-bind__mode">
                    <ReRadioButton value="scan">扫码添加</ReRadioButton>
                    <ReRadioButton value="manual">手动输入密钥</ReRadioButton>
                  </ReRadioGroup>

                  <template v-if="totpBindMode === 'scan'">
                    <div class="totp-bind__tip">
                      用验证器 App（Google Authenticator / Microsoft Authenticator 等）的「扫码添加」功能扫描下面的二维码，再输入 App 生成的 6
                      位动态码完成绑定。
                    </div>
                    <div class="totp-bind__qr">
                      <img v-if="totpQrcode" :src="totpQrcode" alt="两步验证二维码" />
                      <span v-else class="totp-bind__qr-placeholder">二维码生成中…</span>
                    </div>
                  </template>

                  <template v-else>
                    <div class="totp-bind__tip">
                      无法扫码时，请在验证器 App 中选择「手动输入密钥」，填入下面的密钥，再输入 App 生成的 6 位动态码完成绑定。
                    </div>
                    <div class="totp-bind__row">
                      <span class="totp-bind__label">密钥</span>
                      <code class="totp-bind__value">{{ totpSecret || "-" }}</code>
                      <el-button link type="primary" @click="copyTotpText(totpSecret)">复制</el-button>
                    </div>
                    <div class="totp-bind__row">
                      <span class="totp-bind__label">绑定链接</span>
                      <span class="totp-bind__value totp-bind__value--uri">{{ totpUri }}</span>
                      <el-button link type="primary" @click="copyTotpText(totpUri)">复制</el-button>
                    </div>
                  </template>

                  <el-input
                    v-model="totpCode"
                    class="mt-12px"
                    placeholder="请输入 6 位动态码"
                    maxlength="6"
                    clearable
                    @keyup.enter="handleTotpConfirm"
                  />
                </div>
                <template #footer>
                  <el-button @click="totpDialogVisible = false">取消</el-button>
                  <el-button type="primary" :loading="totpVerifying" @click="handleTotpConfirm">确认开启</el-button>
                </template>
              </ReDialog>
            </el-tab-pane>

            <el-tab-pane name="animated-avatar">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Star /></el-icon>
                  <span>动态头像</span>
                </span>
              </template>
              <AnimatedAvatarPanel :avatar="mineAvatar" @updated="refreshMine" />
            </el-tab-pane>

            <el-tab-pane v-if="frameEnabled" name="frame">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Picture /></el-icon>
                  <span>头像框</span>
                </span>
              </template>
              <AvatarFramePanel :avatar="mineAvatar" @updated="refreshMine" />
            </el-tab-pane>

            <el-tab-pane v-if="wallpaperEnabled" name="wallpaper">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><PictureFilled /></el-icon>
                  <span>壁纸</span>
                </span>
              </template>
              <WallpaperPanel />
            </el-tab-pane>

            <el-tab-pane v-if="ornamentEnabled" name="ornament">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><MagicStick /></el-icon>
                  <span>饰品</span>
                </span>
              </template>
              <OrnamentPanel />
            </el-tab-pane>

            <el-tab-pane name="third">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Collection /></el-icon>
                  <span>第三方绑定</span>
                </span>
              </template>
              <ThirdBindPanel />
            </el-tab-pane>

            <el-tab-pane v-if="loginLogSupported" name="logs">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Document /></el-icon>
                  <span>登录日志</span>
                </span>
              </template>
              <div class="login-log">
                <div class="login-log__header">
                  <div class="login-log__title">近期登录记录</div>
                  <div class="login-log__desc">仅展示当前账号的登录记录，发现异常登录请立即修改密码</div>
                  <el-button class="login-log__refresh" :loading="loginLogLoading" @click="loadLoginLogs">
                    刷新
                  </el-button>
                </div>
                <!-- 表格统一 ReTable（替换裸 el-table）：engine="element" 沿用原 el-table 的 DOM 与
                     样式（下方 :deep(.login-log__row--fail) 覆盖依赖 el-table 结构，必须 element 引擎）；
                     pagination=false —— 分页仍由下方 el-pagination 自管；toolbar=false 不新增工具栏按钮；
                     原 el-table 没有 border → settings.border=false 显式抑制 ReTable 默认边框；
                     原表无 height/maxHeight → layout-table.minHeight=0 关掉 fill 与空态 440px 撑高。 -->
                <ReTable
                  :loading="loginLogLoading"
                  :data="loginLogRows"
                  :columns="loginLogColumns"
                  :row-class-name="loginLogRowClass"
                  class="login-log__table"
                  engine="element"
                  :pagination="false"
                  :toolbar="false"
                  :settings="{ border: false }"
                  :layout-table="{ minHeight: 0 }"
                >
                  <template #col-sysLogIp="{ row }">
                    <ReIpText :ip="row.sysLogIp || ''" :address="row.sysLogAddress || ''" :third-party-fix="true">
                      <template #address="{ address }">
                        <span>{{ [address, row.sysLogIsp].filter(Boolean).join(" · ") }}</span>
                      </template>
                    </ReIpText>
                  </template>
                  <template #col-browserSystem="{ row }">
                    <div class="login-log__stack">
                      <span>{{ row.sysLogBrowser || "--" }}</span>
                      <span>{{ row.sysLogSystem || "--" }}</span>
                    </div>
                  </template>
                  <template #col-sysLogStatus="{ row }">
                    <el-tooltip v-if="row.sysLogStatus === 0 && row.sysLogMessage" :content="row.sysLogMessage" placement="top">
                      <el-tag type="danger" effect="plain">失败</el-tag>
                    </el-tooltip>
                    <el-tag v-else :type="row.sysLogStatus === 1 ? 'success' : 'danger'" effect="plain">
                      {{ row.sysLogStatus === 1 ? "成功" : "失败" }}
                    </el-tag>
                  </template>
                </ReTable>
                <el-pagination
                  v-if="loginLogTotal > loginLogPageSize"
                  class="login-log__pager"
                  layout="prev, pager, next, total"

                  background
                  :current-page="loginLogPage"
                  :page-size="loginLogPageSize"
                  :total="loginLogTotal"
                  @current-change="handleLoginLogPage"
                />
              </div>
            </el-tab-pane>

            <el-tab-pane name="lock">
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon :size="15"><Lock /></el-icon>
                  <span>锁屏设置</span>
                </span>
              </template>
              <div class="lock-panel">
                <div class="lock-panel__header">
                  <div class="lock-panel__icon">
                    <el-icon :size="26"><Lock /></el-icon>
                  </div>
                  <div class="lock-panel__title">锁屏保护</div>
                  <div class="lock-panel__desc">设置锁屏密码后，可通过用户菜单「锁屏」随时锁定屏幕</div>
                </div>

                <template v-if="lockHasPassword">
                  <div class="lock-status lock-status--enabled">
                    <div class="lock-status__badge">
                      <span class="lock-status__dot"></span>
                      已开启
                    </div>
                    <div class="lock-status__text">当前账号已启用锁屏保护，锁屏后需输入密码解锁</div>
                    <div class="lock-actions">
                      <el-button type="warning" plain :loading="lockResetting" @click="handleResetLockPwd">重置密码</el-button>
                      <el-button type="danger" plain :loading="lockClearing" @click="handleClearLockPwd">取消锁屏</el-button>
                      <el-button type="primary" @click="handleLockNow">立即锁屏</el-button>
                    </div>
                  </div>
                </template>

                <template v-else>
                  <div class="lock-status lock-status--disabled">
                    <div class="lock-status__badge">
                      <span class="lock-status__dot"></span>
                      未开启
                    </div>
                    <div class="lock-status__text">当前未设置锁屏密码，锁屏功能暂不可用</div>
                  </div>
                  <el-form :model="lockForm" class="lock-form" @submit.prevent="handleSetLockPwd">
                    <div class="lock-form__item">
                      <label class="lock-form__label">锁屏密码</label>
                      <el-input
                        v-model="lockForm.newPassword"
                        type="password"
                        placeholder="请输入锁屏密码（至少 4 位）"
                        show-password
                        clearable
                      />
                    </div>
                    <div class="lock-form__item">
                      <label class="lock-form__label">确认密码</label>
                      <el-input
                        v-model="lockForm.confirmPassword"
                        type="password"
                        placeholder="请再次输入锁屏密码"
                        show-password
                        clearable
                      />
                    </div>
                    <el-button type="primary" class="lock-form__submit" :loading="lockSetting" @click="handleSetLockPwd">
                      设置密码
                    </el-button>
                  </el-form>
                </template>
              </div>
            </el-tab-pane>

            <!-- 扩展页签：页面包经 registerProfileTabExtensions 登记，懒加载内容组件 -->
            <el-tab-pane
              v-for="ext in profileTabs"
              :key="ext.id"
              :name="`ext:${ext.id}`"
              lazy
            >
              <template #label>
                <span class="flex items-center gap-4px">
                  <el-icon v-if="ext.icon" :size="15"><component :is="ext.icon" /></el-icon>
                  <span>{{ ext.label }}</span>
                  <span v-if="badgeText(ext) != null" class="mine-ext-badge" :class="badgeClass(ext)">{{ badgeText(ext) }}</span>
                </span>
              </template>
              <component :is="ext.component" :key="ext.retryKey" />
            </el-tab-pane>
          </el-tabs>

          <!-- 开发调试面板：仅 dev 构建展示已登记的个人扩展，便于宿主验收登记结果 -->
          <div v-if="showProfileDebug" class="mine-ext-debug">
            <div class="mine-ext-debug__title">个人扩展（开发调试）</div>
            <el-table :data="profileDebugSnapshot" size="small" border>
              <el-table-column prop="kind" label="类型" width="70" />
              <el-table-column prop="id" label="标识" min-width="120" show-overflow-tooltip />
              <el-table-column prop="label" label="标题" min-width="120" show-overflow-tooltip />
              <el-table-column prop="source" label="来源" min-width="100" show-overflow-tooltip />
              <el-table-column prop="target" label="目标" min-width="140" show-overflow-tooltip />
              <el-table-column prop="enabled" label="启用" width="70">
                <template #default="{ row }">
                  <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? "是" : "否" }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="badgeTone" label="角标" width="90" />
            </el-table>
          </div>
        </el-card>
      </el-col>
    </el-row>
  </div>
  </el-card>
</template>

<script setup lang="ts" name="minePage">
// @ts-nocheck
import { nextTick, onMounted, onUnmounted, reactive, ref, computed, watch, defineAsyncComponent, defineComponent, h, markRaw } from "vue";
import { UserFilled, User, Iphone, Message, Collection, Lock, Key, Picture, PictureFilled, Document, MagicStick, Star } from "@element-plus/icons-vue";
import { msgError, msgSuccess, msgBox, useProfileTabExtensions, resolveProfileBadge, getProfileExtensionDebugSnapshot, type ProfileTabExtension, type ProfileVisibilityContext } from "@repo/core";
import { useRoute, useRouter } from "vue-router";
import type { VerifyCodeSentResult } from "@repo/core";
import { getUserInfo, getAccessToken, normalizeUrl, resolveUserDisplayInfo, Http, sha256Hex } from "@repo/utils";
import { getConfig } from "@repo/config";
import { defaultAvatarUrl } from "@repo/assets";
import { useWornAvatarFrame } from "@repo/theme/koi/components/useWornAvatarFrame";
import AvatarFramePanel from "@repo/theme/koi/components/AvatarFramePanel.vue";
import AnimatedAvatarPanel from "@repo/theme/koi/components/AnimatedAvatarPanel.vue";
import WallpaperPanel from "@repo/theme/koi/components/wallpaper/WallpaperPanel.vue";
import OrnamentPanel from "@repo/theme/koi/components/ornaments/OrnamentPanel.vue";
import OrnamentBadge from "@repo/theme/koi/components/ornaments/OrnamentBadge.vue";
import ThirdBindPanel from "./components/ThirdBindPanel.vue";
import useAuthStore from "@repo/pinia/modules/auth";
import useUserStore from "@repo/pinia/modules/user";
import ReDialog from "@repo/ui/re-dialog";
/**
 * ReTable 懒加载。
 *
 * <p>「我的」是框架固定页面，随首屏一起静态加载；而 ReTable 会整包拉
 * vxe-table + vxe-pc-ui（dev 5.2MB / 生产也上百 KB）。登录日志表格只在
 * 用户切到那个页签时才需要，没必要让首屏替它买单。</p>
 */
const ReTable = defineAsyncComponent(() => import("@repo/ui/re-table").then((m) => m.default));
import type { ReTableColumn } from "@repo/ui/re-table";
import { ReRadioGroup, ReRadioButton, ReRadio } from "@repo/ui/re-kit";

const authStore = useAuthStore();
const userStore = useUserStore();

/** 头像裁剪组件（异步加载，按需打包） */
const ReAvatarCrop = defineAsyncComponent(
  () => import("@repo/ui/re-avatar-crop").then((m) => m.default),
);

/** 头像上传 URL：框架 baseUrl + 上传接口（url.upload 统一来源，回退 /v2/file/upload） */
const avatarUploadUrl = computed(() => {
  const baseUrl = getConfig()?.http?.baseUrl || "";
  const uploadUrl = getConfig()?.url?.upload || "/v2/file/upload";
  return normalizeUrl(baseUrl, uploadUrl);
});

/** 上传请求头：带 Bearer token */
const avatarHeaders = computed(() => {
  const token = userStore.accessToken || getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
});

/** 上传额外参数（fileBucket 为后端必填） */
const avatarData = { fileBucket: "default", ossType: "FILESYSTEM" };

/**
 * 上传成功后：持久化 sysUserAvatar，刷新登录用户信息
 *
 * <p>走自助端点 {@code PUT /v2/user/updateProfile}（后端会清空 sysUserId、不做管理员校验），
 * 不用管理员端点 {@code /v2/user/update}——后者在收紧部署里常被停用/未部署，
 * 探测会命中 404，把「更换头像 / 保存」入口整个禁掉。</p>
 */
async function handleAvatarSuccess(_response: unknown, url: string): Promise<void> {
  if (!url) return;
  mine.value.avatar = url;
  try {
    const res = await saveSelfProfile({ sysUserAvatar: url });
    if (Http.isSuccessful(res)) {
      msgSuccess("头像已更新");
      await authStore.getLoginUserInfo();
      refreshMine();
    } else {
      msgError(res?.msg || "头像保存失败");
    }
  } catch (e) {
    if (isEndpointMissing(e)) {
      mineUpdateSupported.value = false;
      msgError("当前部署未开放头像保存，图片未应用");
    } else {
      msgError("头像保存失败：" + ((e as Error)?.message || "网络异常"));
    }
  }
}

function handleAvatarError(err: unknown): void {
  console.error("[mine] avatar upload failed", err);
  msgError("头像上传失败");
}

/** 个人信息展示（来自 authStore.loginUser + 框架 storage 的 userInfo） */
const mine = ref({
  avatar: "",
  loginName: "",
  nickname: "",
  phone: "",
  email: "",
  emailVerified: 0,
  emailVerifyTime: "",
  roles: "",
  avatarFrame: 0,
  avatarFrameShow: 0,
  birthday: "",
});

/** el-card 标签选择 name */
const activeName = ref("first");

/**
 * 扩展页签：页面包经 registerProfileTabExtensions 登记（签到/打卡等）。
 * loader 是动态 import，模板渲染时包装成 defineAsyncComponent 并缓存，避免重复加载；
 * 排序与启停由 core 注册表统一口径。
 */
const route = useRoute();
const router = useRouter();
/** 扩展页签懒加载占位：渲染函数实现（Vite 用运行时构建，template 字符串会在运行时报错） */
const ProfileTabLoading = markRaw(
  defineComponent({
    name: "ProfileTabLoading",
    setup: () => () =>
      h("div", { class: "mine-ext-loading", role: "status", "aria-live": "polite" }, [
        h("span", { class: "mine-ext-loading__bar" }),
        h("span", "正在加载…"),
      ]),
  }),
);
const ProfileTabError = markRaw(
  defineComponent({
    name: "ProfileTabError",
    setup: () => () =>
      h("div", { class: "mine-ext-error", role: "alert" }, [
        h("span", "该页签加载失败，请切换其他页签后重试。"),
      ]),
  }),
);
const registeredProfileTabs = useProfileTabExtensions();
const profileTabCache = new Map<string, ReturnType<typeof defineAsyncComponent>>();
const profileTabRetry = ref<Record<string, number>>({});

/** 权限可见性上下文：与顶栏 ReUser 同口径，权限码/角色取 user 与 auth 两处并集 */
const visibilityContext = computed<ProfileVisibilityContext>(() => ({
  permissions: [...new Set([...(userStore.perms ?? []), ...(authStore.buttonList ?? [])])],
  roles: [...new Set([...(userStore.roles ?? []), ...(authStore.roleList ?? [])])],
  loggedIn: Boolean(userStore.accessToken || userStore.token || getAccessToken()),
}));

/** 按权限谓词过滤后的扩展页签；谓词抛错时降级为隐藏 */
const visibleProfileTabs = computed(() =>
  registeredProfileTabs.value.filter((ext) => {
    if (!ext.visible) return true;
    try {
      return ext.visible(visibilityContext.value) !== false;
    } catch {
      return false;
    }
  }),
);

const profileTabs = computed(() =>
  visibleProfileTabs.value.map((ext) => {
    let comp = profileTabCache.get(ext.id);
    if (!comp) {
      comp = defineAsyncComponent({
        loader: () =>
          ext.loader().then((m: any) => markRaw(m?.default ?? m)),
        loadingComponent: ProfileTabLoading,
        errorComponent: ProfileTabError,
        onError: (error, retry, fail) => {
          // 首次失败给一次自动重试机会；再失败才展示错误占位并切到重试态
          const retries = profileTabRetry.value[ext.id] ?? 0;
          if (retries < 1) {
            profileTabRetry.value = { ...profileTabRetry.value, [ext.id]: retries + 1 };
            retry();
          } else {
            fail();
          }
          console.warn(`[mine] 扩展页签加载失败: ${ext.id}`, error);
        },
      });
      profileTabCache.set(ext.id, comp);
    }
    return { ...ext, component: comp, retryKey: profileTabRetry.value[ext.id] ?? 0 };
  }),
);

/** 角标求值：空值不渲染 */
function badgeText(ext: ProfileTabExtension): string | number | null {
  return resolveProfileBadge(ext.badge);
}

/** 角标语义类名 */
function badgeClass(ext: ProfileTabExtension): string {
  return `mine-ext-badge--${ext.badgeTone ?? "neutral"}`;
}

/** 开发调试快照：仅 dev 构建渲染，便于宿主验收登记结果 */
const profileDebugSnapshot = computed(() => getProfileExtensionDebugSnapshot());
const showProfileDebug = computed(() => import.meta.env.DEV && profileDebugSnapshot.value.length > 0);

/** 菜单快捷入口的 tab 参数跳过来时定位到对应扩展页签（无参数或未登记则保持默认页签） */
watch(
  () => route.query.tab,
  (tab) => {
    const id = Array.isArray(tab) ? tab[0] : tab;
    if (typeof id === "string" && id && profileTabs.value.some((e) => e.id === id)) {
      activeName.value = `ext:${id}`;
    }
  },
  { immediate: true },
);

/** 手动切到扩展页签时同步回 URL（刷新/分享可直达），切回内置页签时清掉 tab 参数 */
watch(activeName, (name) => {
  const currentTab = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab;
  if (typeof name === "string" && name.startsWith("ext:")) {
    const id = name.slice(4);
    if (currentTab !== id) {
      void router.replace({ query: { ...route.query, tab: id } }).catch(() => {});
    }
  } else if (currentTab) {
    const query = { ...route.query };
    delete query.tab;
    void router.replace({ query }).catch(() => {});
  }
});

/** 能力开关：进入系统时由 /v2/setting/default 下发（sys_setting_code = other.xxx.enable），默认开启 */
const frameEnabled = computed(() => getConfig()?.other?.avatarFrame?.enable ?? true);
/** 壁纸开关：默认关闭（与 shared.ts 的默认值一致），关闭时页签不出现 */
const wallpaperEnabled = computed(() => getConfig()?.other?.wallpaper?.enable === true);
const ornamentEnabled = computed(() => getConfig()?.other?.ornament?.enable === true);
const personalConfigEnabled = computed(() => getConfig()?.other?.personalConfig?.enable ?? true);

/** 默认头像（与顶部 ReUser 一致） */
const DEFAULT_AVATAR = defaultAvatarUrl;

/** 展示用头像：无头像时回退默认头像（与顶部一致） */
const mineAvatar = computed<string>({
  get: () => mine.value.avatar || DEFAULT_AVATAR,
  set: (v: string) => {
    mine.value.avatar = v;
  },
});

/** 头像框：数据源取 /me 最新结果（个人中心刚改完要立刻看到），层尺寸按头像裁剪区 104px */
const {
  visible: mineFrameVisible,
  layerStyle: mineFrameLayer,
  spillPx: frameSpill,
  defaultStyle: defaultFrame,
} = useWornAvatarFrame(() => mine.value);

/**
 * 框架 storage 里缓存的 /me 原始报文（authStore.getLoginUserInfo 写入）。
 *
 * <p>进入本页时 onMounted 已经 await 过一次 getLoginUserInfo()，再直接打 /me
 * 就是同一份数据的第二次请求；这里优先复用缓存，只有缓存为空时才补一次。</p>
 */
const readCachedMine = (): Record<string, any> | null => {
  const cached = getUserInfo<Record<string, any>>();
  if (!cached) return null;
  // 零值占位（只有 key 没有主体）不算命中，避免展示空白资料
  return cached.sysUserId || cached.sysUserUsername || cached.username ? cached : null;
};

/** 读取登录用户信息到展示区与表单；force=true 时跳过缓存重新拉 /me */
const refreshMine = async (force = false) => {
  try {
    let data = force ? null : readCachedMine();
    if (!data) {
      const { getApiHttp } = await import("@repo/core");
      const res = await getApiHttp().get("/v2/user/me").then((r) => r.data);
      data = res?.data ?? {};
    }
    
    mine.value = {
      avatar: data.avatar || getConfig()?.login?.avatarUrl || "",
      loginName: data.sysUserUsername || data.username || "",
      nickname: data.sysUserNickname || data.nickname || "",
      phone: data.sysUserPhone || "",
      email: data.sysUserEmail || "",
      emailVerified: data.sysUserEmailVerified ?? 0,
      emailVerifyTime: data.sysUserEmailVerifyTime || "",
      roles: [...new Set<string>(data.roles ?? [])].join("、") || [...new Set<string>(authStore.roleList ?? [])].join("、") || "",
      avatarFrame: data.sysUserAvatarFrame ?? 0,
      avatarFrameShow: data.sysUserAvatarFrameShow ?? 0,
      birthday: data.sysUserBirthday || "",
    };
    mineForm.value = {
      sysUserId: data.sysUserId ?? data.userId ?? "",
      sysUserUsername: mine.value.loginName,
      sysUserNickname: mine.value.nickname,
      sysUserPhone: mine.value.phone,
      sysUserEmail: mine.value.email,
      sysUserCard: data.sysUserCard ?? "",
      sysUserSex: data.sysUserSex ?? 0,
    };
    // 服务端回读即新基准：否则首帧空表单建立的基线会让「无改动」恒判为脏
    snapshotMineBaseline();
  } catch (e) {
    console.error("获取用户信息失败", e);
  }
};

/** 基本资料 Begin */
const mineFormRef = ref<any>();
const mineSaving = ref(false);
const mineForm = ref<any>({
  sysUserId: "",
  sysUserUsername: "",
  sysUserNickname: "",
  sysUserPhone: "",
  sysUserEmail: "",
  sysUserCard: "",
  sysUserSex: 0,
});

/** 上次回填的表单快照：用于脏状态判定与只发改动字段（避免整表保存触发无关守卫） */
const mineBaseline = ref<Record<string, unknown>>({});
watch(
  () => ({ ...mineForm.value }),
  (cur) => {
    if (Object.keys(mineBaseline.value).length === 0) {
      mineBaseline.value = { ...cur };
    }
  },
  { immediate: true },
);
const mineDirty = computed(() =>
  Object.keys(mineBaseline.value).some(
    (k) => String(mineForm.value[k] ?? "") !== String(mineBaseline.value[k] ?? ""),
  ),
);

/** 保存成功后刷新基准快照 */
function snapshotMineBaseline() {
  mineBaseline.value = { ...mineForm.value };
}

/** 清空表单数据并回填当前用户信息 */
const resetMineForm = () => {
  nextTick(() => {
    mineFormRef.value?.resetFields();
  });
  refreshMine();
};

/** 表单规则：手机号/邮箱选填，填了才校验格式（存量账号手机号为空时不应阻断保存） */
const mineRules = reactive({
  sysUserUsername: [{ required: true, message: "请输入登录名称", trigger: "blur" }],
  sysUserNickname: [{ required: true, message: "请输入用户名称", trigger: "blur" }],
  sysUserPhone: [
    {
      validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
        if (!value || /^1[3-9]\d{9}$/.test(value)) {
          callback();
        } else {
          callback(new Error("手机号格式不正确"));
        }
      },
      trigger: "blur",
    },
  ],
  sysUserEmail: [
    {
      validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
        if (!value || /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(value)) {
          callback();
        } else {
          callback(new Error("邮箱格式不正确"));
        }
      },
      trigger: "blur",
    },
  ],
});

/** 部署能力：自助资料端点是否可用；仅在真实保存命中 404 后才置 false（不再靠探测预判——探测误判会把入口彻底锁死） */
const mineUpdateSupported = ref(true);

/** 判断异常是否为「端点未部署（404）」 */
function isEndpointMissing(e: unknown): boolean {
  const err = e as { response?: { status?: number }; status?: number } | null;
  return err?.response?.status === 404 || err?.status === 404;
}

/**
 * 自助写入「自己的档案」（头像 / 基本资料 / 头像框）。
 *
 * <p>优先个人中心专用端点 {@code PUT /v2/user/updateProfile}（后端会清空 sysUserId、
 * 不做管理员校验）；个别部署未提供该端点时，回退到通用端点 {@code /v2/user/update}。
 * 调用方只传要改的字段；sysUserId 一律不外发（带上会被判成「更新他人」）。</p>
 *
 * @param payload 要更新的字段
 * @returns 后端返回体
 */
async function saveSelfProfile(payload: Record<string, unknown>) {
  const { getApiHttp } = await import("@repo/core");
  try {
    return await getApiHttp()
      .put("/v2/user/updateProfile")
      .data(payload)
      .then<{ code?: string; msg?: string; success?: boolean }>((r) => r.data);
  } catch (e) {
    if (!isEndpointMissing(e)) throw e;
    return getApiHttp()
      .put("/v2/user/update")
      .data(payload)
      .then<{ code?: string; msg?: string; success?: boolean }>((r) => r.data);
  }
}

/** 保存基本资料（PUT /v2/user/updateProfile，目标行由令牌决定，不传 sysUserId） */
const handleMineSave = () => {
  if (!mineFormRef.value) return;
  mineFormRef.value.validate(async (valid: boolean) => {
    if (!valid) {
      msgError("验证失败，请检查填写内容");
      return;
    }
    mineSaving.value = true;
    try {
      const { sysUserUsername, sysUserId, ...payload } = mineForm.value;
      void sysUserUsername;
      // sysUserId 不外发：目标行由令牌决定，带上会被判成「更新他人」
      // 从而撞上管理员校验（非管理员报「没有权限操作」）
      void sysUserId;
      // 只发改动字段：手机号未改时不携带，避免触发手机号守卫误拦改邮箱
      const changed: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(payload)) {
        if (String(v ?? "") !== String(mineBaseline.value[k] ?? "")) {
          changed[k] = v;
        }
      }
      if (Object.keys(changed).length === 0) {
        msgWarning("没有需要保存的修改");
        return;
      }
      const res = await saveSelfProfile(changed as Record<string, unknown>);
      if (Http.isSuccessful(res)) {
        msgSuccess("保存成功");
        // 刷新用户信息到 storage 与 auth store
        await authStore.getLoginUserInfo();
        snapshotMineBaseline();
        refreshMine();
      } else {
        // 字段级错误：后端文案含手机号/邮箱时落到对应表单项，其余保持全局提示
        const errText = res?.msg || "";
        if (errText.includes("手机号")) {
          mineFormRef.value?.validateField?.("sysUserPhone", (m: string) => m || errText).catch?.(() => {});
        } else if (errText.includes("邮箱")) {
          mineFormRef.value?.validateField?.("sysUserEmail", (m: string) => m || errText).catch?.(() => {});
        }
        msgError(errText || "保存失败");
      }
    } catch (e) {
      if (isEndpointMissing(e)) {
        mineUpdateSupported.value = false;
        msgError("当前部署未开放个人资料编辑");
      } else {
        msgError("保存失败：" + ((e as Error)?.message || "网络异常"));
      }
    } finally {
      mineSaving.value = false;
    }
  });
};
/** 基本资料 End */

/** 邮箱验证 Begin */
/** 服务器邮箱通道能力开关：由 /v2/setting/default 下发（sys_setting_code = other.emailVerify.enable），未配置则不渲染验证入口 */
const emailVerifyEnabled = computed(() => getConfig()?.other?.emailVerify?.enable === true);
const emailDialogVisible = ref(false);
const emailCode = ref("");
const emailCodeLength = ref(6);
const emailSending = ref(false);
const emailVerifying = ref(false);
const emailUnbinding = ref(false);
const emailSent = ref(false);
const maskedEmailTarget = ref("");
const emailCountdown = ref(0);
const emailExpireCountdown = ref(0);
/** 后端 expireSeconds=0 表示永久有效（长期有效、使用后即失效），不显示过期倒计时。 */
const emailPermanent = ref(false);
let emailCountdownTimer: ReturnType<typeof setInterval> | undefined;
let emailExpireTimer: ReturnType<typeof setInterval> | undefined;
let emailGeneration = 0;
let emailDisposed = false;

function emailCurrent(generation: number): boolean {
  return !emailDisposed && emailDialogVisible.value && generation === emailGeneration;
}

/** 表单邮箱与已保存邮箱不一致时，验证入口尚不可用，提示先保存 */
const emailPendingTip = computed(() => {
  if (!emailVerifyEnabled.value) return "";
  const typed = String(mineForm.value.sysUserEmail || "").trim();
  if (!typed) return "";
  if (typed !== String(mine.value.email || "").trim()) return "邮箱已修改，保存后可重新验证";
  if (mine.value.emailVerified !== 1) return "未验证，可在左侧「用户邮箱」处点击验证";
  return "";
});

/** 剩余秒数 → mm:ss */
function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

function clearEmailTimers(): void {
  if (emailCountdownTimer) clearInterval(emailCountdownTimer);
  if (emailExpireTimer) clearInterval(emailExpireTimer);
  emailCountdownTimer = undefined;
  emailExpireTimer = undefined;
}

/** 关闭时立即隔离旧请求，避免迟到响应重新启动倒计时。 */
function resetEmailVerify(): void {
  emailGeneration++;
  clearEmailTimers();
  emailCode.value = "";
  emailCodeLength.value = 6;
  emailSending.value = false;
  emailVerifying.value = false;
  emailSent.value = false;
  emailPermanent.value = false;
  maskedEmailTarget.value = "";
  emailCountdown.value = 0;
  emailExpireCountdown.value = 0;
}

watch(emailDialogVisible, (visible) => { if (!visible) resetEmailVerify(); }, { flush: "sync" });
watch(() => mine.value.email, () => { emailDialogVisible.value = false; }, { flush: "sync" });

function openEmailVerifyDialog(): void {
  if (emailDisposed || emailDialogVisible.value) return;
  if (!mine.value.email) {
    msgError("请先在基本资料中填写邮箱并保存");
    return;
  }
  emailDialogVisible.value = true;
}

/** 发送验证码：投递地址由后端取本人档案，前端不传邮箱 */
async function handleSendEmailCode(): Promise<void> {
  if (!emailCurrent(emailGeneration) || emailVerifying.value || emailCountdown.value > 0 || emailSending.value) return;
  const generation = emailGeneration;
  const startedAt = Date.now();
  emailSending.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    if (!emailCurrent(generation)) return;
    const res = await getApiHttp()
      .post("/v2/user/verify-code/send")
      .data({ channel: "EMAIL" })
      .retry(false)
      .then<{
        msg?: string;
        success?: boolean;
        data?: VerifyCodeSentResult;
      }>((r) => r.data);
    if (!emailCurrent(generation)) return;
    if (Http.isSuccessful(res)) {
      const policy = res.data;
      if (!policy || !Number.isInteger(policy.codeLength) || policy.codeLength < 4 || policy.codeLength > 6
          || !Number.isInteger(policy.intervalSeconds) || policy.intervalSeconds < 1 || policy.intervalSeconds > 86400
          || !Number.isInteger(policy.expireSeconds) || policy.expireSeconds < 0 || policy.expireSeconds > 86400) {
        throw new Error("验证码策略响应无效，请重新获取");
      }
      emailCode.value = "";
      emailCodeLength.value = policy.codeLength;
      emailSent.value = true;
      emailPermanent.value = policy.expireSeconds === 0;
      maskedEmailTarget.value = policy.maskedTarget || "";
      const resendAt = startedAt + policy.intervalSeconds * 1000;
      const expiresAt = startedAt + policy.expireSeconds * 1000;
      clearEmailTimers();
      const tick = () => {
        if (!emailCurrent(generation)) return;
        emailCountdown.value = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
        emailExpireCountdown.value = emailPermanent.value ? -1 : Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
        if (emailCountdown.value === 0 && emailExpireCountdown.value === 0) clearEmailTimers();
      };
      tick();
      if (emailCountdown.value > 0 || emailExpireCountdown.value > 0) emailCountdownTimer = setInterval(tick, 1000);
      if (emailPermanent.value) msgSuccess("验证码已发送（长期有效）");
      else if (emailExpireCountdown.value > 0) msgSuccess("验证码已发送");
      else msgError("验证码已过期，请重新获取");
    } else {
      msgError(res?.msg || "验证码发送失败");
    }
  } catch (e) {
    if (!emailCurrent(generation)) return;
    msgError("验证码发送失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    if (emailCurrent(generation)) emailSending.value = false;
  }
}

/** 校验验证码：通过后后端已把结论写入 sys_user，重新拉取 /me 以刷新标签 */
async function handleEmailVerifyConfirm(): Promise<void> {
  if (!emailCurrent(emailGeneration) || emailSending.value || emailVerifying.value) return;
  const code = emailCode.value.trim();
  const codePattern = emailSent.value ? new RegExp(`^\\d{${emailCodeLength.value}}$`) : /^\d{4,6}$/;
  if (!codePattern.test(code)) {
    msgError(emailSent.value ? `请输入 ${emailCodeLength.value} 位数字验证码` : "请输入 4–6 位数字验证码");
    return;
  }
  if (emailSent.value && !emailPermanent.value && emailExpireCountdown.value <= 0) {
    msgError("验证码已过期，请重新获取");
    return;
  }
  const generation = emailGeneration;
  emailVerifying.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    if (!emailCurrent(generation)) return;
    const res = await getApiHttp()
      .post("/v2/user/verify-code/verify")
      .data({ channel: "EMAIL", code })
      .retry(false)
      .then<{ msg?: string; success?: boolean; data?: boolean }>((r) => r.data);
    if (!emailCurrent(generation)) return;
    if (Http.isSuccessful(res) && res.data === true) {
      msgSuccess("邮箱验证成功");
      await authStore.getLoginUserInfo();
      if (!emailCurrent(generation)) return;
      refreshMine();
      emailDialogVisible.value = false;
    } else {
      msgError(res?.msg || "验证码错误或已过期");
    }
  } catch (e) {
    if (!emailCurrent(generation)) return;
    msgError("验证失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    if (emailCurrent(generation)) emailVerifying.value = false;
  }
}

/** 解绑邮箱：确认后调用本人解绑端点，成功后刷新 /me 与表单（该邮箱随后可被其他账号绑定） */
const handleEmailUnbind = async () => {
  if (emailUnbinding.value || !mine.value.email) return;
  try {
    await msgBox("解绑后该邮箱将不再属于当前账号，确认解绑？", "解绑邮箱", "确定", "取消", "warning");
  } catch {
    return;
  }
  emailUnbinding.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .post("/v2/user/verify-code/unbind")
      .data({})
      .then<{ msg?: string; success?: boolean; data?: boolean }>((r) => r.data);
    if (Http.isSuccessful(res)) {
      msgSuccess("邮箱已解绑");
      await authStore.getLoginUserInfo();
      refreshMine();
    } else {
      msgError(res?.msg || "解绑失败");
    }
  } catch (e) {
    msgError("解绑失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    emailUnbinding.value = false;
  }
};

onUnmounted(() => {
  emailDisposed = true;
  resetEmailVerify();
});
/** 邮箱验证 End */

/** 修改密码 Begin */
const pwdFormRef = ref<any>();
const pwdSaving = ref(false);
const pwdForm = ref<any>({
  oldPassword: "",
  newPassword: "",
  confirmPassword: "",
});

/** 清空表单数据 */
const resetPwdForm = () => {
  nextTick(() => {
    pwdFormRef.value?.resetFields();
  });
  pwdForm.value = {
    oldPassword: "",
    newPassword: "",
    confirmPassword: "",
  };
};

/** 表单规则 */
const pwdRules = reactive({
  oldPassword: [{ required: true, message: "请输入旧密码", trigger: "change" }],
  newPassword: [
    { required: true, message: "请输入新密码", trigger: "change" },
    { min: 6, message: "密码长度不能少于 6 位", trigger: "blur" },
  ],
  confirmPassword: [
    { required: true, message: "请输入确认密码", trigger: "change" },
    {
      validator: (_rule: unknown, value: string, callback: (e?: Error) => void) => {
        if (value !== pwdForm.value.newPassword) {
          callback(new Error("两次输入的密码不一致"));
        } else {
          callback();
        }
      },
      trigger: "blur",
    },
  ],
});

/** 保存修改密码（PUT /v2/user/updateOwner） */
const handlePwdSave = () => {
  if (!pwdFormRef.value) return;
  pwdFormRef.value.validate(async (valid: boolean) => {
    if (!valid) {
      msgError("验证失败，请检查填写内容");
      return;
    }
    pwdSaving.value = true;
    try {
      const { getApiHttp } = await import("@repo/core");
      const res = await getApiHttp()
        .put("/v2/user/updateOwner")
        .data(pwdForm.value)
        .then<{ code?: string; msg?: string; success?: boolean }>((r) => r.data);
      if (Http.isSuccessful(res)) {
        msgSuccess("密码修改成功");
        resetPwdForm();
      } else {
        msgError(res?.msg || "密码修改失败");
      }
    } catch (e) {
      msgError("密码修改失败：" + ((e as Error)?.message || "网络异常"));
    } finally {
      pwdSaving.value = false;
    }
  });
};
/** 修改密码 End */

/** 账号安全（TOTP 两步验证）Begin */
/** 部署能力：两步验证端点（/v2/user/totp/*）是否由当前后端提供；未部署时隐藏「账号安全」页签 */
const totpSupported = ref(true);
const totpEnabled = ref(false);
const totpLoading = ref(false);
const totpUnbinding = ref(false);
const totpVerifying = ref(false);
const totpDialogVisible = ref(false);
const totpUri = ref("");
const totpSecret = ref("");
const totpCode = ref("");
/** 绑定方式：scan 扫码（默认）/ manual 手动输入密钥 */
const totpBindMode = ref<"scan" | "manual">("scan");
/** 由 otpauth 绑定链接渲染出的二维码 dataURL */
const totpQrcode = ref("");
/** 本次是否由「未开启」状态新拉取了密钥：取消时需回滚，否则会留下未验证的密钥 */
const totpPendingRollback = ref(false);

/** 二次验证偏好（用户自选三选一；未选时已绑 TOTP 推断为 TOTP） */
const sfMethod = ref("NONE");
const sfChosen = ref("");
const sfSaving = ref(false);
const sfEmailVerified = computed(() => mine.value.emailVerified === 1);
const sfHasPhone = computed(() => /^1[3-9]\d{9}$/.test(String(mine.value.phone || "")));
const sfDirty = computed(() => sfMethod.value !== sfChosen.value);
const sfHint = computed(() => {
  if (!sfHasPhone.value && !sfEmailVerified.value && !totpEnabled.value) {
    return "尚未绑定可用方式：先在基本资料绑定并验证邮箱/手机号，或在下方绑定验证器。";
  }
  if (sfMethod.value === "EMAIL") return "将通过已验证邮箱接收验证码。";
  if (sfMethod.value === "SMS") return "将通过已绑定手机号接收验证码。";
  if (sfMethod.value === "TOTP") return "将通过验证器 App 动态码校验。";
  return "不开启时仅凭一级登录方式进入系统。";
});

/** 读取本人二次验证偏好 */
async function loadSecondFactorPreference() {
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .get("/v2/user/second-factor/preference")
      .then((r: any) => r.data);
    const d = res?.data || {};
    const eff = String(d.effective || "").toUpperCase();
    const chosen = String(d.chosen || "").toUpperCase();
    sfChosen.value = chosen || eff || "NONE";
    sfMethod.value = sfChosen.value;
  } catch (e) {
    console.error("[mine] 读取二次验证偏好失败", e);
  }
}

/** 保存本人二次验证偏好 */
async function saveSecondFactorPreference() {
  if (sfSaving.value || !sfDirty.value) return;
  sfSaving.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .post("/v2/user/second-factor/preference")
      .data({ method: sfMethod.value })
      .then((r: any) => r.data);
    if (Http.isSuccessful(res)) {
      msgSuccess("二次验证方式已保存");
      sfChosen.value = sfMethod.value;
    } else {
      msgError(res?.msg || "保存失败");
    }
  } catch (e) {
    msgError("保存失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    sfSaving.value = false;
  }
}

/** 动态码校验使用的账号名（verify 接口按用户名查库） */
const totpUsername = computed(() => mine.value.loginName || userStore.username || "");

/** 把绑定链接渲染成二维码；失败则退回手动方式，不留空白面板 */
const renderTotpQrcode = async (uri: string) => {
  totpQrcode.value = "";
  try {
    const { default: QRCode } = await import("qrcode");
    totpQrcode.value = await QRCode.toDataURL(uri, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#1f2329ff", light: "#ffffffff" },
    });
  } catch (e) {
    console.error("[mine] 生成两步验证二维码失败", e);
    totpBindMode.value = "manual";
  }
};

/** 读取当前账号的 2FA 绑定状态（后端返回裸 Boolean） */
const loadTotpStatus = async () => {
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .get("/v2/user/totp/status")
      .then((r: any) => r.data);
    totpEnabled.value = res?.data === true;
  } catch (e) {
    if (isEndpointMissing(e)) {
      // 当前部署未提供两步验证能力：隐藏「账号安全」页签，不留死按钮
      totpSupported.value = false;
      totpEnabled.value = false;
      return;
    }
    console.error("[mine] 获取 2FA 状态失败", e);
    totpEnabled.value = false;
  }
};

/** 拉取绑定链接：后端会在密钥为空时生成并落库，因此取消时需要回滚 */
const openTotpBind = async () => {
  totpLoading.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .get("/v2/user/totp/generateUri")
      .then((r: any) => r.data);
    const uri = String(res?.data ?? "");
    if (!uri) {
      msgError(res?.msg || "获取绑定链接失败");
      return;
    }
    totpUri.value = uri;
    totpSecret.value = uri.match(/[?&]secret=([^&]+)/)?.[1] ?? "";
    totpCode.value = "";
    totpBindMode.value = "scan";
    totpPendingRollback.value = !totpEnabled.value;
    totpDialogVisible.value = true;
    await renderTotpQrcode(uri);
  } catch (e) {
    msgError("获取绑定链接失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    totpLoading.value = false;
  }
};

/** 用验证器生成的动态码完成绑定（校验通过即视为已开启，密钥已落库） */
const handleTotpConfirm = async () => {
  if (!/^\d{6}$/.test(totpCode.value)) {
    msgError("请输入 6 位动态码");
    return;
  }
  if (!totpUsername.value) {
    msgError("未获取到登录账号，请刷新后重试");
    return;
  }
  totpVerifying.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .get("/v2/user/totp/verify")
      .query({ code: totpCode.value, username: totpUsername.value } as Record<string, unknown>)
      .then<{ code?: string; data?: boolean; msg?: string; success?: boolean }>((r) => r.data);
    if (Http.isSuccessful(res) && res?.data === true) {
      totpPendingRollback.value = false;
      totpEnabled.value = true;
      totpDialogVisible.value = false;
      msgSuccess("两步验证已开启");
    } else {
      msgError(res?.msg || "验证码错误或已过期");
    }
  } catch (e) {
    msgError("验证码校验失败：" + ((e as Error)?.message || "网络异常"));
  } finally {
    totpVerifying.value = false;
  }
};

/** 解绑 2FA；silent 用于取消绑定时的静默回滚 */
const doTotpUnbind = async (silent: boolean) => {
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .put("/v2/user/totp/unbind")
      .then<{ code?: string; data?: boolean; msg?: string; success?: boolean }>((r) => r.data);
    if (Http.isSuccessful(res)) {
      totpEnabled.value = false;
      if (!silent) msgSuccess("两步验证已关闭");
    } else if (!silent) {
      msgError(res?.msg || "操作失败");
    }
  } catch (e) {
    if (!silent) msgError("操作失败：" + ((e as Error)?.message || "网络异常"));
  }
};

const handleTotpUnbind = async () => {
  try {
    await msgBox("关闭后登录不再校验动态验证码，确认关闭两步验证？", "关闭两步验证", "确定", "取消", "warning");
  } catch {
    return;
  }
  totpUnbinding.value = true;
  await doTotpUnbind(false);
  totpUnbinding.value = false;
};

/** 绑定弹窗关闭：未确认成功的密钥回滚，避免留下形同开启的未验证密钥 */
const handleTotpDialogClosed = async () => {
  totpQrcode.value = "";
  totpBindMode.value = "scan";
  if (!totpPendingRollback.value) return;
  totpPendingRollback.value = false;
  totpUri.value = "";
  totpSecret.value = "";
  totpCode.value = "";
  await doTotpUnbind(true);
};

const copyTotpText = async (text: string) => {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    msgSuccess("已复制");
  } catch {
    msgError("复制失败，请手动选择文本复制");
  }
};
/** 账号安全（TOTP 两步验证）End */

/** 登录日志 Begin */
/** ReIpText 的 default 已是异步组件，不能当函数调用（`m.default()` 会抛 not a function） */
const ReIpText = defineAsyncComponent(() => import("@repo/ui/re-ip-text").then((m) => m.default));

const loginLogLoading = ref(false);
const loginLogLoaded = ref(false);
/** 部署能力：登录日志端点（/v2/user/log/mine-logs）是否由当前后端提供；未部署时隐藏「登录日志」页签 */
const loginLogSupported = ref(true);
const loginLogRows = ref<Record<string, any>[]>([]);
const loginLogTotal = ref(0);
const loginLogPage = ref(1);
const loginLogPageSize = 5;

/**
 * 登录日志列配置：原 5 个 el-table-column 收敛到此处。
 *
 * <p>标题都是字面量（没有 {@code t(...)}），故用普通常量即可；两处没有 prop 的
 * 模板列各造一个稳定合成 prop（{@code browserSystem}），带模板的列配 {@code slot}，
 * 模板侧用 {@code #col-<prop>} 接回原 {@code #default} 内容。</p>
 */
const loginLogColumns: ReTableColumn[] = [
  { prop: "createTime", label: "登录时间", width: 165 },
  { prop: "sysLogIp", label: "IP / 归属地", minWidth: 200, slot: "sysLogIp" },
  { prop: "browserSystem", label: "浏览器 / 系统", minWidth: 170, slot: "browserSystem" },
  { prop: "sysLogLoginType", label: "方式", width: 90 },
  { prop: "sysLogStatus", label: "状态", width: 80, slot: "sysLogStatus" },
];

/** 拉取当前账号的登录记录（后端已按 create_by / 登录名过滤并按时间倒序） */
async function loadLoginLogs(): Promise<void> {
  loginLogLoading.value = true;
  try {
    const { getApiHttp } = await import("@repo/core");
    const res = await getApiHttp()
      .get("/v2/user/log/mine-logs")
      .query({ page: loginLogPage.value, pageSize: loginLogPageSize })
      .then((r) => r.data);
    loginLogRows.value = res?.data?.data ?? [];
    loginLogTotal.value = res?.data?.total ?? 0;
    loginLogLoaded.value = true;
  } catch (e) {
    if (isEndpointMissing(e)) {
      // 当前部署未提供登录日志能力：隐藏「登录日志」页签，不留空表误导
      loginLogSupported.value = false;
      return;
    }
    console.error("登录日志加载失败", e);
    msgError("登录日志加载失败");
  } finally {
    loginLogLoading.value = false;
  }
}

function handleLoginLogPage(page: number): void {
  loginLogPage.value = page;
  loadLoginLogs();
}

/** 登录失败行标红 */
function loginLogRowClass({ row }: { row: Record<string, any> }): string {
  return row.sysLogStatus === 0 ? "login-log__row--fail" : "";
}

watch(activeName, (name) => {
  if (name === "logs" && !loginLogLoaded.value && !loginLogLoading.value) {
    loadLoginLogs();
  }
});
/** 登录日志 End */

/** 锁屏设置 Begin */
const lockHasPassword = ref(false);
const lockSetting = ref(false);
const lockResetting = ref(false);
const lockClearing = ref(false);
const lockForm = ref({ newPassword: "", confirmPassword: "" });
const LOCK_KEY = "lock-screen";

async function sha256(text: string): Promise<string> {
  return sha256Hex(text);
}

function readLockHash(): string | null {
  try { return localStorage.getItem(LOCK_KEY); }
  catch { return null; }
}

function initLockState(): void {
  lockHasPassword.value = !!readLockHash();
}

function handleSetLockPwd(): void {
  if (!lockForm.value.newPassword) { msgError("请输入锁屏密码"); return; }
  if (lockForm.value.newPassword.length < 4) { msgError("密码至少 4 位"); return; }
  if (lockForm.value.newPassword !== lockForm.value.confirmPassword) { msgError("两次密码不一致"); return; }
  lockSetting.value = true;
  sha256(lockForm.value.newPassword).then(async (hash) => {
    localStorage.setItem(LOCK_KEY, hash);
    lockHasPassword.value = true;
    lockForm.value = { newPassword: "", confirmPassword: "" };
    msgSuccess("锁屏密码设置成功");
    lockSetting.value = false;
    // 通知 LockScreen worker 从 localStorage 同步状态（不传递明文密码）
    window.dispatchEvent(new CustomEvent("lock:password", { detail: { action: "sync" } }));
  });
}

async function handleResetLockPwd(): Promise<void> {
  try {
    await msgBox("确定要重置锁屏密码吗？重置后需重新设置。", "确认重置", "确定", "取消", "warning");
  } catch { return; }
  lockResetting.value = true;
  localStorage.removeItem(LOCK_KEY);
  lockHasPassword.value = false;
  msgSuccess("锁屏密码已重置");
  lockResetting.value = false;
  window.dispatchEvent(new CustomEvent("lock:password", { detail: { action: "reset" } }));
}

async function handleClearLockPwd(): Promise<void> {
  try {
    await msgBox("确定要取消锁屏吗？取消后锁屏保护将关闭。", "取消锁屏", "确定", "取消", "warning");
  } catch { return; }
  lockClearing.value = true;
  localStorage.removeItem(LOCK_KEY);
  lockHasPassword.value = false;
  msgSuccess("已取消锁屏");
  lockClearing.value = false;
  window.dispatchEvent(new CustomEvent("lock:password", { detail: { action: "reset" } }));
}

function handleLockNow(): void {
  window.dispatchEvent(new CustomEvent("lock:screen"));
}
/** 锁屏设置 End */

onMounted(async () => {
  // 主动拉取 /v2/user me，刷新 storage 中的头像 / 手机 / 邮箱 / 角色等信息
  await authStore.getLoginUserInfo();
  refreshMine();
  initLockState();
  loadTotpStatus();
  loadSecondFactorPreference();
  // 登录日志预载：端点未部署时在用户点开前就把「登录日志」页签隐藏
  void loadLoginLogs();
  // 监听 Storage 事件（跨标签页同步）
  window.addEventListener("storage", (e) => {
    if (e.key === LOCK_KEY) {
      lockHasPassword.value = !!e.newValue;
    }
  });
});
</script>

<style scoped lang="scss">
/* 扩展页签角标：与顶栏菜单计数徽标同款灰底 */
.mine-ext-badge {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.5;
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &--urgent {
    background: var(--status-error-bg);
    color: var(--status-error-text);
  }

  &--warning {
    background: var(--sev-p2-bg);
    color: var(--sev-p2-text);
  }

  &--ok {
    background: var(--sev-p3-bg);
    color: var(--sev-p3-text);
  }
}

/* 扩展页签懒加载占位：骨架条 + 文案，同页签盒形 */
.mine-ext-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 120px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.mine-ext-loading__bar {
  width: 120px;
  height: 10px;
  border-radius: 999px;
  background: var(--bg-fill);
}

.mine-ext-error {
  display: flex;
  align-items: center;
  min-height: 120px;
  color: var(--status-error-text);
  font-size: 13px;
}

/* 开发调试面板：只在 dev 构建渲染 */
.mine-ext-debug {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}

.mine-ext-debug__title {
  margin-bottom: 8px;
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

/* 页面壳高度：外层卡片至少补足内容区可视高度（el-main 内容高减去上下各 10px 外边距），
   页面内容更高时继续随内容增长，由 el-main 滚动，不固定高度、不裁切。
   卡片 body 的 flex 列布局由 :body-style 提供，下面的 flex 链才能把高度传给右侧页签卡片。 */
.mine-page-shell {
  min-height: calc(100% - 20px);
  /* 外层壳只负责留白与高度，不再铺白色：页面统一用系统页面底色，
     白色留给内容卡片，避免卡片和背景同色、整页一片白。 */
  background: transparent;
  border-color: transparent;
}

.mine-page {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
}

.mine-page > .el-row {
  flex: 1 0 auto;
}

.mine-page > .el-row > .el-col {
  display: flex;
}

.mine-page > .el-row > .el-col > .el-card {
  flex: 1;
}

.mine-page :deep(.re-avatar-crop__trigger) {
  width: 104px;
  height: 104px;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid var(--el-border-color-lighter);
}

.mine-page :deep(.re-avatar-crop__preview img),
.mine-page :deep(.re-avatar-crop__placeholder) {
  width: 100%;
  height: 100%;
  border-radius: 50%;
}

.mine-page :deep(.re-avatar-crop__placeholder) {
  font-size: 40px;
  color: var(--el-text-color-placeholder);
}

.mine-avatar-frame-box {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.mine-avatar-frame-layer {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 1;
  background-size: 100% 100%;
  background-repeat: no-repeat;
  background-position: center;
  pointer-events: none;
}

.lock-panel {
  max-width: 480px;
  margin: 0 auto;
  padding: 8px 0 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.lock-panel__header {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 24px;
}

.lock-panel__icon {
  width: 56px;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  color: var(--el-color-primary);
  background: linear-gradient(135deg, rgba(64, 158, 255, 0.14), rgba(64, 158, 255, 0.04));
  box-shadow: 0 6px 16px rgba(64, 158, 255, 0.15);
  margin-bottom: 14px;
}

.lock-panel__title {
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.lock-panel__desc {
  margin-top: 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.lock-status {
  width: 100%;
  border-radius: 12px;
  padding: 22px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  transition: all 0.2s;
}

.lock-status--enabled {
  background: linear-gradient(135deg, rgba(103, 194, 58, 0.1), rgba(103, 194, 58, 0.03));
  border: 1px solid rgba(103, 194, 58, 0.3);
}

.lock-status--disabled {
  background: var(--el-fill-color-light);
  border: 1px dashed var(--el-border-color);
}

.lock-status__badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  background: var(--el-bg-color);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
}

.lock-status--enabled .lock-status__badge {
  color: var(--el-color-success);
}

.lock-status--disabled .lock-status__badge {
  color: var(--el-text-color-secondary);
}

.lock-status__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.lock-status--enabled .lock-status__dot {
  box-shadow: 0 0 0 3px rgba(103, 194, 58, 0.18);
}

.lock-status__text {
  margin-top: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

/* 二次验证偏好卡：与账号安全面板同视觉规范 */
.sfpref {
  margin-bottom: 16px;
  padding: 16px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}
.sfpref__hint {
  margin-top: 10px;
  font-size: 12px;
  color: var(--text-secondary);
}
.sfpref__actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

/* 账号安全面板复用锁屏面板的视觉规范 */
.secure-panel {
  @extend .lock-panel;
  max-width: 560px;
}

.secure-panel__header {
  @extend .lock-panel__header;
}

.secure-panel__icon {
  @extend .lock-panel__icon;
}

.secure-panel__title {
  @extend .lock-panel__title;
}

.secure-panel__desc {
  @extend .lock-panel__desc;
  text-align: center;
  max-width: 420px;
}

.secure-status {
  @extend .lock-status;
}

.secure-status--enabled {
  @extend .lock-status--enabled;
}

.secure-status--disabled {
  @extend .lock-status--disabled;
}

.secure-status__badge {
  @extend .lock-status__badge;
}

.secure-status__dot {
  @extend .lock-status__dot;
}

.secure-status__text {
  @extend .lock-status__text;
}

.secure-actions {
  @extend .lock-actions;
}

.totp-bind__mode {
  display: flex;
  justify-content: center;
  margin-bottom: 14px;
}

.totp-bind__qr {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 256px;
  margin-bottom: 14px;
}

.totp-bind__qr img {
  width: 240px;
  height: 240px;
  display: block;
  background: #fff;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.totp-bind__qr-placeholder {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.totp-bind__tip {
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  margin-bottom: 14px;
}

.totp-bind__row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.totp-bind__label {
  flex: none;
  width: 64px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.totp-bind__value {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  word-break: break-all;
  color: var(--el-text-color-primary);
}

.totp-bind__value--uri {
  color: var(--el-text-color-secondary);
}

.lock-actions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
}

.lock-form {
  width: 100%;
  max-width: 360px;
  margin-top: 20px;
}

.lock-form__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}

.lock-form__label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.lock-form__submit {
  width: 100%;
  margin-top: 4px;
}

.login-log__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.login-log__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.login-log__desc {
  flex: 1;
  min-width: 200px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.login-log__table {
  width: 100%;
}

.login-log__stack {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}

.login-log__stack span:first-child {
  color: var(--el-text-color-regular);
}

.login-log__pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.login-log :deep(.login-log__row--fail) td.el-table__cell {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}
</style>
