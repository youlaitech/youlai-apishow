<script setup lang="ts">
/**
 * 全局设置弹窗：授权、全局请求头、基础设置
 * 授权凭据默认记住，取消勾选后仅保留在当前标签页
 */
import { ref, reactive, computed, watch, nextTick, onUnmounted } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { OpenAPIDocument, SecurityScheme } from "../types/openapi";
import { authValues, setAuthValue, clearAuthValues, rememberAuth, setAuthRemember } from "../stores/auth";
import { credentialOrigins, setCredentialOrigin, clearCredentialOrigins } from "../stores/auth-origin";
import { activeHeaderCount } from "../stores/headers";
import HeaderSettings from "./settings/HeaderSettings.vue";
import BaseSettings from "./settings/BaseSettings.vue";

import { resolveBaseUrl, isSecretScheme } from "../utils/request";
import { credentialPreview, displayHeaderValue, maskCredential, maskQueryCredential } from "../utils/auth-preview";
import { getTokenLifetime } from "../utils/token-lifetime";
import {
  defaultTokenFetchConfig,
  loadTokenFetchConfig,
  saveTokenFetchConfig,
  clearTokenFetchConfig,
  fetchCaptcha,
  fetchToken,
  type TokenFetchConfig,
  type TokenFetchParam,
} from "../utils/tokenFetch";

const props = defineProps<{
  schemes: Record<string, SecurityScheme>;
  doc: OpenAPIDocument | null;
}>();

type Tab = "auth" | "headers" | "base";
const visible = ref(false);
const tab = ref<Tab>("auth");

