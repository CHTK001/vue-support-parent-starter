<template>
  <ReDialog
    v-model="visible"
    :title="dialogTitle"
    width="640px"
    append-to-body
    :close-on-click-modal="false"
    class="fe-dialog"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="96px" label-position="right">
      <ReFormItem label="人脸照片" prop="photo">
        <!--
          拖拽上传区：点击选图 + 拖放落图，不再配「选择照片 / 重新选择」按钮。
          清除只留右上角一个图标入口（不是操作按钮行）—— 否则选错照片就没法去掉。
          上传交互统一收敛到 LibraryUploadSlot（点击/拖放/粘贴 → picked 统一出口）；
          10MB / 短边 100px / 单脸预检等业务校验仍留在本组件的 setPhoto。
        -->
        <LibraryUploadSlot
          class="fe-drop"
          accept="image/png,image/jpeg,image/webp"
          :preview-url="form.photo"
          alt="人脸照片"
          fit="cover"
          clearable
          clear-variant="dark"
          input-class="fe-hidden"
          preview-class="fe-photo-img"
          @picked="onSlotPicked"
          @clear="form.photo = ''"
        />
        <p class="fe-tip">
          <span class="fe-tip-text">
            仅支持<strong>单人脸</strong>登记：多脸照片会被拒绝，请先裁剪到只含目标人脸。
            照片需 <strong>≤ 10 MB</strong> 且短边 <strong>≥ 100px</strong>；正面清晰无遮挡效果最好。
          </span>
        </p>
        <!-- 单脸预检进行中：detect 一张大图可能要几十秒，明确告知「正在算」而非「点了没反应」 -->
        <p v-if="checkingFace" class="fe-checking" aria-live="polite">
          <el-icon class="fe-checking-icon is-loading"><Loading /></el-icon>
          <span>正在识别照片中的人脸（大图可能需要几十秒），请稍候…</span>
        </p>
      </ReFormItem>

      <!-- 两列用 el-row/el-col 而不是自定义 grid：栅格由 Element 统一算宽度与换行，
           同一行两个控件的 label 与 content 天然对齐（此前自定义 grid 下
           radio-group 与 select 高度不同会左右错位）。 -->
      <ReRow :gutter="16">
        <ReCol :span="12">
          <ReFormItem label="姓名" prop="name">
            <el-input v-model="form.name" placeholder="真实姓名或昵称" maxlength="24" />
          </ReFormItem>
        </ReCol>
        <ReCol :span="12">
          <ReFormItem label="发型" prop="hair">
            <el-select v-model="form.hair" placeholder="选择发型" clearable filterable allow-create style="width: 100%">
              <ReOption v-for="h in HAIR_OPTIONS" :key="h" :label="h" :value="h" />
            </el-select>
          </ReFormItem>
        </ReCol>
      </ReRow>

      <!--
        年龄 / 性别：`age` 是必填规则（同龄段筛选要靠它），但表单此前**没有这两个控件** ——
        校验永远卡在「请填写年龄」，登记入口实际上无法提交。这里补齐，
        并保持「年龄必填、性别可选（缺省未知）」的口径。
      -->
      <ReRow :gutter="16">
        <ReCol :span="12">
          <ReFormItem label="年龄" prop="age">
            <el-input-number
              v-model="form.age"
              :min="0"
              :max="120"
              :precision="0"
              :controls="false"
              placeholder="必填，0–120"
              style="width: 100%"
            />
          </ReFormItem>
        </ReCol>
        <ReCol :span="12">
          <ReFormItem label="性别" prop="gender">
            <el-select v-model="form.gender" placeholder="选择性别" style="width: 100%">
              <ReOption v-for="g in GENDER_OPTIONS" :key="g" :label="g" :value="g" />
            </el-select>
          </ReFormItem>
        </ReCol>
      </ReRow>

      <ReRow :gutter="16">
        <ReCol :span="12">
          <ReFormItem label="现居住地" prop="residence">
            <el-input v-model="form.residence" placeholder="当前居住地，选填" maxlength="80" />
          </ReFormItem>
        </ReCol>
        <ReCol :span="12">
          <ReFormItem label="手机号" prop="phone">
            <el-input v-model="form.phone" placeholder="11 位手机号，选填" maxlength="11" />
          </ReFormItem>
        </ReCol>
      </ReRow>

      <ReFormItem label="身份证号" prop="idCard">
        <el-input v-model="form.idCard" placeholder="18 位身份证号" maxlength="18" />
        <p class="fe-tip">
          <el-icon class="fe-tip-icon"><Warning /></el-icon>
          <span class="fe-tip-text">
            属敏感个人信息，页面展示一律脱敏（{{ maskedIdCard || '—' }}）；请确认所在地法律允许留存
          </span>
        </p>
      </ReFormItem>

      <ReFormItem label="上镜感" prop="photogenic">
        <el-rate v-model="form.photogenic" :max="5" :texts="RATE_TEXTS" show-text />
      </ReFormItem>

      <!--
        经纬度：**非必填**。用于记录这条档案的登记位置（按地理位置筛选/展示）。
        刻意不参与特征向量 —— 向量里始终只有人脸特征，位置只是元数据。
      -->
      <ReRow :gutter="16">
        <ReCol :span="12">
          <ReFormItem label="纬度" prop="lat">
            <el-input-number
              v-model="form.lat"
              :precision="7"
              :step="0.0001"
              :controls="false"
              placeholder="选填，如 31.2304"
              style="width: 100%"
            />
          </ReFormItem>
        </ReCol>
        <ReCol :span="12">
          <ReFormItem label="经度" prop="lng">
            <el-input-number
              v-model="form.lng"
              :precision="7"
              :step="0.0001"
              :controls="false"
              placeholder="选填，如 121.4737"
              style="width: 100%"
            />
          </ReFormItem>
        </ReCol>
      </ReRow>

      <!--
        人物属性（多标签）：既可由「按照片分析」自动填入，也可手工改。
        三态语义在这里必须保住：未测 = 空（不写进 metadata），有/没有才写 boolean，
        否则按「没戴口罩」筛选会把「没测过」的人一起捞出来。
      -->
      <ReFormItem label="人物属性">
        <div class="fe-attrs">
          <ReRow :gutter="12">
            <ReCol :span="12">
              <el-select v-model="form.emotion" clearable filterable allow-create placeholder="表情（未测）"
                style="width: 100%">
                <ReOption v-for="e in EMOTION_OPTIONS" :key="e" :label="e" :value="e" />
              </el-select>
            </ReCol>
            <ReCol :span="12">
              <el-select v-model="form.skin" clearable filterable allow-create placeholder="肤色（未测）"
                style="width: 100%">
                <ReOption v-for="s in SKIN_OPTIONS" :key="s" :label="s" :value="s" />
              </el-select>
            </ReCol>
          </ReRow>
          <ReRow :gutter="12" class="fe-attrs-row">
            <ReCol v-for="a in ATTR_TOGGLES" :key="a.key" :span="6">
              <el-select v-model="form[a.key]" clearable :placeholder="`${a.label}（未测）`" style="width: 100%"
                :aria-label="a.label">
                <ReOption label="有" :value="true" />
                <ReOption label="没有" :value="false" />
              </el-select>
            </ReCol>
          </ReRow>
          <div class="fe-attrs-actions">
            <ReButton size="small" :loading="analyzing" icon="DataAnalysis" @click="fillFromAnalysis">
              按照片分析并填入
            </ReButton>
            <span class="fe-tip-text">
              只在配置了多标签属性模型（face.attribute_model）时可用；分析只填空白项，不覆盖你已手填的值
            </span>
          </div>
        </div>
      </ReFormItem>

      <ReFormItem label="备注">
        <el-input v-model="form.note" type="textarea" :rows="2" maxlength="120" show-word-limit placeholder="选填，如来源、用途说明" />
      </ReFormItem>
    </el-form>

    <template #footer>
      <ReButton @click="visible = false">取消</ReButton>
      <ReButton type="primary" :loading="submitting" @click="submit">{{ isEdit ? '保存修改' : '提交登记' }}</ReButton>
    </template>

  </ReDialog>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { type FormInstance, type FormRules } from 'element-plus';
