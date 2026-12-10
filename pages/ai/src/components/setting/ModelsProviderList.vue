<template>
  <div class="providers-panel">
    <!-- 关键词搜索：同时过滤「已添加」与「可添加」两个分区（名称/简介/协议） -->
    <div class="providers-toolbar">
      <el-input
        v-model="keyword"
        class="providers-search"
        :placeholder="'搜索供应商名称、简介或协议'"
        clearable
        aria-label="搜索供应商"
      >
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
    </div>
    <!-- 已添加的供应商 -->
    <div class="panel-label">
      <span class="panel-label-bar"></span>
      已添加的供应商
      <span class="panel-count">{{ items.length }}</span>
    </div>
    <div class="provider-grid">
      <article
        v-for="provider in filteredItems"
        :key="provider.id"
        class="provider-card"
        tabindex="0"
        @click="$emit('item-click', provider)"
        @keydown.enter.prevent="$emit('item-click', provider)"
      >
        <div class="pc-head">
          <div class="pc-logo">
            <ProviderLogo :logo="provider.logo" :pid="getProviderIcon(provider)" :name="provider.name" size="lg" />
          </div>
            <div class="pc-id">
              <h3 class="pc-name" :title="provider.name">{{ provider.name }}</h3>
              <span class="pc-proto">
                <ProviderLogo :logo="provider.logo" :pid="getProviderIcon(provider)" :name="provider.name" size="sm" />
                {{ getProtocolLabel(provider.protocol) }}
              </span>
            </div>
          <div class="pc-tools" @click.stop>
            <button class="pc-icon" :title="'配置'" @click="$emit('item-edit', provider)">
              <el-icon :size="17"><EditOutlined /></el-icon>
            </button>
            <button class="pc-icon danger" :title="'删除'" @click="$emit('item-delete', provider)">
              <el-icon :size="17"><DeleteOutlineOutlined /></el-icon>
            </button>
          </div>
        </div>

        <p class="pc-desc">{{ provider.description || '暂无简介' }}</p>

        <div class="pc-foot">
          <div class="pc-mini">
            <span class="pc-mini-num">{{ provider.models && provider.models.length || 0 }}</span>
            <span class="pc-mini-label">模型</span>
          </div>
          <span class="pc-mini-sep"></span>
          <div class="pc-mini">
            <span class="pc-mini-num">{{ enabledCount(provider) }}</span>
            <span class="pc-mini-label">已启用</span>
          </div>
          <span class="pc-enter">进入配置<el-icon :size="14"><ArrowForwardIosFilled /></el-icon></span>
        </div>
      </article>
      <div v-if="items.length === 0" class="grid-empty grid-empty-cta">
        <p class="ge-title">还没有已添加的供应商</p>
        <p class="ge-desc">从下方模板一键添加，或点击模板卡片完成配置</p>
        <ReButton size="small" type="primary" plain @click="scrollToTemplates">去添加供应商</ReButton>
      </div>
      <div v-else-if="filteredItems.length === 0" class="grid-empty">未找到匹配的供应商</div>
    </div>

    <!-- 可添加的供应商 -->
    <div class="panel-label mt">
      <span class="panel-label-bar"></span>
      可添加的供应商
      <span class="panel-count">{{ templates.length }}</span>
    </div>
    <div ref="templatesSection" class="provider-grid">
      <article
        v-for="template in filteredTemplates"
        :key="template.id"
        class="provider-card template"
        @click="$emit('template-click', template)"
      >
        <div class="pc-head">
          <div class="pc-logo muted">
            <ProviderLogo :pid="template.id" :name="template.name" size="lg" />
          </div>
          <div class="pc-id">
            <h3 class="pc-name" :title="template.name">{{ template.name }}</h3>
            <span class="pc-tag">可一键添加</span>
          </div>
        </div>

        <p class="pc-desc">{{ template.description || '点击添加到您的供应商列表' }}</p>

        <div class="pc-foot">
          <span class="pc-proto plain">{{ getProtocolLabel(template.protocol) }}</span>
          <span class="pc-add">
            <el-icon :size="14"><AddOutlined /></el-icon>添加
          </span>
        </div>
      </article>
      <div v-if="templates.length === 0" class="grid-empty">暂无可添加的供应商</div>
      <div v-else-if="filteredTemplates.length === 0" class="grid-empty">未找到匹配的供应商</div>
    </div>
  </div>