// 手动编辑区复用全部安全方案；摘要与输入控件分别承担状态展示和修改职责
const manualOpen = ref(false);
// 已配置时默认折叠登录表单；仅点击“更新令牌”后展开
const authEditing = ref(false);
const justFetched = ref(false);
const revealCredentials = ref(false);
const credentialOrigin = credentialOrigins;
const lifetimeNow = ref(Date.now());
let lifetimeTimer: ReturnType<typeof setInterval> | undefined;
watch(visible, (open) => {
  if (lifetimeTimer) clearInterval(lifetimeTimer);
  lifetimeTimer = undefined;
  if (open) {
    lifetimeNow.value = Date.now();
    lifetimeTimer = setInterval(() => { lifetimeNow.value = Date.now(); }, 30_000);
  }
});
const credentialSummaryRef = ref<HTMLElement>();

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
    return item.scheme.scheme?.toLowerCase() === "bearer" ? "粘贴 token，发送时自动补 Bearer 前缀" : "Header 值";
  }
  if (item.scheme.type === "apiKey") return "参数值";
  if (isBearerLike(item)) return "粘贴 access_token，发送时自动补 Bearer 前缀";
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
  if (value.trim()) setCredentialOrigin(item.name, "手动填写");
}
async function clearAuth() {
  try {
    await ElMessageBox.confirm("清除后需要重新填写或获取授权，是否继续？", "清除全部授权", {
      type: "warning",
      confirmButtonText: "清除",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  clearAuthValues();
  clearCredentialOrigins();
  justFetched.value = false;
  authEditing.value = false;
  for (const item of schemeList.value) {
    authValuesDraft[item.name] = "";
    basicUsers[item.name] = "";
    basicPasswords[item.name] = "";
  }
  ElMessage.success("已清除全部授权");
}
const configuredAuthCount = computed(() => Object.keys(authValues.value).length);
const configuredSchemes = computed(() => schemeList.value.filter((item) => authValues.value[item.name]?.trim()));
const hasFetchableAuth = computed(() => fetchTargets.value.some((name) => authValues.value[name]));
const authCollapsed = computed(() => !!primaryItem.value && configuredAuthCount.value > 0 && !authEditing.value);
// 首次可直接使用手动入口；已保存后仅在摘要状态展开，避免与更新表单并存
const showManualEditor = computed(() => !primaryItem.value || (manualOpen.value && !authEditing.value));
const credentialRows = computed(() => configuredSchemes.value.map((item) => ({
  item,
  ...credentialPreview(item.name, item.scheme, authValues.value),
  lifetime: getTokenLifetime(authValues.value[item.name], lifetimeNow.value),
})));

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
  if (!param) throw new Error(`令牌配置缺少参数：${key}`);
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
  ElMessage.success("已按当前文档恢复默认配置");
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
    st.error = error instanceof Error ? error.message : "验证码加载失败";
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
/**
 * 进入授权页时加载验证码：已开启则刷新一张新图，未开启则跳过
 */
function ensureCaptchas(refresh = false) {
  const item = primaryItem.value;
  if (!item || authCollapsed.value || !tokenFetchConfig(item).captcha.enabled) return;
  if (refresh || !tokenFetchCaptchaState(item).image) loadCaptcha(item);
}
watch(tab, (t) => {
  if (t === "auth" && visible.value && !authCollapsed.value) ensureCaptchas();
});

function editCredentials() {
  justFetched.value = false;
  revealCredentials.value = false;
  if (authCollapsed.value) manualOpen.value = true;
  else manualOpen.value = false;
}

function startTokenUpdate() {
  manualOpen.value = false;
  authEditing.value = !authEditing.value;
  justFetched.value = false;
  if (authEditing.value) {
    nextTick(() => {
      ensureCaptchas(true);
      usernameInputRef.value?.focus();
    });
  }
}

function isSecretParam(key: string): boolean {
  return /password|pwd|secret/i.test(key);
}
function paramPlaceholder(key: string): string {
  if (/^username$/i.test(key)) return "如 admin";
  if (isSecretParam(key)) return "如 123456";
  if (/^grant_type$/i.test(key)) return "password";
  return "参数值";
}

function onCredInput(key: "username" | "password") {
  credInvalid[key] = false;
  const status = tokenFetchStatus[tokenFetchItem.value.name];
  if (status?.type === "error" && status.text.startsWith("请填写")) {
    const missing = [credInvalid.username ? "用户名" : "", credInvalid.password ? "密码" : ""].filter(Boolean);
    tokenFetchStatus[tokenFetchItem.value.name] = missing.length
      ? { type: "error", text: `请填写${missing.join("和")}` }
      : null;
  }
  persistTokenFetchConfig(tokenFetchItem.value);
}

function validateCredentials(item: SchemeItem): boolean {
  credInvalid.username = !tokenFetchCredential(item, "username").value.trim();
  credInvalid.password = !tokenFetchCredential(item, "password").value.trim();
  if (!credInvalid.username && !credInvalid.password) return true;

  const missing = [credInvalid.username ? "用户名" : "", credInvalid.password ? "密码" : ""].filter(Boolean);
  tokenFetchStatus[item.name] = { type: "error", text: `请填写${missing.join("和")}` };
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
    tokenFetchStatus[item.name] = { type: "error", text: "请先输入验证码" };
    return;
  }
  if (cfg.captcha.enabled && !st.id) {
    loadCaptcha(item);
    tokenFetchStatus[item.name] = { type: "error", text: "验证码未加载，正在重试，请稍后再提交" };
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
      setCredentialOrigin(name, "自动获取");
    }
    justFetched.value = true;
    tokenFetchStatus[item.name] = null;
    await nextTick();
    credentialSummaryRef.value?.focus({ preventScroll: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "获取令牌失败";
    if (!cfg.captcha.enabled && /验证码|captcha/i.test(msg)) {
      // 后端要求验证码：自动开启辅助并刷新图片，用户补填后重试即可
      cfg.captcha.enabled = true;
      persistTokenFetchConfig(item);
      tokenFetchStatus[item.name] = { type: "error", text: `${msg}；已自动开启验证码辅助，请输入验证码后重试` };
    } else {
      tokenFetchStatus[item.name] = {
        type: "error",
        text: /验证码|captcha/i.test(msg) ? `${msg}；验证码已刷新，请重新输入` : msg,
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
  // 已配置时展示凭据卡，而不是继续占据登录表单；手动输入只在用户主动展开时出现
  manualOpen.value = !primaryItem.value;
  authEditing.value = false;
  justFetched.value = false;
  revealCredentials.value = false;
  for (const item of schemeList.value) tokenFetchStatus[item.name] = null;
  visible.value = true;
  // 首次未配置时自动加载已启用的验证码；已配置后重新打开保持摘要，不重复刷新
  if (target === "auth" && primaryItem.value && configuredAuthCount.value === 0) {
    nextTick(() => {
      ensureCaptchas(true);
      usernameInputRef.value?.focus();
    });
  }
}

defineExpose({ open });
onUnmounted(() => { if (lifetimeTimer) clearInterval(lifetimeTimer); });
</script>

<template>
  <el-dialog v-model="visible" title="全局设置" width="640px" :close-on-click-modal="false" class="gs-dialog" top="8vh">
    <div class="gs-tabs">
      <button :class="{ active: tab === 'auth' }" @click="tab = 'auth'">
        <el-icon><Lock /></el-icon>授权
        <span v-if="configuredAuthCount" class="gs-tab-n">{{ configuredAuthCount }}</span>
      </button>
      <button :class="{ active: tab === 'headers' }" @click="tab = 'headers'">
        <el-icon><Postcard /></el-icon>全局请求头
        <span v-if="activeHeaderCount" class="gs-tab-n">{{ activeHeaderCount }}</span>
      </button>
      <button :class="{ active: tab === 'base' }" @click="tab = 'base'">
        <el-icon><Setting /></el-icon>基础设置
      </button>
    </div>

    <!-- 授权：一键获取 / 手动填写 两段互斥切换 -->
    <div v-show="tab === 'auth'" class="gs-pane">
      <div v-if="!schemeList.length" class="gs-empty">
        <el-icon><InfoFilled /></el-icon>
        <span>当前文档未声明 securitySchemes，无需授权。</span>
      </div>

      <template v-else>
        <div class="gs-auth-controls">
          <span class="gs-auth-label">全局凭据</span>
          <span class="gs-auth-state" :class="{ 'is-on': configuredAuthCount }">{{ configuredAuthCount ? `${configuredAuthCount} 项已保存` : "未配置" }}</span>
          <el-checkbox :model-value="rememberAuth" @change="onRememberAuthChange">记住授权</el-checkbox>
        </div>

        <!-- 已配置时直接呈现凭据，不再让用户读成功提示猜测请求是否携带 -->
        <div v-if="credentialRows.length" ref="credentialSummaryRef" class="credential-summary" tabindex="-1">
          <div class="credential-summary-head">
            <span class="credential-summary-title">
              <el-icon><CircleCheck /></el-icon>
              {{ justFetched ? "身份验证成功" : "授权已保存" }}
            </span>
            <span class="credential-summary-state">发送时自动附加</span>
          </div>
          <div class="credential-table" role="table" aria-label="已保存凭据的请求头预览">
            <div class="credential-table-head" role="row">
              <span role="columnheader">请求头 / 参数</span>
              <span role="columnheader">值</span>
              <span role="columnheader">来源</span>
            </div>
            <div v-for="row in credentialRows" :key="row.item.name" class="credential-row" role="row">
              <template v-if="Object.keys(row.headers).length">
                <div v-for="(value, key) in row.headers" :key="key" class="credential-header" role="row">
                  <code class="credential-key" :title="key">{{ key }}</code>
                  <code class="credential-value" :title="revealCredentials ? value : undefined">{{ displayHeaderValue(String(key), value, revealCredentials) }}</code>
                  <span class="credential-source">{{ credentialOrigin[row.item.name] || "全局凭据" }}</span>
                </div>
              </template>
              <template v-else-if="Object.keys(row.query).length">
                <div v-for="(value, key) in row.query" :key="key" class="credential-header" role="row">
                  <code class="credential-key">Query · {{ key }}</code>
                  <code class="credential-value">{{ revealCredentials ? value : maskQueryCredential(value) }}</code>
                  <span class="credential-source">{{ credentialOrigin[row.item.name] || "全局凭据" }}</span>
                </div>
              </template>
              <div v-else class="credential-header" role="row">
                <code class="credential-key">{{ row.item.name }}</code>
                <code class="credential-value">{{ maskCredential(row.value) }}</code>
                <span class="credential-source">{{ credentialOrigin[row.item.name] || "全局凭据" }}</span>
              </div>
              <p v-if="!Object.keys(row.headers).length && !Object.keys(row.query).length" class="credential-note">此方案由请求处理逻辑附加，未生成 HTTP 请求头。</p>
            </div>
          </div>
          <div class="credential-summary-foot">
            <span>适用于声明此安全方案的接口，公开接口不附加。</span>
            <button type="button" class="gs-link credential-reveal" :aria-pressed="revealCredentials" @click="revealCredentials = !revealCredentials">
              <el-icon><View /></el-icon>{{ revealCredentials ? "隐藏" : "显示" }}
            </button>
          </div>
          <div class="credential-lifetimes">
            <span v-for="row in credentialRows" :key="row.item.name" class="credential-lifetime" :class="'is-' + row.lifetime.status">
              <el-icon><Warning v-if="row.lifetime.status === 'expired' || row.lifetime.status === 'expiring'" /><InfoFilled v-else /></el-icon>
              <span>{{ row.item.name }} · {{ row.lifetime.text }}</span>
            </span>
          </div>
          <div v-if="hasFetchableAuth" class="credential-actions">
            <button type="button" class="gs-action-btn" @click="startTokenUpdate">
              <el-icon><Close v-if="authEditing" /><Refresh v-else /></el-icon>{{ authCollapsed ? "更新令牌" : "取消更新" }}
            </button>
            <button type="button" class="gs-action-btn" @click="editCredentials">
              <el-icon><EditPen /></el-icon>{{ showManualEditor ? "收起编辑" : "编辑凭据" }}
            </button>
          </div>
          <p class="credential-persistence">{{ rememberAuth ? "授权已保存至此浏览器。" : "授权仅保留在当前标签页。" }}</p>
        </div>

        <!-- 获取令牌：登录配置独立分区，成功或已有凭据后默认折叠 -->
        <div v-if="primaryItem && !authCollapsed" class="tf-fetch">
          <div class="tf-fetch-head">
            <span class="tf-fetch-title">{{ configuredAuthCount ? "更新访问令牌" : "获取访问令牌" }}</span>
            <span class="tf-fetch-subtitle">使用账号密码登录并保存全局凭据</span>
          </div>
          <div class="tf-cred">
            <label class="tf-field">
              <span class="tf-field-label">用户名</span>
              <el-input
                ref="usernameInputRef"
                v-model="tokenFetchCredential(tokenFetchItem, 'username').value"
                :class="{ 'is-invalid': credInvalid.username }"
                placeholder="请输入用户名"
                autocomplete="off"
                aria-required="true"
                :aria-invalid="credInvalid.username"
                @input="onCredInput('username')"
                @keyup.enter="fetchNow(tokenFetchItem)"
              />
            </label>
            <label class="tf-field">
              <span class="tf-field-label">密码</span>
              <el-input
                ref="passwordInputRef"
                v-model="tokenFetchCredential(tokenFetchItem, 'password').value"
                :class="{ 'is-invalid': credInvalid.password }"
                type="password"
                show-password
                placeholder="请输入密码"
                autocomplete="new-password"
                aria-required="true"
                :aria-invalid="credInvalid.password"
                @input="onCredInput('password')"
                @keyup.enter="fetchNow(tokenFetchItem)"
              />
            </label>
          </div>
          <div v-if="!tokenFetchConfig(tokenFetchItem).endpoint.trim()" class="tf-endpoint-tip">
            <el-icon><InfoFilled /></el-icon>请填写登录地址。
          </div>
          <div v-if="!tokenFetchConfig(tokenFetchItem).captcha.enabled" class="tf-captcha-entry">
            <button class="tf-captcha-toggle" title="系统登录使用图形验证码时开启，开启后需填写验证码才能获取令牌" @click="enableCaptcha(tokenFetchItem)">
              <el-icon><Picture /></el-icon>需要验证码？点击填写
            </button>
          </div>
          <div v-if="tokenFetchConfig(tokenFetchItem).captcha.enabled" class="tf-captcha-row">
            <button
              class="tf-captcha-img"
              title="点击刷新验证码"
              :disabled="tokenFetchCaptchaState(tokenFetchItem).loading"
              @click="loadCaptcha(tokenFetchItem)"
            >
              <el-icon v-if="tokenFetchCaptchaState(tokenFetchItem).loading" class="spin"><Loading /></el-icon>
              <img v-else-if="tokenFetchCaptchaState(tokenFetchItem).image" :src="tokenFetchCaptchaState(tokenFetchItem).image" alt="验证码" />
              <span v-else class="tf-captcha-empty">{{ tokenFetchCaptchaState(tokenFetchItem).error ? "加载失败·点击重试" : "点击加载" }}</span>
            </button>
            <el-input
              v-model="tokenFetchCaptchaState(tokenFetchItem).code"
              class="tf-captcha-code"
              placeholder="验证码"
              @keyup.enter="fetchNow(tokenFetchItem)"
            />
            <button class="as-icon-btn" title="刷新验证码" aria-label="刷新验证码" @click="loadCaptcha(tokenFetchItem)">
              <el-icon><Refresh /></el-icon>
            </button>
            <button class="as-icon-btn" title="隐藏验证码" aria-label="隐藏验证码" @click="disableCaptcha(tokenFetchItem)">
              <el-icon><Close /></el-icon>
            </button>
          </div>
          <!-- 图片加载失败时给出配置入口，正常使用不出现 -->
          <p v-if="tokenFetchConfig(tokenFetchItem).captcha.enabled && tokenFetchCaptchaState(tokenFetchItem).error" class="tf-captcha-error">
            <span>{{ tokenFetchCaptchaState(tokenFetchItem).error }}</span>
            <button class="gs-link" @click="tokenFetchCaptchaConfigOpen[tokenFetchItem.name] = !tokenFetchCaptchaConfigOpen[tokenFetchItem.name]">验证码接口配置</button>
          </p>
          <!-- 验证码接口配置：内联在验证码行下方，仅失败路径可达 -->
          <div
            v-if="tokenFetchConfig(tokenFetchItem).captcha.enabled && (tokenFetchCaptchaState(tokenFetchItem).error || tokenFetchCaptchaConfigOpen[tokenFetchItem.name])"
            class="tf-captcha-cfg"
          >
            <div class="tf-grid">
              <label class="tf-label">验证码端点</label>
              <el-input class="cfg-span" v-model="tokenFetchConfig(tokenFetchItem).captcha.endpoint" placeholder="如 /captcha" @change="persistTokenFetchConfig(tokenFetchItem)" />
              <label class="tf-label">验证码ID字段</label>
              <el-input v-model="tokenFetchConfig(tokenFetchItem).captcha.idKey" placeholder="captchaId" @change="persistTokenFetchConfig(tokenFetchItem)" />
              <label class="tf-label">验证码字段</label>
              <el-input v-model="tokenFetchConfig(tokenFetchItem).captcha.codeKey" placeholder="captchaCode" @change="persistTokenFetchConfig(tokenFetchItem)" />
            </div>
          </div>
          <button class="tf-submit" :disabled="tokenFetchLoading[tokenFetchItem.name]" @click="fetchNow(tokenFetchItem)">
            <el-icon :class="{ spin: tokenFetchLoading[tokenFetchItem.name] }"><Loading v-if="tokenFetchLoading[tokenFetchItem.name]" /><Key v-else /></el-icon>
            {{ tokenFetchLoading[tokenFetchItem.name] ? "获取中…" : "获取令牌" }}
          </button>
          <p
            v-if="tokenFetchStatus[tokenFetchItem.name]"
            class="tf-status"
            :class="'is-' + (tokenFetchStatus[tokenFetchItem.name]?.type || '')"
            role="status"
            aria-live="polite"
          >
            <el-icon><CircleCheck v-if="tokenFetchStatus[tokenFetchItem.name]?.type === 'success'" /><CircleClose v-else /></el-icon>
            <span>{{ tokenFetchStatus[tokenFetchItem.name]?.text }}</span>
          </p>
          <div class="tf-adv-bar">
            <button class="tf-toggle" :aria-expanded="!!tokenFetchAdvancedOpen[tokenFetchItem.name]" aria-controls="tf-advanced-panel" @click="toggleAdvanced(tokenFetchItem)">
              {{ tokenFetchAdvancedOpen[tokenFetchItem.name] ? "收起更多设置" : "更多设置" }}
              <el-icon class="chev" :class="{ open: tokenFetchAdvancedOpen[tokenFetchItem.name] }"><ArrowDown /></el-icon>
            </button>
          </div>
        </div>

        <!-- 直接粘贴令牌：无获取能力时默认展开，已配置时可主动查看/编辑 -->
        <button
          v-if="primaryItem && !credentialRows.length"
          type="button"
          class="gs-subtoggle"
          :aria-expanded="manualOpen"
          @click="manualOpen = !manualOpen"
        >
          {{ manualOpen ? "收起令牌输入" : "直接粘贴令牌" }}
        </button>
        <!-- 手动编辑：与更新令牌互斥，不重复展示两套表单 -->
        <div v-if="showManualEditor" class="manual-list">
          <div v-for="item in schemeList" :key="item.name" class="scheme">
            <div class="scheme-head">
              <span class="scheme-name">{{ item.name }}</span>
              <span class="scheme-loc">{{ schemeLocation(item) }}</span>
              <span v-if="authValues[item.name]" class="scheme-on">已配置</span>
            </div>
            <div v-if="item.scheme.description" class="scheme-desc">{{ item.scheme.description }}</div>
            <template v-if="isBasic(item)">
              <el-input v-model="basicUsers[item.name]" placeholder="用户名" class="scheme-input" @change="saveAuth(item)" />
              <el-input v-model="basicPasswords[item.name]" type="password" show-password placeholder="密码" class="scheme-input" @change="saveAuth(item)" />
            </template>
            <el-input
              v-else
              v-model="authValuesDraft[item.name]"
              :type="isSecret(item) ? 'password' : 'text'"
              :show-password="isSecret(item)"
              :placeholder="placeholder(item)"
              class="scheme-input"
              clearable
              @change="saveAuth(item)"
            />
          </div>
        </div>

        <!-- 高级设置：获取段的自定义面板，展开后滚动到可见位置 -->
        <div id="tf-advanced-panel" v-if="primaryItem && !authCollapsed" v-show="tokenFetchAdvancedOpen[tokenFetchItem.name]" ref="advPanelRef" class="tf-panel">
          <p class="tf-adv-tip">默认配置通常无需修改。</p>
          <div class="tf-grid">
            <label class="tf-label">登录地址</label>
            <el-input class="cfg-span" v-model="tokenFetchConfig(tokenFetchItem).endpoint" placeholder="如 /login 或 /oauth/token" @change="persistTokenFetchConfig(tokenFetchItem)" />
            <label class="tf-label">请求方式</label>
            <el-select v-model="tokenFetchConfig(tokenFetchItem).method" @change="persistTokenFetchConfig(tokenFetchItem)">
              <el-option label="POST" value="POST" />
              <el-option label="GET" value="GET" />
            </el-select>
            <label class="tf-label">Content-Type</label>
            <el-select v-model="tokenFetchConfig(tokenFetchItem).contentType" @change="persistTokenFetchConfig(tokenFetchItem)">
              <el-option label="application/json" value="json" />
              <el-option label="x-www-form-urlencoded" value="form" />
            </el-select>
            <label class="tf-label">令牌字段路径</label>
            <el-input class="cfg-span" v-model="tokenFetchConfig(tokenFetchItem).tokenPath" placeholder="如 data.access_token，留空自动识别" @change="persistTokenFetchConfig(tokenFetchItem)" />
          </div>
          <div class="tf-params">
            <div class="tf-params-head">
              <span class="tf-params-label">附加参数</span>
              <button class="gs-add-btn sm" @click="addTokenFetchParam(tokenFetchItem)">
                <el-icon><Plus /></el-icon>添加参数
              </button>
            </div>
            <div v-for="(p, i) in tokenFetchExtraParams(tokenFetchItem)" :key="i" class="tf-prow">
              <el-input v-model="p.key" placeholder="参数名" @input="persistTokenFetchConfig(tokenFetchItem)" />
              <el-input
                v-model="p.value"
                :type="isSecretParam(p.key) ? 'password' : 'text'"
                :show-password="isSecretParam(p.key)"
                :placeholder="paramPlaceholder(p.key)"
                @input="persistTokenFetchConfig(tokenFetchItem)"
              />
              <button class="as-icon-btn" title="移除参数" aria-label="移除参数" @click="removeTokenFetchParam(tokenFetchItem, p)">
                <el-icon><Delete /></el-icon>
              </button>
            </div>
          </div>
          <div class="tf-foot">
            <button class="gs-link" @click="resetTokenFetchConfig(tokenFetchItem)"><el-icon><RefreshLeft /></el-icon>恢复默认</button>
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
        <button v-if="tab === 'auth' && schemeList.length" class="gs-link danger" @click="clearAuth">
          <el-icon><Delete /></el-icon>清除全部授权
        </button>
        <el-button type="primary" @click="visible = false">完成</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
/* 弹窗限高，内容区滚动（滚动条走全站自绘样式） */
:global(.gs-dialog) { width: min(640px, calc(100vw - 32px)); max-height: 86vh; display: flex; flex-direction: column; }
:global(.gs-dialog .el-dialog__body) { max-height: 64vh; overflow-y: auto; }

/* 授权状态行：全局凭据与保存状态 */
.gs-auth-controls { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
.gs-auth-controls :deep(.el-checkbox) { flex-shrink: 0; height: 30px; margin-left: auto; }
.gs-auth-label { font-size: var(--as-fs-secondary); font-weight: 600; color: var(--as-text); }
.gs-auth-state { font-size: var(--as-fs-aux); color: var(--as-text-tertiary); }
.gs-auth-state.is-on { color: var(--as-success-text); }

/* 已保存凭据：真正的请求头预览代替成功提示 */
.credential-summary { margin-bottom: 16px; padding: 18px; background: var(--as-bg-subtle); border: 1px solid var(--as-border); border-radius: var(--as-radius-lg); }
.credential-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
.credential-summary-title { display: inline-flex; align-items: center; gap: 7px; font-size: var(--as-fs-body); font-weight: 600; color: var(--as-success-text); }
.credential-summary-state { flex-shrink: 0; padding: 2px 8px; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-success-text); background: var(--as-success-bg); border-radius: var(--as-radius-pill); }
.credential-table { overflow: hidden; background: var(--as-bg); border: 1px solid var(--as-border-soft); border-radius: var(--as-radius); }
.credential-table-head, .credential-header { display: grid; grid-template-columns: minmax(110px, 0.85fr) minmax(0, 1.6fr) 72px; gap: 10px; align-items: center; }
.credential-table-head { padding: 9px 12px; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-text-tertiary); background: var(--as-bg-subtle); border-bottom: 1px solid var(--as-border-soft); }
.credential-header { min-height: 44px; padding: 10px 12px; }
.credential-header + .credential-header, .credential-row + .credential-row { border-top: 1px solid var(--as-border-soft); }
.credential-key, .credential-value { min-width: 0; font-family: var(--as-font-mono); font-size: var(--as-fs-aux); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.credential-key { font-weight: 600; color: var(--as-text); }
.credential-value { color: var(--as-text-secondary); }
.credential-source { font-size: 11px; color: var(--as-text-tertiary); text-align: right; }
.credential-note { margin: 0; padding: 0 12px 10px; font-size: var(--as-fs-aux); color: var(--as-text-tertiary); }
.credential-summary-foot { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: var(--as-fs-aux); line-height: 1.6; color: var(--as-text-tertiary); }
.credential-reveal { flex-shrink: 0; margin-left: auto; }
.credential-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.gs-action-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 32px; padding: 4px 12px; font: inherit; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-text-secondary); background: var(--as-bg); border: 1px solid var(--as-border); border-radius: var(--as-radius); cursor: pointer; transition: color var(--as-duration), border-color var(--as-duration), background var(--as-duration); }
.gs-action-btn:hover { color: var(--as-primary); border-color: color-mix(in srgb, var(--as-primary) 40%, transparent); background: var(--as-primary-soft); }
.credential-lifetimes { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; }
.credential-lifetime { display: flex; align-items: center; gap: 5px; font-size: var(--as-fs-aux); line-height: 1.5; color: var(--as-text-tertiary); }
.credential-lifetime.is-expiring { color: var(--as-warning-text); }
.credential-lifetime.is-expired { color: var(--as-danger-text); }
.credential-persistence { margin: 10px 0 0; font-size: 11px; line-height: 1.6; color: var(--as-text-tertiary); }
/* 直接粘贴令牌：独立次要入口，避免与登录按钮粘连 */
.gs-subtoggle { display: inline-flex; align-items: center; gap: 4px; margin-top: 16px; padding: 0; font: inherit; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-primary); background: transparent; border: none; cursor: pointer; }
.gs-subtoggle:hover { text-decoration: underline; text-underline-offset: 3px; }
.manual-list { margin-top: 10px; }

.gs-tabs { display: flex; gap: 4px; padding: 3px; background: var(--as-bg-subtle); border-radius: var(--as-radius); margin-bottom: 16px; }
.gs-tabs button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; font-size: var(--as-fs-secondary); font-weight: 500; color: var(--as-text-secondary); background: transparent; border: none; border-radius: 6px; cursor: pointer; transition: background var(--as-duration), color var(--as-duration); }
.gs-tabs button:hover { color: var(--as-text); }
.gs-tabs button.active { color: var(--as-primary); background: var(--as-primary-soft); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--as-primary) 25%, transparent); font-weight: 600; }
.gs-tab-n { font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--as-on-primary); background: var(--as-primary); border-radius: var(--as-radius-pill); padding: 0 6px; line-height: 15px; }

