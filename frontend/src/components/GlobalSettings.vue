<script setup lang="ts">
/**
 * 全局设置弹窗：授权、全局请求头、基础设置
 * 授权凭据默认记住，取消勾选后仅保留在当前标签页
 */
import { ref, reactive, computed, watch, nextTick, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import type { OpenAPIDocument, SecurityScheme } from "@/types/openapi";
import { authValues, setAuthValue, clearAuthValues, rememberAuth, setAuthRemember } from "@/stores/auth";
import { credentialOrigins, setCredentialOrigin, clearCredentialOrigins } from "@/stores/auth-origin";
import { activeHeaderCount } from "@/stores/headers";
import HeaderSettings from "./settings/HeaderSettings.vue";
import BaseSettings from "./settings/BaseSettings.vue";

import { resolveBaseUrl, isSecretScheme } from "@/utils/request";
import { credentialPreview, displayHeaderValue, maskCredential, maskQueryCredential } from "@/utils/auth-preview";
import { getTokenLifetime } from "@/utils/token-lifetime";
import {
  defaultTokenFetchConfig,
  loadTokenFetchConfig,
  saveTokenFetchConfig,
  clearTokenFetchConfig,
  fetchCaptcha,
  fetchToken,
  type TokenFetchConfig,
  type TokenFetchParam,
} from "@/utils/token-fetch";

const props = defineProps<{
  schemes: Record<string, SecurityScheme>;
  doc: OpenAPIDocument | null;
}>();

const { t } = useI18n();

type Tab = "auth" | "headers" | "base";
const visible = ref(false);
const tab = ref<Tab>("auth");

// 授权编辑区：未配置时默认粘贴令牌，已有凭据时默认收起
type AuthEditor = "manual" | "fetch" | null;
const authEditor = ref<AuthEditor>(null);
const justFetched = ref(false);
const revealCredentials = ref(false);

function originText(name: string): string {
  if (credentialOrigins.value[name] === "auto") return t("gs.auth.origin.auto");
  if (credentialOrigins.value[name] === "manual") return t("gs.auth.origin.manual");
  return t("gs.auth.globalCredentials");
}
const lifetimeNow = ref(Date.now());
let lifetimeTimer: ReturnType<typeof setInterval> | undefined;
watch(visible, (open) => {
  if (lifetimeTimer) clearInterval(lifetimeTimer);
  lifetimeTimer = undefined;
  if (open) {
    lifetimeNow.value = Date.now();
    lifetimeTimer = setInterval(() => {
      lifetimeNow.value = Date.now();
    }, 30_000);
  }
});
const credentialSummaryRef = ref<HTMLElement>();
const manualListRef = ref<HTMLElement>();

interface SchemeItem {
  name: string;
  scheme: SecurityScheme;
}
const schemeList = computed<SchemeItem[]>(() =>
  Object.entries(props.schemes || {}).map(([name, scheme]) => ({ name, scheme }))
);
const authValuesDraft = reactive<Record<string, string>>({});
const basicUsers = reactive<Record<string, string>>({});
const basicPasswords = reactive<Record<string, string>>({});

function isBasic(item: SchemeItem): boolean {
  return item.scheme.type === "http" && item.scheme.scheme?.toLowerCase() === "basic";
}
function isSecret(item: SchemeItem): boolean {
  return isSecretScheme(item.scheme);
}
function isBearerLike(item: SchemeItem): boolean {
  const t = item.scheme.type;
  return t === "oauth2" || t === "openIdConnect" || (t === "http" && item.scheme.scheme?.toLowerCase() !== "basic");
}
function schemeLocation(item: SchemeItem): string {
  if (item.scheme.type === "apiKey") return `${item.scheme.in || "header"} · ${item.scheme.name || item.name}`;
  if (item.scheme.type === "http") return `http · ${item.scheme.scheme || "bearer"}`;
  if (item.scheme.type === "oauth2") return "oauth2 · Authorization: Bearer";
  if (item.scheme.type === "openIdConnect") return "openIdConnect · Authorization: Bearer";
  return item.scheme.type;
}
function placeholder(item: SchemeItem): string {
  if (item.scheme.type === "apiKey" && item.scheme.in === "header") {
    return item.scheme.scheme?.toLowerCase() === "bearer"
      ? t("gs.auth.bearerPlaceholder")
      : t("gs.auth.headerPlaceholder");
  }
  if (item.scheme.type === "apiKey") return t("common.paramValue");
  if (isBearerLike(item)) return t("gs.auth.oauthPlaceholder");
  return "access_token";
}
function saveAuth(item: SchemeItem) {
  let value = authValuesDraft[item.name] || "";
  if (isBasic(item)) {
    const user = basicUsers[item.name] || "";
    const password = basicPasswords[item.name] || "";
    value = user || password ? `${user}:${password}` : "";
  }
  setAuthValue(item.name, value.trim());
  if (value.trim()) setCredentialOrigin(item.name, "manual");
}
async function clearAuth() {
  try {
    await ElMessageBox.confirm(t("gs.auth.clearConfirm"), t("gs.auth.clearTitle"), {
      type: "warning",
      confirmButtonText: t("gs.auth.clearButton"),
      cancelButtonText: t("common.cancel"),
    });
  } catch {
    return;
  }
  clearAuthValues();
  clearCredentialOrigins();
  justFetched.value = false;
  authEditor.value = "manual";
  for (const item of schemeList.value) {
    authValuesDraft[item.name] = "";
    basicUsers[item.name] = "";
    basicPasswords[item.name] = "";
  }
  ElMessage.success(t("gs.auth.cleared"));
}
const configuredAuthCount = computed(() => Object.keys(authValues.value).length);
const configuredSchemes = computed(() => schemeList.value.filter((item) => authValues.value[item.name]?.trim()));
const hasFetchableAuth = computed(() => fetchTargets.value.some((name) => authValues.value[name]));
const showManualEditor = computed(() => !primaryItem.value || authEditor.value === "manual");
const credentialRows = computed(() =>
  configuredSchemes.value.map((item) => ({
    item,
    ...credentialPreview(item.name, item.scheme, authValues.value),
    lifetime: getTokenLifetime(authValues.value[item.name], lifetimeNow.value),
  }))
);

function onRememberAuthChange(value: boolean | string | number) {
  setAuthRemember(Boolean(value));
}

/**
 * bearer 类方案才提供一键获取：oauth2/openIdConnect/http bearer/apiKey(header)+bearer
 */
function canFetchToken(item: SchemeItem): boolean {
  const t = item.scheme.type;
  if (t === "oauth2" || t === "openIdConnect") return true;
  if (t === "http") return item.scheme.scheme?.toLowerCase() !== "basic";
  return t === "apiKey" && (item.scheme.in || "header") === "header" && item.scheme.scheme?.toLowerCase() === "bearer";
}

// 一键获取的配置挂在首个 bearer 类方案下，成功后写入全部 bearer 类方案
const primaryItem = computed<SchemeItem | null>(() => schemeList.value.find((s) => canFetchToken(s)) || null);
const tokenFetchItem = computed<SchemeItem>(() => primaryItem.value as SchemeItem);
const fetchTargets = computed(() => schemeList.value.filter((s) => canFetchToken(s)).map((s) => s.name));

const advPanelRef = ref<HTMLElement>();
const tokenFetchConfigs = reactive<Record<string, TokenFetchConfig>>({});
const tokenFetchAdvancedOpen = reactive<Record<string, boolean>>({});
const tokenFetchCaptchaConfigOpen = reactive<Record<string, boolean>>({});
const tokenFetchLoading = reactive<Record<string, boolean>>({});
const usernameInputRef = ref<{ focus: () => void }>();
const passwordInputRef = ref<{ focus: () => void }>();
const credInvalid = reactive({ username: false, password: false });

interface FetchStatus {
  type: "success" | "error";
  text: string;
  kind?: "credentials";
}
const tokenFetchStatus = reactive<Record<string, FetchStatus | null>>({});

function tokenFetchConfig(item: SchemeItem): TokenFetchConfig {
  if (!tokenFetchConfigs[item.name]) {
    const cfg =
      loadTokenFetchConfig(item.name, item.scheme, props.doc) || defaultTokenFetchConfig(item.scheme, props.doc);
    // 主流程固定展示账号/密码两栏，缺失时补齐（旧自定义配置可能改过参数表）
    for (const key of ["username", "password"]) {
      if (!cfg.params.some((p) => p.key === key)) cfg.params.push({ key, value: "" });
    }
    tokenFetchConfigs[item.name] = cfg;
  }
  return tokenFetchConfigs[item.name];
}
function tokenFetchCredential(item: SchemeItem, key: string): TokenFetchParam {
  const param = tokenFetchConfig(item).params.find((param) => param.key === key);
  if (!param) throw new Error(t("gs.token.missingParam", { key }));
  return param;
}
/** 高级区只展示账号密码之外的附加参数，避免与主流程重复 */
function tokenFetchExtraParams(item: SchemeItem): TokenFetchParam[] {
  return tokenFetchConfig(item).params.filter((param) => param.key !== "username" && param.key !== "password");
}
function addTokenFetchParam(item: SchemeItem) {
  tokenFetchConfig(item).params.push({ key: "", value: "" });
  persistTokenFetchConfig(item);
}
function removeTokenFetchParam(item: SchemeItem, param: TokenFetchParam) {
  const config = tokenFetchConfig(item);
  const index = config.params.indexOf(param);
  if (index >= 0) config.params.splice(index, 1);
  persistTokenFetchConfig(item);
}
function persistTokenFetchConfig(item: SchemeItem) {
  saveTokenFetchConfig(item.name, tokenFetchConfig(item));
}
function resetTokenFetchConfig(item: SchemeItem) {
  tokenFetchConfigs[item.name] = defaultTokenFetchConfig(item.scheme, props.doc);
  clearTokenFetchConfig(item.name);
  const st = tokenFetchCaptchaState(item);
  st.id = "";
  st.image = "";
  st.code = "";
  st.error = "";
  tokenFetchStatus[item.name] = null;
  if (tokenFetchConfig(item).captcha.enabled) loadCaptcha(item);
  ElMessage.success(t("gs.token.restored"));
}
async function openAdvanced(item: SchemeItem) {
  tokenFetchAdvancedOpen[item.name] = true;
  // 展开后滚动到可见位置，避免用户以为没有内容
  await nextTick();
  advPanelRef.value?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function toggleAdvanced(item: SchemeItem) {
  if (tokenFetchAdvancedOpen[item.name]) {
    tokenFetchAdvancedOpen[item.name] = false;
    return;
  }
  openAdvanced(item);
}

/* ---------- 图形验证码（端点与参数字段可配置，提交后自动刷新） ---------- */

interface CaptchaState {
  id: string;
  image: string;
  code: string;
  loading: boolean;
  error: string;
}
const tokenFetchCaptchas = reactive<Record<string, CaptchaState>>({});
function tokenFetchCaptchaState(item: SchemeItem): CaptchaState {
  if (!tokenFetchCaptchas[item.name]) {
    tokenFetchCaptchas[item.name] = { id: "", image: "", code: "", loading: false, error: "" };
  }
  return tokenFetchCaptchas[item.name];
}
function tokenFetchBaseUrl(): string {
  // 开发环境走 Vite 代理，避免跨域
  if (import.meta.env.DEV) return "";
  return props.doc ? resolveBaseUrl(props.doc) : window.location.origin;
}
async function loadCaptcha(item: SchemeItem) {
  const st = tokenFetchCaptchaState(item);
  if (st.loading) return;
  st.loading = true;
  st.error = "";
  try {
    const cap = await fetchCaptcha(tokenFetchConfig(item), tokenFetchBaseUrl());
    st.id = cap.id;
    st.image = cap.image;
  } catch (error: unknown) {
    st.id = "";
    st.image = "";
    st.error = error instanceof Error ? error.message : t("gs.captcha.loadFailed");
  } finally {
    st.loading = false;
  }
}
/**
 * 显示验证码行并立即加载图片
 */
function enableCaptcha(item: SchemeItem) {
  tokenFetchConfig(item).captcha.enabled = true;
  persistTokenFetchConfig(item);
  loadCaptcha(item);
}

/**
 * 隐藏验证码行并清空图片与输入状态
 */
function disableCaptcha(item: SchemeItem) {
  tokenFetchConfig(item).captcha.enabled = false;
  persistTokenFetchConfig(item);
  const st = tokenFetchCaptchaState(item);
  st.id = "";
  st.image = "";
  st.code = "";
  st.error = "";
}
function onCaptchaEnabledChange(item: SchemeItem, value: boolean | string | number) {
  if (value) enableCaptcha(item);
  else disableCaptcha(item);
}
function onCaptchaConfigChange(item: SchemeItem) {
  persistTokenFetchConfig(item);
  const st = tokenFetchCaptchaState(item);
  st.id = "";
  st.image = "";
  st.code = "";
  st.error = "";
  if (tokenFetchConfig(item).captcha.enabled) loadCaptcha(item);
}
/**
 * 进入授权页时加载验证码：已开启则刷新一张新图，未开启则跳过
 */
function ensureCaptchas(refresh = false) {
  const item = primaryItem.value;
  if (!item || authEditor.value !== "fetch" || !tokenFetchConfig(item).captcha.enabled) return;
  if (refresh || !tokenFetchCaptchaState(item).image) loadCaptcha(item);
}
watch(tab, (t) => {
  if (t === "auth" && visible.value && authEditor.value === "fetch") ensureCaptchas();
});

function focusManualEditor() {
  nextTick(() => manualListRef.value?.querySelector<HTMLInputElement>("input")?.focus());
}

function openAuthEditor(editor: Exclude<AuthEditor, null>) {
  justFetched.value = false;
  revealCredentials.value = false;
  authEditor.value = editor;
  if (editor === "fetch") {
    nextTick(() => {
      ensureCaptchas(true);
      usernameInputRef.value?.focus();
    });
    return;
  }
  focusManualEditor();
}

function toggleAuthEditor(editor: Exclude<AuthEditor, null>) {
  if (authEditor.value === editor) authEditor.value = null;
  else openAuthEditor(editor);
}

function isSecretParam(key: string): boolean {
  return /password|pwd|secret/i.test(key);
}
function paramPlaceholder(key: string): string {
  if (/^username$/i.test(key)) return t("gs.token.usernameExample");
  if (isSecretParam(key)) return t("gs.token.passwordExample");
  if (/^grant_type$/i.test(key)) return "password";
  return t("common.paramValue");
}

function onCredInput(key: "username" | "password") {
  credInvalid[key] = false;
  const status = tokenFetchStatus[tokenFetchItem.value.name];
  if (status?.kind === "credentials") {
    const missing = [
      credInvalid.username ? t("common.username") : "",
      credInvalid.password ? t("common.password") : "",
    ].filter(Boolean);
    tokenFetchStatus[tokenFetchItem.value.name] = missing.length
      ? { type: "error", kind: "credentials", text: t("gs.token.fillRequiredNames", { names: missing.join(", ") }) }
      : null;
  }
  persistTokenFetchConfig(tokenFetchItem.value);
}

function validateCredentials(item: SchemeItem): boolean {
  credInvalid.username = !tokenFetchCredential(item, "username").value.trim();
  credInvalid.password = !tokenFetchCredential(item, "password").value.trim();
  if (!credInvalid.username && !credInvalid.password) return true;

  const missing = [
    credInvalid.username ? t("common.username") : "",
    credInvalid.password ? t("common.password") : "",
  ].filter(Boolean);
  tokenFetchStatus[item.name] = {
    type: "error",
    kind: "credentials",
    text: t("gs.token.fillRequiredNames", { names: missing.join(", ") }),
  };
  nextTick(() => {
    (credInvalid.username ? usernameInputRef.value : passwordInputRef.value)?.focus();
  });
  return false;
}

async function fetchNow(item: SchemeItem) {
  if (tokenFetchLoading[item.name]) return;
  if (!validateCredentials(item)) return;
  const cfg = tokenFetchConfig(item);
  const st = tokenFetchCaptchaState(item);
  if (cfg.captcha.enabled && !st.code.trim()) {
    if (!st.image && !st.loading) loadCaptcha(item);
    tokenFetchStatus[item.name] = { type: "error", text: t("gs.token.captchaRequired") };
    return;
  }
  if (cfg.captcha.enabled && !st.id) {
    loadCaptcha(item);
    tokenFetchStatus[item.name] = { type: "error", text: t("gs.token.captchaPending") };
    return;
  }
  tokenFetchLoading[item.name] = true;
  tokenFetchStatus[item.name] = null;
  try {
    const extra = cfg.captcha.enabled
      ? [
          { key: cfg.captcha.idKey.trim() || "captchaId", value: st.id },
          { key: cfg.captcha.codeKey.trim() || "captchaCode", value: st.code.trim() },
        ]
      : [];
    const token = await fetchToken(cfg, tokenFetchBaseUrl(), extra);
    for (const name of fetchTargets.value) {
      setAuthValue(name, token);
      authValuesDraft[name] = token;
      setCredentialOrigin(name, "auto");
    }
    justFetched.value = true;
    authEditor.value = null;
    tokenFetchStatus[item.name] = null;
    await nextTick();
    credentialSummaryRef.value?.focus({ preventScroll: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : t("gs.token.fetchFailed");
    if (!cfg.captcha.enabled && /验证码|captcha/i.test(msg)) {
      // 后端要求验证码：自动开启辅助并刷新图片，用户补填后重试即可
      cfg.captcha.enabled = true;
      persistTokenFetchConfig(item);
      tokenFetchStatus[item.name] = { type: "error", text: t("gs.token.captchaAutoEnabled", { msg }) };
    } else {
      tokenFetchStatus[item.name] = {
        type: "error",
        text: /验证码|captcha/i.test(msg) ? t("gs.token.captchaRefreshed", { msg }) : msg,
      };
    }
  } finally {
    tokenFetchLoading[item.name] = false;
    // 验证码一次性：失败时刷新供重试；成功后凭据摘要已生效，不额外请求下一张
    if (cfg.captcha.enabled) {
      st.code = "";
      if (justFetched.value) {
        st.id = "";
        st.image = "";
      } else {
        loadCaptcha(item);
      }
    }
  }
}

/* ===================== 打开 ===================== */

function open(target: Tab = "auth") {
  tab.value = target;
  for (const item of schemeList.value) {
    const saved = authValues.value[item.name] || "";
    if (isBasic(item)) {
      const idx = saved.indexOf(":");
      basicUsers[item.name] = idx >= 0 ? saved.slice(0, idx) : saved;
      basicPasswords[item.name] = idx >= 0 ? saved.slice(idx + 1) : "";
      authValuesDraft[item.name] = saved;
    } else {
      authValuesDraft[item.name] = saved;
    }
  }
  // 未配置时直接粘贴令牌；已有凭据时先展示摘要
  authEditor.value = credentialRows.value.length ? null : "manual";
  justFetched.value = false;
  revealCredentials.value = false;
  for (const item of schemeList.value) tokenFetchStatus[item.name] = null;
  visible.value = true;
  if (target === "auth" && configuredAuthCount.value === 0) nextTick(focusManualEditor);
}

defineExpose({ open });
onUnmounted(() => {
  if (lifetimeTimer) clearInterval(lifetimeTimer);
});
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="t('app.settings.label')"
    width="640px"
    :close-on-click-modal="false"
    class="gs-dialog"
    top="8vh"
  >
    <div class="gs-tabs">
      <button :class="{ active: tab === 'auth' }" @click="tab = 'auth'">
        <el-icon><Lock /></el-icon>{{ t("dd.tab.auth") }}
        <span v-if="configuredAuthCount" class="gs-tab-n">{{ configuredAuthCount }}</span>
      </button>
      <button :class="{ active: tab === 'headers' }" @click="tab = 'headers'">
        <el-icon><Postcard /></el-icon>{{ t("ep.params.globalHeaders") }}
        <span v-if="activeHeaderCount" class="gs-tab-n">{{ activeHeaderCount }}</span>
      </button>
      <button :class="{ active: tab === 'base' }" @click="tab = 'base'">
        <el-icon><Setting /></el-icon>{{ t("gs.tab.basic") }}
      </button>
    </div>

    <!-- 授权：一键获取 / 手动填写 两段互斥切换 -->
    <div v-show="tab === 'auth'" class="gs-pane">
      <div v-if="!schemeList.length" class="gs-empty">
        <el-icon><InfoFilled /></el-icon>
        <span>{{ t("gs.auth.noSchemes") }}</span>
      </div>

      <template v-else>
        <div class="gs-auth-controls">
          <span class="gs-auth-label">{{ t("gs.auth.globalCredentials") }}</span>
          <span class="gs-auth-state" :class="{ 'is-on': configuredAuthCount }">{{
            configuredAuthCount ? t("gs.auth.savedCount", { count: configuredAuthCount }) : t("common.unconfigured")
          }}</span>
          <el-checkbox :model-value="rememberAuth" @change="onRememberAuthChange">{{
            t("gs.auth.remember")
          }}</el-checkbox>
        </div>

        <div
          v-if="primaryItem && (!credentialRows.length || authEditor)"
          class="auth-mode"
          role="tablist"
          :aria-label="t('gs.token.modeAria')"
        >
          <button
            type="button"
            role="tab"
            :class="{ active: authEditor === 'manual' }"
            :aria-selected="authEditor === 'manual'"
            aria-controls="gs-manual-panel"
            @click="openAuthEditor('manual')"
          >
            <el-icon><EditPen /></el-icon>{{ t("gs.token.pasteToken") }}
          </button>
          <button
            type="button"
            role="tab"
            :class="{ active: authEditor === 'fetch' }"
            :aria-selected="authEditor === 'fetch'"
            aria-controls="gs-fetch-panel"
            @click="openAuthEditor('fetch')"
          >
            <el-icon><Key /></el-icon>{{ t("gs.token.loginMode") }}
          </button>
        </div>

        <!-- 已配置时直接呈现凭据，不再让用户读成功提示猜测请求是否携带 -->
        <div v-if="credentialRows.length" ref="credentialSummaryRef" class="credential-summary" tabindex="-1">
          <div class="credential-summary-head">
            <span class="credential-summary-title">
              <el-icon><CircleCheck /></el-icon>
              {{ justFetched ? t("gs.auth.verified") : t("gs.auth.saved") }}
            </span>
            <span class="credential-summary-state">{{ t("gs.auth.autoAttach") }}</span>
          </div>
          <div class="credential-table" role="table" :aria-label="t('gs.auth.previewAria')">
            <div class="credential-table-head" role="row">
              <span role="columnheader">{{ t("gs.auth.columnHeader") }}</span>
              <span role="columnheader">{{ t("common.value") }}</span>
              <span role="columnheader">{{ t("common.source") }}</span>
            </div>
            <div v-for="row in credentialRows" :key="row.item.name" class="credential-row" role="row">
              <template v-if="Object.keys(row.headers).length">
                <div v-for="(value, key) in row.headers" :key="key" class="credential-header" role="row">
                  <code class="credential-key" :title="key">{{ key }}</code>
                  <code class="credential-value" :title="revealCredentials ? value : undefined">{{
                    displayHeaderValue(String(key), value, revealCredentials)
                  }}</code>
                  <span class="credential-source">{{ originText(row.item.name) }}</span>
                </div>
              </template>
              <template v-else-if="Object.keys(row.query).length">
                <div v-for="(value, key) in row.query" :key="key" class="credential-header" role="row">
                  <code class="credential-key">Query · {{ key }}</code>
                  <code class="credential-value">{{ revealCredentials ? value : maskQueryCredential(value) }}</code>
                  <span class="credential-source">{{ originText(row.item.name) }}</span>
                </div>
              </template>
              <div v-else class="credential-header" role="row">
                <code class="credential-key">{{ row.item.name }}</code>
                <code class="credential-value">{{ maskCredential(row.value) }}</code>
                <span class="credential-source">{{ originText(row.item.name) }}</span>
              </div>
              <p v-if="!Object.keys(row.headers).length && !Object.keys(row.query).length" class="credential-note">
                {{ t("gs.auth.schemeNote") }}
              </p>
            </div>
          </div>
          <div class="credential-summary-foot">
            <span>{{ t("gs.auth.schemeTip") }}</span>
            <button
              type="button"
              class="gs-link credential-reveal"
              :aria-pressed="revealCredentials"
              @click="revealCredentials = !revealCredentials"
            >
              <el-icon><View /></el-icon>{{ revealCredentials ? t("common.hide") : t("common.show") }}
            </button>
          </div>
          <div class="credential-lifetimes">
            <span
              v-for="row in credentialRows"
              :key="row.item.name"
              class="credential-lifetime"
              :class="'is-' + row.lifetime.status"
            >
              <el-icon
                ><Warning v-if="row.lifetime.status === 'expired' || row.lifetime.status === 'expiring'" /><InfoFilled
                  v-else
              /></el-icon>
              <span>{{ row.item.name }} · {{ row.lifetime.text }}</span>
            </span>
          </div>
          <div v-if="primaryItem" class="credential-actions">
            <button v-if="hasFetchableAuth" type="button" class="gs-action-btn" @click="toggleAuthEditor('fetch')">
              <el-icon><Close v-if="authEditor === 'fetch'" /><Refresh v-else /></el-icon
              >{{ authEditor === "fetch" ? t("gs.auth.cancelUpdate") : t("gs.auth.updateToken") }}
            </button>
            <button type="button" class="gs-action-btn" @click="toggleAuthEditor('manual')">
              <el-icon><EditPen /></el-icon
              >{{ authEditor === "manual" ? t("gs.auth.collapseEdit") : t("gs.auth.editCredentials") }}
            </button>
          </div>
          <p class="credential-persistence">
            {{ rememberAuth ? t("gs.auth.persistBrowser") : t("gs.auth.persistSession") }}
          </p>
        </div>

        <!-- 登录获取：验证码与端点配置均在此模式内完成 -->
        <div v-if="primaryItem && authEditor === 'fetch'" id="gs-fetch-panel" role="tabpanel" class="tf-fetch">
          <div class="tf-fetch-head">
            <span class="tf-fetch-title">{{ configuredAuthCount ? t("gs.token.update") : t("gs.token.fetch") }}</span>
            <span class="tf-fetch-subtitle">{{ t("gs.token.subtitle") }}</span>
          </div>
          <div class="tf-cred">
            <label class="tf-field">
              <span class="tf-field-label">{{ t("common.username") }}</span>
              <el-input
                ref="usernameInputRef"
                v-model="tokenFetchCredential(tokenFetchItem, 'username').value"
                :class="{ 'is-invalid': credInvalid.username }"
                :placeholder="t('common.enterUsername')"
                autocomplete="off"
                aria-required="true"
                :aria-invalid="credInvalid.username"
                @input="onCredInput('username')"
                @keyup.enter="fetchNow(tokenFetchItem)"
              />
            </label>
            <label class="tf-field">
              <span class="tf-field-label">{{ t("common.password") }}</span>
              <el-input
                ref="passwordInputRef"
                v-model="tokenFetchCredential(tokenFetchItem, 'password').value"
                :class="{ 'is-invalid': credInvalid.password }"
                type="password"
                show-password
                :placeholder="t('common.enterPassword')"
                autocomplete="new-password"
                aria-required="true"
                :aria-invalid="credInvalid.password"
                @input="onCredInput('password')"
                @keyup.enter="fetchNow(tokenFetchItem)"
              />
            </label>
          </div>
          <div v-if="!tokenFetchConfig(tokenFetchItem).endpoint.trim()" class="tf-endpoint-tip">
            <el-icon><InfoFilled /></el-icon>{{ t("gs.token.endpointRequired") }}
          </div>
          <div class="tf-captcha-head">
            <span class="tf-captcha-title">{{ t("gs.captcha.enabled") }}</span>
            <el-switch
              :model-value="tokenFetchConfig(tokenFetchItem).captcha.enabled"
              :aria-label="t('gs.captcha.enabled')"
              @change="onCaptchaEnabledChange(tokenFetchItem, $event)"
            />
            <button
              class="gs-link"
              :aria-expanded="!!tokenFetchCaptchaConfigOpen[tokenFetchItem.name]"
              aria-controls="tf-captcha-config"
              @click="
                tokenFetchCaptchaConfigOpen[tokenFetchItem.name] = !tokenFetchCaptchaConfigOpen[tokenFetchItem.name]
              "
            >
              <el-icon><Setting /></el-icon>{{ t("gs.captcha.config") }}
            </button>
          </div>
          <div v-if="tokenFetchConfig(tokenFetchItem).captcha.enabled" class="tf-captcha-row">
            <button
              class="tf-captcha-img"
              :title="t('gs.token.captchaRefreshTip')"
              :disabled="tokenFetchCaptchaState(tokenFetchItem).loading"
              @click="loadCaptcha(tokenFetchItem)"
            >
              <el-icon v-if="tokenFetchCaptchaState(tokenFetchItem).loading" class="spin"><Loading /></el-icon>
              <img
                v-else-if="tokenFetchCaptchaState(tokenFetchItem).image"
                :src="tokenFetchCaptchaState(tokenFetchItem).image"
                :alt="t('gs.captcha.label')"
              />
              <span v-else class="tf-captcha-empty">{{
                tokenFetchCaptchaState(tokenFetchItem).error ? t("gs.captcha.retry") : t("gs.captcha.load")
              }}</span>
            </button>
            <el-input
              v-model="tokenFetchCaptchaState(tokenFetchItem).code"
              class="tf-captcha-code"
              :placeholder="t('gs.captcha.label')"
              @keyup.enter="fetchNow(tokenFetchItem)"
            />
            <button
              class="as-icon-btn"
              :title="t('gs.captcha.refresh')"
              :aria-label="t('gs.captcha.refresh')"
              @click="loadCaptcha(tokenFetchItem)"
            >
              <el-icon><Refresh /></el-icon>
            </button>
          </div>
          <p
            v-if="tokenFetchConfig(tokenFetchItem).captcha.enabled && tokenFetchCaptchaState(tokenFetchItem).error"
            class="tf-captcha-error"
          >
            {{ tokenFetchCaptchaState(tokenFetchItem).error }}
          </p>
          <div
            id="tf-captcha-config"
            v-if="
              tokenFetchCaptchaConfigOpen[tokenFetchItem.name] ||
              (tokenFetchConfig(tokenFetchItem).captcha.enabled && tokenFetchCaptchaState(tokenFetchItem).error)
            "
            class="tf-captcha-cfg"
          >
            <div class="tf-grid">
              <label class="tf-label">{{ t("gs.captcha.endpoint") }}</label>
              <el-input
                class="cfg-span"
                v-model="tokenFetchConfig(tokenFetchItem).captcha.endpoint"
                :placeholder="t('gs.captcha.endpointExample')"
                @change="onCaptchaConfigChange(tokenFetchItem)"
              />
              <label class="tf-label">{{ t("gs.captcha.idKey") }}</label>
              <el-input
                v-model="tokenFetchConfig(tokenFetchItem).captcha.idKey"
                placeholder="captchaId"
                @change="onCaptchaConfigChange(tokenFetchItem)"
              />
              <label class="tf-label">{{ t("gs.captcha.codeKey") }}</label>
              <el-input
                v-model="tokenFetchConfig(tokenFetchItem).captcha.codeKey"
                placeholder="captchaCode"
                @change="onCaptchaConfigChange(tokenFetchItem)"
              />
            </div>
          </div>
          <button
            class="tf-submit"
            :disabled="tokenFetchLoading[tokenFetchItem.name]"
            @click="fetchNow(tokenFetchItem)"
          >
            <el-icon :class="{ spin: tokenFetchLoading[tokenFetchItem.name] }"
              ><Loading v-if="tokenFetchLoading[tokenFetchItem.name]" /><Key v-else
            /></el-icon>
            {{ tokenFetchLoading[tokenFetchItem.name] ? t("gs.token.fetching") : t("gs.token.fetchButton") }}
          </button>
          <p
            v-if="tokenFetchStatus[tokenFetchItem.name]"
            class="tf-status"
            :class="'is-' + (tokenFetchStatus[tokenFetchItem.name]?.type || '')"
            role="status"
            aria-live="polite"
          >
            <el-icon
              ><CircleCheck v-if="tokenFetchStatus[tokenFetchItem.name]?.type === 'success'" /><CircleClose v-else
            /></el-icon>
            <span>{{ tokenFetchStatus[tokenFetchItem.name]?.text }}</span>
          </p>
          <div class="tf-adv-bar">
            <button
              class="tf-toggle"
              :aria-expanded="!!tokenFetchAdvancedOpen[tokenFetchItem.name]"
              aria-controls="tf-advanced-panel"
              @click="toggleAdvanced(tokenFetchItem)"
            >
              {{
                tokenFetchAdvancedOpen[tokenFetchItem.name] ? t("gs.token.collapseAdvanced") : t("gs.token.advanced")
              }}
              <el-icon class="chev" :class="{ open: tokenFetchAdvancedOpen[tokenFetchItem.name] }"
                ><ArrowDown
              /></el-icon>
            </button>
          </div>
        </div>

        <!-- 粘贴令牌：默认模式，已有令牌无需配置登录端点 -->
        <div v-if="showManualEditor" id="gs-manual-panel" role="tabpanel" class="manual-editor">
          <div class="manual-head">
            <span class="manual-title">{{ t("gs.token.pasteToken") }}</span>
            <span class="manual-subtitle">{{ t("gs.token.pasteTip") }}</span>
          </div>
          <div ref="manualListRef" class="manual-list">
            <div v-for="item in schemeList" :key="item.name" class="scheme">
              <div class="scheme-head">
                <span class="scheme-name">{{ item.name }}</span>
                <span class="scheme-loc">{{ schemeLocation(item) }}</span>
                <span v-if="authValues[item.name]" class="scheme-on">{{ t("common.configured") }}</span>
              </div>
              <div v-if="item.scheme.description" class="scheme-desc">{{ item.scheme.description }}</div>
              <template v-if="isBasic(item)">
                <el-input
                  v-model="basicUsers[item.name]"
                  :placeholder="t('common.username')"
                  class="scheme-input"
                  @change="saveAuth(item)"
                />
                <el-input
                  v-model="basicPasswords[item.name]"
                  type="password"
                  show-password
                  :placeholder="t('common.password')"
                  class="scheme-input"
                  @change="saveAuth(item)"
                />
              </template>
              <el-input
                v-else
                v-model="authValuesDraft[item.name]"
                :type="isSecret(item) ? 'password' : 'text'"
                :show-password="isSecret(item)"
                :autocomplete="isSecret(item) ? 'new-password' : 'off'"
                :placeholder="placeholder(item)"
                class="scheme-input"
                clearable
                @change="saveAuth(item)"
              />
            </div>
          </div>
        </div>

        <!-- 高级设置：获取段的自定义面板，展开后滚动到可见位置 -->
        <div
          id="tf-advanced-panel"
          v-if="primaryItem && authEditor === 'fetch'"
          v-show="tokenFetchAdvancedOpen[tokenFetchItem.name]"
          ref="advPanelRef"
          class="tf-panel"
        >
          <p class="tf-adv-tip">{{ t("gs.token.advancedTip") }}</p>
          <div class="tf-grid">
            <label class="tf-label">{{ t("gs.token.endpoint") }}</label>
            <el-input
              class="cfg-span"
              v-model="tokenFetchConfig(tokenFetchItem).endpoint"
              :placeholder="t('gs.token.endpointExample')"
              @change="persistTokenFetchConfig(tokenFetchItem)"
            />
            <label class="tf-label">{{ t("gs.token.method") }}</label>
            <el-select
              v-model="tokenFetchConfig(tokenFetchItem).method"
              @change="persistTokenFetchConfig(tokenFetchItem)"
            >
              <el-option label="POST" value="POST" />
              <el-option label="GET" value="GET" />
            </el-select>
            <label class="tf-label">Content-Type</label>
            <el-select
              v-model="tokenFetchConfig(tokenFetchItem).contentType"
              @change="persistTokenFetchConfig(tokenFetchItem)"
            >
              <el-option label="application/json" value="json" />
              <el-option label="x-www-form-urlencoded" value="form" />
            </el-select>
            <label class="tf-label">{{ t("gs.token.tokenPath") }}</label>
            <el-input
              class="cfg-span"
              v-model="tokenFetchConfig(tokenFetchItem).tokenPath"
              :placeholder="t('gs.token.tokenPathExample')"
              @change="persistTokenFetchConfig(tokenFetchItem)"
            />
          </div>
          <div class="tf-params">
            <div class="tf-params-head">
              <span class="tf-params-label">{{ t("gs.token.extraParams") }}</span>
              <button class="gs-add-btn sm" @click="addTokenFetchParam(tokenFetchItem)">
                <el-icon><Plus /></el-icon>{{ t("dd.param.add") }}
              </button>
            </div>
            <div v-for="(p, i) in tokenFetchExtraParams(tokenFetchItem)" :key="i" class="tf-prow">
              <el-input
                v-model="p.key"
                :placeholder="t('common.paramName')"
                @input="persistTokenFetchConfig(tokenFetchItem)"
              />
              <el-input
                v-model="p.value"
                :type="isSecretParam(p.key) ? 'password' : 'text'"
                :show-password="isSecretParam(p.key)"
                :placeholder="paramPlaceholder(p.key)"
                @input="persistTokenFetchConfig(tokenFetchItem)"
              />
              <button
                class="as-icon-btn"
                :title="t('gs.token.removeParam')"
                :aria-label="t('gs.token.removeParam')"
                @click="removeTokenFetchParam(tokenFetchItem, p)"
              >
                <el-icon><Delete /></el-icon>
              </button>
            </div>
          </div>
          <div class="tf-foot">
            <button class="gs-link" @click="resetTokenFetchConfig(tokenFetchItem)">
              <el-icon><RefreshLeft /></el-icon>{{ t("gs.token.reset") }}
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- 全局请求头 -->
    <HeaderSettings v-show="tab === 'headers'" />

    <!-- 基础设置 -->
    <BaseSettings v-show="tab === 'base'" />

    <template #footer>
      <div class="gs-footer">
        <button
          v-if="tab === 'auth' && schemeList.length && configuredAuthCount"
          class="gs-link danger"
          @click="clearAuth"
        >
          <el-icon><Delete /></el-icon>{{ t("gs.auth.clearTitle") }}
        </button>
        <el-button type="primary" @click="visible = false">{{ t("common.done") }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
/* 弹窗限高，内容区滚动（滚动条走全站自绘样式） */
:global(.gs-dialog) {
  width: min(640px, calc(100vw - 32px));
  max-height: 86vh;
  display: flex;
  flex-direction: column;
}
:global(.gs-dialog .el-dialog__body) {
  max-height: 64vh;
  overflow-y: auto;
}

/* 授权状态行：全局凭据与保存状态 */
.gs-auth-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.gs-auth-controls :deep(.el-checkbox) {
  flex-shrink: 0;
  height: 30px;
  margin-left: auto;
}
.gs-auth-label {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.gs-auth-state {
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.gs-auth-state.is-on {
  color: var(--as-success-text);
}

/* 授权方式：两种入口同等可见，默认粘贴令牌 */
.auth-mode {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin-bottom: 14px;
  padding: 3px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
}
.auth-mode button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  font: inherit;
  font-size: var(--as-fs-secondary);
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
.auth-mode button:hover {
  color: var(--as-text);
}
.auth-mode button.active {
  font-weight: 600;
  color: var(--as-primary);
  background: var(--as-primary-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--as-primary) 25%, transparent);
}

/* 已保存凭据：真正的请求头预览代替成功提示 */
.credential-summary {
  margin-bottom: 16px;
  padding: 18px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
}
.credential-summary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}
.credential-summary-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--as-fs-body);
  font-weight: 600;
  color: var(--as-success-text);
}
.credential-summary-state {
  flex-shrink: 0;
  padding: 2px 8px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-success-text);
  background: var(--as-success-bg);
  border-radius: var(--as-radius-pill);
}
.credential-table {
  overflow: hidden;
  background: var(--as-bg);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
}
.credential-table-head,
.credential-header {
  display: grid;
  grid-template-columns: minmax(110px, 0.85fr) minmax(0, 1.6fr) 72px;
  gap: 10px;
  align-items: center;
}
.credential-table-head {
  padding: 9px 12px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-bottom: 1px solid var(--as-border-soft);
}
.credential-header {
  min-height: 44px;
  padding: 10px 12px;
}
.credential-header + .credential-header,
.credential-row + .credential-row {
  border-top: 1px solid var(--as-border-soft);
}
.credential-key,
.credential-value {
  min-width: 0;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.credential-key {
  font-weight: 600;
  color: var(--as-text);
}
.credential-value {
  color: var(--as-text-secondary);
}
.credential-source {
  font-size: 11px;
  color: var(--as-text-tertiary);
  text-align: right;
}
.credential-note {
  margin: 0;
  padding: 0 12px 10px;
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
}
.credential-summary-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
.credential-reveal {
  flex-shrink: 0;
  margin-left: auto;
}
.credential-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
.gs-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 12px;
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
    border-color var(--as-duration),
    background var(--as-duration);
}
.gs-action-btn:hover {
  color: var(--as-primary);
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
  background: var(--as-primary-soft);
}
.credential-lifetimes {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 10px;
}
.credential-lifetime {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-text-tertiary);
}
.credential-lifetime.is-expiring {
  color: var(--as-warning-text);
}
.credential-lifetime.is-expired {
  color: var(--as-danger-text);
}
.credential-persistence {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
/* 粘贴令牌：默认授权方式，登录获取不抢占主流程 */
.manual-editor {
  margin-top: 12px;
  padding: 16px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
}
.manual-head {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 8px;
}
.manual-title {
  font-size: var(--as-fs-body);
  font-weight: 600;
  color: var(--as-text);
}
.manual-subtitle {
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-text-tertiary);
}
.manual-list {
  margin-top: 0;
}

.gs-tabs {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius);
  margin-bottom: 16px;
}
.gs-tabs button {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  font-size: var(--as-fs-secondary);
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
.gs-tabs button:hover {
  color: var(--as-text);
}
.gs-tabs button.active {
  color: var(--as-primary);
  background: var(--as-primary-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--as-primary) 25%, transparent);
  font-weight: 600;
}
.gs-tab-n {
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--as-on-primary);
  background: var(--as-primary);
  border-radius: var(--as-radius-pill);
  padding: 0 6px;
  line-height: 15px;
}

