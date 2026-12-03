<script setup lang="ts">
import { ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { customHeaders, addHeader, removeHeader, updateHeader, clearHeaders } from "../../stores/headers";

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
    await ElMessageBox.confirm("清空后需要重新添加请求头，是否继续？", "清空全局请求头", {
      type: "warning", confirmButtonText: "清空", cancelButtonText: "取消",
    });
  } catch { return; }
  clearHeaders();
  ElMessage.success("已清空全局请求头");
}
</script>

<template>
  <div class="gs-pane">
    <p class="gs-tip">对所有接口生效，可单条启用/停用；Authorization 等凭据请在「授权」页配置。</p>
    <div class="hdr-table">
      <div v-if="customHeaders.length" class="hdr-row hdr-head"><span class="hdr-col-on">启用</span><span class="hdr-col-key">名称</span><span class="hdr-col-val">值</span><span class="hdr-col-act"></span></div>
      <div v-if="!customHeaders.length" class="gs-empty small"><span>暂无全局请求头，在下方添加横切头（如 X-Tenant-Id）。</span></div>
      <div v-for="(h, i) in customHeaders" :key="i" class="hdr-row">
        <span class="hdr-col-on"><el-checkbox :model-value="h.enabled" @change="(value: boolean | string | number) => onHeaderEnabled(i, value)" /></span>
        <span class="hdr-col-key"><el-input :model-value="h.key" placeholder="Header 名称" @input="(v: string) => updateHeader(i, { key: v })" /></span>
        <span class="hdr-col-val"><el-input :model-value="h.value" placeholder="Header 值" @input="(v: string) => updateHeader(i, { value: v })" /></span>
        <span class="hdr-col-act"><button class="as-icon-btn" title="删除" aria-label="删除请求头" @click="removeHeader(i)"><el-icon><Delete /></el-icon></button></span>
      </div>
      <div class="hdr-row hdr-add">
        <span class="hdr-col-on"></span>
        <span class="hdr-col-key"><el-input v-model="newHeaderKey" placeholder="如 X-Tenant-Id" @keyup.enter="submitHeader" /></span>
        <span class="hdr-col-val"><el-input v-model="newHeaderValue" placeholder="如 1001" @keyup.enter="submitHeader" /></span>
        <span class="hdr-col-act"><button class="gs-add-btn" :disabled="!newHeaderKey.trim()" @click="submitHeader"><el-icon><Plus /></el-icon>添加</button></span>
      </div>
    </div>
    <div v-if="customHeaders.length" class="gs-pane-foot"><button class="gs-link danger" @click="clearAllHeaders"><el-icon><Delete /></el-icon>清空全部</button></div>
  </div>
</template>
