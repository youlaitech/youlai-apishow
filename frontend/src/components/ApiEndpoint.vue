<script setup lang="ts">
/**
 * 接口文档视图（只读）+ 在线运行抽屉入口
 *
 * 主视图专注文档：参数说明与示例、请求体示例/Schema、请求示例代码、响应定义；
 * 请求地址条右侧「调试」按钮展开右侧抽屉进行真实发送
 */
import { ref, computed, defineAsyncComponent } from "vue";
import { useI18n } from "vue-i18n";
import type { OpenAPIDocument, Operation, Schema } from "@/types/openapi";
import { getMediaTypeExample, generateExampleJson, pickMediaType } from "@/utils/schema";
import { highlightJson, highlightJsonWithComments } from "@/utils/json-highlight";
import { getSchemaCommentMap } from "@/utils/schema-comments";
import { copyWithFeedback as copyText } from "@/utils/copy";
import { activeHeaderCount, headerRecord } from "@/stores/headers";
import { resolveBaseUrl, formatExample } from "@/utils/request";
import { useApiOperation } from "@/composables/useApiOperation";
import { displayHeaderValue } from "@/utils/auth-preview";
import SchemaView from "./SchemaView.vue";
import RequestCodePanel from "./RequestCodePanel.vue";
import ExportIcon from "./ExportIcon.vue";

const { t } = useI18n();

const DebugDrawer = defineAsyncComponent(() => import("./DebugDrawer.vue"));

const props = defineProps<{
  method: string;
  path: string;
  operation: Operation;
  doc: OpenAPIDocument;
  /** 所属分组，提供后面包屑可点击返回分组详情 */
  group?: { tag: string; index: string; name: string } | null;
  /** 二级分组名 */
  subgroup?: string;
}>();

const emit = defineEmits<{
  (e: "open-settings", tab?: "auth" | "headers" | "base"): void;
  (e: "open-group", tag: string): void;
  (e: "export"): void;
}>();

const {
  params,
  pathParams,
  queryParams,
  headerParams,
  cookieParams,
  requestBody,
  hasBody,
  securityNames,
  authHeaders,
  authQuery,
  authorizedCount,
  authReady,
  authExpired,
} = useApiOperation(props);
const authReadyText = computed(() => {
  const headers = Object.keys(authHeaders.value);
  if (headers.length) return t("ep.auth.headersAuto", { headers: headers.join(", ") });
  return t("ep.auth.readyTip");
});
const authWarningText = computed(() => (authExpired.value ? t("ep.auth.expiredTip") : ""));

const responses = computed(() => {
  const r = props.operation.responses;
  if (!r) return [];
  return Object.entries(r).map(([code, resp]) => {
    const media = pickMediaType(resp.content);
    return {
      code,
      description: resp.description || "",
      schema: media?.schema as Schema | undefined,
      example: getMediaTypeExample(media),
    };
  });
});

// 全部响应都只有状态码与描述时排成两列，避免每个占一整行
const compactResponses = computed(
  () => responses.value.length > 1 && responses.value.every((resp) => !resp.schema && !formatExample(resp.example))
);

const baseUrl = computed(() => resolveBaseUrl(props.doc));

// 路径分段：高亮 {param}
const pathSegments = computed(() =>
  props.path
    .split(/(\{[^}]+\})/g)
    .filter(Boolean)
    .map((text) => ({ text, isParam: /^\{.+\}$/.test(text) }))
);

const bodyExampleText = computed(() => {
  if (!requestBody.value) return "";
  const example = requestBody.value.example;
  return example !== undefined
    ? JSON.stringify(example, null, 2)
    : generateExampleJson(requestBody.value.schema, props.doc);
});
const bodyExampleHtml = computed(() =>
  highlightJsonWithComments(
    bodyExampleText.value,
    requestBody.value ? getSchemaCommentMap(requestBody.value.schema, props.doc) : {}
  )
);

const exampleUrl = computed(() => {
  let url = props.path;
  for (const p of pathParams.value) {
    const ex = formatExample(p.example);
    if (ex) url = url.replace(`{${p.name}}`, encodeURIComponent(ex));
  }
  const merged: Record<string, string> = {};
  for (const p of queryParams.value) {
    const ex = p.example;
    if (ex === undefined || ex === null || ex === "") continue;
    merged[p.name] = typeof ex === "object" ? JSON.stringify(ex) : String(ex);
  }
  Object.assign(merged, authQuery.value);
  const qs = Object.entries(merged)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  if (qs) url += `?${qs}`;
  return baseUrl.value + url;
});

