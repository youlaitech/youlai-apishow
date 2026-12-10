<script setup lang="ts">
/**
 * 在线运行抽屉
 *
 * 文档主视图保持只读；点击「调试」从右侧展开本抽屉，采用「请求 / 响应」上下分栏：
 * - 上半区：Params / Body / Headers / Auth / Cookie 页签，鉴权与参数可编辑；
 * - 下半区：响应体 / 响应头 / 实际请求，响应区占满剩余高度，不再嵌套滚动条；
 * - 分隔条可拖拽调整比例，双击复位；「实际请求」展示本次真实发送的 URL、请求头与 body
 * 请求头优先级：Content-Type → 全局请求头 → 接口 Header → 授权头
 */
import { ref, computed, reactive, watch, onMounted, onUnmounted, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import axios from "axios";
import { ElMessage } from "element-plus";
import type { OpenAPIDocument, Operation } from "@/types/openapi";
import { generateExampleJson, generateRealisticExample } from "@/utils/schema";
import { generateRealisticValue } from "@/utils/mock-values";
import { highlightJson, highlightJsonWithComments, markSearchHits, escapeHtml } from "@/utils/json-highlight";
import { copyWithFeedback as copyText } from "@/utils/copy";
import { getSchemaCommentMap, getResponseCommentMap } from "@/utils/schema-comments";
import { pickMediaType } from "@/utils/schema";
import { trapTabKey } from "@/utils/focus-trap";
import SchemaJsonEditor from "./SchemaJsonEditor.vue";
import RequestCodePanel from "./RequestCodePanel.vue";
import MockValueDropdown from "./MockValueDropdown.vue";
import { authValues, setAuthValue } from "@/stores/auth";
import { setCredentialOrigin } from "@/stores/auth-origin";
import { customHeaders, headerRecord } from "@/stores/headers";
import { saveDebugHistory } from "@/stores/debug-history";
import { isSecretScheme, statusTextOf, statusTypeOf, formatBytes } from "@/utils/request";
import { useApiOperation, type ParamInfo } from "@/composables/useApiOperation";
import { buildFinalHeaderPreview, displayHeaderValue, type HeaderPreview } from "@/utils/auth-preview";

const { t } = useI18n();

const props = defineProps<{
  open: boolean;
  method: string;
  path: string;
  operation: Operation;
  doc: OpenAPIDocument;
  baseUrl: string;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "open-settings", tab?: "auth" | "headers" | "base"): void;
}>();

interface Row {
  key: string;
  value: string;
  enabled: boolean;
  required: boolean;
  /** 参数类型、说明与示例，用于一键生成按语义填值 */
  type?: string;
  description?: string;
  example?: unknown;
}

const { params, requestBody, hasBody, securityNames, securitySchemes, authHeaders, authQuery, authorizedCount } =
  useApiOperation(props);

function initialValue(p: ParamInfo): string {
  const ex = p.example;
  if (ex === undefined || ex === null) return "";
  return typeof ex === "object" ? JSON.stringify(ex) : String(ex);
}
function toRow(p: ParamInfo): Row {
  return {
    key: p.name,
    value: initialValue(p),
    enabled: true,
    required: p.required,
    type: p.type,
    description: p.description,
    example: p.example,
  };
}

const pathRows = ref<Row[]>([]);
const queryRows = ref<Row[]>([]);
const headerRows = ref<Row[]>([]);
const cookieRows = ref<Row[]>([]);
const paramErrorKeys = ref<string[]>([]);

const schemaComments = computed(() =>
  requestBody.value ? getSchemaCommentMap(requestBody.value.schema, props.doc) : {}
);

const requestBodyText = ref("");
const showBodyComments = ref(true);
const editorComments = computed(() => (showBodyComments.value ? schemaComments.value : {}));
function resetBody() {
  const example = requestBody.value?.example;
  requestBodyText.value =
    example !== undefined
      ? JSON.stringify(example, null, 2)
      : generateExampleJson(requestBody.value?.schema, props.doc);
}

/**
 * 按字段名语义生成带真实值的请求体示例
 */
function autoGenerateBody() {
  if (!requestBody.value?.schema) {
    ElMessage.warning(t("dd.body.noSchema"));
    return;
  }
  requestBodyText.value = generateRealisticExample(requestBody.value.schema, props.doc);
  ElMessage.success(t("dd.body.generated"));
}

/**
 * 按参数名与说明为路径及 Query 参数生成示例值
 */
function autoGenerateParams() {
  const rows = [...pathRows.value, ...queryRows.value];
  const named = rows.filter((row) => row.key.trim());
  if (!named.length) {
    ElMessage.warning(t("dd.param.nameRequired"));
    return;
  }
  for (const row of named) {
    // 优先使用接口文档声明的示例值，如 pageNum=1、pageSize=10
    const value =
      row.example !== undefined && row.example !== null && row.example !== ""
        ? row.example
        : generateRealisticValue(row.key, row.type || "string", row.description);
    row.value = typeof value === "object" ? JSON.stringify(value) : String(value);
    row.enabled = true;
  }
  ElMessage.success(t("dd.param.generated", { count: named.length }, named.length));
}

/** 本次真实发送的请求快照，供「实际请求」页签生成代码 */
interface SentRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

function initRows() {
  paramErrorKeys.value = [];
  pathRows.value = params.value.filter((p) => p.in === "path").map(toRow);
  queryRows.value = params.value.filter((p) => p.in === "query").map(toRow);
  headerRows.value = params.value.filter((p) => p.in === "header").map(toRow);
  cookieRows.value = params.value.filter((p) => p.in === "cookie").map(toRow);
  resetBody();
  responseStatus.value = null;
  responseHeaders.value = "";
  responseBody.value = "";
  responseTime.value = null;
  responseTab.value = "body";
  sentRequest.value = null;
  // 无参数有请求体的接口直接落到 Body 页签
  requestTab.value = hasBody.value && !params.value.length ? "body" : "params";
}

const authDraft = reactive<Record<string, string>>({});

function initAuthDraft() {
  for (const name of securityNames.value) authDraft[name] = authValues.value[name] || "";
}
function isSecret(name: string): boolean {
  return isSecretScheme(securitySchemes.value[name]);
}
function authPlaceholder(name: string): string {
  const s = securitySchemes.value[name];
  if (s?.type === "oauth2" || s?.type === "openIdConnect") return t("dd.auth.oauthPlaceholder");
  if (s?.type === "http" || (s?.type === "apiKey" && s.scheme?.toLowerCase() === "bearer")) {
    return t("dd.auth.bearerPlaceholder");
  }
  return t("common.paramValue");
}
function saveAuth(name: string) {
  const value = (authDraft[name] || "").trim();
  setAuthValue(name, value);
  if (value) setCredentialOrigin(name, "manual");
}