.gs-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
/* 只有完成按钮时（非授权页签）仍然靠右 */
.gs-footer :deep(.el-button) {
  margin-left: auto;
}

/* 授权：手动填写段紧凑行 */
.scheme {
  padding: 12px 0;
  border-bottom: 1px solid var(--as-border-soft);
}
.scheme:last-of-type {
  border-bottom: none;
}
.scheme-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.scheme-name {
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.scheme-loc {
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  font-family: var(--as-font-mono);
}
.scheme-on {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  color: var(--as-success-text);
  background: var(--as-success-bg);
  border-radius: var(--as-radius-pill);
  padding: 1px 8px;
}
.scheme-desc {
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  margin-bottom: 8px;
  line-height: 1.6;
}
.scheme-desc code {
  font-family: var(--as-font-mono);
  font-size: 11px;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius-sm);
  padding: 0 4px;
}
.scheme-input {
  margin-bottom: 8px;
}
.scheme-input:last-child {
  margin-bottom: 0;
}

/* 获取令牌：主流程 */
.tf-fetch {
  margin-top: 12px;
  padding: 20px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
}
.tf-fetch-head {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 18px;
}
.tf-fetch-title {
  font-size: var(--as-fs-body);
  font-weight: 600;
  color: var(--as-text);
}
.tf-fetch-subtitle {
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-text-tertiary);
}
.credential-summary:focus {
  outline: none;
}
.tf-endpoint-tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 10px;
  padding: 8px 10px;
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-warning-text);
  background: var(--as-warning-bg);
  border-radius: var(--as-radius);
}
.tf-cred {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
  margin-bottom: 16px;
}
.tf-field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.tf-field-label {
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-text-secondary);
}
.tf-cred .el-input.is-invalid :deep(.el-input__wrapper) {
  box-shadow: 0 0 0 1px var(--as-danger) inset;
}
/* 获取令牌 = 品牌时刻：渐变 + 品牌投影 + hover 上浮 1px */
.tf-submit {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 36px;
  margin-top: 2px;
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
    transform var(--as-duration),
    opacity var(--as-duration);
}
.tf-submit:hover {
  box-shadow: var(--as-brand-shadow-hover);
  transform: translateY(-1px);
}
.tf-submit:active {
  transform: translateY(0);
}
.tf-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  box-shadow: none;
  transform: none;
}
.tf-submit .spin {
  animation: tf-spin 0.9s linear infinite;
}
@keyframes tf-spin {
  to {
    transform: rotate(360deg);
  }
}
.tf-status {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 10px 0 0;
  padding: 9px 11px;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
}
.tf-status .el-icon {
  margin-top: 1px;
  flex-shrink: 0;
}
.tf-status.is-success {
  color: var(--as-success-text);
  background: var(--as-success-bg);
  border-color: color-mix(in srgb, var(--as-success) 24%, transparent);
}
.tf-status.is-error {
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
  border-color: color-mix(in srgb, var(--as-danger) 24%, transparent);
}
.tf-adv-bar {
  display: flex;
  justify-content: flex-start;
  margin-top: 8px;
}
.tf-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 2px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-tertiary);
  background: transparent;
  border: none;
  cursor: pointer;
  transition: color var(--as-duration);
}
.tf-toggle:hover {
  color: var(--as-primary);
}
.tf-toggle .chev {
  transition: transform var(--as-duration);
}
.tf-toggle .chev.open {
  transform: rotate(180deg);
}

