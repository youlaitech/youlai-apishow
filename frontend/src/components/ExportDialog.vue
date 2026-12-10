<script setup lang="ts">
// 入口范围只用于初始化勾选，用户可在弹窗内跨分组调整
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage } from "element-plus";
import { Download, Search } from "@element-plus/icons-vue";
import FormatIcon from "./FormatIcon.vue";
import type { OpenAPIDocument } from "@/types/openapi";
import type { ApiGroup, ApiItem } from "@/utils/api-grouping";
import { apiKey, buildExportDocument, type ExportScope } from "@/utils/export-model";
import { renderMarkdown } from "@/utils/export-markdown";
import { renderWordHtml } from "@/utils/export-word";
import { downloadText, safeFileName } from "@/utils/export-download";

const props = defineProps<{
  modelValue: boolean;
  doc: OpenAPIDocument | null;
  groups: ApiGroup[];
  baseUrl: string;
  scope?: ExportScope;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
}>();

const { t } = useI18n();

const format = ref<"word" | "markdown">("word");

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit("update:modelValue", value),
});

const totalApiCount = computed(() => props.groups.reduce((sum, group) => sum + group.apis.length, 0));
const selectedKeys = ref<string[]>([]);
const keyword = ref("");

const selectedSet = computed(() => new Set(selectedKeys.value));

/** 按关键词过滤后的分组与接口，全选与清空只作用于当前可见项 */
const visibleGroups = computed(() => {
  const query = keyword.value.trim().toLowerCase();
  return props.groups
    .map((group) => ({
      group,
      apis: query
        ? group.apis.filter((api) =>
            `${api.operation.summary || ""} ${api.method} ${api.path}`.toLowerCase().includes(query)
          )
        : group.apis,
    }))
    .filter((entry) => entry.apis.length);
});

function keysOf(apis: ApiItem[]): string[] {
  return apis.map((api) => apiKey(api.method, api.path));
}

function selectedCountOf(apis: ApiItem[]): number {
  return keysOf(apis).filter((key) => selectedSet.value.has(key)).length;
}

/** 按入口范围初始化勾选：标签范围展开为该组全部接口，空范围表示全部 */
function initSelected() {
  const tagSet = new Set(props.scope?.tags || []);
  const apiSet = new Set(props.scope?.apiKeys || []);
  const keys: string[] = [];
  for (const group of props.groups) {
    if (tagSet.size && !tagSet.has(group.tag)) continue;
    for (const api of group.apis) {
      const key = apiKey(api.method, api.path);
      if (apiSet.size && !apiSet.has(key)) continue;
      keys.push(key);
    }
  }
  selectedKeys.value = keys;
  keyword.value = "";
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) initSelected();
  },
  { immediate: true }
);

const effectiveScope = computed<ExportScope>(() => ({ apiKeys: selectedKeys.value }));

const summary = computed(() => {
  if (!props.doc) return null;
  return buildExportDocument(props.doc, props.groups, props.baseUrl, effectiveScope.value);
});

function isGroupChecked(apis: ApiItem[]): boolean {
  return apis.every((api) => selectedSet.value.has(apiKey(api.method, api.path)));
}

function isGroupIndeterminate(apis: ApiItem[]): boolean {
  return !isGroupChecked(apis) && apis.some((api) => selectedSet.value.has(apiKey(api.method, api.path)));
}

/** 全选当前可见的接口 / 清空当前可见的勾选 */
function selectAll() {
  const visible = visibleGroups.value.flatMap((entry) => keysOf(entry.apis));
  selectedKeys.value = [...new Set([...selectedKeys.value, ...visible])];
}
function clearAll() {
  const visible = new Set(visibleGroups.value.flatMap((entry) => keysOf(entry.apis)));
  selectedKeys.value = selectedKeys.value.filter((key) => !visible.has(key));
}

/** 整组勾选或取消 */
function toggleGroup(apis: ApiItem[], checked: unknown) {
  const keys = keysOf(apis);
  if (checked === true) {
    selectedKeys.value = [...new Set([...selectedKeys.value, ...keys])];
  } else {
    const removing = new Set(keys);
    selectedKeys.value = selectedKeys.value.filter((key) => !removing.has(key));
  }
}

/**
 * 生成并下载文档
 */
function doExport() {
  const model = summary.value;
  if (!model) return;
  const name = safeFileName(model.title || "api-doc");
  if (format.value === "markdown") {
    downloadText(renderMarkdown(model), `${name}.md`, "text/markdown");
  } else {
    downloadText(renderWordHtml(model), `${name}.doc`, "application/msword");
  }
  ElMessage.success(t("export.exported", { count: model.apiCount }, model.apiCount));
  visible.value = false;
}
</script>

