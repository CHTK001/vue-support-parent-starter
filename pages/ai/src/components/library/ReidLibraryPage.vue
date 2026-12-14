<template>
  <!--
    重识别库管理（独立路由 /reid-library 与「设置中心 → 底库 → 重识别库」页签共用）

    ★ 与人脸底库**同源同构**：版式（页头 / 统计 / 导入区 / 列表区 / 批量条 / 底栏）与
      样式全部走 components/library/library-panel.css，改一处三库同变。

    ★ 语义（2026-11-13 用户定稿）：**底库 = 自己导入的人**，不是观测自动落库。
      「观测」（识别页上传一帧监控画面）只回本次结果（叠框 / 命中统计），不写底库；
      底库里每一行都来自这里的「登记入库」，且**一次写入两套向量**：
      人脸特征（1:N「这是谁」）+ ReID 特征（跨帧「去过哪」）。
  -->
  <div class="lib-page" data-page="reid-library" :class="{ 'lib-page--embedded': embedded }">
    <!--
      双宿主（口径同图像库/人脸库）：独立路由 /reid-library 用全局 PageHeader；
      设置中心「底库 → 重识别库」页签传 embedded，只留一条紧凑工具条。
    -->
    <PageHeader v-if="!embedded" title="重识别库">
      <template #actions>
        <div class="lib-tools">
          <!-- 隐私显示开关（口径同人脸底库：默认关闭 = 全部不预览；人员照片同属敏感个人信息） -->
          <ReSegmented v-model="showFacesModel" :options="SHOW_FACES_OPTIONS" size="small" aria-label="人员照片显示" />
          <span class="lib-privacy-hint">{{ showFaces ? '人员照片已显示' : '人员照片已隐藏' }}</span>
          <button type="button" class="il-btn" :disabled="loading" @click="load">
            <el-icon class="il-ico"><Refresh /></el-icon><span>刷新</span>
          </button>
          <button type="button" class="il-btn" :disabled="loading || !filtered.length"
            title="导出当前筛选后的人员清单（CSV，Excel 可直接打开）" @click="exportCsv">
            <el-icon class="il-ico"><Download /></el-icon><span>导出 CSV</span>
          </button>
          <button v-if="!available" type="button" class="il-btn" @click="gotoModelConfig">
            <el-icon class="il-ico"><Setting /></el-icon><span>配置模型</span>
          </button>
          <button type="button" class="il-btn il-btn--primary" :disabled="loading || !available" @click="openEnroll">
            <el-icon class="il-ico"><Upload /></el-icon><span>登记入库</span>
          </button>
        </div>
      </template>
    </PageHeader>

    <div v-else class="lib-toolrow">
      <span class="lib-toolrow__sub">
        当前分组 <b>{{ group }}</b> · 一人一行，同时存人脸与 ReID 两套特征
        <template v-if="!available"> · 模型未就绪，登记入口暂不可用</template>
      </span>
      <div class="lib-tools">
        <ReSegmented v-model="showFacesModel" :options="SHOW_FACES_OPTIONS" size="small" aria-label="人员照片显示" />
        <span class="lib-privacy-hint">{{ showFaces ? '人员照片已显示' : '人员照片已隐藏' }}</span>
        <button type="button" class="il-btn il-btn--sm" :disabled="loading" @click="load">
          <el-icon class="il-ico"><Refresh /></el-icon><span>刷新</span>
        </button>
        <button type="button" class="il-btn il-btn--sm" :disabled="loading || !filtered.length"
          title="导出当前筛选后的人员清单（CSV，Excel 可直接打开）" @click="exportCsv">
          <el-icon class="il-ico"><Download /></el-icon><span>导出 CSV</span>
        </button>
        <button v-if="!available" type="button" class="il-btn il-btn--sm" @click="gotoModelConfig">
          <el-icon class="il-ico"><Setting /></el-icon><span>配置模型</span>
        </button>
        <button type="button" class="il-btn il-btn--sm il-btn--primary" :disabled="loading || !available"
          @click="openEnroll">
          <el-icon class="il-ico"><Upload /></el-icon><span>登记入库</span>
        </button>
      </div>
    </div>

    <!-- ── 能力未就绪：只提示，不挡列表（底库是存量数据，看不到比看到了更糟）── -->
    <ReAlert
      v-if="!available"
      class="lib-alert"
      type="warning"
      show-icon
      :closable="false"
      :title="blockedTitle"
      :description="blockedDesc"
    />

    <!--
      统计（全库口径，不受筛选影响）。前三格可点：按对应口径筛选列表
      （已导入 = 全部；双特征齐全 / 缺人脸特征各筛各的，再点一次取消）。
      「分组」只是数量统计，后端列表接口没有按分组数筛选的语义，保持纯展示。
    -->
    <section class="lib-stats">
      <button type="button" class="lib-stat" :class="{ 'is-active': statFilter === '' }"
        :aria-pressed="statFilter === '' ? 'true' : 'false'" title="已导入总数 · 点击查看全部"
        @click="statFilter = ''">
        <el-icon class="lib-stat-icon is-primary"><UserFilled /></el-icon>
        <span class="lib-stat-label">已导入</span>
        <strong class="lib-stat-value">{{ items.length }}</strong>
      </button>
      <button type="button" class="lib-stat" :class="{ 'is-active': statFilter === 'dual' }"
        :aria-pressed="statFilter === 'dual' ? 'true' : 'false'" title="点击只看双特征齐全的人员"
        @click="toggleStatFilter('dual')">
        <el-icon class="lib-stat-icon is-success"><Postcard /></el-icon>
        <span class="lib-stat-label">双特征齐全</span>
        <strong class="lib-stat-value">{{ statDual }}</strong>
      </button>
      <button type="button" class="lib-stat" :class="{ 'is-active': statFilter === 'noface' }"
        :aria-pressed="statFilter === 'noface' ? 'true' : 'false'" title="点击只看缺人脸特征的人员"
        @click="toggleStatFilter('noface')">
        <el-icon class="lib-stat-icon is-warning"><Warning /></el-icon>
        <span class="lib-stat-label">缺人脸特征</span>
        <strong class="lib-stat-value">{{ statNoFace }}</strong>
      </button>
      <div class="lib-stat">
        <el-icon class="lib-stat-icon is-info"><Files /></el-icon>
        <span class="lib-stat-label">已登记分组</span>
        <strong class="lib-stat-value">{{ groupOptions.length }}</strong>
      </div>
    </section>

      <!-- ── 导入区（与人脸底库同版式：拖放区 → 打开登记弹窗）── -->
      <section class="lib-upload">
        <div class="lib-drop" @click="openEnroll">
          <el-icon class="lib-drop-icon"><UploadFilled /></el-icon>
          <p class="lib-drop-main">点此导入新的重识别人员</p>
          <p class="lib-drop-sub">弹出登记表单，支持点击选择或把照片拖进表单</p>
        </div>
        <ul class="lib-tips">
          <li><el-icon><CircleCheck /></el-icon>一次写入人脸 + ReID 两套特征</li>
          <li><el-icon><CircleCheck /></el-icon>只收单人照，多脸会被拒绝</li>
          <li><el-icon><CircleCheck /></el-icon>观测不落库，库只放自己导入的人</li>
        </ul>
      </section>

      <!-- ── 列表区 ─────────────────────────────────────── -->
      <section class="lib-panel">
        <div class="lib-toolbar">
          <div class="lib-panel-title">
            人员列表
            <span class="lib-panel-count">共 {{ filtered.length }} 条</span>
          </div>

          <el-select
            v-model="group"
            class="lib-group"
            filterable
            allow-create
            default-first-option
            placeholder="选择或输入分组"
            title="分组是第一层隔离：不同分组各有一套向量库"
            @change="load"
          >
            <ReOption v-for="g in groupOptions" :key="g" :label="g" :value="g" />
          </el-select>

          <el-input v-model="keyword" placeholder="按名称 / 记录名检索" clearable class="lib-search">
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>

          <ReButtonGroup
            v-model="viewMode"
            :options="viewModes"
            ariaLabel="重识别库视图"
            icon-only
            density="compact"
          />
        </div>

        <!-- 网格 -->
        <div v-if="viewMode === 'grid'" v-loading="loading" class="lib-grid">
          <figure v-for="item in filtered" :key="item.id" class="lib-cell"
            :class="{ 'is-selected': selected.has(item.id) }">
            <div class="lib-thumb">
              <img v-if="showFaces && item.thumbnail && !isThumbBroken(item.id)" :src="item.thumbnail"
                :alt="labelOf(item)" loading="lazy" title="点击放大" @click="preview(item)"
                @error="markThumbBroken(item.id)" />
              <div v-else class="rl-thumb-fallback">
                <el-icon :size="26"><UserFilled /></el-icon>
              </div>

              <span class="lib-check" @click.stop="toggleSelect(item)">
                <el-icon v-if="selected.has(item.id)"><Select /></el-icon>
              </span>

              <span class="lib-badges">
                <span v-if="item.faceVectorId" class="lib-badge is-ok" title="人脸特征向量已写入（1:N 认得到）">人脸</span>
                <span v-else class="lib-badge is-warn" title="缺人脸特征向量：人脸识别管线检索不到本行">缺人脸</span>
                <span v-if="hasReidVector(item)" class="lib-badge is-dup" title="ReID 特征向量已写入（跨帧追得到）">ReID</span>
                <span v-else class="lib-badge is-warn" title="缺 ReID 特征向量：跨帧/跨镜轨迹检索不到本行">缺ReID</span>
              </span>

              <div class="lib-actions">
                <ReButton v-if="item.thumbnail" layout="square" icon="ZoomIn" tip="查看大图" aria-label="查看大图"
                  @click.stop="preview(item)" />
                <ReButton layout="square" icon="Edit" tip="编辑档案" aria-label="编辑档案"
                  :disabled="busy" @click.stop="openEdit(item)" />
                <ReButton layout="square" icon="Delete" type="danger" tip="删除" aria-label="删除"
                  :disabled="busy" @click.stop="removeOne(item)" />
              </div>
            </div>

            <figcaption class="lib-meta">
              <span class="lib-name" :title="labelOf(item)">{{ labelOf(item) }}</span>
              <span class="lib-dim">{{ formatMeta(item) }}</span>
            </figcaption>
          </figure>

          <!-- 首屏骨架：与 FaceLibraryPage 同款 shimmer，加载期不再是一片空白只等转圈 -->
          <template v-if="loading && filtered.length === 0">
            <div v-for="i in 8" :key="'sk' + i" class="lib-cell is-skeleton" aria-hidden="true">
              <div class="lib-thumb fl-skeleton"></div>
              <figcaption class="lib-meta">
                <span class="fl-skeleton sk-line"></span>
                <span class="fl-skeleton sk-line sk-short"></span>
              </figcaption>
            </div>
          </template>

          <div v-if="!loading && loadError" class="lib-empty lib-empty--error">
            <el-icon :size="30"><Warning /></el-icon>
            <b>列表加载失败</b>
            <span>网络或服务暂时不可用；持续失败请查看服务端日志。</span>
            <button type="button" class="il-btn il-btn--primary" :disabled="loading" @click="load">重新加载</button>
          </div>
          <ReEmpty v-else-if="!loading && filtered.length === 0" class="lib-empty"
            :description="(keyword.trim() || statFilter) ? '没有匹配的人员：换个关键词、或再点一次统计卡清掉筛选' : '还没有导入人员：点上方『登记入库』添加'" />
        </div>

        <!-- 列表 -->
        <div v-else v-loading="loading" class="lib-list">
          <div v-for="item in filtered" :key="item.id" class="lib-row"
            :class="{ 'is-selected': selected.has(item.id) }">
            <span class="lib-check is-inline" @click.stop="toggleSelect(item)">
              <el-icon v-if="selected.has(item.id)"><Select /></el-icon>
            </span>
            <img v-if="showFaces && item.thumbnail && !isThumbBroken(item.id)" class="lib-row-thumb"
              :src="item.thumbnail" :alt="labelOf(item)" loading="lazy" @click="preview(item)"
              @error="markThumbBroken(item.id)" />
            <div v-else class="lib-row-thumb rl-thumb-fallback">
              <el-icon><UserFilled /></el-icon>
            </div>
            <div class="lib-row-body">
              <span class="lib-name" :title="labelOf(item)">{{ labelOf(item) }}</span>
              <span class="lib-dim">{{ formatMeta(item) }}</span>
            </div>
            <span class="lib-badges is-inline">
              <span v-if="item.faceVectorId" class="lib-badge is-ok">人脸</span>
              <span v-else class="lib-badge is-warn">缺人脸</span>
              <span v-if="hasReidVector(item)" class="lib-badge is-dup">ReID</span>
              <span v-else class="lib-badge is-warn">缺ReID</span>
            </span>
            <ReButton v-if="item.thumbnail" layout="square" icon="ZoomIn" tip="查看大图" aria-label="查看大图"
              @click.stop="preview(item)" />
            <ReButton layout="square" icon="Edit" tip="编辑档案" aria-label="编辑档案"
              :disabled="busy" @click.stop="openEdit(item)" />
            <ReButton layout="square" icon="Delete" type="danger" tip="删除" aria-label="删除"
              :disabled="busy" @click.stop="removeOne(item)" />
          </div>

          <!-- 首屏骨架（列表视图）：与 FaceLibraryPage 列表骨架同款 -->
          <template v-if="loading && filtered.length === 0">
            <div v-for="i in 6" :key="'sk' + i" class="lib-row is-skeleton" aria-hidden="true">
              <div class="lib-row-thumb fl-skeleton"></div>
              <div class="lib-row-body">
                <span class="fl-skeleton sk-line"></span>
                <span class="fl-skeleton sk-line sk-short"></span>
              </div>
            </div>
          </template>

          <div v-if="!loading && loadError" class="lib-empty lib-empty--error">
            <el-icon :size="30"><Warning /></el-icon>
            <b>列表加载失败</b>
            <span>网络或服务暂时不可用，请重试。</span>
            <button type="button" class="il-btn il-btn--primary" :disabled="loading" @click="load">重新加载</button>
          </div>
          <ReEmpty v-else-if="!loading && filtered.length === 0"
            :description="(keyword.trim() || statFilter) ? '没有匹配的人员' : '还没有导入人员'" />
        </div>
      </section>

      <!-- ── 批量条 ─────────────────────────────────────── -->
      <footer class="lib-batch" :class="{ 'is-visible': selected.size > 0 }">
        <span class="lib-batch-count">已选 {{ selected.size }} 条</span>
        <div class="lib-batch-actions">
          <button type="button" class="il-btn" :disabled="busy" @click="clearSelection"><span>取消选择</span></button>
          <button type="button" class="il-btn" :disabled="busy"
            title="把勾选的条目移到另一个分组（新组登记成功后才删本组）" @click="openMoveSelected">
            <el-icon class="il-ico"><Position /></el-icon><span>移动分组</span>
          </button>
          <button type="button" class="il-btn" :disabled="busy" title="只把勾选的条目导出为 CSV" @click="exportSelected">
            <el-icon class="il-ico"><Download /></el-icon><span>导出选中</span>
          </button>
          <button type="button" class="il-btn il-btn--danger" :disabled="busy" @click="removeSelected">
            <el-icon class="il-ico"><Delete /></el-icon><span>删除</span>
          </button>
        </div>
      </footer>

      <!-- ── 批量移动分组：新组登记成功后才删本组，单条失败不中断 ── -->
      <ReDialog v-model="moveVisible" title="移动到其他分组" width="440px" append-to-body
        :close-on-click-modal="false" class="rl-move-dialog">
        <p class="fl-move-tip">
          把勾选的 <b>{{ selected.size }}</b> 条从「{{ group }}」移动到目标分组：
          在目标分组重新登记（复用本组登记图与档案），确认入库成功后才删除本组记录；
          目标组登记失败的条目会保持原状。无登记图的条目无法迁移，会单独报数跳过。
        </p>
        <el-select v-model="moveTarget" filterable allow-create default-first-option placeholder="选择或输入目标分组"
          class="fl-move-select">
          <ReOption v-for="g in groupOptions" :key="g" :label="g" :value="g" :disabled="g === group" />
        </el-select>
        <el-progress v-if="moving" class="fl-batch-progress" :percentage="movePercent" :stroke-width="8" />
        <template #footer>
          <button type="button" class="il-btn" @click="moveVisible = false"><span>取消</span></button>
          <button type="button" class="il-btn il-btn--primary" :disabled="moving || !moveTarget.trim()"
            @click="moveSelected"><span>开始移动</span></button>
        </template>
      </ReDialog>

      <!-- 底栏：把「库是导入的」这条口径写死在界面上，避免又被理解成观测落库 -->
      <div class="lib-foot">
        <span class="lib-foot-value">
          分组「{{ group }}」· 每行两套特征（人脸 + ReID）· 观测只出结果不写库
        </span>
      </div>

    <!-- ── 登记入库弹窗 ─────────────────────────────────── -->
    <ReDialog
      v-model="enrollVisible"
      title="登记入库"
      width="520px"
      append-to-body
      :close-on-click-modal="false"
      class="rl-enroll-dialog"
    >
      <div class="rl-enroll-body">
        <!-- 上传交互统一收敛到 LibraryUploadSlot：点击 / 拖放 → picked 统一出口（此前只支持点击）；
             空态文案与预览锚点类名（rl-enroll-preview）保持原样；单脸校验仍在 submitEnroll 的 detect 预检 -->
        <LibraryUploadSlot
          class="lib-drop"
          :preview-url="enrollPreview"
          alt="待登记人脸"
          :icon="Plus"
          fit="contain"
          :preview-max-height="220"
          :preview-radius="8"
          clearable
          clear-variant="dark"
          preview-class="rl-enroll-preview"
          @picked="onEnrollPicked"
          @clear="clearEnrollFile"
        >
          <template #empty>
            <el-icon class="lib-drop-icon"><Plus /></el-icon>
            <p class="lib-drop-main">点击选择单人脸照片</p>
            <p class="lib-drop-sub">底库一人一行，多人合影会被拒绝并要求裁剪</p>
          </template>
        </LibraryUploadSlot>
        <el-form label-width="82px" class="rl-enroll-form">
          <ReFormItem label="人员标识">
            <el-input v-model="enrollId" placeholder="如 staff-0001（两套特征共用）" />
          </ReFormItem>
          <ReFormItem label="展示名">
            <el-input v-model="enrollName" placeholder="留空用人员标识" />
          </ReFormItem>
          <ReFormItem label="分组">
            <el-input :model-value="group" disabled />
          </ReFormItem>
          <ReFormItem label="摄像头">
            <el-input v-model="enrollCamera" placeholder="非必填" />
          </ReFormItem>
        </el-form>
      </div>
      <template #footer>
        <button type="button" class="il-btn" :disabled="enrolling" @click="enrollVisible = false"><span>取消</span></button>
        <button type="button" class="il-btn il-btn--primary" :disabled="enrolling" @click="submitEnroll"><span>登记</span></button>
      </template>
    </ReDialog>

    <!-- ── 编辑档案弹窗：只改档案字段（展示名/关联人脸名/经纬度），不重跑检测、不动特征向量 ── -->
    <ReDialog
      v-model="editVisible"
      title="编辑人员档案"
      width="520px"
      append-to-body
      :close-on-click-modal="false"
      class="rl-edit-dialog"
    >
      <div class="rl-enroll-body">
        <ReAlert class="rl-edit-note" type="info" show-icon :closable="false"
          title="只修改档案字段；照片与特征向量保持不变，分组不可改" />
        <el-form label-width="82px" class="rl-enroll-form" @submit.prevent>
          <ReFormItem label="人员标识">
            <el-input :model-value="editTarget?.id ?? ''" disabled />
          </ReFormItem>
          <ReFormItem label="展示名">
            <el-input v-model="editName" placeholder="留空用人员标识" maxlength="60" />
          </ReFormItem>
          <ReFormItem label="关联人脸名">
            <el-input v-model="editFaceName" placeholder="选填，如已在人脸底库登记的姓名" maxlength="60" />
          </ReFormItem>
          <ReRow :gutter="12">
            <ReCol :span="12">
              <ReFormItem label="纬度">
                <el-input-number v-model="editLat" :precision="7" :step="0.0001" :controls="false"
                  placeholder="选填，如 31.2304" style="width: 100%">
                  <template #suffix><el-tooltip content="选填，范围 -90~90；留空表示不记录坐标"><span tabindex="0" aria-label="纬度范围说明"><el-icon><InfoFilled /></el-icon></span></el-tooltip></template>
                </el-input-number>
              </ReFormItem>
            </ReCol>
            <ReCol :span="12">
              <ReFormItem label="经度">
                <el-input-number v-model="editLng" :precision="7" :step="0.0001" :controls="false"
                  placeholder="选填，如 121.4737" style="width: 100%">
                  <template #suffix><el-tooltip content="选填，范围 -180~180；留空表示不记录坐标"><span tabindex="0" aria-label="经度范围说明"><el-icon><InfoFilled /></el-icon></span></el-tooltip></template>
                </el-input-number>
              </ReFormItem>
            </ReCol>
          </ReRow>
          <ReFormItem label="分组">
            <el-input :model-value="group" disabled />
          </ReFormItem>
        </el-form>
      </div>
      <template #footer>
        <button type="button" class="il-btn" :disabled="editSaving" @click="editVisible = false"><span>取消</span></button>
        <button type="button" class="il-btn il-btn--primary" :disabled="editSaving" @click="submitEdit"><span>保存修改</span></button>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message } from '@repo/core'