const exampleHeaders = computed<Record<string, string>>(() => {
  const headers: Record<string, string> = {};
  if (hasBody.value) headers["Content-Type"] = "application/json";
  Object.assign(headers, headerRecord());
  for (const p of headerParams.value) {
    const ex = formatExample(p.example);
    if (ex) headers[p.name] = ex;
  }
  Object.assign(headers, authHeaders.value);
  return headers;
});

const debugOpen = ref(false);
const debugMounted = ref(false);
const bodyView = ref<"example" | "schema">("example");

function openDebug() {
  debugMounted.value = true;
  debugOpen.value = true;
}

function statusClass(code: string): string {
  if (code.startsWith("2")) return "is-success";
  if (code.startsWith("4")) return "is-warning";
  if (code.startsWith("5")) return "is-danger";
  return "is-other";
}
</script>

<template>
  <div class="endpoint">
    <!-- 接口标题 -->
    <header class="ep-head">
      <button v-if="group" type="button" class="as-back ep-back" @click="emit('open-group', group.tag)">
        <span class="as-back-ico"
          ><el-icon><ArrowLeft /></el-icon
        ></span>
        <span class="as-back-text">
          <span v-if="group.index" class="ep-back-index">{{ group.index }}</span>{{ group.name }}
        </span>
      </button>
      <div class="ep-title-row">
        <h2 class="ep-title" tabindex="-1">{{ operation.summary || path }}</h2>
        <span v-if="operation.deprecated" class="ep-deprecated">{{ t("ep.deprecated") }}</span>
        <div class="ep-head-actions">
          <el-tooltip :content="t('app.export.tip')" placement="top">
            <button class="as-icon-btn" :aria-label="t('app.export.tip')" @click="emit('export')">
              <ExportIcon size="16px" />
            </button>
          </el-tooltip>
          <el-tooltip :content="t('ep.copyPathTip')" placement="top">
            <button class="as-icon-btn" :aria-label="t('ep.copyPathAria')" @click="copyText(path, t('ep.pathCopied'))">
              <el-icon><CopyDocument /></el-icon>
            </button>
          </el-tooltip>
        </div>
      </div>
      <p v-if="subgroup" class="ep-meta">{{ subgroup }}</p>
      <p v-if="operation.description" class="ep-desc">{{ operation.description }}</p>
    </header>

    <!-- 请求地址条 + 调试入口 -->
    <div class="req-bar">
      <span class="as-method as-method--lg" :class="'as-method--' + method.toLowerCase()">{{
        method.toUpperCase()
      }}</span>
      <div class="req-url" :title="exampleUrl">
        <span class="req-base">{{ baseUrl }}</span>
        <span class="req-path">
          <span v-for="(seg, i) in pathSegments" :key="i" :class="{ 'is-param': seg.isParam }">{{ seg.text }}</span>
        </span>
      </div>
      <el-tooltip :content="t('ep.copyUrlTip')" placement="top">
        <button
          class="as-icon-btn"
          :aria-label="t('ep.copyUrlAria')"
          @click="copyText(exampleUrl, t('common.urlCopied'))"
        >
          <el-icon><Link /></el-icon>
        </button>
      </el-tooltip>
      <button class="debug-btn" @click="openDebug">
        <el-icon><VideoPlay /></el-icon>{{ t("ep.debug") }}
      </button>
    </div>

    <!-- 授权状态：凭据与实际生效位置同时可见 -->
    <div class="auth-strip" :class="securityNames.length ? { 'is-on': authReady } : 'is-public'">
      <el-icon><Lock v-if="securityNames.length" /><CircleCheck v-else /></el-icon>
      <div class="auth-strip-content">
        <div class="auth-strip-heading">
          <span class="auth-strip-text">{{
            securityNames.length ? t("ep.auth.required", { names: securityNames.join(", ") }) : t("ep.auth.public")
          }}</span>
          <span class="auth-strip-state">{{
            securityNames.length
              ? authExpired
                ? t("ep.auth.expired")
                : authReady
                  ? t("ep.auth.ready")
                  : t("ep.auth.pending")
              : t("ep.auth.none")
          }}</span>
        </div>
        <div v-if="securityNames.length && authReady" class="auth-strip-preview">
          <template v-if="Object.keys(authHeaders).length">
            <code v-for="(value, key) in authHeaders" :key="key" class="auth-header-line">
              <span>{{ key }}</span><span>{{ displayHeaderValue(String(key), value) }}</span>
            </code>
          </template>
          <span v-else class="auth-strip-summary">{{ authReadyText }}</span>
        </div>
        <p v-if="authWarningText" class="auth-strip-expired">{{ authWarningText }}</p>
        <p v-else-if="securityNames.length && !authReady" class="auth-strip-summary">{{ t("ep.auth.missingTip") }}</p>
      </div>
      <button v-if="securityNames.length" class="auth-strip-btn" @click="emit('open-settings', 'auth')">
        {{ authorizedCount ? t("ep.auth.modify") : t("ep.auth.configure") }}
      </button>
    </div>

    <!-- 请求参数（只读文档） -->
    <section v-if="params.length" class="ep-card">
      <div class="card-head">
        <h3 class="card-title">{{ t("ep.params.title") }}</h3>
        <span class="card-count">{{ t("ep.params.count", { count: params.length }, params.length) }}</span>
      </div>
      <div class="card-body">
        <div
          v-for="group in [
            { title: t('ep.params.path'), list: pathParams },
            { title: t('ep.params.query'), list: queryParams },
            { title: t('ep.params.header'), list: headerParams },
            { title: t('ep.params.cookie'), list: cookieParams },
          ]"
          :key="group.title"
        >
          <div v-if="group.list.length" class="pgroup">
            <div class="pgroup-title">{{ group.title }}</div>
            <div v-for="p in group.list" :key="p.name" class="drow">
              <div class="dline">
                <code class="dname"
                  >{{ p.name
                  }}<span
                    v-if="p.required"
                    class="required-mark"
                    :title="t('common.required')"
                    :aria-label="t('common.required')"
                    >*</span
                  ></code
                >
                <span class="dtype">{{ p.type }}</span>
                <span v-if="p.description" class="ddesc">{{ p.description }}</span>
              </div>
              <div v-if="formatExample(p.example)" class="dexample">
                <span class="dex-label">{{ t("common.exampleColon") }}</span>
                <code class="dex-val">{{ formatExample(p.example) }}</code>
              </div>
            </div>
            <p v-if="group.title === t('ep.params.cookie')" class="pgroup-tip">{{ t("ep.params.cookieTip") }}</p>
            <p v-if="group.title === t('ep.params.header') && Object.keys(authHeaders).length" class="pgroup-tip">
              {{ t("ep.params.headersAuto", { names: Object.keys(authHeaders).join(", ") }) }}
            </p>
          </div>
        </div>

        <!-- 全局请求头入口 -->
        <div class="global-row">
          <el-icon class="global-ico"><Setting /></el-icon>
          <span class="global-label">{{ t("ep.params.globalHeaders") }}</span>
          <span class="global-state" :class="{ 'is-on': activeHeaderCount > 0 }">
            {{ activeHeaderCount ? t("ep.params.activeCount", { count: activeHeaderCount }) : t("common.notSet") }}
          </span>
          <span class="global-hint">{{ t("ep.params.globalHint") }}</span>
          <button class="link-btn" @click="emit('open-settings', 'headers')">
            {{ activeHeaderCount ? t("common.manage") : t("common.settings") }}<el-icon><Right /></el-icon>
          </button>
        </div>
      </div>
    </section>

    <!-- 请求体（只读示例 / Schema） -->
    <section v-if="hasBody" class="ep-card">
      <div class="card-head">
        <h3 class="card-title">{{ t("ep.body.title") }}</h3>
        <span class="ct-badge">application/json</span>
        <div class="card-head-right">
          <div class="mini-seg">
            <button :class="{ active: bodyView === 'example' }" @click="bodyView = 'example'">
              {{ t("common.example") }}
            </button>
            <button :class="{ active: bodyView === 'schema' }" @click="bodyView = 'schema'">Schema</button>
          </div>
        </div>
      </div>
      <div class="card-body">
        <p v-if="requestBody?.description" class="card-desc">{{ requestBody.description }}</p>
        <template v-if="bodyView === 'example'">
          <div class="editor-toolbar">
            <span class="editor-hint left">{{ t("ep.body.editTip") }}</span>
            <button class="tool-btn" @click="copyText(bodyExampleText, t('ep.body.copied'))">
              <el-icon><CopyDocument /></el-icon>{{ t("common.copy") }}
            </button>
          </div>
          <pre class="resp-pre json-highlight" v-html="bodyExampleHtml"></pre>
        </template>
        <SchemaView v-else :schema="requestBody!.schema" :doc="doc" />
      </div>
    </section>

    <!-- 请求示例：多语言代码面板（与调试抽屉「实际请求」共用） -->
    <section class="ep-card">
      <div class="card-head">
        <h3 class="card-title">{{ t("ep.requestExample") }}</h3>
        <span class="ct-badge" :title="t('ep.exampleBadgeTip')">{{ t("ep.exampleBadge") }}</span>
      </div>
      <div class="card-body is-flush">
        <RequestCodePanel
          :method="method"
          :url="exampleUrl"
          :headers="exampleHeaders"
          :body="hasBody ? bodyExampleText : undefined"
        />
      </div>
    </section>

    <!-- 响应定义 -->
    <section v-if="responses.length" class="ep-card">
      <div class="card-head">
        <h3 class="card-title">{{ t("ep.response.title") }}</h3>
      </div>
      <div class="card-body" :class="{ 'is-compact': compactResponses }">
        <div v-for="resp in responses" :key="resp.code" class="doc-resp">
          <div class="doc-resp-head">
            <span class="status-pill" :class="statusClass(resp.code)">{{ resp.code }}</span>
            <span class="doc-resp-desc">{{ resp.description }}</span>
          </div>
          <div class="doc-resp-grid" :class="{ single: !resp.schema || !formatExample(resp.example) }">
            <div v-if="resp.schema" class="dr-col">
              <div class="dr-col-label">Schema</div>
              <SchemaView :schema="resp.schema" :doc="doc" />
            </div>
            <div v-if="formatExample(resp.example)" class="dr-col">
              <div class="dr-col-label">{{ t("common.example") }}</div>
              <pre class="resp-pre json-highlight" v-html="highlightJson(formatExample(resp.example))"></pre>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 在线运行抽屉 -->
    <DebugDrawer
      v-if="debugMounted"
      :open="debugOpen"
      :method="method"
      :path="path"
      :operation="operation"
      :doc="doc"
      :base-url="baseUrl"
      @close="debugOpen = false"
      @open-settings="(tab) => emit('open-settings', tab)"
    />
  </div>