import { Loading, Warning } from '@element-plus/icons-vue'
import LibraryUploadSlot from '@/components/library/LibraryUploadSlot.vue'
import { apiService } from '@/services/ApiService'
import { useFaceRegistry, isValidIdCard, isValidPhone, maskIdCard, type FaceRecord } from '@/composables/useFaceRegistry'


import ReDialog from '@repo/ui/re-dialog';
import { ReFormItem, ReRow, ReCol, ReOption } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
const props = defineProps<{ modelValue: boolean; record?: FaceRecord | null; group?: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'enrolled', record: FaceRecord): void }>()

/**
 * 编辑模式：传入 record 即为「改档案」，此时**不要求重传照片**、也不重跑检测。
 *
 * <p>为什么要有这个模式：`enroll` 需要图片，而「只改姓名/年龄/身份证」不该要求
 * 重新上传照片 —— 原照片可能已不在本地（缩略图只在登记它的浏览器里），
 * 强行要求重传会把一次纯文本修改卡死。</p>
 */
const isEdit = computed(() => !!props.record)
const dialogTitle = computed(() => (isEdit.value ? '编辑人脸信息' : '人脸登记'))

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const HAIR_OPTIONS = ['短发', 'bob', '长发', '卷发', '直发', '马尾', '寸头', '光头', '盘发']
/** 性别选项：与既有档案口径一致（未填即「未知」，展示时不渲染这段说明） */
const GENDER_OPTIONS = ['男', '女', '未知']
const RATE_TEXTS = ['很差', '偏差', '一般', '不错', '很上镜']

