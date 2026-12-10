<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { globalBaseUrl, setGlobalBaseUrl } from "@/stores/ui";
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
</script>

<template>
  <div class="gs-pane">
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
</template>