.gs-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
/* 只有完成按钮时（非授权页签）仍然靠右 */
.gs-footer :deep(.el-button) { margin-left: auto; }

/* 授权：手动填写段紧凑行 */
.scheme { padding: 12px 0; border-bottom: 1px solid var(--as-border-soft); }
.scheme:last-of-type { border-bottom: none; }
.scheme-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.scheme-name { font-size: var(--as-fs-secondary); font-weight: 600; color: var(--as-text); }
.scheme-loc { font-size: var(--as-fs-aux); color: var(--as-text-tertiary); font-family: var(--as-font-mono); }
.scheme-on { margin-left: auto; font-size: 11px; font-weight: 600; color: var(--as-success-text); background: var(--as-success-bg); border-radius: var(--as-radius-pill); padding: 1px 8px; }
.scheme-desc { font-size: var(--as-fs-aux); color: var(--as-text-tertiary); margin-bottom: 8px; line-height: 1.6; }
.scheme-desc code { font-family: var(--as-font-mono); font-size: 11px; color: var(--as-text-secondary); background: var(--as-bg-subtle); border: 1px solid var(--as-border-soft); border-radius: var(--as-radius-sm); padding: 0 4px; }
.scheme-input { margin-bottom: 8px; }
.scheme-input:last-child { margin-bottom: 0; }