</template>

<style scoped>
.endpoint {
  display: flex;
  flex-direction: column;
  gap: var(--as-gap);
}
/* 入场 stagger：backwards fill 不覆盖 hover 位移 */
.endpoint > * {
  animation: as-rise 0.4s var(--as-ease) backwards;
}
.endpoint > *:nth-child(2) {
  animation-delay: 0.05s;
}
.endpoint > *:nth-child(3) {
  animation-delay: 0.1s;
}
.endpoint > *:nth-child(4) {
  animation-delay: 0.15s;
}
.endpoint > *:nth-child(n + 5) {
  animation-delay: 0.2s;
}

/* 标题 */
.ep-head {
  padding: 2px 2px 0;
}
.ep-back {
  margin-bottom: 16px;
}
.ep-back-index {
  margin-right: 5px;
  font-family: var(--as-font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--as-text-tertiary);
}
.ep-meta {
  margin: 8px 0 0;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.ep-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ep-title {
  font-family: var(--as-font-display);
  font-size: var(--as-fs-page-title);
  font-weight: 600;
  letter-spacing: -0.02em;
  margin: 0;
  color: var(--as-text);
  line-height: 1.3;
}
.ep-title:focus {
  outline: none;
}
.ep-deprecated {
  font-size: 11px;
  font-weight: 600;
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
  border-radius: var(--as-radius-pill);
  padding: 2px 10px;
}
.ep-head-actions {
  margin-left: auto;
  display: flex;
  gap: 4px;
}
.ep-desc {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-secondary);
  margin: 10px 0 0;
  white-space: pre-wrap;
  line-height: 1.8;
}