import ReDialog from '@repo/ui/re-dialog'
import ReButton from '@repo/ui/re-button'
import ReButtonGroup from '@repo/ui/re-button-group'
import ReSegmented from '@repo/ui/re-segmented'
import Viewer from 'viewerjs'
import 'viewerjs/dist/viewer.css'
import {
  CircleCheck, Delete, Download, Edit, Files, Hide, InfoFilled, Position, Postcard, Refresh, Search, Select, Setting, Plus,
  Upload, UploadFilled, UserFilled, View, Warning, ZoomIn,
} from '@element-plus/icons-vue'
import { apiService } from '@/services/ApiService'
import { useLibraryGroups } from '@/composables/useLibraryGroups'
import { useModelConfigStore } from '@/stores/modelConfig'
import PageHeader from '../PageHeader.vue'
import LibraryUploadSlot from './LibraryUploadSlot.vue'
import { ReAlert, ReOption, ReFormItem, ReRow, ReCol } from '@repo/ui/re-kit'
import ReEmpty from '@repo/ui/re-empty'

/**
 * 组件入参：embedded = 由宿主（设置页）提供标题栏，本组件只交内容区。
 * 独立路由（/reid-library）不传，渲染全局 PageHeader。
 */
withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })

/**
 * 重识别库管理面板（独立路由 /reid-library 与设置中心「底库」页签共用）。
 *
 * <p><b>只做库，不做观测</b>：观测在「人脸重识别」页，结果只回本次请求；
 * 底库的每一行都来自本页的「登记入库」，一次写两套向量（人脸 + ReID）。</p>
 */