/* 获取令牌：主流程 */
.tf-fetch { margin-top: 20px; padding: 20px; background: var(--as-bg-subtle); border: 1px solid var(--as-border); border-radius: var(--as-radius-lg); }
.tf-fetch-head { display: flex; flex-direction: column; gap: 5px; margin-bottom: 18px; }
.tf-fetch-title { font-size: var(--as-fs-body); font-weight: 600; color: var(--as-text); }
.tf-fetch-subtitle { font-size: var(--as-fs-aux); line-height: 1.5; color: var(--as-text-tertiary); }
.credential-summary:focus { outline: none; }
.tf-endpoint-tip { display: flex; align-items: center; gap: 6px; margin: 0 0 10px; padding: 8px 10px; font-size: var(--as-fs-aux); line-height: 1.5; color: var(--as-warning-text); background: var(--as-warning-bg); border-radius: var(--as-radius); }
.tf-cred { display: grid; grid-template-columns: 1fr; gap: 16px; margin-bottom: 16px; }
.tf-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.tf-field-label { font-size: var(--as-fs-secondary); font-weight: 500; color: var(--as-text-secondary); }
.tf-cred .el-input.is-invalid :deep(.el-input__wrapper) { box-shadow: 0 0 0 1px var(--as-danger) inset; }
/* 获取令牌 = 品牌时刻：渐变 + 品牌投影 + hover 上浮 1px */
.tf-submit { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 36px; margin-top: 2px; font-size: var(--as-fs-secondary); font-weight: 500; color: var(--as-on-primary); background: var(--as-primary-grad); border: none; border-radius: var(--as-radius); cursor: pointer; box-shadow: var(--as-brand-shadow); transition: box-shadow var(--as-duration), transform var(--as-duration), opacity var(--as-duration); }
.tf-submit:hover { box-shadow: var(--as-brand-shadow-hover); transform: translateY(-1px); }
.tf-submit:active { transform: translateY(0); }
.tf-submit:disabled { opacity: 0.6; cursor: not-allowed; box-shadow: none; transform: none; }
.tf-submit .spin { animation: tf-spin 0.9s linear infinite; }
@keyframes tf-spin { to { transform: rotate(360deg); } }
.tf-status { display: flex; align-items: flex-start; gap: 7px; margin: 10px 0 0; padding: 9px 11px; font-size: var(--as-fs-aux); line-height: 1.6; border: 1px solid var(--as-border-soft); border-radius: var(--as-radius); }
.tf-status .el-icon { margin-top: 1px; flex-shrink: 0; }
.tf-status.is-success { color: var(--as-success-text); background: var(--as-success-bg); border-color: color-mix(in srgb, var(--as-success) 24%, transparent); }
.tf-status.is-error { color: var(--as-danger-text); background: var(--as-danger-bg); border-color: color-mix(in srgb, var(--as-danger) 24%, transparent); }
.tf-adv-bar { display: flex; justify-content: flex-start; margin-top: 8px; }
.tf-toggle { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 28px; padding: 0 2px; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-text-tertiary); background: transparent; border: none; cursor: pointer; transition: color var(--as-duration); }
.tf-toggle:hover { color: var(--as-primary); }
.tf-toggle .chev { transition: transform var(--as-duration); }
.tf-toggle .chev.open { transform: rotate(180deg); }