/* 请求地址条 */
.req-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 8px 12px;
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
  box-shadow: var(--as-shadow-sm);
}
.req-url {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  height: 36px;
  padding: 0 12px;
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius);
  overflow: hidden;
}
.req-base {
  flex-shrink: 0;
  max-width: 46%;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-secondary);
  color: var(--as-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.req-path {
  flex: 1;
  min-width: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-secondary);
  color: var(--as-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.req-path .is-param {
  color: var(--as-primary);
  font-weight: 600;
}
/* 调试 = 品牌时刻：渐变 + 品牌投影 + hover 上浮 1px */
.debug-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 18px;
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-on-primary);
  background: var(--as-primary-grad);
  border: none;
  border-radius: var(--as-radius);
  cursor: pointer;
  box-shadow: var(--as-brand-shadow);
  transition:
    box-shadow var(--as-duration),
    transform var(--as-duration);
}
.debug-btn:hover {
  box-shadow: var(--as-brand-shadow-hover);
  transform: translateY(-1px);
}
.debug-btn:active {
  transform: translateY(0);
}
.debug-btn .el-icon {
  font-size: 15px;
}

/* 授权条：状态与真实请求头预览 */
.auth-strip {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  font-size: var(--as-fs-secondary);
  color: var(--as-warning-text);
  background: var(--as-warning-bg);
  border: 1px solid color-mix(in srgb, var(--as-warning) 24%, transparent);
  border-radius: var(--as-radius);
}
.auth-strip > .el-icon {
  flex-shrink: 0;
  margin-top: 3px;
}
.auth-strip.is-on {
  color: var(--as-success-text);
  background: var(--as-success-bg);
  border-color: color-mix(in srgb, var(--as-success) 24%, transparent);
}
.auth-strip.is-public {
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border-color: var(--as-border-soft);
}
.auth-strip-content {
  flex: 1;
  min-width: 0;
}
.auth-strip-heading {
  display: flex;
  align-items: center;
  gap: 10px;
}
.auth-strip-text {
  flex: 1;
  min-width: 0;
}
.auth-strip-state {
  flex-shrink: 0;
  font-size: var(--as-fs-aux);
  font-weight: 500;
}
.auth-strip-preview {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.auth-header-line {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-text-secondary);
  overflow-wrap: anywhere;
}
.auth-header-line > span:first-child {
  color: var(--as-text);
  font-weight: 600;
}
.auth-strip-summary {
  margin: 7px 0 0;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-text-secondary);
}
.auth-strip-expired {
  margin: 7px 0 0;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-warning-text);
}
.auth-strip-btn {
  flex-shrink: 0;
  padding: 3px 12px;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: inherit;
  background: var(--as-bg);
  border: 1px solid currentColor;
  border-radius: var(--as-radius-pill);
  cursor: pointer;
  transition: background var(--as-duration);
}
.auth-strip-btn:hover {
  background: var(--as-hover);
}