<template>
  <el-dialog v-model="visible" :title="t('app.export.tip')" width="760px" class="export-dialog">
    <div v-if="summary" class="export-body">
      <!-- 导出类型：横排大卡片 -->
      <section class="type-section">
        <h3 class="section-title">{{ t("export.typeTitle") }}</h3>
        <div class="format-row">
          <button type="button" class="format-card" :class="{ active: format === 'word' }" @click="format = 'word'">
            <span class="format-ico"><FormatIcon type="word" /></span>
            <span class="format-text">
              <span class="format-name">{{ t("export.wordTitle") }}</span>
              <span class="format-desc">{{ t("export.wordDesc") }}</span>
            </span>
          </button>
          <button
            type="button"
            class="format-card"
            :class="{ active: format === 'markdown' }"
            @click="format = 'markdown'"
          >
            <span class="format-ico"><FormatIcon type="markdown" /></span>
            <span class="format-text">
              <span class="format-name">Markdown</span>
              <span class="format-desc">{{ t("export.markdownDesc") }}</span>
            </span>
          </button>
        </div>
        <p class="type-tip">{{ t("export.wordTip") }}</p>
      </section>

      <!-- 接口选择：整宽 -->
      <section class="apis-section">
        <div class="apis-head">
          <h3 class="section-title">
            {{ t("export.selectTitle") }}
            <span class="apis-count">{{
              t("export.selectedCount", { count: selectedKeys.length, total: totalApiCount })
            }}</span>
          </h3>
          <div class="apis-actions">
            <el-button size="small" @click="selectAll">{{ t("export.selectAll") }}</el-button>
            <el-button size="small" @click="clearAll">{{ t("export.clearSelection") }}</el-button>
          </div>
        </div>
        <el-input v-model="keyword" class="apis-search" clearable :placeholder="t('export.searchPlaceholder')">
          <template #prefix
            ><el-icon><Search /></el-icon
          ></template>
        </el-input>
        <div class="apis-list">
          <div v-if="!visibleGroups.length" class="picker-empty">{{ t("export.noMatch") }}</div>
          <div v-for="entry in visibleGroups" :key="entry.group.tag" class="picker-group">
            <el-checkbox
              :model-value="isGroupChecked(entry.apis)"
              :indeterminate="isGroupIndeterminate(entry.apis)"
              @change="toggleGroup(entry.apis, $event)"
            >
              <span class="picker-group-name">{{ entry.group.name }}</span>
              <span class="picker-group-count">{{
                t("export.groupSelected", { selected: selectedCountOf(entry.apis), total: entry.apis.length })
              }}</span>
            </el-checkbox>
            <div class="picker-apis">
              <el-checkbox
                v-for="api in entry.apis"
                :key="apiKey(api.method, api.path)"
                v-model="selectedKeys"
                :value="apiKey(api.method, api.path)"
              >
                <span class="as-method as-method--xs" :class="'as-method--' + api.method.toLowerCase()">
                  {{ api.method.toUpperCase() }}
                </span>
                <span class="picker-api-name">{{ api.operation.summary || api.path }}</span>
              </el-checkbox>
            </div>
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <div class="export-footer">
        <el-button @click="visible = false">{{ t("common.cancel") }}</el-button>
        <el-button type="primary" :disabled="!selectedKeys.length" @click="doExport">
          <el-icon><Download /></el-icon
          >{{ t("export.exportButton", { count: selectedKeys.length }, selectedKeys.length) }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.export-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.type-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.section-title {
  display: flex;
  align-items: center;
  margin: 0;
  font-size: var(--as-fs-card-title);
  font-weight: 600;
  color: var(--as-text);
}
.section-title::before {
  content: "";
  flex-shrink: 0;
  width: 3px;
  height: 15px;
  margin-right: 9px;
  background: var(--as-primary);
  border-radius: var(--as-radius-pill);
}
.format-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.format-card {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 16px 18px;
  text-align: left;
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
  cursor: pointer;
  transition:
    border-color var(--as-duration),
    background var(--as-duration),
    box-shadow var(--as-duration);
}
.format-card:hover {
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
}
.format-card.active {
  border-color: var(--as-primary);
  background: var(--as-primary-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--as-primary) 25%, transparent);
}
.format-ico {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: 20px;
  color: var(--as-primary);
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
}
.format-card.active .format-ico {
  border-color: color-mix(in srgb, var(--as-primary) 35%, transparent);
}
.format-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.format-name {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.format-desc {
  font-size: 11px;
  line-height: 1.5;
  color: var(--as-text-tertiary);
}
.type-tip {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
.apis-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.apis-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.apis-count {
  margin-left: 12px;
  padding: 3px 10px;
  font-size: var(--as-fs-aux);
  font-weight: 400;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius-pill);
}
.apis-count b {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-primary);
  font-variant-numeric: tabular-nums;
}
.apis-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.apis-search {
  max-width: 320px;
}
.picker-empty {
  padding: 28px 0;
  font-size: var(--as-fs-aux);
  text-align: center;
  color: var(--as-text-tertiary);
}
.apis-list {
  max-height: 360px;
  overflow-y: auto;
  padding: 12px 18px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius-lg);
}
.apis-list :deep(.as-method) {
  font-weight: 600;
  filter: saturate(1.25) brightness(0.94);
}
.picker-group {
  padding: 10px 0;
}
.picker-group + .picker-group {
  border-top: 1px solid var(--as-border-soft);
}
.picker-group-name {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.picker-group-count {
  margin-left: 6px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.picker-apis {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  padding: 10px 0 2px 22px;
}
.picker-api-name {
  font-size: var(--as-fs-aux);
  color: var(--as-text-secondary);
}
.export-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 14px;
  border-top: 1px solid var(--as-border-soft);
}
</style>