const authReady = computed(
  () => securityNames.value.length > 0 && authorizedCount.value === securityNames.value.length
);
const revealPreviewHeaders = ref(false);

/* ===================== 最终请求 ===================== */

const finalUrl = computed(() => {
  let url = props.path;
  for (const row of pathRows.value) {
    if (row.key) url = url.replace(`{${row.key}}`, encodeURIComponent(row.value));
  }
  const merged: Record<string, string> = {};
  for (const row of queryRows.value) {
    if (row.enabled && row.key.trim() && row.value !== "") merged[row.key.trim()] = row.value;
  }
  Object.assign(merged, authQuery.value);
  const qs = Object.entries(merged)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  if (qs) url += `?${qs}`;
  return props.baseUrl + url;
});

const finalHeaders = computed(() =>
  buildFinalHeaderPreview({
    contentType: hasBody.value ? "application/json" : undefined,
    globalHeaders: headerRecord(),
    operationHeaders: headerRows.value,
    authHeaders: authHeaders.value,
  })
);
// 真实发送直接使用同一份最终预览数据，避免界面显示与实际请求不一致
const allHeaders = computed<Record<string, string>>(() => finalHeaders.value.headers);
const effectiveHeaderPreviews = computed(() =>
  finalHeaders.value.previews.filter((item) => item.source !== "overridden")
);
const headerSourceLabels: Record<HeaderPreview["source"], string> = {
  auth: t("dd.tab.auth"),
  global: t("dd.tab.global"),
  operation: t("dd.tab.operation"),
  body: t("dd.tab.body"),
  overridden: t("dd.tab.overridden"),
};

const enabledGlobals = computed(() => customHeaders.value.filter((h) => h.enabled && h.key.trim()));

const sending = ref(false);
const sendBtnRef = ref<HTMLButtonElement>();
const cancelBtnRef = ref<HTMLButtonElement>();
const responseStatus = ref<number | null>(null);
const responseHeaders = ref("");
const responseBody = ref("");
const responseTime = ref<number | null>(null);
const sentRequest = ref<SentRequest | null>(null);
const REQUEST_TIMEOUT_MS = 20_000;
const elapsedSeconds = ref(0);
let responseRequestId = 0;
let requestAbort: AbortController | null = null;
let requestTimer: number | undefined;
let elapsedTimer: number | undefined;
let requestTimedOut = false;

function stopElapsedTimer() {
  if (elapsedTimer !== undefined) {
    window.clearInterval(elapsedTimer);
    elapsedTimer = undefined;
  }
}

function stopRequest() {
  requestAbort?.abort();
  requestAbort = null;
  if (requestTimer !== undefined) {
    window.clearTimeout(requestTimer);
    requestTimer = undefined;
  }
  stopElapsedTimer();
}

function clearResponse() {
  responseRequestId += 1;
  stopRequest();
  sending.value = false;
  responseStatus.value = null;
  responseHeaders.value = "";
  responseBody.value = "";
  responseTime.value = null;
  responseTab.value = "body";
  sentRequest.value = null;
}

function cancelRequest() {
  stopRequest();
}

/**
 * 记录本次调试请求的状态，供历史列表展示
 */
function recordHistory(status: number) {
  saveDebugHistory({
    method: props.method.toUpperCase(),
    path: props.path,
    status,
    time: new Date().toLocaleTimeString(),
  });
}

function missingRequiredParams(): string[] {
  const missing: string[] = [];
  for (const row of pathRows.value) {
    if (row.key.trim() && !row.value.trim()) missing.push(row.key.trim());
  }
  for (const row of queryRows.value) {
    if (row.enabled && row.required && row.key.trim() && !row.value.trim()) missing.push(row.key.trim());
  }
  for (const match of props.path.matchAll(/\{([^}]+)\}/g)) {
    const name = match[1];
    const filled = pathRows.value.some((row) => row.key.trim() === name && row.value.trim());
    if (!filled && !missing.includes(name)) missing.push(name);
  }
  return missing;
}

async function sendRequest() {
  if (sending.value) return;
  const missing = missingRequiredParams();
  paramErrorKeys.value = missing;
  if (missing.length) {
    requestTab.value = "params";
    ElMessage.warning(t("dd.send.required", { names: missing.join(", ") }));
    return;
  }
  clearResponse();
  const requestId = responseRequestId;
  sending.value = true;
  nextTick(() => cancelBtnRef.value?.focus());
  elapsedSeconds.value = 0;
  stopElapsedTimer();
  elapsedTimer = window.setInterval(() => {
    elapsedSeconds.value += 1;
  }, 1000);
  const controller = new AbortController();
  requestAbort = controller;
  requestTimedOut = false;
  requestTimer = window.setTimeout(() => {
    if (requestAbort === controller) {
      requestTimedOut = true;
      controller.abort();
    }
  }, REQUEST_TIMEOUT_MS);
  const request = {
    method: props.method,
    url: finalUrl.value,
    headers: { ...allHeaders.value },
    data: hasBody.value ? requestBodyText.value : undefined,
  };
  // 先记录实际请求，超时 / 网络失败时也能看到当时发出去的内容
  sentRequest.value = {
    method: request.method,
    url: request.url,
    headers: request.headers,
    body: request.data,
  };
  const startTime = performance.now();
  try {
    const res = await axios.request({
      ...request,
      validateStatus: () => true,
      signal: controller.signal,
    });
    if (requestId !== responseRequestId) return;
    responseTime.value = Math.round(performance.now() - startTime);
    responseStatus.value = res.status;
    responseHeaders.value = JSON.stringify(res.headers, null, 2);
    responseBody.value = typeof res.data === "string" ? res.data : JSON.stringify(res.data, null, 2);
    responseTab.value = "body";
    // 首次拿到响应且用户未手动拖过分隔条：响应区自动多分一些高度
    if (!splitTouched.value) splitPct.value = SPLIT_AFTER_SEND;
    saveDebugHistory({
      method: props.method.toUpperCase(),
      path: props.path,
      status: res.status,
      time: new Date().toLocaleTimeString(),
    });
  } catch (error: unknown) {
    if (requestId !== responseRequestId) return;
    const canceled = axios.isCancel(error) || (axios.isAxiosError(error) && error.code === "ERR_CANCELED");
    if (canceled) {
      if (requestTimedOut) {
        responseTime.value = Math.round(performance.now() - startTime);
        responseStatus.value = 0;
        responseHeaders.value = "";
        responseBody.value = t("dd.response.timeout", { seconds: REQUEST_TIMEOUT_MS / 1000 });
        if (!splitTouched.value) splitPct.value = SPLIT_AFTER_SEND;
        recordHistory(0);
      } else {
        ElMessage.info(t("dd.send.cancelled"));
      }
      return;
    }
    responseTime.value = Math.round(performance.now() - startTime);
    responseStatus.value = 0;
    responseBody.value = error instanceof Error ? error.message : t("dd.send.failed");
    if (!splitTouched.value) splitPct.value = SPLIT_AFTER_SEND;
    recordHistory(0);
  } finally {
    if (requestAbort === controller) requestAbort = null;
    if (requestTimer !== undefined) {
      window.clearTimeout(requestTimer);
      requestTimer = undefined;
    }
    stopElapsedTimer();
    if (requestId === responseRequestId) {
      const active = document.activeElement;
      const restoreSendFocus =
        !active || active === document.body || active === cancelBtnRef.value || active === sendBtnRef.value;
      sending.value = false;
      if (restoreSendFocus) nextTick(() => sendBtnRef.value?.focus());
    }
  }
}