/** 底库一条人员记录。 */
interface ReidLibraryRow {
  /** 记录 ID（即向量标识） */
  id: string
  /** 所属分组 */
  group?: string | null
  /** 摄像头标识 */
  cameraId?: string | null
  /** 记录名 */
  name?: string | null
  /** 关联的人脸姓名 */
  faceName?: string | null
  /** 人脸特征向量 ID（空 = 缺人脸特征） */
  faceVectorId?: string | null
  /** ReID 特征向量 ID（后端透出；空 = 缺 ReID 特征，旧后端回包时回落 id） */
  reidVectorId?: string | null
  /** 入库分流结论 */
  matchType?: 'FACE' | 'REID' | null
  /** 经纬度 */
  lat?: number | string | null
  lng?: number | string | null
  /** 缩略图（base64） */
  thumbnail?: string | null
  /** 登记时间 */
  createTime?: string | null
}

const router = useRouter()
const modelConfig = useModelConfigStore()

/** 记录列表。 */
const rows = ref<ReidLibraryRow[]>([])
/** 加载中。 */
const loading = ref(false)
/** 列表加载失败：失败要亮「重新加载」入口，不能伪装成空库。 */
const loadError = ref(false)
/** 提交中。 */
const busy = ref(false)
/** 当前视图。 */
const viewMode = ref<'grid' | 'list'>('grid')
const viewModes = [
  { value: 'grid', label: '网格视图', icon: 'Grid' },
  { value: 'list', label: '列表视图', icon: 'Menu' },
]
/** 检索词（本页内存过滤：底库接口不分页）。 */
const keyword = ref('')
/** 勾选集合（按记录 ID）。 */
const selected = ref<Set<string>>(new Set())