const formRef = ref<FormInstance>()
const submitting = ref(false)
const { upsert } = useFaceRegistry()

const form = reactive({
  photo: '',
  name: '',
  age: null as number | null,
  gender: '未知',
  hair: '',
  idCard: '',
  photogenic: 3,
  note: '',
  /** 现居住地（非必填，进 metadata 一起落库） */
  residence: '',
  /** 手机号（非必填；填了才校验 11 位） */
  phone: '',
  /** 纬度（非必填；null = 未填，落库为 NULL） */
  lat: null as number | null,
  /** 经度（非必填；null = 未填，落库为 NULL） */
  lng: null as number | null,
  /**
   * 人物属性（多标签属性分析结果，也允许手工改）。
   *
   * <p><b>三态语义：</b>`emotion/skin` 空串 = 未测；`mask/glasses/hat/beard` 用 `null` = 未测、
   * `true` = 有、`false` = 没有。写库时**未测的键不写**——写成 `false` 会把「没分析过」
   * 冒充成「确认没有」，之后按属性筛选就全错。</p>
   */
  emotion: '',
  skin: '',
  mask: null as boolean | null,
  glasses: null as boolean | null,
  hat: null as boolean | null,
  beard: null as boolean | null,
})

/** 表情枚举（与后端 FaceAttributeInfo 的标签表同序，手工可填其它值） */
const EMOTION_OPTIONS = ['愤怒', '厌恶', '恐惧', '开心', '悲伤', '惊讶', '平静']
/** 肤色枚举（同上） */
const SKIN_OPTIONS = ['白种', '黑种', '印度', '东亚', '东南亚', '中东', '拉美']
/** 四个二值外观属性的展示名与表单键 */
const ATTR_TOGGLES: ReadonlyArray<{ key: 'mask' | 'glasses' | 'hat' | 'beard'; label: string }> = [
  { key: 'mask', label: '口罩' },
  { key: 'glasses', label: '眼镜' },
  { key: 'hat', label: '帽子' },
  { key: 'beard', label: '胡子' },
]
/** 属性分析进行中 */
const analyzing = ref(false)

/**
 * 人物属性 → 可落库的键值。
 *
 * <p><b>未测的键一个都不写</b>：后端 meta 是整体替换，写了 `mask:false` 就等于对外宣称
 * 「确认没有戴口罩」，而实际情况是「还没测」。筛选/统计都吃这个差异。</p>
 */