const statusText = computed(() => statusTextOf(responseStatus.value));
const statusType = computed(() => statusTypeOf(responseStatus.value));

/** 响应区搜索：仅影响展示高亮，复制内容始终为原始文本 */
const responseSearch = ref("");
const respScrollRef = ref<HTMLElement | null>(null);
const hitIndex = ref(0);

/** 响应 data 字段说明：按本次状态码匹配 2xx schema，无匹配时取首个 2xx */
const responseComments = computed(() => {
  const responses = props.operation.responses || {};
  const codes = Object.keys(responses).filter((code) => code.startsWith("2"));
  const code = codes.find((c) => Number(c) === responseStatus.value) || codes[0];
  if (!code) return {};
  const media = pickMediaType(responses[code]?.content);
  return getResponseCommentMap(media?.schema, props.doc);
});

const showResponseComments = ref(true);
const highlightedBody = computed(() => {
  const hasWrapper = /^\{\s*"code"\s*:/.test(responseBody.value.trim());
  const html =
    hasWrapper && showResponseComments.value
      ? highlightJsonWithComments(responseBody.value, responseComments.value, 4)
      : highlightJson(responseBody.value);
  return markSearchHits(html, responseSearch.value);
});
const highlightedHeaders = computed(() => markSearchHits(escapeHtml(responseHeaders.value), responseSearch.value));
const responseSize = computed(() => formatBytes(responseBody.value));

function formatRequestBody() {
  try {
    requestBodyText.value = JSON.stringify(JSON.parse(requestBodyText.value), null, 2);
  } catch {
    ElMessage.error(t("dd.body.formatError"));
  }
}

type RequestTab = "params" | "body" | "headers" | "auth" | "cookie";
const requestTab = ref<RequestTab>("params");

interface TabItem {
  key: RequestTab;
  label: string;
  badge?: string | number;
  /** 凭据配置状态点：on 已配置 / off 未配置 */
  dot?: "on" | "off";
}

const requestTabs = computed<TabItem[]>(() => {
  const tabs: TabItem[] = [];
  const paramCount = pathRows.value.length + queryRows.value.length;
  tabs.push({ key: "params", label: "Params", badge: paramCount || undefined });
  if (hasBody.value) {
    tabs.push({ key: "body", label: "Body" });
  }
  const headerCount = finalHeaders.value.previews.length;
  tabs.push({ key: "headers", label: "Headers", badge: headerCount || undefined });
  if (securityNames.value.length) {
    tabs.push({ key: "auth", label: "Auth", dot: authReady.value ? "on" : "off" });
  }
  if (cookieRows.value.length) tabs.push({ key: "cookie", label: "Cookie", badge: cookieRows.value.length });
  return tabs;
});

// 切换接口后当前页签可能已不存在（如 Body），回退到 Params
watch(requestTabs, (tabs) => {
  if (!tabs.some((t) => t.key === requestTab.value)) requestTab.value = "params";
});

type ResponseTab = "body" | "headers" | "request";
const responseTab = ref<ResponseTab>("body");
const responseTabs: Array<{ key: ResponseTab; label: string }> = [
  { key: "body", label: t("dd.result.body") },
  { key: "headers", label: t("dd.result.headers") },
  { key: "request", label: t("dd.result.request") },
];

/** 响应区右上角复制对象：实际请求页签由代码面板自带复制 */
const copyTarget = computed(() => {
  if (responseTab.value === "body") return responseBody.value;
  if (responseTab.value === "headers") return responseHeaders.value;
  return "";
});
const copyTip = computed(() =>
  responseTab.value === "body" ? t("dd.result.bodyCopied") : t("dd.result.headersCopied")
);

/** 当前页签可见文本中的命中总数（与 markSearchHits 同口径：大小写不敏感、字面匹配） */
const hitCount = computed(() => {
  const needle = responseSearch.value.trim().toLowerCase();
  if (!needle) return 0;
  const text = (responseTab.value === "headers" ? responseHeaders.value : responseBody.value).toLowerCase();
  let count = 0;
  let pos = text.indexOf(needle);
  while (pos !== -1) {
    count += 1;
    pos = text.indexOf(needle, pos + needle.length);
  }
  return count;
});

function gotoHit(delta: number) {
  if (!hitCount.value) return;
  hitIndex.value = (((hitIndex.value + delta) % hitCount.value) + hitCount.value) % hitCount.value;
  nextTick(() => {
    const marks = respScrollRef.value?.querySelectorAll("mark.json-hit");
    const target = marks?.[hitIndex.value];
    if (target) {
      marks.forEach((m) => m.classList.remove("is-current"));
      target.classList.add("is-current");
      target.scrollIntoView({ block: "center" });
    }
  });
}

// 搜索词或页签变化后回到首个命中，清除旧的当前命中标记
watch([responseSearch, responseTab], () => {
  hitIndex.value = 0;
  nextTick(() => {
    respScrollRef.value?.querySelectorAll("mark.json-hit.is-current").forEach((m) => m.classList.remove("is-current"));
  });
});

const SPLIT_KEY = "apishow-debug-split";
const SPLIT_DEFAULT = 50;
const SPLIT_AFTER_SEND = 42;
const SPLIT_MIN = 20;
const SPLIT_MAX = 75;

function clampPct(value: number): number {
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value));
}

function loadSplit(): number {
  try {
    const saved = Number(localStorage.getItem(SPLIT_KEY));
    if (saved > 0) return clampPct(saved);
  } catch {
    // ignore
  }
  return SPLIT_DEFAULT;
}

/** 请求区高度占比（%）；响应区占剩余高度 */
const splitPct = ref(loadSplit());
const splitTouched = ref(false);
const dragging = ref(false);
const mainRef = ref<HTMLElement>();

function persistSplit() {
  try {
    localStorage.setItem(SPLIT_KEY, String(splitPct.value));
  } catch {
    // ignore
  }
}

