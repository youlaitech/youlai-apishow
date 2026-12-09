<template>
  <el-dropdown trigger="click" @command="onCommand">
    <button class="as-icon-btn lang-btn" :title="t('common.language')" :aria-label="t('common.language')">
      {{ language === "zh-CN" ? "中" : "EN" }}
    </button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item command="zh-CN" :disabled="language === 'zh-CN'">简体中文</el-dropdown-item>
        <el-dropdown-item command="en" :disabled="language === 'en'">English</el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { language, setLanguage, type Language } from "@/stores/ui";

const { t } = useI18n();

function onCommand(value: string) {
  setLanguage(value as Language);
}
</script>

<style scoped>
.lang-btn {
  font-size: 12px;
  font-weight: 700;
}
</style>