/* 卡片 */
.ep-card {
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
  box-shadow: var(--as-shadow-sm);
  overflow: hidden;
}
.card-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--as-border-soft);
}
.card-title {
  font-size: var(--as-fs-card-title);
  font-weight: 600;
  margin: 0;
  color: var(--as-text);
  letter-spacing: -0.01em;
}
.card-count {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-pill);
  padding: 1px 9px;
  line-height: 16px;
}
.ct-badge {
  font-size: var(--as-fs-aux);
  font-family: var(--as-font-mono);
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-sm);
  padding: 1px 7px;
}
.card-head-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.card-body {
  padding: 20px;
}
.card-body.is-flush {
  padding: 0;
}
.card-desc {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-tertiary);
  margin: 0 0 12px;
  line-height: 1.7;
}

/* 参数文档行 */
.pgroup {
  margin-bottom: 20px;
}
.pgroup:last-child {
  margin-bottom: 0;
}
.pgroup-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-secondary);
  margin-bottom: 6px;
  letter-spacing: 0.01em;
}
.pgroup-tip {
  margin: 10px 0 0;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
/* 参数行：字段 / 类型 / 说明三列对齐，示例落在说明列下方 */
.drow {
  display: grid;
  grid-template-columns: minmax(120px, 190px) minmax(80px, 150px) minmax(0, 1fr);
  column-gap: 14px;
  row-gap: 5px;
  align-items: baseline;
  padding: 10px 0;
  border-bottom: 1px dashed var(--as-border-soft);
}
.drow:last-child {
  border-bottom: none;
}
.dline {
  display: contents;
}
.dname {
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-put);
  word-break: break-all;
}
.required-mark {
  margin-left: 3px;
  color: var(--as-danger-text);
  font-weight: 700;
}
.dtype {
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  overflow-wrap: anywhere;
}
.ddesc {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-secondary);
  line-height: 1.6;
}
.dexample {
  grid-column: 3;
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.dex-label {
  font-size: 11px;
  color: var(--as-text-tertiary);
  flex-shrink: 0;
}
.dex-val {
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-sm);
  padding: 1px 8px;
  word-break: break-all;
}

