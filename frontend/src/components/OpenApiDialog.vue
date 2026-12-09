<script setup lang="ts">
/**
 * OpenAPI JSON 查看弹窗
 *
 * 顶栏「OpenAPI JSON → 查看 JSON」打开：高亮展示当前文档全文，
 * 支持一键复制与下载（openapi.json），让「下载的是什么」一目了然。
 */
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage } from "element-plus";
import type { OpenAPIDocument } from "@/types/openapi";
import { highlightJson } from "@/utils/json-highlight";
import { copyWithFeedback } from "@/utils/copy";

const props = defineProps<{
  doc: OpenAPIDocument | null;
}>();

const { t } = useI18n();

const visible = ref(false);

const jsonText = computed(() => (props.doc ? JSON.stringify(props.doc, null, 2) : ""));
const highlighted = computed(() => highlightJson(jsonText.value));
const sizeText = computed(() => {
  if (!jsonText.value) return "";
  const kb = new Blob([jsonText.value]).size / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
});
const pathCount = computed(() => Object.keys(props.doc?.paths || {}).length);

function open() {
  if (!props.doc) return;
  visible.value = true;
}

async function copyJson() {
  await copyWithFeedback(jsonText.value, t("oas.copied"));
}

function download() {
  if (!props.doc) return;
  const blob = new Blob([jsonText.value], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "openapi.json";
  a.click();
  URL.revokeObjectURL(url);
  ElMessage.success(t("oas.downloadStarted"));
}

defineExpose({ open, download });
</script>

<template>
  <el-dialog v-model="visible" title="OpenAPI JSON" width="780px" top="6vh" class="oas-dialog" append-to-body>
    <div class="oas-meta">
      <span class="oas-chip is-primary">OpenAPI {{ doc?.openapi }}</span>
      <span class="oas-chip">{{ t("oas.pathCount", { count: pathCount }, pathCount) }}</span>
      <span class="oas-chip">{{ sizeText }}</span>
      <span class="oas-file">openapi.json</span>
    </div>
    <pre class="oas-pre json-highlight" v-html="highlighted"></pre>
    <template #footer>
      <span class="oas-foot-note">{{ t("oas.footNote") }}</span>
      <el-button @click="copyJson"
        ><el-icon><CopyDocument /></el-icon>{{ t("common.copy") }}</el-button
      >
      <el-button type="primary" @click="download"
        ><el-icon><Download /></el-icon>{{ t("app.openapi.download") }}</el-button
      >
    </template>
  </el-dialog>
</template>

<style scoped>
.oas-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.oas-chip {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-family: var(--as-font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-pill);
  padding: 3px 10px;
}
.oas-chip.is-primary {
  color: var(--as-primary);
  background: var(--as-primary-soft);
}
.oas-file {
  margin-left: auto;
  font-size: var(--as-fs-aux);
  font-family: var(--as-font-mono);
  color: var(--as-text-tertiary);
}
.oas-pre {
  margin: 0;
  padding: 14px 16px;
  background: var(--as-bg-code);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  line-height: 1.7;
  color: var(--as-text);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 62vh;
  overflow: auto;
}
.oas-foot-note {
  float: left;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  line-height: 36px;
}
</style>