function startDrag(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  e.preventDefault();
  splitTouched.value = true;
  dragging.value = true;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onDrag(e: PointerEvent) {
  if (!dragging.value || !mainRef.value) return;
  const rect = mainRef.value.getBoundingClientRect();
  splitPct.value = clampPct(((e.clientY - rect.top) / rect.height) * 100);
}

function endDrag() {
  if (!dragging.value) return;
  dragging.value = false;
  persistSplit();
}

/** 双击分隔条：恢复默认比例 */
function resetSplit() {
  splitPct.value = SPLIT_DEFAULT;
  splitTouched.value = false;
  persistSplit();
}

function nudgeSplit(delta: number) {
  splitTouched.value = true;
  splitPct.value = clampPct(splitPct.value + delta);
  persistSplit();
}

const drawerRef = ref<HTMLElement>();
let returnFocus: HTMLElement | null = null;

function focusDrawer() {
  nextTick(() => drawerRef.value?.focus());
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === "Escape") {
    emit("close");
    return;
  }
  // 抽屉内任意位置 Ctrl/Cmd + Enter 发送；编辑器内已处理时此处会被 sending 守卫拦下
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
    e.preventDefault();
    sendRequest();
    return;
  }
  if (e.key === "Tab") trapTabKey(e, drawerRef.value);
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  initRows();
  initAuthDraft();
  if (props.open) {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusDrawer();
  }
});
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  stopRequest();
});

watch(
  () => [props.path, props.method],
  () => {
    clearResponse();
    initRows();
    initAuthDraft();
    revealPreviewHeaders.value = false;
  }
);
watch(
  () => props.open,
  (open) => {
    if (!open) {
      returnFocus?.focus();
      returnFocus = null;
      return;
    }
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    clearResponse();
    initAuthDraft();
    focusDrawer();
  }
);
// 全局设置里获取到令牌后，抽屉已打开时同步填充输入框
watch(
  () => authValues.value,
  () => {
    for (const name of securityNames.value) {
      const next = authValues.value[name] || "";
      if (authDraft[name] !== next) authDraft[name] = next;
    }
  },
  { deep: true }
);
</script>

