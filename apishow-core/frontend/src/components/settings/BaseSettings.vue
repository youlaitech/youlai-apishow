<script setup lang="ts">
import { ref, watch } from "vue";
import { globalBaseUrl, setGlobalBaseUrl, theme } from "../../stores/ui";
import { storageScope } from "../../stores/scope";
import { adoptLegacyScope } from "../../utils/scoped-storage";

const baseUrlDraft = ref(globalBaseUrl.value);
watch(storageScope, () => { baseUrlDraft.value = globalBaseUrl.value; }, { immediate: true });
function saveBaseUrl() {
  if (storageScope.value) adoptLegacyScope(localStorage, "apishow-base-url", storageScope.value, "apishow-base-url");
  setGlobalBaseUrl(baseUrlDraft.value);
}
function selectTheme(value: "light" | "dark") { theme.value = value; }
</script>

<template>
  <div class="gs-pane">
    <div class="base-grid">
      <div class="base-field">
        <label class="base-label">全局 Base URL</label>
        <p class="base-hint">覆盖文档 servers[0]；留空使用文档声明或当前站点。</p>
        <el-input v-model="baseUrlDraft" placeholder="例如 http://localhost:8000" clearable @change="saveBaseUrl" @clear="saveBaseUrl">
          <template #prefix><el-icon><Link /></el-icon></template>
        </el-input>
      </div>
      <div class="base-field">
        <label class="base-label">外观主题</label>
        <div class="theme-seg">
          <button :class="{ active: theme === 'light' }" @click="selectTheme('light')"><el-icon><Sunny /></el-icon>亮色</button>
          <button :class="{ active: theme === 'dark' }" @click="selectTheme('dark')"><el-icon><Moon /></el-icon>暗色</button>
        </div>
      </div>
    </div>
  </div>
</template>