/* 验证码：开关与设置入口常驻，避免配置藏在失败路径里 */
.tf-captcha-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  margin: 0 0 10px;
}
.tf-captcha-title {
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-text-secondary);
}
.tf-captcha-head :deep(.el-switch) {
  flex-shrink: 0;
}
.tf-captcha-head .gs-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

/* 验证码行 */
.tf-captcha-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 12px;
}
.tf-captcha-img {
  width: 120px;
  height: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
  cursor: pointer;
  overflow: hidden;
  transition: border-color var(--as-duration);
}
.tf-captcha-img:hover {
  border-color: var(--as-primary);
}
.tf-captcha-img:disabled {
  cursor: wait;
}
.tf-captcha-img img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.tf-captcha-img .spin {
  animation: tf-spin 0.9s linear infinite;
  color: var(--as-text-tertiary);
}
.tf-captcha-empty {
  font-size: 11px;
  color: var(--as-text-tertiary);
  padding: 0 4px;
}
.tf-captcha-code {
  flex: 1;
  min-width: 0;
}
.tf-captcha-error {
  margin: 0 0 8px;
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-danger-text);
}
/* 验证码接口配置：开关旁可主动展开，失败时自动显示 */
.tf-captcha-cfg {
  margin-bottom: 8px;
  padding: 10px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
}