<template>
  <teleport to="body">
    <div v-if="open" class="dd-scrim" @click="emit('close')"></div>
    <aside
      ref="drawerRef"
      class="debug-drawer"
      :class="{ 'is-open': open, 'is-dragging': dragging }"
      :aria-hidden="!open"
      role="dialog"
      aria-modal="true"
      :aria-label="t('dd.title')"
      tabindex="-1"
    >
      <!-- 头部 -->
      <div class="dd-head">
        <div class="dd-title">
          <el-icon><VideoPlay /></el-icon>{{ t("dd.title") }}
        </div>
        <span class="dd-head-hint"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> {{ t("dd.send.hint") }}</span>
        <button class="as-icon-btn" :title="t('dd.closeTip')" :aria-label="t('dd.closeAria')" @click="emit('close')">
          <el-icon><Close /></el-icon>
        </button>
      </div>

      <!-- 请求行：实时反映 Path / Query 填写后的最终地址 -->
      <div class="dd-req">
        <span class="as-method" :class="'as-method--' + method.toLowerCase()">{{ method.toUpperCase() }}</span>
        <span class="dd-path" :title="finalUrl">{{ finalUrl }}</span>
        <el-tooltip :content="t('ep.copyUrlAria')" placement="top">
          <button
            class="as-icon-btn"
            :aria-label="t('ep.copyUrlAria')"
            @click="copyText(finalUrl, t('common.urlCopied'))"
          >
            <el-icon><Link /></el-icon>
          </button>
        </el-tooltip>
        <span v-if="sending" class="send-timer" aria-hidden="true">{{ elapsedSeconds }}s</span>
        <el-popover placement="bottom-end" trigger="click" :width="460" popper-class="request-preview-popper">
          <template #reference>
            <button type="button" class="request-preview-btn" :aria-label="t('dd.preview.aria')">
              <el-icon><Postcard /></el-icon><span>{{ t("dd.preview.label") }}</span>
              <span class="request-preview-count">{{ effectiveHeaderPreviews.length }}</span>
            </button>
          </template>
          <div class="request-preview">
            <div class="request-preview-head">
              <div>
                <strong>{{ t("dd.preview.title") }}</strong>
                <p>{{ t("dd.preview.description") }}</p>
              </div>
              <button
                type="button"
                class="tool-btn"
                :aria-pressed="revealPreviewHeaders"
                @click="revealPreviewHeaders = !revealPreviewHeaders"
              >
                <el-icon><View /></el-icon
                >{{ revealPreviewHeaders ? t("dd.preview.hideSecrets") : t("dd.preview.showSecrets") }}
              </button>
            </div>
            <div
              v-if="effectiveHeaderPreviews.length"
              class="request-preview-table"
              role="table"
              :aria-label="t('dd.preview.tableAria')"
            >
              <div class="request-preview-labels" role="row">
                <span>{{ t("common.header") }}</span><span>{{ t("common.value") }}</span
                ><span>{{ t("common.source") }}</span>
              </div>
              <div v-for="item in effectiveHeaderPreviews" :key="item.key" class="request-preview-row" role="row">
                <code class="request-preview-key" :title="item.key">{{ item.key }}</code>
                <code class="request-preview-value" :title="revealPreviewHeaders ? item.value : undefined">{{
                  displayHeaderValue(item.key, item.value, revealPreviewHeaders)
                }}</code>
                <span class="request-preview-source" :class="'is-' + item.source">{{
                  headerSourceLabels[item.source]
                }}</span>
              </div>
            </div>
            <div v-else class="request-preview-empty">{{ t("dd.preview.empty") }}</div>
            <div
              v-if="finalHeaders.previews.some((item) => item.source === 'overridden')"
              class="request-preview-overrides"
            >
              <span>{{ t("dd.preview.overridden") }}</span>
              <div
                v-for="item in finalHeaders.previews.filter((item) => item.source === 'overridden')"
                :key="item.key + item.overriddenBy"
              >
                <code>{{ item.key }}</code><span>{{ headerSourceLabels[item.source] }}</span>
                <span>→ {{ item.overriddenBy ? headerSourceLabels[item.overriddenBy] : "" }}</span>
              </div>
            </div>
          </div>
        </el-popover>
        <button
          v-if="sending"
          ref="cancelBtnRef"
          type="button"
          class="cancel-btn"
          :aria-label="t('dd.send.cancelAria')"
          @click="cancelRequest"
        >
          <el-icon><Close /></el-icon>{{ t("common.cancel") }}
        </button>
        <button ref="sendBtnRef" type="button" class="send-btn" :disabled="sending" @click="sendRequest">
          <el-icon class="send-ico" :class="{ spin: sending }">
            <Loading v-if="sending" />
            <Promotion v-else />
          </el-icon>
          {{ sending ? t("dd.send.sending") : t("dd.send.send") }}
        </button>
      </div>

      <div ref="mainRef" class="dd-main">
        <!-- 上半区：请求配置 -->
        <section class="dd-pane dd-pane--req" :style="{ flexBasis: splitPct + '%' }">
          <div class="dd-tabs" role="tablist" :aria-label="t('dd.configAria')">
            <button
              v-for="tab in requestTabs"
              :key="tab.key"
              type="button"
              role="tab"
              class="as-tab"
              :class="{ active: requestTab === tab.key }"
              :aria-selected="requestTab === tab.key"
              @click="requestTab = tab.key"
            >
              {{ tab.label }}
              <span v-if="tab.badge !== undefined" class="as-tab-badge" :class="{ 'is-warn': tab.key === 'body' }">{{
                tab.badge
              }}</span>
              <span
                v-else-if="tab.dot"
                class="as-tab-dot"
                :class="'is-' + tab.dot"
                :title="tab.dot === 'on' ? t('dd.tab.configured') : t('dd.tab.unconfigured')"
              ></span>
            </button>
          </div>

          <div class="dd-pane-body" :class="{ 'is-editor': requestTab === 'body' }">
            <!-- Params：Path + Query -->
            <template v-if="requestTab === 'params'">
              <div v-if="pathRows.length" class="dd-group">
                <div class="dd-group-title">
                  {{ t("ep.params.path") }}
                  <span class="dd-group-tip">{{ t("dd.param.pathTip") }}</span>
                </div>
                <div
                  v-for="(row, i) in pathRows"
                  :key="i"
                  :class="['dd-row', 'is-fixed', { 'is-invalid': paramErrorKeys.includes(row.key) }]"
                >
                  <code class="dd-fixed-key"
                    >{{ row.key
                    }}<span class="dd-required" :title="t('common.required')" :aria-label="t('common.required')"
                      >*</span
                    ></code
                  >
                  <el-input v-model="row.value" class="dd-val" :placeholder="t('dd.param.pathPlaceholder')" />
                  <MockValueDropdown v-model="row.value" />
                </div>
              </div>

              <div class="dd-group">
                <div class="dd-group-title">
                  {{ t("ep.params.query") }}
                  <button
                    type="button"
                    class="tool-btn dd-gen"
                    :title="t('dd.param.generateTip')"
                    @click="autoGenerateParams"
                  >
                    <el-icon><Star /></el-icon>{{ t("dd.param.autoGenerate") }}
                  </button>
                </div>
                <div
                  v-for="(row, i) in queryRows"
                  :key="i"
                  :class="['dd-row', { 'is-invalid': paramErrorKeys.includes(row.key) }]"
                >
                  <el-checkbox v-model="row.enabled" class="dd-check" :disabled="row.required" />
                  <span class="dd-required" :aria-label="row.required ? t('common.required') : undefined">{{
                    row.required ? "*" : ""
                  }}</span>
                  <el-input v-model="row.key" class="dd-key" :placeholder="t('common.paramName')" />
                  <el-input v-model="row.value" class="dd-val" :placeholder="t('common.paramValue')" />
                  <MockValueDropdown v-model="row.value" />
                  <button
                    type="button"
                    class="as-icon-btn dd-del"
                    :disabled="row.required"
                    :title="row.required ? t('dd.param.requiredRemove') : t('common.remove')"
                    @click="queryRows.splice(i, 1)"
                  >
                    <el-icon><Delete /></el-icon>
                  </button>
                </div>
                <div v-if="!queryRows.length" class="dd-empty">{{ t("dd.param.emptyQuery") }}</div>
                <button
                  type="button"
                  class="dd-add"
                  @click="queryRows.push({ key: '', value: '', enabled: true, required: false })"
                >
                  <el-icon><Plus /></el-icon>{{ t("dd.param.add") }}
                </button>
              </div>
            </template>

            <!-- Body -->
            <template v-else-if="requestTab === 'body'">
              <div class="editor-toolbar">
                <span class="ct-badge">application/json</span>
                <el-tooltip :content="t('dd.body.generateTip')" placement="top">
                  <button type="button" class="tool-btn" @click="autoGenerateBody">
                    <el-icon><Star /></el-icon>{{ t("dd.param.autoGenerate") }}
                  </button>
                </el-tooltip>
                <button type="button" class="tool-btn" @click="formatRequestBody">
                  <el-icon><MagicStick /></el-icon>{{ t("dd.body.format") }}
                </button>
                <button type="button" class="tool-btn" @click="resetBody">
                  <el-icon><RefreshLeft /></el-icon>{{ t("dd.body.reset") }}
                </button>
                <button
                  type="button"
                  class="tool-btn"
                  :class="{ active: showBodyComments }"
                  :aria-pressed="showBodyComments"
                  @click="showBodyComments = !showBodyComments"
                >
                  <el-icon><Document /></el-icon>{{ t("dd.body.schema") }}
                </button>
              </div>
              <SchemaJsonEditor v-model="requestBodyText" :comments="editorComments" @submit="sendRequest" />
            </template>

            <!-- Headers：全局 + 接口 + 授权 -->
            <template v-else-if="requestTab === 'headers'">
              <div v-if="enabledGlobals.length" class="dd-global">
                <span class="dd-global-label">{{ t("dd.headers.global") }}</span>
                <button
                  v-for="(h, i) in enabledGlobals"
                  :key="i"
                  type="button"
                  class="gh-chip"
                  :title="`${h.key}: ${h.value}`"
                  @click="emit('open-settings', 'headers')"
                >
                  <span class="gh-key">{{ h.key }}</span>
                  <span class="gh-val">{{ h.value || "—" }}</span>
                </button>
                <button type="button" class="link-btn" @click="emit('open-settings', 'headers')">
                  {{ t("common.manage") }}
                </button>
              </div>
              <div v-for="(row, i) in headerRows" :key="i" class="dd-row">
                <el-checkbox v-model="row.enabled" class="dd-check" :disabled="row.required" />
                <span class="dd-required" :aria-label="row.required ? t('common.required') : undefined">{{
                  row.required ? "*" : ""
                }}</span>
                <el-input v-model="row.key" class="dd-key" :placeholder="t('dd.headers.namePlaceholder')" />
                <el-input v-model="row.value" class="dd-val" :placeholder="t('dd.headers.valuePlaceholder')" />
                <MockValueDropdown v-model="row.value" />
                <button
                  type="button"
                  class="as-icon-btn dd-del"
                  :disabled="row.required"
                  :title="row.required ? t('dd.param.requiredRemove') : t('common.remove')"
                  @click="headerRows.splice(i, 1)"
                >
                  <el-icon><Delete /></el-icon>
                </button>
              </div>
              <button
                type="button"
                class="dd-add"
                @click="headerRows.push({ key: '', value: '', enabled: true, required: false })"
              >
                <el-icon><Plus /></el-icon>{{ t("dd.headers.add") }}
              </button>
              <div v-if="Object.keys(authHeaders).length" class="dd-auth-preview">
                <span class="dd-auth-preview-title">{{ t("dd.auth.willAttach") }}</span>
                <code v-for="(value, key) in authHeaders" :key="key">
                  {{ key }}: {{ displayHeaderValue(String(key), value) }}
                </code>
              </div>
              <p v-if="securityNames.length && !authReady" class="dd-tip">{{ t("dd.auth.incompleteTip") }}</p>
            </template>

            <!-- Auth -->
            <template v-else-if="requestTab === 'auth'">
              <div v-for="name in securityNames" :key="name" class="dd-auth-row">
                <span class="dd-auth-name" :title="name">{{ name }}</span>
                <el-input
                  v-model="authDraft[name]"
                  :type="isSecret(name) ? 'password' : 'text'"
                  :show-password="isSecret(name)"
                  :placeholder="authPlaceholder(name)"
                  @change="saveAuth(name)"
                />
              </div>
              <p class="dd-tip">
                {{ t("dd.auth.sharedTip") }}
                <button type="button" class="link-btn" @click="emit('open-settings', 'auth')">
                  {{ t("dd.auth.fetchToken") }}
                </button>
              </p>
            </template>

            <!-- Cookie -->
            <template v-else-if="requestTab === 'cookie'">
              <div v-for="(row, i) in cookieRows" :key="i" class="dd-row is-fixed">
                <code class="dd-fixed-key">
                  {{ row.key
                  }}<span
                    v-if="row.required"
                    class="dd-required"
                    :title="t('common.required')"
                    :aria-label="t('common.required')"
                    >*</span
                  >
                </code>
                <span class="dd-cookie-val">{{ row.value || "—" }}</span>
              </div>
              <p class="dd-tip">{{ t("ep.params.cookieTip") }}</p>
            </template>
          </div>
        </section>

        <!-- 分隔条 -->
        <div
          class="dd-divider"
          role="separator"
          aria-orientation="horizontal"
          :aria-label="t('dd.resize.aria')"
          aria-valuenow="Math.round(splitPct)"
          tabindex="0"
          :title="t('dd.resize.tip')"
          @pointerdown="startDrag"
          @pointermove="onDrag"
          @pointerup="endDrag"
          @pointercancel="endDrag"
          @dblclick="resetSplit"
          @keydown.up.prevent="nudgeSplit(-3)"
          @keydown.down.prevent="nudgeSplit(3)"
        ></div>

        <!-- 下半区：响应 -->
        <section class="dd-pane dd-pane--resp">
          <div class="dd-resp-head">
            <template v-if="responseStatus !== null">
              <span class="live-status" :class="'status-' + statusType">{{ statusText }}</span>
              <span v-if="responseTime !== null" class="live-meta">{{ responseTime }} ms</span>
              <span v-if="responseSize" class="live-meta">{{ responseSize }}</span>
            </template>
            <div class="dd-tabs dd-resp-tabs" role="tablist" :aria-label="t('dd.result.aria')">
              <button
                v-for="tab in responseTabs"
                :key="tab.key"
                type="button"
                role="tab"
                class="as-tab"
                :class="{ active: responseTab === tab.key }"
                :aria-selected="responseTab === tab.key"
                @click="responseTab = tab.key"
              >
                {{ tab.label }}
              </button>
            </div>

            <div v-if="responseTab !== 'request' && responseStatus !== null" class="dd-resp-search">
              <el-icon class="dd-resp-search-icon"><Search /></el-icon>
              <input
                v-model="responseSearch"
                type="text"
                class="dd-resp-search-input"
                :placeholder="t('dd.result.search')"
                :aria-label="t('dd.result.search')"
                @keydown.enter.prevent="gotoHit($event.shiftKey ? -1 : 1)"
                @keydown.esc.prevent="responseSearch = ''"
              />
              <template v-if="responseSearch.trim()">
                <span class="dd-resp-search-count" :class="{ 'is-empty': !hitCount }">
                  {{ hitCount ? `${hitIndex + 1}/${hitCount}` : t("common.noMatch") }}
                </span>
                <button
                  type="button"
                  class="as-icon-btn dd-resp-search-nav"
                  :disabled="!hitCount"
                  :title="t('dd.result.prevTip')"
                  :aria-label="t('dd.result.prevAria')"
                  @click="gotoHit(-1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="as-icon-btn dd-resp-search-nav"
                  :disabled="!hitCount"
                  :title="t('dd.result.nextTip')"
                  :aria-label="t('dd.result.nextAria')"
                  @click="gotoHit(1)"
                >
                  ↓
                </button>
              </template>
            </div>

            <button
              v-if="responseTab === 'body' && responseStatus !== null"
              type="button"
              class="tool-btn"
              :class="{ active: showResponseComments }"
              :aria-pressed="showResponseComments"
              :title="t('dd.body.schema')"
              @click="showResponseComments = !showResponseComments"
            >
              <el-icon><Document /></el-icon>{{ t("dd.body.schema") }}
            </button>
            <button v-if="copyTarget" type="button" class="tool-btn dd-copy" @click="copyText(copyTarget, copyTip)">
              <el-icon><CopyDocument /></el-icon>{{ t("common.copy") }}
            </button>
          </div>

          <div class="dd-resp-body">
            <template v-if="responseTab === 'request'">
              <RequestCodePanel
                v-if="sentRequest"
                is-fill
                :copy-tip="t('dd.result.requestCopied')"
                :method="sentRequest.method"
                :url="sentRequest.url"
                :headers="sentRequest.headers"
                :body="sentRequest.body"
              />
              <div v-else class="dd-resp-empty">
                <el-icon><Postcard /></el-icon>
                <span>{{ t("dd.result.emptyTip") }}</span>
              </div>
            </template>
            <div v-else class="dd-resp-scroll" ref="respScrollRef">
              <div v-if="sending && responseStatus === null" class="dd-resp-empty">
                <el-icon class="is-spin"><Loading /></el-icon>
                <span>{{ t("dd.result.sending") }} {{ elapsedSeconds }}s</span>
              </div>
              <template v-else-if="responseTab === 'body'">
                <pre v-if="responseBody" class="resp-pre json-highlight" v-html="highlightedBody"></pre>
                <div v-else-if="responseStatus !== null" class="dd-resp-empty">
                  <span>{{ t("dd.result.emptyBody") }}</span>
                </div>
                <div v-else class="dd-resp-empty">
                  <el-icon><Document /></el-icon>
                  <span>{{ t("dd.result.clickSend") }}</span>
                </div>
              </template>
              <template v-else>
                <pre v-if="responseHeaders" class="resp-pre json-highlight" v-html="highlightedHeaders"></pre>
                <div v-else-if="responseStatus !== null" class="dd-resp-empty">
                  <span>{{ t("dd.result.emptyHeaders") }}</span>
                </div>
                <div v-else class="dd-resp-empty">
                  <el-icon><Document /></el-icon>
                  <span>{{ t("dd.result.clickSend") }}</span>
                </div>
              </template>
            </div>
          </div>
        </section>
      </div>
    </aside>
  </teleport>
