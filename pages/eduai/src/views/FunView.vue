<template>
  <div class="p-6">
    <div class="mb-6">
      <h2 class="text-2xl font-bold text-gray-800">趣味学习</h2>
      <p class="text-gray-500 mt-1">探索有趣的互动学习模块</p>
    </div>

    <!-- 模块卡片 -->
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      <!-- 昆虫识图 -->
      <div
        v-if="isModuleEnabled('INSECT')"
        class="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer"
        @click="openModule('INSECT')"
      >
        <div class="flex items-center mb-4">
          <div class="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
            <span class="text-2xl">🦗</span>
          </div>
          <div class="ml-4">
            <h3 class="text-lg font-semibold text-gray-800">昆虫识图</h3>
            <p class="text-sm text-gray-500">昆虫图鉴配对挑战</p>
          </div>
        </div>
        <p class="text-gray-600 text-sm mb-4">
          认识63种昆虫的身体构造、生活史与生态角色。把中文名和学名配对消除，顺带记住它们的长相与习性。
        </p>
        <div class="flex items-center justify-between">
          <span class="text-xs text-gray-400">63种昆虫 · 14个目</span>
          <ReButton type="primary" >开始探索</ReButton>
        </div>
      </div>

      <!-- 成语消消乐 -->
      <div
        v-if="isModuleEnabled('IDIOM_GAME')"
        class="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer"
        @click="openModule('IDIOM_GAME')"
      >
        <div class="flex items-center mb-4">
          <div class="w-12 h-12 bg-yellow-100 rounded-lg flex items-center justify-center">
            <span class="text-2xl">🏆</span>
          </div>
          <div class="ml-4">
            <h3 class="text-lg font-semibold text-gray-800">成语消消乐</h3>
            <p class="text-sm text-gray-500">成语配对挑战</p>
          </div>
        </div>
        <p class="text-gray-600 text-sm mb-4">
          根据学段生成的成语配对游戏，测试你的成语知识。匹配拼音和释义，挑战高分！
        </p>
        <div class="flex items-center justify-between">
          <span class="text-xs text-gray-400">小学 · 初中 · 高中</span>
          <ReButton type="warning" >开始挑战</ReButton>
        </div>
      </div>

      <!-- 成语接龙 -->
      <div
        v-if="isModuleEnabled('idiom-chain')"
        class="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer"
        @click="openModule('idiom-chain')"
      >
        <div class="flex items-center mb-4">
          <div class="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center">
            <span class="text-2xl">🔗</span>
          </div>
          <div class="ml-4">
            <h3 class="text-lg font-semibold text-gray-800">成语接龙</h3>
            <p class="text-sm text-gray-500">首尾相接挑战</p>
          </div>
        </div>
        <p class="text-gray-600 text-sm mb-4">
          下一个成语的首字要接上当前成语的末字，题目由服务端自动生成，越接越长！
        </p>
        <div class="flex items-center justify-between">
          <span class="text-xs text-gray-400">小学 · 初中 · 高中</span>
          <ReButton type="primary">开始接龙</ReButton>
        </div>
      </div>

      <!-- 汉字识字 -->
      <div
        v-if="isModuleEnabled('hanzi-learn')"
        class="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer"
        @click="openModule('hanzi-learn')"
      >
        <div class="flex items-center mb-4">
          <div class="w-12 h-12 bg-sky-100 rounded-lg flex items-center justify-center">
            <span class="text-2xl">✍️</span>
          </div>
          <div class="ml-4">
            <h3 class="text-lg font-semibold text-gray-800">汉字识字</h3>
            <p class="text-sm text-gray-500">读音 · 笔画 · 笔顺</p>
          </div>
        </div>
        <p class="text-gray-600 text-sm mb-4">
          看字画、读读音、数笔画，答完展示笔顺与释义，边玩边认字。
        </p>
        <div class="flex items-center justify-between">
          <span class="text-xs text-gray-400">小学 · 初中 · 高中</span>
          <ReButton type="primary">开始识字</ReButton>
        </div>
      </div>

      <!-- 成语库 -->
      <div
        v-if="isModuleEnabled('IDIOM_BANK')"
        class="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-md transition-shadow cursor-pointer"
        @click="openModule('IDIOM_BANK')"
      >
        <div class="flex items-center mb-4">
          <div class="w-12 h-12 bg-blue-100 rounded-lg flex items-center justify-center">
            <span class="text-2xl">📚</span>
          </div>
          <div class="ml-4">
            <h3 class="text-lg font-semibold text-gray-800">成语库</h3>
            <p class="text-sm text-gray-500">管理成语数据</p>
          </div>
        </div>
        <p class="text-gray-600 text-sm mb-4">
          管理成语数据和学段映射，支持按学段、难度筛选成语。
        </p>
        <div class="flex items-center justify-between">
          <span class="text-xs text-gray-400">20+成语</span>
          <ReButton >管理</ReButton>
        </div>
      </div>
    </div>

    <!-- 当前打开的模块 -->
    <div v-if="currentModule" class="mt-6">
      <div class="bg-white rounded-xl shadow-sm border border-gray-100">
        <div class="flex items-center justify-between p-4 border-b border-gray-100">
          <h3 class="text-lg font-semibold text-gray-800">{{ currentModule.moduleName }}</h3>
          <ReButton text @click="currentModule = null">
            <span class="text-gray-500">✕ 关闭</span>
          </ReButton>
        </div>
        <div class="p-4">
          <!-- 根据模块类型显示不同内容 -->
          <InsectView v-if="currentModule.moduleCode === 'INSECT'" />
          <IdiomGameView
            v-else-if="currentModule.moduleCode === 'IDIOM_GAME'"
            @close="currentModule = null"
          />
          <IdiomBankView
            v-else-if="currentModule.moduleCode === 'IDIOM_BANK'"
            @close="currentModule = null"
          />
          <!-- 成语接龙：题目由服务端自动生成（首尾相接），答案不下发 -->
          <IdiomChainView
            v-else-if="currentModule.moduleCode === 'idiom-chain'"
            @close="currentModule = null"
          />
          <!-- 汉字识字：消费汉字库的读音/笔顺/字画/释义 -->
          <HanziGameView
            v-else-if="currentModule.moduleCode === 'hanzi-learn'"
            @close="currentModule = null"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { eduaiApi } from "../api/eduaiApi";
import type { FunConfig } from "../api/types";
import InsectView from "./InsectView.vue";
import IdiomGameView from "./IdiomGameView.vue";
import IdiomBankView from "./IdiomBankView.vue";
import IdiomChainView from "./IdiomChainView.vue";
import HanziGameView from "./HanziGameView.vue";
import ReButton from "@repo/ui/re-button";

const configs = ref<FunConfig[]>([]);
const currentModule = ref<FunConfig | null>(null);

onMounted(async () => {
  try {
    configs.value = await eduaiApi.listAllFunConfigs();
  } catch (e) {
    console.error("加载趣味模块配置失败", e);
  }
});

const isModuleEnabled = (code: string) => {
  return configs.value.some((c) => c.moduleCode === code && c.enabled === 1);
};

const openModule = (code: string) => {
  currentModule.value = configs.value.find((c) => c.moduleCode === code) || null;
};
</script>