function attrFields(): Partial<FaceRecord> {
  return {
    ...(form.emotion ? { emotion: form.emotion } : {}),
    ...(form.skin ? { skin: form.skin } : {}),
    ...(form.mask === null ? {} : { mask: form.mask }),
    ...(form.glasses === null ? {} : { glasses: form.glasses }),
    ...(form.hat === null ? {} : { hat: form.hat }),
    ...(form.beard === null ? {} : { beard: form.beard }),
  }
}

const maskedIdCard = computed(() => maskIdCard(form.idCard))

/**
 * 校验规则。
 *
 * <p>编辑模式下**不要求照片**：档案字段可以独立于照片修改，
 * 而原照片未必还在本地（缩略图只存在登记它的浏览器里）。</p>
 */
const rules = computed<FormRules>(() => ({
  photo: isEdit.value ? [] : [{ required: true, message: '请选择人脸照片', trigger: 'change' }],
  name: [{ required: true, message: '请填写姓名', trigger: 'blur' }],
  age: [{ required: true, message: '请填写年龄', trigger: 'change' }],
  idCard: [
    // 身份证改为必填（业务要求：档案需可实名核验）。
    // 两条规则必须分开：required 管「没填」，格式 validator 只管「填了但格式不对」。
    // 合成一个 validator 的话，空值分支 return cb() 会同时放行「未填」——
    // 即必填判定被自己的空值短路绕过去。
    { required: true, message: '请填写身份证号', trigger: 'blur' },
    {
      validator: (_r, v: string, cb: (e?: Error) => void) => {
        if (!v || !String(v).trim()) return cb()
        return isValidIdCard(v) ? cb() : cb(new Error('身份证号格式不正确（18 位，末位可为 X）'))
      },
      trigger: 'blur',
    },
  ],
  // 手机号选填：空值直接放行（return cb()），填了才校验格式 ——
  // 与身份证同一套写法，避免 required 与格式校验互相短路
  phone: [
    {
      validator: (_r, v: string, cb: (e?: Error) => void) => {
        if (!v || !String(v).trim()) return cb()
        return isValidPhone(v) ? cb() : cb(new Error('手机号格式不正确（11 位）'))
      },
      trigger: 'blur',
    },
  ],
}))

/**
 * 打开时按模式初始化表单：编辑模式预填 record，登记模式清空。
 *
 * <p>用 watch 而不是 onMounted：弹窗是同一个实例反复打开的，
 * 每次打开都要按当次的 record 重置，否则会串上一次的数据。</p>
 */
watch(
  () => [props.modelValue, props.record] as const,
  ([open]) => {
    if (!open) return
    if (props.record) {
      const r = props.record
      form.photo = r.thumb || ''
      form.name = r.name || ''
      form.age = r.age ?? null
      form.gender = r.gender || '未知'
      form.hair = r.hair || ''
      form.idCard = r.idCard || ''
      form.photogenic = r.photogenic ?? 3
      form.note = r.note || ''
      // 经纬度：老数据没有这两个字段，读不到就是 null（表单显示为空）
      form.lat = (r as any).lat ?? (r as any).metadata?.lat ?? null
      form.lng = (r as any).lng ?? (r as any).metadata?.lng ?? null
      // 居住地 / 手机号同样只在 metadata 里，老数据读不到就是空串
      form.residence = (r as any).residence ?? (r as any).metadata?.residence ?? ''
      form.phone = (r as any).phone ?? (r as any).metadata?.phone ?? ''
      // 人物属性：历史档案没有这些键 → 保持「未测」（空串 / null），不能默认成 false
      form.emotion = (r as any).emotion ?? ''
      form.skin = (r as any).skin ?? ''
      form.mask = typeof (r as any).mask === 'boolean' ? (r as any).mask : null
      form.glasses = typeof (r as any).glasses === 'boolean' ? (r as any).glasses : null
      form.hat = typeof (r as any).hat === 'boolean' ? (r as any).hat : null
      form.beard = typeof (r as any).beard === 'boolean' ? (r as any).beard : null
    } else {
      reset()
    }
    // 打开后清掉上一次的校验痕迹
    nextTick(() => formRef.value?.clearValidate())
  },
)