/**
 * 是否显示人员照片。默认 **false**：底库照片属敏感个人信息，与人脸底库同一口径
 * （页面常在投屏/录屏演示时打开，默认不应整屏铺开照片）。开关记在 localStorage，
 * 用户主动开一次后保持。
 */
const SHOW_FACES_KEY = 'reid_library_show_faces'
const showFaces = ref<boolean>(readShowFacesPref())
const SHOW_FACES_OPTIONS = [
  { label: '显示', value: true },
  { label: '隐藏', value: false },
]
const showFacesModel = computed({
  get: () => showFaces.value,
  set: (v: string | number | boolean) => { showFaces.value = v === true },
})

function readShowFacesPref(): boolean {
  try {
    return localStorage.getItem(SHOW_FACES_KEY) === '1'
  } catch {
    // 隐私模式/存储被禁用时保持默认隐藏
    return false
  }
}

watch(showFaces, (v) => {
  try {
    localStorage.setItem(SHOW_FACES_KEY, v ? '1' : '0')
  } catch { /* 存不了也只是下次不记住，不影响本次会话 */ }
})

/** 分组状态与人脸底库同源。 */
const { group, groupOptions, loadGroups, rememberGroups } = useLibraryGroups('reid')

/** 列表数据（响应式别名，模板里沿用 items）。 */
const items = computed(() => rows.value)

