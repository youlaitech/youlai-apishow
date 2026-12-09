<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { globalBaseUrl, setGlobalBaseUrl, theme } from "@/stores/ui";
import { storageScope } from "@/stores/scope";
import { adoptLegacyScope } from "@/utils/scoped-storage";

const { t } = useI18n();

const baseUrlDraft = ref(globalBaseUrl.value);
watch(
  storageScope,
  () => {
    baseUrlDraft.value = globalBaseUrl.value;
  },
  { immediate: true }
);
function saveBaseUrl() {
  if (storageScope.value) adoptLegacyScope(localStorage, "apishow-base-url", storageScope.value, "apishow-base-url");
  setGlobalBaseUrl(baseUrlDraft.value);
}
function selectTheme(value: "light" | "dark") {
  theme.value = value;
}
</script>

<template>
  <div class="gs-pane">
    <div class="base-grid">
      <div class="base-field">
        <label class="base-label">{{ t("base.label") }}</label>
        <p class="base-hint">{{ t("base.hint") }}</p>
        <el-input
          v-model="baseUrlDraft"
          :placeholder="t('base.example')"
          clearable
          @change="saveBaseUrl"
          @clear="saveBaseUrl"
        >
          <template #prefix
            ><el-icon><Link /></el-icon
          ></template>
        </el-input>
      </div>
      <div class="base-field">
        <label class="base-label">{{ t("base.theme") }}</label>
        <div class="theme-seg">
          <button :class="{ active: theme === 'light' }" @click="selectTheme('light')">
            <el-icon><Sunny /></el-icon>{{ t("base.light") }}
          </button>
          <button :class="{ active: theme === 'dark' }" @click="selectTheme('dark')">
            <el-icon><Moon /></el-icon>{{ t("base.dark") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