/**
 * 上传槽统一出口：点击 / 拖放（以及日后若开启的粘贴）都汇到这里。
 *
 * <p>只取第一张图片 —— 拖进来一个 .txt 或文件夹时明确报错，不要走
 * setPhoto（FileReader 读非图片会得到无法渲染的 dataURL，表现为
 * 「照片区变成一块空白」而不是明确报错）；拖入多图时取第一张并提示分次登记。</p>
 *
 * @param files 上传槽交出的文件列表
 */
function onSlotPicked(files: File[]) {
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (!images.length) {
    message.error('请拖入图片文件')
    return
  }
  if (images.length > 1) {
    message.warning('一次只能登记一张人脸，已取第一张；如需登记多人请分多次操作')
  }
  void setPhoto(images[0])
}

/**
 * 照片准入校验（5.5）。
 *
 * <p>此前**完全没有体积与分辨率校验**：只有 {@code accept="image/*"} 这个选择器提示，
 * 拖放路径更是任何 {@code image/*} 都收。一个几百 KB 的缩略图会被特征模型直接入库，
 * 得到一个识别率极差却毫无提示的向量；反过来手机直出的 12MP 原图会经 base64 膨胀约 33%
 * 再以 multipart 上传，极易顶到 100MB 的服务端上限。</p>
 *
 * <p>下限取 100×100：低于此几乎必然检不出可用人脸（后端检测模型的人脸最小边约 80px），
 * 与其让人等一次必然失败的入库，不如当场拦下。</p>
 */
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const MIN_PHOTO_EDGE = 100

/** 校验并读入照片；不合格时给出可执行的提示（说清是哪一项不达标、怎么办） */
function setPhoto(file: File) {
  if (!file.type.startsWith('image/')) {
    message.error('请选择图片文件')
    return
  }
  if (file.size > MAX_PHOTO_BYTES) {
    message.error(`照片过大（${(file.size / 1024 / 1024).toFixed(1)} MB），请压缩到 10 MB 以内再登记`)
    return
  }
  const reader = new FileReader()
  reader.onload = async () => {
    const dataUrl = String(reader.result ?? '')
    const img = new Image()
    img.onload = async () => {
      const { width, height } = img
      if (Math.min(width, height) < MIN_PHOTO_EDGE) {
        message.error(
          `照片分辨率过低（${width}×${height}），人脸特征提取需要短边不小于 ${MIN_PHOTO_EDGE} 像素，` +
          '请换一张更清晰的照片；过小的图即使入库，识别率也会极差',
        )
        return
      }
      // 单脸预检（5.3）：后端原本静默取最大的一张脸，多脸照片会让用户以为
      // 「A 和 B 都登记了」，实际只进了 A。这里提交前先探一次并明确拒绝。
      //
      // 注意必须**用返回值**：此前写成 `await assertSingleFace(...)` 后无条件赋 form.photo，
      // 于是多脸照片虽然弹了「请裁剪」，预览里照样有一张脸、按钮照样可提交 ——
      // 提示与界面自相矛盾，用户会以为提示是误报，直到后端再拒一次。
      const single = await assertSingleFace(dataUrl)
      if (!single) return
      form.photo = dataUrl
    }
    img.onerror = () => message.error('无法解析该图片，请换一张')
    img.src = dataUrl
  }
  reader.onerror = () => message.error('读取图片失败，请重试')
  reader.readAsDataURL(file)
}

/** 多脸提示语：说清检测到几张、后果是什么 */
const faceCount = ref(0)
const checkingFace = ref(false)

/**
 * 单人脸预检：调 {@code POST /v2/face/detect} 探一次脸数。
 *
 * <p>失败不阻断登记 —— 预检只是提前给一个更好的错误信息，真正的兜底在后端
 * （enroll 会拒绝多脸）。若这里因网络/模型问题失败，仍放行给后端判定，
 * 不能因为预检接口不可用就把整个登记功能锁死。</p>
 */