/** 能力就绪：检测/特征模型都已配置。 */
const available = computed(() => modelConfig.faceReady && modelConfig.unregisteredConfigured.length === 0)

const blockedTitle = computed(() => {
  if (modelConfig.faceModelsError) return '重识别状态未知'
  if (modelConfig.faceMissing.length) return '人脸重识别未启用'
  if (modelConfig.unregisteredConfigured.length) return '人脸重识别未启用（模型未注册）'
  return '重识别配置尚未就绪'
})

const blockedDesc = computed(() => {
  if (modelConfig.faceModelsError) {
    return '人脸模型清单读取失败（接口异常），无法确认检测/特征模型是否可用。请查看服务端日志后刷新重试。'
  }
  if (modelConfig.faceMissing.length) {
    return '还需配置人脸检测模型 / 人脸特征模型。请到「系统设置 → 人脸重识别配置」中选择模型。'
  }
  if (modelConfig.unregisteredConfigured.length) {
    return '模型已填写，但后端注册清单里查不到（可能已停用、被删除或名称带 provider 前缀）。请重新选择可用模型。'
  }
  return '还没读到人脸模型配置（页面刚打开或设置接口暂时不可用）。刷新一次；仍不行就看服务端日志。'
})

/** 双特征齐全的条数。 */
const statDual = computed(() => rows.value.filter((r) => !!r.faceVectorId).length)
/** 缺人脸特征的条数。 */
const statNoFace = computed(() => rows.value.length - statDual.value)
/** 是否真有 ReID 向量：新后端透出 reidVectorId，旧后端回包回落记录 id（即向量标识）。 */
function hasReidVector(item: ReidLibraryRow): boolean {
  return !!(item.reidVectorId ?? item.id)
}

/**
 * 统计卡筛选：'' = 全部；'dual' = 只看双特征齐全；'noface' = 只看缺人脸特征。
 * 点对应统计卡切换，再点一次取消（与人脸底库的统计卡筛选同一交互口径）。
 */
const statFilter = ref<'' | 'dual' | 'noface'>('')

/** 切换统计卡筛选；点已选中的卡即取消，回到全部。 */
function toggleStatFilter(f: 'dual' | 'noface') {
  statFilter.value = statFilter.value === f ? '' : f
}