</template>

<style scoped>
/* ===== 抽屉容器 ===== */
.debug-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(820px, 100vw);
  display: flex;
  flex-direction: column;
  background: var(--as-bg);
  border-left: 1px solid var(--as-border-soft);
  box-shadow: var(--as-shadow-pop);
  z-index: 70;
  transform: translateX(103%);
  visibility: hidden;
  transition:
    transform 0.28s cubic-bezier(0.32, 0.72, 0.28, 1),
    visibility 0.28s;
}
.debug-drawer.is-open {
  transform: translateX(0);
  visibility: visible;
}
.debug-drawer:focus {
  outline: none;
}
/* 拖拽分隔条期间：禁止选中文本，光标全局保持 */
.debug-drawer.is-dragging,
.debug-drawer.is-dragging * {
  user-select: none !important;
  cursor: row-resize !important;
}
.dd-scrim {
  display: block;
  position: fixed;
  inset: 0;
  z-index: 65;
  background: transparent;
}

.dd-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--as-border-soft);
  flex-shrink: 0;
}
.dd-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: var(--as-fs-card-title);
  font-weight: 600;
  color: var(--as-text);
}
.dd-title .el-icon {
  color: var(--as-primary);
  font-size: 16px;
}
.dd-head-hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--as-text-tertiary);
}
.dd-head-hint kbd {
  padding: 1px 5px;
  font-family: var(--as-font-mono);
  font-size: 10px;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-sm);
}