/* 全局请求头入口行 */
.global-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
  padding: 12px;
  background: var(--as-bg-subtle);
  border: 1px dashed var(--as-border-strong);
  border-radius: var(--as-radius);
}
.global-ico {
  font-size: 14px;
  color: var(--as-primary);
}
.global-label {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.global-state {
  font-size: 11px;
  font-weight: 600;
  color: var(--as-text-tertiary);
  background: var(--as-bg-inset);
  border-radius: var(--as-radius-pill);
  padding: 1px 8px;
  line-height: 15px;
}
.global-state.is-on {
  color: var(--as-primary);
  background: var(--as-primary-soft);
}
.global-hint {
  flex: 1;
  min-width: 200px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  line-height: 1.5;
}
.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-primary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: var(--as-radius-sm);
}
.link-btn:hover {
  background: var(--as-primary-soft);
}
.link-btn .el-icon {
  font-size: 11px;
}

/* 迷你分段 */
.mini-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius);
}
.mini-seg button {
  min-width: 52px;
  height: 24px;
  padding: 0 12px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-secondary);
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition:
    background var(--as-duration),
    color var(--as-duration);
}
.mini-seg button.active {
  color: var(--as-primary);
  background: var(--as-bg);
  box-shadow: var(--as-shadow-sm);
  font-weight: 600;
}

/* 工具条 / 代码块 */
.editor-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 8px;
}
.tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-secondary);
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition:
    color var(--as-duration),
    background var(--as-duration);
}
.tool-btn:hover {
  color: var(--as-primary);
  background: var(--as-hover);
}
.editor-hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--as-text-tertiary);
}
.editor-hint.left {
  margin-left: 0;
  margin-right: auto;
}
.resp-pre {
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
  max-height: 440px;
  overflow: auto;
}

/* 响应定义 */
.doc-resp {
  padding: 12px 0;
  border-bottom: 1px solid var(--as-border-soft);
}
.doc-resp:first-child {
  padding-top: 0;
}
.doc-resp:last-child {
  border-bottom: none;
  padding-bottom: 0;
}
.doc-resp-head {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 12px;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 42px;
  height: 22px;
  padding: 0 10px;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  border-radius: var(--as-radius-pill);
}
.status-pill.is-success {
  color: var(--as-success-text);
  background: var(--as-success-bg);
}
.status-pill.is-warning {
  color: var(--as-warning-text);
  background: var(--as-warning-bg);
}
.status-pill.is-danger {
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
}
.status-pill.is-other {
  color: var(--as-info-text);
  background: var(--as-info-bg);
}
.doc-resp-desc {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-secondary);
}
.doc-resp-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--as-gap);
  align-items: start;
}
.doc-resp-grid.single {
  grid-template-columns: 1fr;
}
/* 纯状态码响应：两列紧凑排布 */
.card-body.is-compact {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 24px;
}
.card-body.is-compact .doc-resp {
  padding: 6px 0;
  border-bottom: none;
}
.card-body.is-compact .doc-resp-head {
  margin-bottom: 0;
}
.dr-col {
  min-width: 0;
}
.dr-col-label {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--as-text-tertiary);
  margin-bottom: 7px;
}
.dr-col .resp-pre {
  max-height: 360px;
}

@media (max-width: 900px) {
  .doc-resp-grid {
    grid-template-columns: 1fr;
  }
  .card-body.is-compact {
    grid-template-columns: 1fr;
  }
  .drow {
    grid-template-columns: 1fr;
  }
  .dexample {
    grid-column: 1;
  }
  .req-base {
    max-width: 38%;
  }
  .global-hint {
    min-width: 100%;
    order: 5;
  }
  .auth-strip {
    flex-wrap: wrap;
  }
  .auth-strip-content {
    flex-basis: calc(100% - 26px);
  }
  .auth-strip-btn {
    margin-left: 24px;
  }
}
</style>