/** 列表过滤：先按统计卡口径，再按关键词。 */
const filtered = computed(() => {
  let list = rows.value
  if (statFilter.value === 'dual') list = list.filter((r) => !!r.faceVectorId)
  else if (statFilter.value === 'noface') list = list.filter((r) => !r.faceVectorId)
  const k = keyword.value.trim().toLowerCase()
  if (!k) return list
  return list.filter((r) => `${r.name ?? ''} ${r.faceName ?? ''} ${r.cameraId ?? ''}`.toLowerCase().includes(k))
})

/** 展示名。 */
function labelOf(item: ReidLibraryRow) {
  return item.name || item.faceName || item.id
}

/** 元信息行：分组 · 摄像头 · 时间。 */
function formatMeta(item: ReidLibraryRow) {
  const parts = [item.group || 'default']
  if (item.cameraId) parts.push(item.cameraId)
  if (item.createTime) parts.push(String(item.createTime).replace('T', ' ').slice(0, 16))
  return parts.join(' · ')
}

/** 载入列表。 */
async function load() {
  loading.value = true
  loadError.value = false
  try {
    const list = (await apiService.listReidLibrary({ group: group.value })) as unknown as ReidLibraryRow[]
    rows.value = Array.isArray(list) ? list : []
    rememberGroups(rows.value.map((it) => it.group))
    // 勾选态按新列表收敛，避免删完还留着已消失的 ID
    const ids = new Set(rows.value.map((r) => r.id))
    selected.value = new Set([...selected.value].filter((id) => ids.has(id)))
  } catch (e) {
    // 失败与「没有数据」是两回事：置错误态，模板里给重试入口
    loadError.value = true
    message.error(`加载重识别库失败：${(e as Error)?.message ?? e}`)
    rows.value = []
  } finally {
    loading.value = false
  }
}

/** 勾选/取消。 */
function toggleSelect(item: ReidLibraryRow) {
  const next = new Set(selected.value)
  if (next.has(item.id)) next.delete(item.id)
  else next.add(item.id)
  selected.value = next
}

/** 清空勾选。 */
function clearSelection() {
  selected.value = new Set()
}

/* ── 缩略图加载失败兜底：改画占位图标，不出现裂图 ── */

const brokenThumbs = ref<Set<string>>(new Set())

function markThumbBroken(id: string) {
  if (brokenThumbs.value.has(id)) return
  const next = new Set(brokenThumbs.value)
  next.add(id)
  brokenThumbs.value = next
}

function isThumbBroken(id: string): boolean {
  return brokenThumbs.value.has(id)
}

/**
 * 查看大图（viewerjs）：与人脸底库同一条预览通路。
 *
 * <p>原先用 {@code window.open + document.write} 开新窗口：容易被弹窗拦截器
 * 吃掉、没有缩放与库内切换；缩略图本是随列表带回的 base64，直接挂临时容器
 * 交给 viewerjs 放大，还能在同一批人员里左右浏览。</p>
 */
function preview(item: ReidLibraryRow) {
  // 隐私开关关闭时不放大看图（缩略图不渲染时本就点不到，这里兜底防未来新入口）
  if (!showFaces.value) return
  if (!item.thumbnail) return
  const list = filtered.value.filter((x) => !!x.thumbnail)
  const index = Math.max(0, list.findIndex((x) => x.id === item.id))
  const holder = document.createElement('div')
  holder.style.display = 'none'
  for (const it of list) {
    const img = document.createElement('img')
    img.src = it.thumbnail as string
    img.alt = labelOf(it)
    holder.appendChild(img)
  }
  document.body.appendChild(holder)
  const temp = new Viewer(holder, {
    navbar: false,
    title: (image: HTMLImageElement) => image.alt || '',
    hidden: () => {
      temp.destroy()
      holder.remove()
    },
  })
  temp.view(index)
}

/** 删除一条。 */
async function removeOne(item: ReidLibraryRow) {
  const label = labelOf(item)
  try {
    await message.confirm(
      `确认删除「${label}」吗？人脸与 ReID 两套特征会一起删除，此动作不可恢复。`,
      '删除记录',
      '删除',
      '取消',
      'warning',
    )
  } catch {
    return
  }
  busy.value = true
  try {
    await apiService.deleteReidLibrary(item.id, group.value)
    message.success('已删除')
    await load()
  } catch (e) {
    message.error(`删除失败：${(e as Error)?.message ?? e}`)
  } finally {
    busy.value = false
  }
}

/** 批量删除。 */
async function removeSelected() {
  const ids = [...selected.value]
  if (!ids.length) return
  try {
    await message.confirm(
      `确认删除选中的 ${ids.length} 条记录吗？每条的两个人脸 / ReID 特征会一起删除。`,
      '批量删除',
      '删除',
      '取消',
      'warning',
    )
  } catch {
    return
  }
  busy.value = true
  let failed = 0
  for (const id of ids) {
    try {
      await apiService.deleteReidLibrary(id, group.value)
    } catch {
      failed++
    }
  }
  busy.value = false
  failed ? message.warning(`部分删除失败（${failed} 条）`) : message.success(`已删除 ${ids.length} 条`)
  clearSelection()
  await load()
}

/* ── 批量移动分组（目标组登记成功后才删本组；无登记图跳过） ───── */

const moveVisible = ref(false)
const moveTarget = ref('')
const moving = ref(false)
const moveDone = ref(0)
const moveTotal = ref(0)
const movePercent = computed(() => (moveTotal.value ? Math.round((moveDone.value / moveTotal.value) * 100) : 0))

function openMoveSelected() {
  if (!selected.value.size) {
    message.info('请先勾选要移动的条目')
    return
  }
  moveTarget.value = ''
  moveVisible.value = true
}

/** base64 缩略图转 Blob 供重新登记（无图返回 null）。 */
function thumbnailBlob(item: ReidLibraryRow): Blob | null {
  const raw = String(item.thumbnail ?? '').trim()
  if (!raw) return null
  const mime = raw.startsWith('data:') ? (raw.split(';')[0].slice(5) || 'image/jpeg') : 'image/jpeg'
  const b64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw
  try {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  } catch {
    return null
  }
}