/* 请求行 */
.dd-req {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-bottom: 1px solid var(--as-border-soft);
  background: var(--as-bg-subtle);
  flex-shrink: 0;
}
.dd-path {
  flex: 1;
  min-width: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-secondary);
  color: var(--as-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.send-timer {
  flex-shrink: 0;
  min-width: 28px;
  font-family: var(--as-font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--as-text-tertiary);
  text-align: right;
}
/* 发送 = 品牌时刻：渐变 + 品牌投影 + hover 上浮 1px */
.send-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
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
.send-btn:hover {
  box-shadow: var(--as-brand-shadow-hover);
  transform: translateY(-1px);
}
.send-btn:active {
  transform: translateY(0);
}
.send-btn:disabled {
  cursor: default;
  opacity: 0.85;
  box-shadow: none;
  transform: none;
}
.cancel-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 12px;
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-danger-text, var(--as-delete));
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
  cursor: pointer;
  transition:
    background var(--as-duration),
    border-color var(--as-duration);
}
.cancel-btn:hover {
  background: var(--as-danger-bg);
  border-color: color-mix(in srgb, var(--as-danger) 35%, transparent);
}
.send-ico {
  font-size: 14px;
}
.send-ico.spin {
  animation: dd-spin 0.8s linear infinite;
}
@keyframes dd-spin {
  to {
    transform: rotate(360deg);
  }
}
.is-spin {
  animation: dd-spin 0.8s linear infinite;
}

.dd-main {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.dd-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.dd-pane--req {
  flex-grow: 0;
  flex-shrink: 0;
}
.dd-pane--resp {
  flex: 1 1 0;
  background: var(--as-bg-code);
}
.dd-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  flex-shrink: 0;
  padding: 0 12px;
  border-bottom: 1px solid var(--as-border-soft);
  background: var(--as-bg);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.dd-tabs::-webkit-scrollbar {
  display: none;
}
.dd-pane-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 20px 16px;
  background: var(--as-bg);
}
/* Body 页签：编辑器吃满剩余高度，滚动只发生在编辑器内部 */
.dd-pane-body.is-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}
.dd-pane-body.is-editor .editor-toolbar {
  flex-shrink: 0;
}

/* 分隔条 */
.dd-divider {
  position: relative;
  flex-shrink: 0;
  height: 7px;
  background: var(--as-bg-main);
  border-top: 1px solid var(--as-border-soft);
  border-bottom: 1px solid var(--as-border-soft);
  cursor: row-resize;
  touch-action: none;
}
.dd-divider::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40px;
  height: 3px;
  transform: translate(-50%, -50%);
  border-radius: var(--as-radius-pill);
  background: var(--as-border-strong);
  transition:
    background var(--as-duration),
    width var(--as-duration);
}
.dd-divider:hover::after,
.dd-divider:focus-visible::after,
.is-dragging .dd-divider::after {
  width: 64px;
  background: var(--as-primary);
}

.dd-group {
  padding: 2px 0 12px;
}
.dd-group + .dd-group {
  padding-top: 12px;
  border-top: 1px dashed var(--as-border-soft);
}
.dd-group-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 10px;
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.dd-group-tip {
  font-size: 11px;
  font-weight: 400;
  color: var(--as-text-tertiary);
}
.dd-tip {
  margin: 10px 0 0;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
.dd-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 76px;
  margin-top: 8px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  border: 1px dashed var(--as-border);
  border-radius: var(--as-radius);
}
.ct-badge {
  flex-shrink: 0;
  font-size: var(--as-fs-aux);
  font-family: var(--as-font-mono);
  font-weight: 500;
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-sm);
  padding: 2px 8px;
}