/* 验证码入口：明确的按钮形态，避免用户忽略可点击区域 */
.tf-captcha-entry { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; }
.tf-captcha-toggle { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; font-size: var(--as-fs-aux); font-weight: 500; color: var(--as-primary); background: var(--as-primary-soft); border: 1px dashed color-mix(in srgb, var(--as-primary) 50%, transparent); border-radius: var(--as-radius); cursor: pointer; transition: background var(--as-duration), border-color var(--as-duration); }
.tf-captcha-toggle:hover { background: color-mix(in srgb, var(--as-primary) 16%, transparent); border-color: var(--as-primary); }

/* 验证码行 */
.tf-captcha-row { display: flex; align-items: center; gap: 8px; margin: 14px 0; }
.tf-captcha-img { width: 120px; height: 40px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; padding: 0; background: var(--as-bg); border: 1px solid var(--as-border); border-radius: var(--as-radius); cursor: pointer; overflow: hidden; transition: border-color var(--as-duration); }
.tf-captcha-img:hover { border-color: var(--as-primary); }
.tf-captcha-img:disabled { cursor: wait; }
.tf-captcha-img img { width: 100%; height: 100%; object-fit: contain; }
.tf-captcha-img .spin { animation: tf-spin 0.9s linear infinite; color: var(--as-text-tertiary); }
.tf-captcha-empty { font-size: 11px; color: var(--as-text-tertiary); padding: 0 4px; }
.tf-captcha-code { flex: 1; min-width: 0; }
.tf-captcha-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: var(--as-fs-aux); line-height: 1.5; color: var(--as-danger-text); }
/* 验证码接口配置：内联面板，仅在加载失败或点行内设置图标时出现 */
.tf-captcha-cfg { margin-bottom: 8px; padding: 10px; background: var(--as-bg-subtle); border: 1px solid var(--as-border-soft); border-radius: var(--as-radius); }