/* 高级设置 */
.tf-panel {
  margin-top: 12px;
  padding: 12px;
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
}
.tf-adv-tip {
  margin: 0 0 10px;
  font-size: var(--as-fs-aux);
  line-height: 1.6;
  color: var(--as-text-tertiary);
}
.tf-grid {
  display: grid;
  grid-template-columns: 88px 1fr 88px 1fr;
  gap: 8px 10px;
  align-items: center;
}
.tf-grid .cfg-span {
  grid-column: 2 / -1;
}
.tf-label {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-secondary);
}
.tf-params {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--as-border-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tf-params-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.tf-params-label {
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-tertiary);
}
.tf-prow {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tf-prow .el-input:first-child {
  width: 140px;
  flex-shrink: 0;
}
.tf-prow .el-input:nth-child(2) {
  flex: 1;
}
.tf-prow-head {
  font-size: 11px;
  color: var(--as-text-tertiary);
}
.tf-prow-head > span:first-child {
  width: 140px;
  flex-shrink: 0;
}
.tf-prow-head > span:nth-child(2) {
  flex: 1;
}
.tf-prow-head > span:last-child {
  width: 24px;
  flex-shrink: 0;
}
.tf-prow:not(.tf-prow-head) .as-icon-btn {
  width: 24px;
  flex-shrink: 0;
}
.tf-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 10px;
}