/**
 * 逐条移动：取本组登记图 → 目标组重新登记（同一 id、带原档案）→ 成功后才删本组。
 * 顺序不能反：先删后登的话目标组登记失败就把原图弄丢了。
 */
async function moveSelected() {
  const target = moveTarget.value.trim()
  if (!target) {
    message.warning('请先选择或输入目标分组')
    return
  }
  if (target === group.value) {
    message.warning('目标分组与当前分组相同，无需移动')
    return
  }
  const ids = [...selected.value]
  if (!ids.length) return
  moving.value = true
  busy.value = true
  moveDone.value = 0
  moveTotal.value = ids.length
  const failures: string[] = []
  let ok = 0
  try {
    const byId = new Map(rows.value.map((r) => [r.id, r] as const))
    for (const id of ids) {
      try {
        const row = byId.get(id)
        if (!row) throw new Error('该条已不在当前分组')
        const blob = thumbnailBlob(row)
        if (!blob) throw new Error('无登记图，无法迁移')
        const meta: Record<string, unknown> = {
          name: row.name ?? '',
          faceName: row.faceName ?? '',
          cameraId: row.cameraId ?? '',
          lat: row.lat ?? null,
          lng: row.lng ?? null,
        }
        await apiService.enrollReid(blob, id, meta, 'reid-move.png', target)
        await apiService.deleteReidLibrary(id, group.value)
        ok++
      } catch (e: any) {
        failures.push(`${labelOf(byId.get(id) ?? ({ id } as ReidLibraryRow))}：${e?.message ?? e}`)
      } finally {
        moveDone.value++
      }
    }
    if (ok && !failures.length) message.success(`已把 ${ok} 条移动到「${target}」`)
    else if (ok) message.warning(`已移动 ${ok}/${ids.length} 条；失败 ${failures.length} 条：${failures.join('；')}`)
    else message.error(`移动失败：${failures.join('；')}`)
    clearSelection()
    moveVisible.value = false
    await load()
  } finally {
    moving.value = false
    busy.value = false
  }
}

/** 去模型配置。 */
function gotoModelConfig() {
  router.push({ name: 'SystemSettings', params: { tab: 'reid-config' } })
}

/* ── 导出 CSV：导出当前筛选（统计卡 + 关键词）后的人员清单 ────────── */

/**
 * 生成并下载 CSV：带 BOM（\uFEFF）与 CRLF，Excel 直接打开不乱码。
 * 只导当前分组、当前筛选下看得到的条目，字段与列表展示一致（人脸特征
 * 按 faceVectorId 判「齐全 / 缺失」，ReID 特征按真实向量标识判，不再恒写已入库）。
 */
function exportCsv() {
  downloadRows(filtered.value, '')
}

/** 只导出勾选条目：勾选可能被筛选挡住时按实际拉到的行导出并报差额。 */
function exportSelected() {
  const picked = rows.value.filter((r) => selected.value.has(r.id))
  if (!picked.length) {
    message.info('勾选的条目在当前分组里已不存在')
    return
  }
  if (picked.length < selected.value.size) {
    message.warning(`有 ${selected.value.size - picked.length} 条勾选记录已不在当前分组，未导出`)
  }
  downloadRows(picked, `勾选${picked.length}条`)
}