/* 高级设置 */
.tf-panel { margin-top: 12px; padding: 12px; background: var(--as-bg-subtle); border: 1px solid var(--as-border-soft); border-radius: var(--as-radius); }
.tf-adv-tip { margin: 0 0 10px; font-size: var(--as-fs-aux); line-height: 1.6; color: var(--as-text-tertiary); }
.tf-grid { display: grid; grid-template-columns: 88px 1fr 88px 1fr; gap: 8px 10px; align-items: center; }
.tf-grid .cfg-span { grid-column: 2 / -1; }
.tf-label { font-size: var(--as-fs-aux); font-weight: 600; color: var(--as-text-secondary); }
.tf-params { margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--as-border-soft); display: flex; flex-direction: column; gap: 6px; }
.tf-params-head { display: flex; align-items: center; justify-content: space-between; }
.tf-params-label { font-size: var(--as-fs-aux); font-weight: 600; color: var(--as-text-tertiary); }
.tf-prow { display: flex; align-items: center; gap: 6px; }
.tf-prow .el-input:first-child { width: 140px; flex-shrink: 0; }
.tf-prow .el-input:nth-child(2) { flex: 1; }
.tf-prow-head { font-size: 11px; color: var(--as-text-tertiary); }
.tf-prow-head > span:first-child { width: 140px; flex-shrink: 0; }
.tf-prow-head > span:nth-child(2) { flex: 1; }
.tf-prow-head > span:last-child { width: 24px; flex-shrink: 0; }
.tf-prow:not(.tf-prow-head) .as-icon-btn { width: 24px; flex-shrink: 0; }
.tf-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 10px; }