</template>

<script>
import ProviderLogo from '@/components/models/ProviderLogo.vue'
import { EditOutlined, DeleteOutlineOutlined, AddOutlined, ArrowForwardIosFilled } from '@vicons/material'
import { Search } from '@element-plus/icons-vue'
import ReButton from '@repo/ui/re-button'

export default {
  components: { ProviderLogo, EditOutlined, DeleteOutlineOutlined, AddOutlined, ArrowForwardIosFilled, Search, ReButton },
  props: {
    items: {
      type: Array,
      default: () => []
    },
    templates: {
      type: Array,
      default: () => []
    }
  },
  emits: ['item-click', 'item-edit', 'item-delete', 'template-click'],
  data() {
    return {
      // 关键词：同时过滤已添加与可添加两个分区
      keyword: ''
    }
  },
  computed: {
    filteredItems() {
      return this.filterByKeyword(this.items)
    },
    filteredTemplates() {
      return this.filterByKeyword(this.templates)
    }
  },
  methods: {
    /** 按名称/简介/协议标签过滤（大小写不敏感；空关键词原样返回） */
    filterByKeyword(list) {
      const kw = (this.keyword || '').trim().toLowerCase()
      if (!kw) return list || []
      return (list || []).filter((item) => {
        const proto = this.getProtocolLabel(item.protocol) || ''
        return [item.name, item.description, proto]
          .some((v) => String(v || '').toLowerCase().includes(kw))
      })
    },
    /** 空态 CTA：平滑滚到「可添加的供应商」分区引导一键添加 */
    scrollToTemplates() {
      const el = this.$refs.templatesSection
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    },
    getProviderIcon(item) {
      const providerId = (item.provider || item.id || '').toLowerCase();
      if (providerId && providerId !== 'custom') {
        return providerId;
      }
      return null;
    },
    getProtocolLabel(protocol) {
      const protocolMap = {
        'openai': 'OpenAI',
        'openai-response': 'OpenAI-Response',
        'gemini': 'Gemini',
        'anthropic': 'Anthropic'
      }
      return protocolMap[protocol] || protocol || '未知协议'
    },
    enabledCount(provider) {
      const arr = Array.isArray(provider.models) ? provider.models : []
      return arr.filter((m) => m.enabled !== false).length
    }
  }
}
</script>

<style scoped>
.providers-panel {
  display: flex;
  flex-direction: column;
}

.panel-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  margin-bottom: 10px;
}
.panel-label.mt { margin-top: 24px; }
.panel-label-bar {
  width: 3px;
  height: 14px;
  /* 原值 2px → xs 档 */
  border-radius: var(--el-radius-xs, 4px);
  background: var(--el-color-primary);
}
.panel-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  /* 原值 9px，18px 高的计数胶囊；用 full 令牌表达同一种形状 */
  border-radius: var(--el-radius-full, 9999px);
  font-size: 11px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  background: var(--el-border-color-lighter);
}

.provider-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

.provider-card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 14px;
  /* 卡片大圆角回归 --size-surface-radius（=20px，refactor.css 明暗两套定义）：
     与 ProviderLogo 的圆角同一令牌、同一卡片语言；此前误降到 xl 档（16px），
     用户反馈「卡片缺少圆角」，按 pages/ai tokens.css 的双轨口径（卡片保持大圆角）改回 */
  border-radius: var(--size-surface-radius, 20px);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}
/* 卡片本体不加投影；仅保留悬浮浮起反馈这一类 */
.provider-card:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 55%, var(--el-border-color-lighter));
  box-shadow: var(--el-box-shadow-light);
}