async function assertSingleFace(dataUrl: string): Promise<boolean> {
  checkingFace.value = true
  try {
    const blob = await (await fetch(dataUrl)).blob()
    const res = await apiService.detectFace(blob, 'preview.png')
    // 只读 count：detectFace 的实现已经把返回值收敛成 { count, faces } 两个字段，
    // faceCount 从来不存在，属于写上去就没生效过的死分支。
    const n = Number(res?.count ?? 0)
    faceCount.value = Number.isFinite(n) ? n : 0
    if (faceCount.value > 1) {
      message.error(
        `检测到 ${faceCount.value} 张人脸，人脸底库只支持单人脸登记` +
        '（一张照片只会入库其中一张，容易录错人）。请裁剪到只含目标人脸后重试',
      )
      return false
    }
    if (faceCount.value === 0) {
      message.warning('未在这张照片中检测到人脸，换一张正脸清晰、无遮挡的照片再试')
      return false
    }
    return true
  } catch (e: any) {
    // 预检失败不拦截：交给后端 enroll 判定
    faceCount.value = 0
    return true
  } finally {
    checkingFace.value = false
  }
}

/** 提交：登记走 /v2/face/enroll；编辑走 PUT /v2/face/{id}（只改档案） */
async function submit() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  submitting.value = true
  try {
    // metadata 会随向量一起存进后端，1:N 命中时原样回传
    const metadata = {
      label: form.name,
      name: form.name,
      age: form.age,
      gender: form.gender,
      hair: form.hair,
      idCard: form.idCard,
      photogenic: form.photogenic,
      note: form.note,
      // 居住地 / 手机号同样非必填：空串落 null，避免底库里出现一堆 "" 字段
      residence: form.residence.trim() || null,
      phone: form.phone.trim() || null,
      // 经纬度非必填：填了才带上，没填就是 null（后端会落 NULL）
      lat: form.lat,
      lng: form.lng,
      // 人物属性（表情/肤色/口罩/眼镜/帽子/胡子）：未测的键不写，见 attrFields 注释
      ...attrFields(),
    }

    if (isEdit.value && props.record) {
      // 编辑：只改档案，不重跑检测、不动向量；照片保持不变
      const id = props.record.id
      // 分组必须带上：后端按分组定位这条记录，漏带会去 default 里找一个不存在的 id
      const okUpd = await apiService.updateFace(id, metadata, props.group)
      if (!okUpd) {
        message.error('更新失败：底库未确认更新')
        return
      }
      const updated: FaceRecord = {
        ...props.record,
        name: form.name,
        age: form.age,
        gender: form.gender,
        hair: form.hair,
        idCard: form.idCard,
        photogenic: form.photogenic,
        note: form.note,
        // 分组以调用方传入的为准（编辑窗口始终对着某一组打开）
        group: props.group ?? props.record.group,
        // 人物属性：先清掉旧值再合并本次填的，避免删掉的属性还留在本地登记簿里
        emotion: form.emotion || undefined,
        skin: form.skin || undefined,
        mask: form.mask ?? undefined,
        glasses: form.glasses ?? undefined,
        hat: form.hat ?? undefined,
        beard: form.beard ?? undefined,
      }
      upsert(updated)
      emit('enrolled', updated)
      message.success(`已更新：${form.name}`)
      visible.value = false
      return
    }

    const id = `face-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const blob = await (await fetch(form.photo)).blob()
    // 登记到当前分组（缺省 default）
    await apiService.enrollFace(id, blob, metadata, 'enroll.png', props.group)

    upsert({
      id,
      name: form.name,
      age: form.age,
      gender: form.gender,
      hair: form.hair,
      idCard: form.idCard,
      photogenic: form.photogenic,
      note: form.note,
      thumb: form.photo,
      enrolledAt: Date.now(),
      group: props.group,
      ...attrFields(),
    })
    emit('enrolled', { id, name: form.name, age: form.age, gender: form.gender, hair: form.hair, idCard: form.idCard, photogenic: form.photogenic, note: form.note, thumb: form.photo, enrolledAt: Date.now(), group: props.group, ...attrFields() })
    message.success(`已登记：${form.name}`)
    visible.value = false
    reset()
  } catch (e: any) {
    const raw = String(e?.message ?? e)
    // 后端“模型未注册”通常是配置的默认模型从注册清单中删除/停用：
    // 给出一句话解释，让用户直接去默认模型页换模型，而不是对着失败登记反复重试。
    if (/模型未注册|model.*not registered|not registered|未注册/.test(raw)) {
      message.error(
        `登记失败：当前检测/特征模型未在后端注册（${raw.replace(/^.*模型未注册:\s*/i, '')}）。` +
        '请到「系统设置 → 默认模型 → 人脸识别」重新选择当前可用的模型后重试',
      )
    } else {
      message.error(`${isEdit.value ? '更新' : '登记'}失败：${raw}`)
    }
  } finally {
    submitting.value = false
  }
}

/**
 * 按当前照片跑一次多标签属性分析，把结果填进**空白**项。
 *
 * <p>只填空白是有意的：用户手填/已核对的属性比模型猜的更可信，
 * 自动分析把它覆盖掉等于把人工修正抹掉。年龄与性别也只在「还没填」时才补。</p>
 *
 * <p>模型未配置或后端回业务错误时，把后端原话展示出来（例如「当前属性模型不支持多标签输出」），
 * 不改写成笼统的「分析失败」。</p>
 */
async function fillFromAnalysis() {
  const src = form.photo || props.record?.thumb || ''
  if (!src) {
    message.warning('还没有人脸照片，先上传或选择一张')
    return
  }
  analyzing.value = true
  try {
    const blob = await (await fetch(src)).blob()
    const a = await apiService.attributeDetail(blob, 'attr.png')
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    if (!form.emotion && text(a.emotion)) form.emotion = text(a.emotion)
    if (!form.skin && text(a.skin)) form.skin = text(a.skin)
    for (const k of ['mask', 'glasses', 'hat', 'beard'] as const) {
      if (form[k] === null && typeof a[k] === 'boolean') form[k] = a[k] as boolean
    }
    if (form.gender === '未知' && text(a.gender)) form.gender = text(a.gender)
    if (form.age == null && Number.isFinite(Number(a.age))) form.age = Math.round(Number(a.age))
    message.success('已填入识别到的人物属性')
  } catch (e: any) {
    message.error('属性分析失败：' + (e?.message ?? e))
  } finally {
    analyzing.value = false
  }
}

function reset() {
  form.photo = ''
  form.name = ''
  form.age = null
  form.gender = '未知'
  form.hair = ''
  form.idCard = ''
  form.photogenic = 3
  form.note = ''
  form.residence = ''
  form.phone = ''
  form.lat = null
  form.lng = null
  // 人物属性回到「未测」：空串 / null，不能留成 false
  form.emotion = ''
  form.skin = ''
  form.mask = null
  form.glasses = null
  form.hat = null
  form.beard = null
}
</script>

<style scoped>
/* 拖拽上传区：整块可点、可拖放。未选图时虚线框，选中后只展示照片。
   两列布局交给 el-row/el-col，这里不再保留自定义 grid（原 .fe-row 已移除）。
   注意：本组件样式是 scoped 的，只作用到 LibraryUploadSlot 的根节点；
   预览图 / 空态 / 清除按钮的样式由组件自带（.lu-*）。 */
.fe-drop {
  position: relative;
  width: 120px;
  height: 120px;
  border-radius: var(--el-border-radius-base, 6px);
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-blank);
  cursor: pointer;
  transition: border-color var(--el-transition-duration), background-color var(--el-transition-duration);
}

.fe-drop:hover,
.fe-drop.is-dragover {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.fe-drop.has-photo {
  border-style: solid;
  border-color: var(--el-border-color-lighter);
}

.fe-tip {
  margin: 6px 0 0;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-gray);
}

/* 人物属性：两行控件 + 一行动作；动作区左对齐，说明跟在按钮右侧 */
.fe-attrs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.fe-attrs-row {
  margin-top: 0;
}

.fe-attrs-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.fe-attrs-actions .fe-tip-text {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-gray);
}

/* 单脸预检中：主色细字 + 旋转图标，与表单校验文案同一行高节奏 */
.fe-checking {
  margin: 6px 0 0;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-color-primary);
}

.fe-checking-icon {
  flex-shrink: 0;
}
</style>