@media (max-width: 640px) {
  :global(.gs-dialog) { top: 16px; max-height: calc(100vh - 32px); margin-bottom: 16px; }
  :global(.gs-dialog .el-dialog__header) { padding: 16px 16px 12px; }
  :global(.gs-dialog .el-dialog__body) { padding: 16px; max-height: none; flex: 1; }
  :global(.gs-dialog .el-dialog__footer) { padding: 12px 16px; }
  .gs-tabs { gap: 2px; }
  .gs-tabs button { gap: 4px; padding: 0 6px; }
  .gs-auth-controls { align-items: flex-start; flex-wrap: wrap; }
  .gs-auth-controls :deep(.el-checkbox) { height: 24px; }
  .tf-grid { grid-template-columns: 80px 1fr; }
  .tf-grid .cfg-span { grid-column: 2; }
  .credential-summary { padding: 12px; }
  .credential-table-head { display: none; }
  .credential-header { grid-template-columns: minmax(0, 1fr) auto; gap: 5px 10px; }
  .credential-value { grid-column: 1 / -1; grid-row: 2; }
  .credential-source { grid-column: 2; grid-row: 1; }
  .credential-summary-foot { align-items: flex-start; flex-wrap: wrap; }
  .credential-reveal { margin-left: 0; }
  .gs-footer { flex-wrap: wrap; }
  .gs-footer .gs-link { order: 2; }
}
</style>
<style src="./settings/shared.css"></style>