@media (max-width: 640px) {
  :global(.gs-dialog) {
    top: 16px;
    max-height: calc(100vh - 32px);
    margin-bottom: 16px;
  }
  :global(.gs-dialog .el-dialog__header) {
    padding: 16px 16px 12px;
  }
  :global(.gs-dialog .el-dialog__body) {
    padding: 16px;
    max-height: none;
    flex: 1;
  }
  :global(.gs-dialog .el-dialog__footer) {
    padding: 12px 16px;
  }
  .gs-tabs {
    gap: 2px;
  }
  .gs-tabs button {
    gap: 4px;
    padding: 0 6px;
  }
  .auth-mode button {
    padding: 0 8px;
  }
  .manual-editor {
    padding: 12px;
  }
  .tf-captcha-head {
    flex-wrap: wrap;
  }
  .gs-auth-controls {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .gs-auth-controls :deep(.el-checkbox) {
    height: 24px;
  }
  .tf-grid {
    grid-template-columns: 80px 1fr;
  }
  .tf-grid .cfg-span {
    grid-column: 2;
  }
  .credential-summary {
    padding: 12px;
  }
  .credential-table-head {
    display: none;
  }
  .credential-header {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 5px 10px;
  }
  .credential-value {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .credential-source {
    grid-column: 2;
    grid-row: 1;
  }
  .credential-summary-foot {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .credential-reveal {
    margin-left: 0;
  }
  .gs-footer {
    flex-wrap: wrap;
  }
  .gs-footer .gs-link {
    order: 2;
  }
}
</style>
<style src="./settings/shared.css"></style>
