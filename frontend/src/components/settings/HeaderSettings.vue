<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import { customHeaders, addHeader, removeHeader, updateHeader, clearHeaders } from "@/stores/headers";

const { t } = useI18n();
const newHeaderKey = ref("");
const newHeaderValue = ref("");
function submitHeader() {
  if (!newHeaderKey.value.trim()) return;
  addHeader(newHeaderKey.value, newHeaderValue.value);
  newHeaderKey.value = "";
  newHeaderValue.value = "";
}
function onHeaderEnabled(index: number, value: boolean | string | number) {
  updateHeader(index, { enabled: Boolean(value) });
}
async function clearAllHeaders() {
  try {
    await ElMessageBox.confirm(t("headers.clearConfirm"), t("headers.clearTitle"), {
      type: "warning",
      confirmButtonText: t("headers.clearButton"),
      cancelButtonText: t("common.cancel"),
    });
  } catch {
    return;
  }
  clearHeaders();
  ElMessage.success(t("headers.cleared"));
}
</script>

<template>
  <div class="gs-pane">
    <p class="gs-tip">{{ t("headers.tip") }}</p>
    <div class="hdr-table">
      <div v-if="customHeaders.length" class="hdr-row hdr-head">
        <span class="hdr-col-on">{{ t("headers.enabled") }}</span><span class="hdr-col-key">{{ t("common.name") }}</span
        ><span class="hdr-col-val">{{ t("common.value") }}</span
        ><span class="hdr-col-act"></span>
      </div>
      <div v-if="!customHeaders.length" class="gs-empty small">
        <span>{{ t("headers.empty") }}</span>
      </div>
      <div v-for="(h, i) in customHeaders" :key="i" class="hdr-row">
        <span class="hdr-col-on"
          ><el-checkbox
            :model-value="h.enabled"
            @change="(value: boolean | string | number) => onHeaderEnabled(i, value)"
        /></span>
        <span class="hdr-col-key"
          ><el-input
            :model-value="h.key"
            :placeholder="t('headers.namePlaceholder')"
            @input="(v: string) => updateHeader(i, { key: v })"
        /></span>
        <span class="hdr-col-val"
          ><el-input
            :model-value="h.value"
            :placeholder="t('gs.auth.headerPlaceholder')"
            @input="(v: string) => updateHeader(i, { value: v })"
        /></span>
        <span class="hdr-col-act"
          ><button
            class="as-icon-btn"
            :title="t('headers.delete')"
            :aria-label="t('headers.deleteAria')"
            @click="removeHeader(i)"
          >
            <el-icon><Delete /></el-icon></button
        ></span>
      </div>
      <div class="hdr-row hdr-add">
        <span class="hdr-col-on"></span>
        <span class="hdr-col-key"
          ><el-input v-model="newHeaderKey" :placeholder="t('headers.keyExample')" @keyup.enter="submitHeader"
        /></span>
        <span class="hdr-col-val"
          ><el-input v-model="newHeaderValue" :placeholder="t('headers.valueExample')" @keyup.enter="submitHeader"
        /></span>
        <span class="hdr-col-act"
          ><button class="gs-add-btn" :disabled="!newHeaderKey.trim()" @click="submitHeader">
            <el-icon><Plus /></el-icon>{{ t("headers.add") }}
          </button></span
        >
      </div>
    </div>
    <div v-if="customHeaders.length" class="gs-pane-foot">
      <button class="gs-link danger" @click="clearAllHeaders">
        <el-icon><Delete /></el-icon>{{ t("headers.clearAll") }}
      </button>
    </div>
  </div>
</template>