/* 鉴权 */
.dd-auth-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.dd-auth-row:last-of-type {
  margin-bottom: 0;
}
.dd-auth-name {
  width: 120px;
  flex-shrink: 0;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-family: var(--as-font-mono);
  color: var(--as-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.request-preview-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 8px;
  font: inherit;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-secondary);
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
  cursor: pointer;
  transition:
    color var(--as-duration),
    border-color var(--as-duration);
}
.request-preview-btn:hover {
  color: var(--as-primary);
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
}
.request-preview-count {
  min-width: 16px;
  padding: 0 4px;
  font-family: var(--as-font-mono);
  font-size: 10px;
  line-height: 15px;
  text-align: center;
  color: var(--as-text-tertiary);
  background: var(--as-bg-inset);
  border-radius: var(--as-radius-pill);
}
.request-preview-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.request-preview-head strong {
  font-size: var(--as-fs-body);
  font-weight: 600;
  color: var(--as-text);
}
.request-preview-head p {
  margin: 4px 0 0;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.request-preview-head .tool-btn {
  flex-shrink: 0;
}
.request-preview-table {
  overflow: hidden;
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
}
.request-preview-labels,
.request-preview-row {
  display: grid;
  grid-template-columns: minmax(100px, 0.8fr) minmax(0, 1.6fr) 58px;
  gap: 8px;
  align-items: center;
}
.request-preview-labels {
  padding: 7px 10px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
}
.request-preview-row {
  padding: 9px 10px;
  border-top: 1px solid var(--as-border-soft);
}
.request-preview-key,
.request-preview-value {
  min-width: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  overflow-wrap: anywhere;
}
.request-preview-key {
  font-weight: 600;
  color: var(--as-text);
}
.request-preview-value {
  color: var(--as-text-secondary);
}
.request-preview-source {
  justify-self: end;
  padding: 1px 6px;
  font-size: 11px;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-sm);
}
.request-preview-source.is-auth {
  color: var(--as-primary);
  background: var(--as-primary-soft);
}
.request-preview-empty {
  padding: 20px;
  font-size: var(--as-fs-secondary);
  text-align: center;
  color: var(--as-text-tertiary);
}
.request-preview-overrides {
  margin-top: 12px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.request-preview-overrides > div {
  display: flex;
  gap: 7px;
  margin-top: 5px;
}
.request-preview-overrides code {
  font-family: var(--as-font-mono);
  color: var(--as-text-secondary);
}

/* 参数行 */
.dd-row {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
}
.dd-row:last-of-type {
  margin-bottom: 0;
}
.dd-check {
  flex-shrink: 0;
  height: auto;
}
.dd-required {
  flex-shrink: 0;
  width: 7px;
  color: var(--as-danger-text, var(--as-danger));
  font-weight: 700;
}
.dd-fixed-key .dd-required {
  margin-left: 3px;
}
.dd-key {
  width: 180px;
  flex-shrink: 0;
}
.dd-val {
  flex: 1;
  min-width: 0;
}
.dd-del {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  color: var(--as-text-tertiary);
}
.dd-del:hover {
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
}
.dd-row.is-fixed {
  gap: 10px;
}
.dd-row.is-invalid .dd-val :deep(.el-input__wrapper) {
  box-shadow: 0 0 0 1px var(--as-danger, #f53f3f) inset;
}
.dd-fixed-key {
  width: 180px;
  flex-shrink: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-put);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dd-cookie-val {
  flex: 1;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.dd-add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  padding: 4px 8px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-tertiary);
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition:
    color var(--as-duration),
    background var(--as-duration);
}
.dd-add:hover {
  color: var(--as-primary);
  background: var(--as-primary-soft);
}

/* 全局请求头 chips */
.dd-global {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  padding: 8px 10px;
  background: var(--as-primary-soft);
  border: 1px dashed color-mix(in srgb, var(--as-primary) 30%, transparent);
  border-radius: var(--as-radius);
}
.dd-global-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--as-primary);
}
.gh-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  padding: 2px 10px;
  background: var(--as-bg);
  border: 1px solid color-mix(in srgb, var(--as-primary) 22%, transparent);
  border-radius: var(--as-radius-pill);
  cursor: pointer;
  transition: background var(--as-duration);
}
.gh-chip:hover {
  background: var(--as-hover);
}
.gh-key {
  font-family: var(--as-font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--as-primary);
}
.gh-val {
  font-family: var(--as-font-mono);
  font-size: 11px;
  color: var(--as-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dd-auth-preview {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 12px;
  padding: 10px;
  background: var(--as-success-bg);
  border: 1px solid color-mix(in srgb, var(--as-success) 24%, transparent);
  border-radius: var(--as-radius);
}
.dd-auth-preview-title {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-success-text);
}
.dd-auth-preview code {
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  color: var(--as-text-secondary);
  overflow-wrap: anywhere;
}
.link-btn {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--as-primary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: var(--as-radius-sm);
  vertical-align: middle;
}
.link-btn:hover {
  background: var(--as-primary-soft-2);
}

/* 编辑器工具条 */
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
.tool-btn.active {
  color: var(--as-primary);
  background: var(--as-primary-soft);
}

/* ===== 响应区 ===== */
.dd-resp-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  height: 41px;
  padding: 0 12px 0 20px;
  background: var(--as-bg);
  border-bottom: 1px solid var(--as-border-soft);
}

.dd-resp-tabs {
  flex: 1;
  min-width: 0;
  padding: 0;
  border-bottom: none;
  background: transparent;
}
.dd-copy {
  flex-shrink: 0;
}

/* 响应区搜索 */
.dd-resp-search {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
  height: 28px;
  padding: 0 6px 0 8px;
  border: 1px solid var(--as-border-soft);
  border-radius: 6px;
  background: var(--as-bg-soft);
  transition: border-color var(--as-duration);
}
.dd-resp-search:focus-within {
  border-color: var(--as-primary);
}
.dd-resp-search-icon {
  font-size: 13px;
  color: var(--as-text-tertiary);
  flex-shrink: 0;
}
.dd-resp-search-input {
  width: 130px;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  font-size: var(--as-fs-aux);
  color: var(--as-text);
}
.dd-resp-search-input::placeholder {
  color: var(--as-text-tertiary);
}
.dd-resp-search-count {
  font-size: 11px;
  font-family: var(--as-font-mono);
  color: var(--as-text-secondary);
  white-space: nowrap;
}
.dd-resp-search-count.is-empty {
  color: var(--as-danger, #f53f3f);
}
.dd-resp-search-nav {
  width: 20px;
  height: 20px;
  font-size: 11px;
  line-height: 1;
  flex-shrink: 0;
}
.dd-resp-search-nav:disabled {
  opacity: 0.35;
  cursor: default;
}
.live-status {
  flex-shrink: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 10px;
  border-radius: var(--as-radius-pill);
}
.live-status.status-success {
  color: var(--as-success-text);
  background: var(--as-success-bg);
}
.live-status.status-warning {
  color: var(--as-warning-text);
  background: var(--as-warning-bg);
}
.live-status.status-danger {
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
}
.live-status.status-info {
  color: var(--as-info-text);
  background: var(--as-info-bg);
}
.live-meta {
  flex-shrink: 0;
  font-family: var(--as-font-mono);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--as-text-tertiary);
}

.dd-resp-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dd-resp-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
/* 响应体：占满响应区高度，由外层统一滚动，不再嵌套限高 */
.resp-pre {
  margin: 0;
  padding: 12px 20px 16px;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  line-height: 1.7;
  color: var(--as-text);
  white-space: pre-wrap;
  word-break: break-word;
}
.dd-resp-empty {
  flex: 1;
  min-height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}

@media (max-width: 900px) {
  .debug-drawer {
    width: 100vw;
    border-left: none;
  }
  .dd-scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 65;
    background: var(--as-scrim);
  }
  .dd-head {
    padding: 12px 16px;
  }
  .dd-head-hint {
    display: none;
  }
  .dd-req {
    padding: 10px 16px;
  }
  .dd-pane-body {
    padding: 12px 16px 16px;
  }
  .dd-key,
  .dd-fixed-key {
    width: 128px;
  }
  .dd-auth-name {
    width: 96px;
  }
  .request-preview-btn {
    width: 32px;
    padding: 0;
    justify-content: center;
  }
  .request-preview-btn > span {
    display: none;
  }
  :global(.request-preview-popper) {
    max-width: calc(100vw - 24px);
  }
}
</style>