.pc-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}
.pc-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  /* 原值 14px → lg 档（距 12/16 等距，本仓统一取 12px） */
  border-radius: var(--el-radius-lg, 12px);
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
}
.pc-logo.muted {
  background: var(--el-border-color-lighter);
}
.pc-id { min-width: 0; flex: 1; }
.pc-name {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pc-proto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--color-text-gray);
}
.pc-proto-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
}
.pc-proto.plain { display: inline-flex; align-items: center; }
.pc-tag {
  display: inline-block;
  margin-top: 3px;
  font-size: 11px;
  color: var(--color-text-gray);
}

.pc-tools { display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.18s ease;
}
.provider-card:hover .pc-tools { opacity: 1; }

/* 键盘焦点（卡片自身 focus-visible，或 Tab 进入卡内工具按钮的 focus-within）同样显形操作区 */
.provider-card:focus-visible .pc-tools,
.provider-card:focus-within .pc-tools { opacity: 1; }
.pc-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  /* 硬编码 8px → koi 圆角令牌 md 档 */
  border-radius: var(--el-radius-md, 8px);
  color: var(--color-text-gray);
  background: transparent;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
.pc-icon:hover { color: var(--color-primary); background: var(--color-surface-border); }
.pc-icon.danger:hover { color: var(--el-color-danger); background: color-mix(in srgb, var(--el-color-danger) 12%, transparent); }

.pc-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-text-gray);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 36px;
}

.pc-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--color-surface-border);
}
.pc-mini { display: flex; align-items: baseline; gap: 4px; }
.pc-mini-num { font-size: 16px; font-weight: 700; color: var(--color-text); }
.pc-mini-label { font-size: 11px; color: var(--color-text-gray); }
.pc-mini-sep { width: 1px; height: 16px; background: var(--color-surface-border); }
.pc-enter {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-gray);
  transition: color 0.15s ease;
}
.provider-card:hover .pc-enter { color: var(--color-primary); }

.pc-add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary);
}
.template:hover { border-color: color-mix(in srgb, var(--color-primary) 55%, var(--color-surface-border)); }

.grid-empty {
  grid-column: 1 / -1;
  padding: 36px 0;
  text-align: center;
  font-size: 13px;
  color: var(--color-text-disabled);
}

/* 搜索工具条：仅前端过滤，不触发请求 */
.providers-toolbar {
  margin-bottom: 12px;
  max-width: 380px;
}
.providers-search {
  width: 100%;
}

/* 空态 CTA：无供应商时给出「去添加」引导 */
.grid-empty-cta {
  padding: 30px 0;
}
.ge-title {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
}
.ge-desc {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--color-text-gray);
}

/* 动效降级：系统开启「减少动态效果」时，供应商卡的描边/投影/底色、工具区显隐、
   图标按钮与「进入」文字色全部改为瞬间切换。逐个列出，不写 `*` / .provider-card * 通配，
   避免把卡内 el-tag / el-dropdown 内部 Element Plus 组件的合法过渡一起掐掉。
   这些都只带 transition（无 animation），hover 态都是静态声明，照常成立。 */
@media (prefers-reduced-motion: reduce) {
  .provider-card,
  .pc-tools,
  .pc-icon,
  .pc-enter {
    transition: none;
  }
}

/* 键盘焦点可见性：供应商卡是带 @click 的 div（不是可聚焦控件），浏览器不给默认焦点环。
   指针样式原有 cursor: pointer 已在上面声明，不重复写。
   环用主色 12% —— 卡底色是令牌化的 --el-bg-color，一档主色描边足够可见。
   .pc-tools 平时是 opacity: 0、在 .provider-card:hover / :focus-visible /
   :focus-within 时显形，键盘用户 Tab 聚焦卡片后同样能看到里面的操作按钮。 */
.provider-card {
  outline: none;
}

.provider-card:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
</style>