/** CSV 下载（全量筛选 / 只勾选共用，口径与人脸台账同一套转义）。 */
function downloadRows(list: ReidLibraryRow[], tag: string) {
  if (!list.length) {
    message.info('当前条件下没有可导出的人员')
    return
  }
  const header = ['人员标识', '展示名', '分组', '摄像头', '人脸特征', 'ReID特征', '经度', '纬度', '登记时间']
  const lines = [header.map(csvCell).join(',')]
  for (const r of list) {
    lines.push([
      csvCell(r.id),
      csvCell(labelOf(r)),
      csvCell(r.group || 'default'),
      csvCell(r.cameraId || ''),
      csvCell(r.faceVectorId ? '齐全' : '缺失'),
      csvCell(hasReidVector(r) ? '已入库' : '缺失'),
      csvCell(r.lng ?? ''),
      csvCell(r.lat ?? ''),
      csvCell(r.createTime || ''),
    ].join(','))
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const ts = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${ts.getFullYear()}${pad(ts.getMonth() + 1)}${pad(ts.getDate())}-${pad(ts.getHours())}${pad(ts.getMinutes())}${pad(ts.getSeconds())}`
  // 分组名直接进文件名：清掉文件系统非法字符，避免下载名被浏览器改写
  const safeGroup = group.value.replace(/[\\/:*?"<>|]/g, '_')
  a.href = url
  a.download = `重识别库_${safeGroup}_${tag ? `${tag}_` : ''}${list.length}条_${stamp}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  message.success(`已导出 ${list.length} 条`)
}

/** CSV 单元格转义：含逗号 / 引号 / 换行的值包引号，内部引号翻倍。 */
function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/* ==================== 登记入库 ==================== */

/** 弹窗显隐。 */
const enrollVisible = ref(false)
/** 提交中。 */
const enrolling = ref(false)
/** 人员标识。 */
const enrollId = ref('')
/** 展示名。 */
const enrollName = ref('')
/** 摄像头。 */
const enrollCamera = ref('')
/** 选中的图片。 */
const enrollFile = ref<File | null>(null)
/** 预览地址（data URL）。 */
const enrollPreview = ref('')

/** 打开登记弹窗并清空上次输入。 */
function openEnroll() {
  enrollId.value = ''
  enrollName.value = ''
  enrollCamera.value = ''
  clearEnrollFile()
  enrollVisible.value = true
}

/** 清除已选照片与 data URL 预览（右上角清除入口与重开弹窗共用同一复位）。 */
function clearEnrollFile() {
  enrollFile.value = null
  enrollPreview.value = ''
}

/** 登记上传槽统一出口：点击 / 拖放选到的照片存 File 并读成 data URL 预览。 */
function onEnrollPicked(files: File[]) {
  const file = files[0]
  if (!file) return
  enrollFile.value = file
  const reader = new FileReader()
  reader.onload = () => { enrollPreview.value = String(reader.result ?? '') }
  reader.readAsDataURL(file)
}

/**
 * 提交登记：先 detect 预检（无脸 / 多脸前置拦截，口径同人脸登记弹窗与批量导入），
 * 预检接口异常不拦截、交给后端 enroll 兜底；通过后一次写两套向量。
 */
async function submitEnroll() {
  const id = enrollId.value.trim()
  if (!id) {
    message.warning('请填写人员标识')
    return
  }
  const file = enrollFile.value
  if (!file) {
    message.warning('请选择一张单人脸照片')
    return
  }
  // 单脸预检：后端 enroll 虽会拒绝多脸，但前置探测能给出「检出几张、怎么办」的明确提示，
  // 避免用户以为「A 和 B 都登了」实际只进了一张
  try {
    const det = await apiService.detectFace(file, file.name || 'reid-enroll.png')
    const n = Number(det?.count ?? 0)
    if (n === 0) {
      message.warning('未在这张照片中检测到人脸，换一张正脸清晰、无遮挡的照片再试')
      return
    }
    if (n > 1) {
      message.error(
        `检测到 ${n} 张人脸，底库只支持单人脸登记` +
        '（一张照片只会入库其中一张，容易录错人）。请裁剪到只含目标人脸后重试',
      )
      return
    }
  } catch {
    // 预检失败不拦截：交给后端 enroll 判定
  }
  enrolling.value = true
  try {
    const meta: Record<string, unknown> = {}
    const name = enrollName.value.trim()
    if (name) meta.name = name
    const cam = enrollCamera.value.trim()
    if (cam) meta.cameraId = cam
    await apiService.enrollReid(file, id, meta, file.name || 'reid-enroll.png', group.value)
    message.success(`已登记「${name || id}」`)
    enrollVisible.value = false
    await load()
  } catch (e) {
    message.error(`${(e as Error)?.message ?? e}`)
  } finally {
    enrolling.value = false
  }
}

/* ==================== 编辑档案 ==================== */

/** 编辑弹窗显隐。 */
const editVisible = ref(false)
/** 保存中。 */
const editSaving = ref(false)
/** 正在编辑的行（含记录 ID 与分组上下文）。 */
const editTarget = ref<ReidLibraryRow | null>(null)
/** 表单字段：与后端 PUT /reid/library/{id} 的档案契约一致（name/faceName/lat/lng）。 */
const editName = ref('')
const editFaceName = ref('')
const editLat = ref<number | null>(null)
const editLng = ref<number | null>(null)

/** 打开编辑弹窗：把行上现有档案灌进表单（不传照片、不改分组）。 */
function openEdit(item: ReidLibraryRow) {
  editTarget.value = item
  editName.value = item.name ?? ''
  editFaceName.value = item.faceName ?? ''
  editLat.value = toNumberOrNull(item.lat)
  editLng.value = toNumberOrNull(item.lng)
  editVisible.value = true
}

/** 行上的经纬度可能是数字或字符串，统一转 number（空 / 非法为 null）。 */
function toNumberOrNull(v: number | string | null | undefined): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * 提交编辑：PUT 只改档案字段，成功后刷新列表。
 *
 * <p>分组取当前列表筛选分组（编辑入口只在本页行上出现，行必然属于当前组）；
 * 后端按「账号 + 分组 + id」定位，跨组 id 会按不存在处理。</p>
 */
async function submitEdit() {
  const target = editTarget.value
  if (!target) return
  editSaving.value = true
  try {
    const ok = await apiService.updateReidLibrary(
      target.id,
      {
        name: editName.value.trim(),
        faceName: editFaceName.value.trim(),
        lat: editLat.value,
        lng: editLng.value,
      },
      group.value,
    )
    if (!ok) {
      message.error('更新失败：底库未确认更新')
      return
    }
    message.success('已保存修改')
    editVisible.value = false
    await load()
  } catch (e) {
    message.error(`保存失败：${(e as Error)?.message ?? e}`)
  } finally {
    editSaving.value = false
  }
}

onMounted(async () => {
  // 门禁与提示读 modelConfig 的 face/merged 合并视图：独立路由有侧栏预载兜底，
  // embedded 宿主（设置中心）不保证经过侧栏 —— 与人脸库/图像库同口径，
  // 本页挂载时自行确保拉取一次，否则「尚未就绪」永不收敛。
  void modelConfig.load().catch(() => {})
  await loadGroups()
  void load()
})
</script>

<style scoped src="./library-panel.css"></style>

<style scoped>
/* 无图时的占位：与图像底库的缩略图兜底同一套观感 */
.rl-thumb-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter);
}

.lib-row-thumb.rl-thumb-fallback {
  height: 40px;
  border-radius: 6px;
}

.rl-enroll-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 预览图的 max-height / 圆角 / contain 适配改由 LibraryUploadSlot 的
   preview-max-height / preview-radius props 内联下发（父级 scoped 样式够不到
   子组件内部元素）；rl-enroll-preview 类名仅作 E2E 锚点保留。 */

/* LibraryUploadSlot 的拖拽悬停态类名是 is-dragover；library-panel.css 里的
   .lib-drop.is-drag 是旧手写拖拽区类名，这里给组件化后的根节点补同款高亮 */
.lib-drop.is-dragover {
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 9%, transparent);
}
</style>
