<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch, defineAsyncComponent } from "vue";
import type { OpenAPIDocument, Operation } from "@/types/openapi";
import { fetchOpenApiDoc, fetchServiceDoc } from "@/api/openapi";
import axios from "axios";
import { ElConfigProvider, ElMessageBox } from "element-plus";
import zhCnLocale from "element-plus/es/locale/lang/zh-cn";
import enLocale from "element-plus/es/locale/lang/en";
import { useI18n } from "vue-i18n";
import ApiEndpoint from "@/components/ApiEndpoint.vue";
import BrandLogo from "@/components/BrandLogo.vue";
import CopyFallbackDialog from "@/components/CopyFallbackDialog.vue";
import ExportIcon from "@/components/ExportIcon.vue";
import LangSelect from "@/components/LangSelect.vue";
import { authValues } from "@/stores/auth";
import { activeHeaderCount } from "@/stores/headers";
import { globalBaseUrl, theme, toggleTheme, reloadBaseUrl, language } from "@/stores/ui";
import { storageScope } from "@/stores/scope";
import { reloadAuthValues } from "@/stores/auth";
import { reloadCredentialOrigins } from "@/stores/auth-origin";
import { adoptLegacyScope, scopedKey } from "@/utils/scoped-storage";
import { buildApiGroups, HTTP_METHODS, type ApiItem } from "@/utils/api-grouping";
import { escapeHtml } from "@/utils/json-highlight";
import { trapTabKey } from "@/utils/focus-trap";
import { debugHistory, clearDebugHistory } from "@/stores/debug-history";
import { apiKey, type ExportScope } from "@/utils/export-model";

const { t } = useI18n();
const elementLocale = computed(() => (language.value === "en" ? enLocale : zhCnLocale));

const GlobalSettings = defineAsyncComponent(() => import("@/components/GlobalSettings.vue"));
const OpenApiDialog = defineAsyncComponent(() => import("@/components/OpenApiDialog.vue"));
const ExportDialog = defineAsyncComponent(() => import("@/components/ExportDialog.vue"));

const loading = ref(true);
const error = ref("");
const doc = ref<OpenAPIDocument | null>(null);
const keyword = ref("");
const DEFAULT_BRAND_LOGO = { url: "/apishow/logo.png", altText: "ApiShow" };

// 网关服务列表
const gatewayServices = ref<string[]>([]);
const selectedService = ref<string>("");
const isGatewayMode = ref(false);

// 移动端侧栏抽屉
const mobileNav = ref(false);

const SIDEBAR_WIDTH_KEY = "apishow-sidebar-width";
const SIDEBAR_DEFAULT_WIDTH = 296;
const SIDEBAR_MIN_WIDTH = 240;
const SIDEBAR_MAX_WIDTH = 480;

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

function loadSidebarWidth(): number {
  try {
    const stored = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return stored ? clampSidebarWidth(stored) : SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

const sidebarWidth = ref(loadSidebarWidth());
const sidebarResizing = ref(false);
let sidebarResizeStartX = 0;
let sidebarResizeStartWidth = 0;

function persistSidebarWidth() {
  try {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
  } catch {
    // 忽略写入失败
  }
}

function stopSidebarResize() {
  sidebarResizing.value = false;
  window.removeEventListener("pointermove", onSidebarResizeMove);
  window.removeEventListener("pointerup", onSidebarResizeEnd);
  window.removeEventListener("pointercancel", onSidebarResizeEnd);
}

function onSidebarResizeStart(event: PointerEvent) {
  if (event.button !== 0 || sidebarResizing.value) return;
  sidebarResizeStartX = event.clientX;
  sidebarResizeStartWidth = sidebarWidth.value;
  sidebarResizing.value = true;
  window.addEventListener("pointermove", onSidebarResizeMove);
  window.addEventListener("pointerup", onSidebarResizeEnd);
  window.addEventListener("pointercancel", onSidebarResizeEnd);
  event.preventDefault();
}

function onSidebarResizeMove(event: PointerEvent) {
  sidebarWidth.value = clampSidebarWidth(sidebarResizeStartWidth + event.clientX - sidebarResizeStartX);
}

function onSidebarResizeEnd() {
  if (!sidebarResizing.value) return;
  stopSidebarResize();
  persistSidebarWidth();
}

function onSidebarResizeKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 32 : 16;
  let next = sidebarWidth.value;
  if (event.key === "ArrowLeft") next -= step;
  else if (event.key === "ArrowRight") next += step;
  else if (event.key === "Home") next = SIDEBAR_MIN_WIDTH;
  else if (event.key === "End") next = SIDEBAR_MAX_WIDTH;
  else return;

  event.preventDefault();
  sidebarWidth.value = clampSidebarWidth(next);
  persistSidebarWidth();
}

function resetSidebarWidth() {
  sidebarWidth.value = SIDEBAR_DEFAULT_WIDTH;
  persistSidebarWidth();
}

type SelectedApi = ApiItem;
const selectedApi = ref<SelectedApi | null>(null);
// 首页进入的分组详情，null 表示停留在首页
const selectedGroupTag = ref<string | null>(null);
const mainRef = ref<HTMLElement>();
const groupTitleRef = ref<HTMLElement>();
const homeRef = ref<HTMLElement>();

type SettingsTab = "auth" | "headers" | "base";
interface SettingsDialogHandle {
  open: (tab: SettingsTab) => void;
}

const securitySchemes = computed(() => doc.value?.components?.securitySchemes || {});
const hasAnyAuth = computed(() => Object.keys(authValues.value).length > 0);
const settingsRef = ref<SettingsDialogHandle>();
const settingsMounted = ref(false);
const pendingSettingsTab = ref<SettingsTab | null>(null);
const oasVersion = computed(() => doc.value?.openapi || "");

// 顶栏设置徽标：已配置授权数 + 启用请求头数
const settingsBadge = computed(() => Object.keys(authValues.value).length + activeHeaderCount.value);

function openSettings(tab: SettingsTab = "auth") {
  if (settingsRef.value) {
    settingsRef.value.open(tab);
    return;
  }
  pendingSettingsTab.value = tab;
  settingsMounted.value = true;
}

watch(
  settingsRef,
  (dialog) => {
    if (!dialog || !pendingSettingsTab.value) return;
    dialog.open(pendingSettingsTab.value);
    pendingSettingsTab.value = null;
  },
  { flush: "post" }
);

const searchInputRef = ref();
function onGlobalKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement;
  if (e.key === "Escape" && recentOpen.value && !target.closest(".el-overlay")) {
    e.preventDefault();
    closeRecent();
    return;
  }
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const editing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
  // 弹窗内的按键优先交给弹窗，避免焦点跳到被遮挡的侧栏搜索框
  const inOverlay = !!target.closest(".el-overlay, .el-drawer, [role='dialog']");
  if (!editing && !inOverlay) {
    e.preventDefault();
    searchInputRef.value?.focus();
  }
}

/* ===================== 分组折叠记忆 ===================== */

let collapseInitializedKey = "apishow-collapse-initialized-2";
const COLLAPSE_KEY = "apishow-collapsed-tags";
const SUBGROUP_COLLAPSE_KEY = "apishow-collapsed-subgroups";
const SUBGROUP_SEEN_KEY = "apishow-seen-subgroups";
let collapseStorageKey = COLLAPSE_KEY;
let subgroupCollapseStorageKey = SUBGROUP_COLLAPSE_KEY;
let subgroupSeenStorageKey = SUBGROUP_SEEN_KEY;

function loadCollapsedSet(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch {
    return new Set();
  }
}

const collapsedTags = ref<Set<string>>(loadCollapsedSet(COLLAPSE_KEY));
const collapsedSubgroups = ref<Set<string>>(loadCollapsedSet(SUBGROUP_COLLAPSE_KEY));
let seenSubgroups = loadCollapsedSet(SUBGROUP_SEEN_KEY);

function subgroupStateKey(tag: string, subgroup: string): string {
  return `${tag}::${subgroup}`;
}
function isTagCollapsed(tag: string): boolean {
  return !keyword.value.trim() && collapsedTags.value.has(tag);
}
function isSubgroupCollapsed(tag: string, subgroup: string): boolean {
  return !keyword.value.trim() && collapsedSubgroups.value.has(subgroupStateKey(tag, subgroup));
}
/**
 * 折叠状态写回 localStorage
 */
function persistCollapsedTags() {
  try {
    localStorage.setItem(collapseStorageKey, JSON.stringify([...collapsedTags.value]));
  } catch {
    // 忽略写入失败
  }
}
function persistCollapsedSubgroups() {
  try {
    localStorage.setItem(subgroupCollapseStorageKey, JSON.stringify([...collapsedSubgroups.value]));
  } catch {
    // 忽略写入失败
  }
}
function persistSeenSubgroups() {
  try {
    localStorage.setItem(subgroupSeenStorageKey, JSON.stringify([...seenSubgroups]));
  } catch {
    // 忽略写入失败
  }
}

function toggleTag(tag: string) {
  if (collapsedTags.value.has(tag)) collapsedTags.value.delete(tag);
  else collapsedTags.value.add(tag);
  persistCollapsedTags();
}
function toggleSubgroup(tag: string, subgroup: string) {
  const key = subgroupStateKey(tag, subgroup);
  if (collapsedSubgroups.value.has(key)) collapsedSubgroups.value.delete(key);
  else collapsedSubgroups.value.add(key);
  persistCollapsedSubgroups();
}

/**
 * 首次进入全部分组折叠，避免接口多时首屏被菜单铺满
 */
function applyDefaultCollapse() {
  try {
    if (localStorage.getItem(collapseInitializedKey)) return;
  } catch {
    return;
  }
  collapsedTags.value = new Set(groupedApis.value.map((group) => group.tag));
  persistCollapsedTags();
  try {
    localStorage.setItem(collapseInitializedKey, "1");
  } catch {
    // 忽略写入失败
  }
}

/**
 * 新出现的二级分组默认折叠；用户手动展开过的分组保持原状态
 */
function applyDefaultSubgroupCollapse() {
  let collapsedChanged = false;
  let seenChanged = false;
  for (const group of buildApiGroups(doc.value)) {
    for (const entry of group.entries) {
      if (entry.kind !== "subgroup") continue;
      const key = subgroupStateKey(group.tag, entry.name);
      if (seenSubgroups.has(key)) continue;
      seenSubgroups.add(key);
      seenChanged = true;
      if (!collapsedSubgroups.value.has(key)) {
        collapsedSubgroups.value.add(key);
        collapsedChanged = true;
      }
    }
  }
  if (collapsedChanged) persistCollapsedSubgroups();
  if (seenChanged) persistSeenSubgroups();
}

function expandAllGroups() {
  collapsedTags.value = new Set();
  collapsedSubgroups.value = new Set();
  persistCollapsedTags();
  persistCollapsedSubgroups();
}

function collapseAllGroups() {
  collapsedTags.value = new Set(groupedApis.value.map((group) => group.tag));
  collapsedSubgroups.value = new Set(
    groupedApis.value.flatMap((group) =>
      group.entries.flatMap((entry) => (entry.kind === "subgroup" ? [subgroupStateKey(group.tag, entry.name)] : []))
    )
  );
  persistCollapsedTags();
  persistCollapsedSubgroups();
}

function toggleAllGroups() {
  if (allGroupsCollapsed.value) expandAllGroups();
  else collapseAllGroups();
}

const totalApiCount = computed(() => {
  if (!doc.value?.paths) return 0;
  let count = 0;
  for (const pathItem of Object.values(doc.value.paths)) {
    for (const m of HTTP_METHODS) if (pathItem[m]) count++;
  }
  return count;
});

type OpenApiCommand = "view" | "download";
interface OpenApiDialogHandle {
  open: () => void;
  download: () => void;
}

const openApiRef = ref<OpenApiDialogHandle>();
const openApiMounted = ref(false);
const pendingOpenApiCommand = ref<OpenApiCommand | null>(null);

function runOpenApiCommand(command: OpenApiCommand) {
  if (!openApiRef.value) return;
  if (command === "view") openApiRef.value.open();
  else openApiRef.value.download();
}

function onOpenApiCommand(command: string) {
  if (command !== "view" && command !== "download") return;
  if (openApiRef.value) {
    runOpenApiCommand(command);
    return;
  }
  pendingOpenApiCommand.value = command;
  openApiMounted.value = true;
}

watch(
  openApiRef,
  (dialog) => {
    if (!dialog || !pendingOpenApiCommand.value) return;
    runOpenApiCommand(pendingOpenApiCommand.value);
    pendingOpenApiCommand.value = null;
  },
  { flush: "post" }
);

const exportVisible = ref(false);
const exportScope = ref<ExportScope>({});

// 导出使用当前环境地址，优先全局覆盖，其次文档 servers
const exportBaseUrl = computed(() => {
  if (globalBaseUrl.value) return globalBaseUrl.value;
  return doc.value?.servers?.[0]?.url || location.origin;
});

/**
 * 打开导出弹窗
 *
 * @param scope 导出范围，空对象表示全部
 */
function openExport(scope: ExportScope) {
  exportScope.value = scope;
  exportVisible.value = true;
}

/** 顶栏导出菜单：按所选范围打开导出弹窗 */
function onExportCommand(command: string) {
  if (command === "all") openExport({});
  else if (command === "group") exportCurrentGroup();
  else if (command === "api") exportCurrentApi();
}

/**
 * 导出当前打开的接口
 */
function exportCurrentApi() {
  const api = selectedApi.value;
  if (!api) return;
  openExport({ apiKeys: [apiKey(api.method, api.path)] });
}

/**
 * 导出当前打开的分组
 */
function exportCurrentGroup() {
  const group = currentGroup.value || selectedGroup.value;
  if (!group) return;
  openExport({ tags: [group.tag] });
}

const groupedApis = computed(() => buildApiGroups(doc.value, keyword.value));

// 当前分组详情；搜索过滤后分组不存在时视图回到首页
const selectedGroup = computed(() => groupedApis.value.find((group) => group.tag === selectedGroupTag.value) || null);

// 当前接口仍存在于原始文档但不在搜索结果时保留阅读，并明确提示
const selectedFilteredBySearch = computed(() => {
  const api = selectedApi.value;
  return (
    !!api &&
    !!keyword.value.trim() &&
    !groupedApis.value.some((group) => group.apis.some((item) => item.path === api.path && item.method === api.method))
  );
});

// 当前接口所属分组与二级分组，供接口页面包屑使用
const currentGroup = computed(() => {
  const api = selectedApi.value;
  if (!api) return null;
  return (
    groupedApis.value.find((group) =>
      group.apis.some((item) => item.method === api.method && item.path === api.path)
    ) || null
  );
});

const currentSubgroup = computed(() => {
  const api = selectedApi.value;
  if (!api || !currentGroup.value) return "";
  for (const entry of currentGroup.value.entries) {
    if (entry.kind === "subgroup" && entry.apis.some((item) => item.method === api.method && item.path === api.path)) {
      return entry.name;
    }
  }
  return "";
});

// 全部分组是否已折叠，决定目录按钮的图标与动作
const allGroupsCollapsed = computed(() => groupedApis.value.every((group) => collapsedTags.value.has(group.tag)));

const tagDescriptions = computed(() => {
  const map: Record<string, string> = {};
  if (doc.value?.tags) {
    for (const tag of doc.value.tags) {
      const parent = tag.name.split(/\s*(?:\/|>|::)\s*/)[0]?.trim() || tag.name;
      if (!map[parent] && tag.description) map[parent] = tag.description;
    }
  }
  return map;
});

// 调试历史按接口去重，取最近 5 个，已下线的接口自动过滤
const recentEntries = computed(() => {
  const seen = new Set<string>();
  const out: Array<{ method: string; path: string; operation: Operation }> = [];
  for (const it of debugHistory.value) {
    const key = `${it.method} ${it.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const operation = (doc.value?.paths as Record<string, Record<string, Operation>>)?.[it.path]?.[
      it.method.toLowerCase()
    ];
    if (operation) out.push({ method: it.method, path: it.path, operation });
    if (out.length >= 5) break;
  }
  return out;
});

const recentOpen = ref(false);
const recentPanelRef = ref<HTMLElement>();
let recentReturnFocus: HTMLElement | null = null;

function toggleRecent() {
  if (recentOpen.value) {
    closeRecent();
    return;
  }
  recentReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  recentOpen.value = true;
  nextTick(() => recentPanelRef.value?.focus());
}

function closeRecent() {
  recentOpen.value = false;
  recentReturnFocus?.focus();
  recentReturnFocus = null;
}

function onRecentKeydown(e: KeyboardEvent) {
  trapTabKey(e, recentPanelRef.value);
}

function goRecent(it: { method: string; path: string; operation: Operation }) {
  selectApi(it.method, it.path, it.operation);
  closeRecent();
}

async function clearRecent() {
  try {
    await ElMessageBox.confirm(t("app.recent.clearConfirm"), t("app.recent.clearTitle"), {
      type: "warning",
      confirmButtonText: t("app.recent.clearButton"),
      cancelButtonText: t("common.cancel"),
    });
  } catch {
    return;
  }
  recentOpen.value = false;
  recentReturnFocus = null;
  clearDebugHistory();
  nextTick(() => searchInputRef.value?.focus());
}

/**
 * 选中接口写入 hash，返回首页时清除
 */
function syncHash(method?: string, path?: string) {
  const hash = method && path ? `#m=${method.toUpperCase()}&p=${encodeURIComponent(path)}` : "";
  history.replaceState(null, "", location.pathname + location.search + hash);
}

/**
 * 分组详情写入 hash，刷新或分享后直接回到该分组
 *
 * @param tag 分组标识
 */
function syncGroupHash(tag: string) {
  history.replaceState(null, "", `${location.pathname}${location.search}#g=${encodeURIComponent(tag)}`);
}

/**
 * 从 hash 恢复分组详情或选中接口；目标已不存在时静默忽略，空 hash 回到首页
 */
function applyHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const groupTag = q.get("g");
  if (groupTag) {
    if (groupedApis.value.some((group) => group.tag === groupTag)) openGroup(groupTag);
    return;
  }
  const method = (q.get("m") || "").toLowerCase();
  const path = q.get("p") || "";
  if (location.hash.startsWith("#m=") && method && path) {
    const operation = (doc.value?.paths as Record<string, Record<string, Operation>>)?.[path]?.[method];
    if (operation) selectApi(method, path, operation);
    return;
  }
  goHome();
}

/**
 * 按关键词标记首个命中片段，其余文本保持转义
 */
function highlightMatch(text: string): string {
  const kw = keyword.value.trim();
  if (!kw) return escapeHtml(text);
  const idx = text.toLowerCase().indexOf(kw.toLowerCase());
  if (idx < 0) return escapeHtml(text);
  return (
    escapeHtml(text.slice(0, idx)) +
    "<mark>" +
    escapeHtml(text.slice(idx, idx + kw.length)) +
    "</mark>" +
    escapeHtml(text.slice(idx + kw.length))
  );
}

function highlightSummary(api: ApiItem): string {
  return highlightMatch(api.operation.summary || api.path);
}

function revealActiveApi() {
  if (window.innerWidth <= 900) return;
  nextTick(() => {
    document.querySelector<HTMLElement>(".api-groups .api-item.active")?.scrollIntoView({ block: "nearest" });
  });
}

function selectApi(method: string, path: string, operation: Operation) {
  selectedApi.value = { method, path, operation };
  selectedGroupTag.value = null;
  // 展开当前接口所在的分组与二级分组，避免选中后目录里看不到
  const group = groupedApis.value.find((item) => item.apis.some((api) => api.path === path && api.method === method));
  if (group) {
    collapsedTags.value.delete(group.tag);
    persistCollapsedTags();
    for (const entry of group.entries) {
      if (entry.kind === "subgroup" && entry.apis.some((api) => api.path === path && api.method === method)) {
        collapsedSubgroups.value.delete(subgroupStateKey(group.tag, entry.name));
      }
    }
    persistCollapsedSubgroups();
  }
  mainRef.value?.scrollTo({ top: 0 });
  syncHash(method, path);
  revealActiveApi();
  nextTick(() => document.querySelector<HTMLElement>(".ep-title")?.focus({ preventScroll: true }));
  if (window.innerWidth <= 900) mobileNav.value = false;
}

/**
 * 进入分组详情，列出该分组全部接口
 *
 * @param tag 分组标识
 */
function openGroup(tag: string) {
  selectedApi.value = null;
  selectedGroupTag.value = tag;
  syncGroupHash(tag);
  mainRef.value?.scrollTo({ top: 0 });
  nextTick(() => groupTitleRef.value?.focus({ preventScroll: true }));
  if (window.innerWidth <= 900) mobileNav.value = false;
}

/**
 * 从分组详情返回首页
 */
function closeGroup() {
  selectedGroupTag.value = null;
  syncHash();
  mainRef.value?.scrollTo({ top: 0 });
  nextTick(() => homeRef.value?.focus({ preventScroll: true }));
}

function isActiveApi(api: SelectedApi): boolean {
  return selectedApi.value?.method === api.method && selectedApi.value?.path === api.path;
}

function goHome() {
  selectedApi.value = null;
  selectedGroupTag.value = null;
  syncHash();
  mainRef.value?.scrollTo({ top: 0 });
  if (window.innerWidth <= 900) mobileNav.value = false;
}

interface SwaggerConfig {
  urls?: Array<{ name?: string }>;
}

function activateServiceScope(service: string, adoptLegacy = false) {
  if (adoptLegacy) {
    adoptLegacyScope(localStorage, "apishow-auth-values", service, "apishow-auth-values");
    adoptLegacyScope(localStorage, "apishow-base-url", service, "apishow-base-url");
    for (const key of [
      "apishow-collapsed-tags",
      "apishow-collapsed-subgroups",
      "apishow-seen-subgroups",
      "apishow-collapse-initialized-2",
    ]) {
      adoptLegacyScope(localStorage, key, service, key);
    }
  }
  storageScope.value = service;
  reloadAuthValues();
  reloadCredentialOrigins();
  reloadBaseUrl();
  collapseStorageKey = scopedKey("apishow-collapsed-tags", service);
  subgroupCollapseStorageKey = scopedKey("apishow-collapsed-subgroups", service);
  subgroupSeenStorageKey = scopedKey("apishow-seen-subgroups", service);
  collapseInitializedKey = scopedKey("apishow-collapse-initialized-2", service);
  collapsedTags.value = loadCollapsedSet(collapseStorageKey);
  collapsedSubgroups.value = loadCollapsedSet(subgroupCollapseStorageKey);
  seenSubgroups = loadCollapsedSet(subgroupSeenStorageKey);
}
let docLoadSequence = 0;

/** 有文档时用文档标题，否则跟随界面语言 */
function syncDocumentTitle() {
  document.title = doc.value?.info?.title || t("app.title");
}

watch(language, syncDocumentTitle, { immediate: true });

async function loadDoc() {
  const sequence = ++docLoadSequence;
  loading.value = true;
  error.value = "";
  try {
    const result =
      isGatewayMode.value && selectedService.value
        ? await fetchServiceDoc(selectedService.value)
        : await fetchOpenApiDoc();
    if (sequence !== docLoadSequence) return;
    doc.value = result.doc;
    applyDefaultCollapse();
    applyDefaultSubgroupCollapse();
    applyHash();
  } catch (e: unknown) {
    if (sequence !== docLoadSequence) return;
    error.value = e instanceof Error ? e.message : t("app.loadFailed");
  } finally {
    if (sequence === docLoadSequence) loading.value = false;
  }
  syncDocumentTitle();
}

onMounted(async () => {
  window.addEventListener("keydown", onGlobalKeydown);
  window.addEventListener("hashchange", applyHash);
  try {
    const res = await axios.get<SwaggerConfig>("/v3/api-docs/swagger-config");
    const services = (res.data.urls ?? [])
      .map((item) => (typeof item.name === "string" ? item.name.trim() : ""))
      .filter((name) => !!name);
    if (services.length) {
      isGatewayMode.value = true;
      gatewayServices.value = services;
      activateServiceScope(services[0], true);
      selectedService.value = services[0];
      return;
    }
  } catch {
    // swagger-config 不存在 → 单体模式
  }
  await loadDoc();
});

onUnmounted(() => {
  window.removeEventListener("keydown", onGlobalKeydown);
  window.removeEventListener("hashchange", applyHash);
  stopSidebarResize();
});

watch(selectedService, (service, previous) => {
  if (isGatewayMode.value && service && service !== previous) {
    activateServiceScope(service);
    selectedApi.value = null;
    selectedGroupTag.value = null;
    loadDoc();
  }
});
</script>

<template>
  <el-config-provider :locale="elementLocale">
    <div class="app-shell" :class="{ 'is-resizing': sidebarResizing }">
      <!-- 顶栏 -->
      <header class="topbar">
        <div class="topbar-left">
          <button
            class="nav-toggle as-icon-btn"
            :title="t('app.nav.catalog')"
            :aria-label="mobileNav ? t('app.nav.closeCatalog') : t('app.nav.openCatalog')"
            :aria-expanded="mobileNav"
            @click="mobileNav = !mobileNav"
          >
            <el-icon><Fold v-if="mobileNav" /><Expand v-else /></el-icon>
          </button>
          <button class="brand" :title="t('app.nav.home')" @click="goHome">
            <BrandLogo :logo="doc?.info?.['x-logo'] || DEFAULT_BRAND_LOGO" />
            <!-- 首屏文档未返回：标题与副标题位置用骨架占位，不显示兜底名 -->
            <span v-if="loading && !doc" class="brand-placeholder" aria-hidden="true">
              <span class="brand-placeholder-line brand-placeholder-name"></span>
              <span class="brand-placeholder-line brand-placeholder-sub"></span>
            </span>
            <span v-else class="brand-text">
              <span class="brand-name">{{ doc?.info?.title || "ApiShow Spring" }}</span>
              <span class="brand-sub">
                <template v-if="oasVersion">OpenAPI {{ oasVersion }}</template>
                <template v-if="doc?.info?.version"> · v{{ doc.info.version }}</template>
              </span>
            </span>
          </button>
        </div>
        <div class="topbar-right">
          <el-tooltip :content="t('app.nav.reload')" placement="bottom">
            <button class="as-icon-btn" :aria-label="t('app.nav.reload')" :disabled="loading" @click="loadDoc">
              <el-icon><Refresh /></el-icon>
            </button>
          </el-tooltip>
          <el-tooltip :content="theme === 'dark' ? t('app.theme.toLight') : t('app.theme.toDark')" placement="bottom">
            <button
              class="as-icon-btn"
              :aria-label="theme === 'dark' ? t('app.theme.toLightAria') : t('app.theme.toDarkAria')"
              @click="toggleTheme"
            >
              <el-icon><Sunny v-if="theme === 'dark'" /><Moon v-else /></el-icon>
            </button>
          </el-tooltip>
          <LangSelect />
          <el-dropdown trigger="click" @command="onOpenApiCommand">
            <button class="openapi-btn" :disabled="!doc" :title="t('app.openapi.tip')">
              <el-icon><Document /></el-icon>
              <span class="openapi-label">OpenAPI JSON</span>
              <el-icon class="openapi-caret"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="view"
                  ><el-icon><View /></el-icon>{{ t("app.openapi.view") }}</el-dropdown-item
                >
                <el-dropdown-item command="download"
                  ><el-icon><Download /></el-icon>{{ t("app.openapi.download") }}</el-dropdown-item
                >
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <el-dropdown trigger="click" @command="onExportCommand">
            <button class="openapi-btn" :disabled="!doc" :title="t('app.export.tip')">
              <ExportIcon size="14px" />
              <span class="openapi-label">{{ t("app.export.label") }}</span>
              <el-icon class="openapi-caret"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="all">{{ t("app.export.all") }}</el-dropdown-item>
                <el-dropdown-item command="group" :disabled="!currentGroup && !selectedGroup">{{
                  t("app.export.group")
                }}</el-dropdown-item>
                <el-dropdown-item command="api" :disabled="!selectedApi">{{ t("app.export.api") }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <button class="settings-btn" @click="openSettings()">
            <el-icon><Setting /></el-icon>
            <span class="settings-label">{{ t("app.settings.label") }}</span>
            <span v-if="settingsBadge" class="settings-badge">{{ settingsBadge }}</span>
          </button>
        </div>
      </header>

      <div class="app-body" v-loading="loading">
        <!-- 移动端遮罩 -->
        <div v-if="mobileNav" class="nav-scrim" @click="mobileNav = false"></div>

        <!-- 侧栏 -->
        <aside class="sidebar" :class="{ 'is-open': mobileNav }" :style="{ '--sidebar-width': `${sidebarWidth}px` }">
          <div
            class="sidebar-resizer"
            role="separator"
            :aria-label="t('app.sidebar.resizeAria')"
            aria-orientation="vertical"
            :aria-valuemin="SIDEBAR_MIN_WIDTH"
            :aria-valuemax="SIDEBAR_MAX_WIDTH"
            :aria-valuenow="sidebarWidth"
            :title="t('app.sidebar.resizeTip')"
            tabindex="0"
            @pointerdown="onSidebarResizeStart"
            @dblclick="resetSidebarWidth"
            @keydown="onSidebarResizeKeydown"
          />
          <div class="sidebar-search">
            <el-input
              ref="searchInputRef"
              v-model="keyword"
              :placeholder="t('app.sidebar.search')"
              :aria-label="t('app.sidebar.search')"
              aria-keyshortcuts="/"
              clearable
            >
              <template #prefix
                ><el-icon><Search /></el-icon
              ></template>
            </el-input>
            <el-tooltip
              v-if="groupedApis.length"
              :content="allGroupsCollapsed ? t('common.expandAll') : t('common.collapseAll')"
              placement="top"
              :show-after="400"
            >
              <el-button
                class="nav-toggle-all"
                :aria-label="allGroupsCollapsed ? t('common.expandAll') : t('common.collapseAll')"
                @click="toggleAllGroups"
              >
                <svg class="nav-toggle-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path
                    v-if="allGroupsCollapsed"
                    d="M4 3H20C20.5523 3 21 3.44772 21 4V20C21 20.5523 20.5523 21 20 21H4C3.44772 21 3 20.5523 3 20V4C3 3.44772 3.44772 3 4 3ZM5 5V19H19V5H5ZM11 11V7H13V11H17V13H13V17H11V13H7V11H11Z"
                  />
                  <path
                    v-else
                    d="M4 3H20C20.5523 3 21 3.44772 21 4V20C21 20.5523 20.5523 21 20 21H4C3.44772 21 3 20.5523 3 20V4C3 3.44772 3.44772 3 4 3ZM5 5V19H19V5H5ZM7 11H17V13H7V11Z"
                  />
                </svg>
              </el-button>
            </el-tooltip>
          </div>
          <div v-if="isGatewayMode && gatewayServices.length > 1" class="service-row">
            <el-select v-model="selectedService" class="service-select">
              <el-option v-for="svc in gatewayServices" :key="svc" :label="svc" :value="svc" />
            </el-select>
          </div>

          <nav class="api-groups" :aria-label="t('app.sidebar.navAria')">
            <section v-for="group in groupedApis" :key="group.tag" class="api-group">
              <button class="group-header" :aria-expanded="!isTagCollapsed(group.tag)" @click="toggleTag(group.tag)">
                <el-icon class="collapse-icon" :class="{ collapsed: isTagCollapsed(group.tag) }"><ArrowDown /></el-icon>
                <span class="group-index">{{ group.index }}</span>
                <span class="group-name" :title="group.name">{{ group.name }}</span>
                <span class="group-count">{{ group.apis.length }}</span>
              </button>
              <div v-show="!isTagCollapsed(group.tag)" class="group-items">
                <template
                  v-for="entry in group.entries"
                  :key="entry.kind === 'api' ? entry.api.method + entry.api.path : 'subgroup:' + entry.name"
                >
                  <div v-if="entry.kind === 'subgroup'" class="subgroup">
                    <button
                      class="subgroup-header"
                      :aria-expanded="!isSubgroupCollapsed(group.tag, entry.name)"
                      @click="toggleSubgroup(group.tag, entry.name)"
                    >
                      <el-icon class="subgroup-icon" :class="{ collapsed: isSubgroupCollapsed(group.tag, entry.name) }"
                        ><ArrowDown
                      /></el-icon>
                      <span class="subgroup-name" :title="entry.name">{{ entry.name }}</span>
                      <span class="subgroup-count">{{ entry.apis.length }}</span>
                    </button>
                    <div v-show="!isSubgroupCollapsed(group.tag, entry.name)" class="subgroup-items">
                      <button
                        v-for="api in entry.apis"
                        :key="api.method + api.path"
                        type="button"
                        class="api-item"
                        :class="{ active: isActiveApi(api) }"
                        :aria-current="isActiveApi(api) ? 'page' : undefined"
                        :title="api.path"
                        @click="selectApi(api.method, api.path, api.operation)"
                      >
                        <span class="as-method as-method--xs" :class="'as-method--' + api.method.toLowerCase()">{{
                          api.method.toUpperCase()
                        }}</span>
                        <span class="api-item-text">
                          <span class="api-summary" v-html="highlightSummary(api)"></span>
                          <span class="api-item-path" v-html="highlightMatch(api.path)"></span>
                        </span>
                      </button>
                    </div>
                  </div>
                  <button
                    v-else
                    type="button"
                    class="api-item"
                    :class="{ active: isActiveApi(entry.api) }"
                    :aria-current="isActiveApi(entry.api) ? 'page' : undefined"
                    :title="entry.api.path"
                    @click="selectApi(entry.api.method, entry.api.path, entry.api.operation)"
                  >
                    <span class="as-method as-method--xs" :class="'as-method--' + entry.api.method.toLowerCase()">{{
                      entry.api.method.toUpperCase()
                    }}</span>
                    <span class="api-item-text">
                      <span class="api-summary" v-html="highlightSummary(entry.api)"></span>
                      <span class="api-item-path" v-html="highlightMatch(entry.api.path)"></span>
                    </span>
                  </button>
                </template>
              </div>
            </section>
            <div v-if="keyword && !groupedApis.length" class="sidebar-empty">
              <span>{{ t("app.sidebar.noMatch", { keyword }) }}</span>
              <button class="sidebar-empty-clear" @click="keyword = ''">{{ t("app.sidebar.clearSearch") }}</button>
            </div>
          </nav>

          <div class="sidebar-bottom">
            <button class="sidebar-settings" @click="openSettings('auth')">
              <el-icon><Lock /></el-icon>
              <span class="ss-label">{{ t("app.sidebar.globalAuth") }}</span>
              <span class="ss-state" :class="{ 'is-on': hasAnyAuth }">{{
                hasAnyAuth ? t("common.configured") : t("common.unconfigured")
              }}</span>
            </button>
          </div>
        </aside>

        <!-- 主区 -->
        <main ref="mainRef" class="main">
          <el-alert
            v-if="selectedFilteredBySearch"
            :title="t('app.sidebar.hiddenTip')"
            type="info"
            show-icon
            class="protocol-alert"
          >
            <template #default
              ><button type="button" class="search-reset" @click="keyword = ''">
                {{ t("app.sidebar.clearSearch") }}
              </button></template
            >
          </el-alert>
          <div v-if="error" class="error-panel">
            <el-result icon="error" :title="t('app.loadFailedTitle')" :sub-title="error">
              <template #extra
                ><el-button type="primary" @click="loadDoc">{{ t("common.reload") }}</el-button></template
              >
            </el-result>
          </div>

          <div v-else-if="selectedApi" class="main-inner">
            <ApiEndpoint
              :method="selectedApi.method"
              :path="selectedApi.path"
              :operation="selectedApi.operation"
              :doc="doc!"
              :group="currentGroup"
              :subgroup="currentSubgroup"
              @open-group="openGroup"
              @open-settings="openSettings"
              @export="exportCurrentApi"
            />
          </div>

          <div v-else-if="selectedGroup" class="main-inner">
            <div class="group-page">
              <button type="button" class="as-back group-back" @click="closeGroup">
                <span class="as-back-ico"
                  ><el-icon><ArrowLeft /></el-icon
                ></span>
                <span class="as-back-text">{{ t("app.allGroups") }}</span>
              </button>
              <div class="group-page-head">
                <h2 ref="groupTitleRef" class="group-page-title" tabindex="-1">
                  <span v-if="selectedGroup.index" class="home-group-index">{{ selectedGroup.index }}</span>{{
                    selectedGroup.name
                  }}
                </h2>
                <span class="home-group-count">{{ selectedGroup.apis.length }}</span>
              </div>
              <p v-if="tagDescriptions[selectedGroup.tag]" class="group-page-desc">
                {{ tagDescriptions[selectedGroup.tag] }}
              </p>
              <div class="group-page-list">
                <template
                  v-for="entry in selectedGroup.entries"
                  :key="entry.kind === 'api' ? entry.api.method + entry.api.path : 'subgroup:' + entry.name"
                >
                  <div v-if="entry.kind === 'subgroup'" class="group-page-subhead">
                    <span>{{ entry.name }}</span>
                    <span class="group-page-subcount">{{ entry.apis.length }}</span>
                  </div>
                  <button
                    v-for="api in entry.kind === 'api' ? [entry.api] : entry.apis"
                    :key="api.method + api.path"
                    type="button"
                    class="api-item"
                    :class="{ 'is-sub': entry.kind === 'subgroup' }"
                    :title="api.path"
                    @click="selectApi(api.method, api.path, api.operation)"
                  >
                    <span class="as-method as-method--xs" :class="'as-method--' + api.method.toLowerCase()">{{
                      api.method.toUpperCase()
                    }}</span>
                    <span class="api-item-text">
                      <span class="api-summary">{{ api.operation.summary || api.path }}</span>
                      <span class="api-item-path">{{ api.path }}</span>
                    </span>
                  </button>
                </template>
              </div>
            </div>
          </div>

          <div v-else-if="!loading && !error" ref="homeRef" class="home main-inner" tabindex="-1">
            <div class="home-hero">
              <div class="hero-glow"></div>
              <div class="hero-glow hero-glow--left"></div>

              <div class="hero-content">
                <div class="hero-main">
                  <h2 class="home-title">{{ doc?.info?.title || t("app.title") }}</h2>
                  <p v-if="doc?.info?.description" class="home-desc">{{ doc.info.description }}</p>
                  <div class="home-stats">
                    <div class="stat">
                      <b>{{ totalApiCount }}</b><span>{{ t("app.stat.apis") }}</span>
                    </div>
                    <div class="stat">
                      <b>{{ groupedApis.length }}</b><span>{{ t("app.stat.groups") }}</span>
                    </div>
                  </div>
                </div>
                <div class="hero-aside">
                  <div class="hero-spec">OpenAPI {{ oasVersion }}</div>
                  <button type="button" class="export-btn hero-export" @click="openExport({})">
                    <el-icon><Download /></el-icon>{{ t("app.export.tip") }}
                  </button>
                  <span class="hero-export-hint">{{ t("app.hero.exportHint") }}</span>
                </div>
              </div>
            </div>

            <div class="home-section-title">{{ t("app.home.groups") }}</div>
            <div class="home-groups">
              <div
                v-for="(group, i) in groupedApis"
                :key="group.tag"
                class="home-group"
                :style="{ animationDelay: Math.min(i * 0.05, 0.3) + 's' }"
              >
                <div class="home-group-head">
                  <span class="home-group-name">
                    <span v-if="group.index" class="home-group-index">{{ group.index }}</span>{{ group.name }}
                  </span>
                  <span class="home-group-count">{{ group.apis.length }}</span>
                </div>
                <div v-if="tagDescriptions[group.tag]" class="home-group-desc">{{ tagDescriptions[group.tag] }}</div>
                <ul class="home-group-list">
                  <li v-for="api in group.apis.slice(0, 2)" :key="api.method + api.path">
                    <button
                      type="button"
                      class="home-group-item"
                      :title="api.path"
                      @click="selectApi(api.method, api.path, api.operation)"
                    >
                      <span class="as-method as-method--xs" :class="'as-method--' + api.method.toLowerCase()">{{
                        api.method.toUpperCase()
                      }}</span>
                      <span class="preview-name">{{ api.operation.summary || api.path }}</span>
                    </button>
                  </li>
                </ul>
                <button type="button" class="home-group-more" @click="openGroup(group.tag)">
                  {{ t("app.home.viewAll", { count: group.apis.length }, group.apis.length)
                  }}<el-icon><Right /></el-icon>
                </button>
              </div>
            </div>
          </div>
          <ExportDialog
            v-model="exportVisible"
            :doc="doc"
            :groups="groupedApis"
            :base-url="exportBaseUrl"
            :scope="exportScope"
          />
        </main>
      </div>

      <GlobalSettings v-if="settingsMounted" ref="settingsRef" :schemes="securitySchemes" :doc="doc" />
      <OpenApiDialog v-if="openApiMounted" ref="openApiRef" :doc="doc" />
      <CopyFallbackDialog />

      <!-- 访问记录：右下角悬浮钮 + 向上弹出面板，点外部收起 -->
      <template v-if="recentEntries.length">
        <div v-if="recentOpen" class="recent-scrim" @click="closeRecent"></div>
        <div
          v-if="recentOpen"
          ref="recentPanelRef"
          class="recent-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('app.recent.title')"
          tabindex="-1"
          @keydown="onRecentKeydown"
        >
          <div class="recent-panel-head">
            <span>{{ t("app.recent.title") }}</span>
            <button class="recent-clear" @click="clearRecent">
              <el-icon><Delete /></el-icon>{{ t("app.recent.clearButton") }}
            </button>
          </div>
          <div class="recent-panel-list">
            <button
              v-for="it in recentEntries"
              :key="it.method + it.path"
              class="recent-row"
              :class="{ active: isActiveApi(it) }"
              :title="it.path"
              @click="goRecent(it)"
            >
              <span class="as-method as-method--xs" :class="'as-method--' + it.method.toLowerCase()">{{
                it.method.toUpperCase()
              }}</span>
              <span class="recent-row-text">
                <span class="recent-row-name">{{ it.operation.summary || it.path }}</span>
                <span class="recent-row-path">{{ it.path }}</span>
              </span>
            </button>
          </div>
        </div>
        <button
          class="recent-fab"
          :title="t('app.recent.title')"
          :aria-label="t('app.recent.title')"
          @click="toggleRecent"
        >
          <el-icon><Tickets /></el-icon>
          <span class="fab-badge">{{ recentEntries.length }}</span>
        </button>
      </template>
    </div>
  </el-config-provider>
</template>

<style scoped>
.app-shell {
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--as-bg-main);
  color: var(--as-text);
}
.app-shell.is-resizing {
  cursor: col-resize;
  user-select: none;
}
.app-shell.is-resizing * {
  cursor: col-resize;
}
.app-body {
  flex: 1;
  display: flex;
  overflow: hidden;
  position: relative;
}

/* ===== 顶栏 ===== */
.topbar {
  height: var(--as-header-h);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 16px;
  background: var(--as-bg);
  border-bottom: 1px solid var(--as-border-soft);
  z-index: 20;
}
.topbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.topbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.nav-toggle {
  display: none;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px 6px;
  background: transparent;
  border: none;
  border-radius: var(--as-radius);
  cursor: pointer;
  transition: background var(--as-duration);
}
.brand:hover {
  background: var(--as-hover);
}
.openapi-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px;
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-text-secondary);
  background: transparent;
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
  cursor: pointer;
  transition:
    color var(--as-duration),
    background var(--as-duration),
    border-color var(--as-duration);
}
.openapi-btn:hover {
  color: var(--as-primary);
  background: var(--as-primary-soft);
  border-color: color-mix(in srgb, var(--as-primary) 26%, transparent);
}
.openapi-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.openapi-btn .el-icon {
  font-size: 14px;
}
.openapi-caret {
  font-size: 11px !important;
  color: var(--as-text-tertiary);
}
/* 首屏骨架：高度与两行标题一致，文档返回后不产生上下位移 */
.brand-placeholder {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  height: 35px;
}
.brand-placeholder-line {
  display: block;
  background: var(--as-bg-inset);
  border-radius: var(--as-radius-sm);
  animation: brand-pulse 1.4s ease-in-out infinite;
}
.brand-placeholder-name {
  width: 92px;
  height: 13px;
}
.brand-placeholder-sub {
  width: 62px;
  height: 8px;
  border-radius: 3px;
  opacity: 0.7;
}
@keyframes brand-pulse {
  50% {
    opacity: 0.45;
  }
}
.brand-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  text-align: left;
}
.brand-name {
  font-family: var(--as-font-display);
  font-size: 16px;
  font-weight: 600;
  color: var(--as-text);
  letter-spacing: -0.01em;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.brand-sub {
  font-family: var(--as-font-mono);
  font-size: 11px;
  color: var(--as-text-tertiary);
  line-height: 1.4;
  white-space: nowrap;
}
.settings-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius);
  cursor: pointer;
  transition:
    color var(--as-duration),
    background var(--as-duration),
    border-color var(--as-duration);
}
.settings-btn:hover {
  color: var(--as-primary);
  background: var(--as-primary-soft);
  border-color: color-mix(in srgb, var(--as-primary) 26%, transparent);
}
.settings-badge {
  font-size: 10px;
  font-weight: 600;
  color: var(--as-on-primary);
  background: var(--as-primary);
  border-radius: var(--as-radius-pill);
  padding: 0 6px;
  line-height: 15px;
}

/* ===== 侧栏 ===== */
.sidebar {
  position: relative;
  width: var(--sidebar-width, var(--as-sidebar-w));
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--as-bg-sidebar);
  border-right: 1px solid var(--as-border-soft);
  overflow: visible;
}
.sidebar-resizer {
  position: absolute;
  top: 0;
  right: -5px;
  bottom: 0;
  z-index: 15;
  width: 10px;
  cursor: col-resize;
  touch-action: none;
}
.sidebar-resizer::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  background: transparent;
  border-radius: var(--as-radius-pill);
  transform: translateX(-50%);
  transition: background var(--as-duration);
}
.sidebar-resizer:hover::after,
.sidebar-resizer:focus-visible::after,
.app-shell.is-resizing .sidebar-resizer::after {
  background: var(--as-primary);
}
.sidebar-resizer:focus-visible {
  outline: none;
}
.sidebar-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 12px 12px;
}
.sidebar-search .el-input {
  flex: 1;
  min-width: 0;
}
.service-row {
  padding: 0 12px 10px;
}
.service-select {
  width: 100%;
}
.nav-toggle-all {
  width: 34px;
  height: 34px;
  padding: 0;
  flex-shrink: 0;
}
.nav-toggle-icon {
  width: 16px;
  height: 16px;
}
.api-groups {
  flex: 1;
  overflow-y: auto;
  padding: 4px 10px 16px;
}
.api-group {
  margin-bottom: 2px;
}
.api-group + .api-group {
  border-top: 1px solid var(--as-border-soft);
}
/* 分组头去卡片化：无底色无边框，仅在 hover 时轻微提亮 */
.group-header {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 11px 8px;
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  letter-spacing: 0;
  color: var(--as-text);
  background: var(--as-bg-sidebar);
  border: none;
  border-radius: var(--as-radius);
  cursor: pointer;
  user-select: none;
  text-align: left;
  transition: background var(--as-duration);
}
.group-header:hover {
  background: var(--as-hover);
}
.group-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 22px;
  font-family: var(--as-font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--as-text-tertiary);
}
.group-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.collapse-icon {
  font-size: 10px;
  color: var(--as-text-tertiary);
  transition: transform var(--as-duration);
  flex-shrink: 0;
}
.collapse-icon.collapsed {
  transform: rotate(-90deg);
}
.group-count {
  min-width: 18px;
  font-family: var(--as-font-mono);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: center;
  color: var(--as-text-tertiary);
  flex-shrink: 0;
}
.group-items {
  position: relative;
  padding: 1px 0 4px;
}
.group-items::before {
  content: "";
  position: absolute;
  left: 18px;
  top: 0;
  bottom: 8px;
  width: 1px;
  background: var(--as-border-soft);
}
.subgroup {
  position: relative;
  margin: 1px 0;
}
.subgroup-header {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: calc(100% - 24px);
  margin: 8px 6px 3px 18px;
  padding: 5px 8px;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 0;
  border-left: 2px solid var(--as-border);
  border-radius: 0 6px 6px 0;
  cursor: pointer;
  user-select: none;
  text-align: left;
  transition:
    background var(--as-duration),
    color var(--as-duration);
}
.subgroup-header:hover {
  color: var(--as-text);
  background: var(--as-hover);
}
.subgroup-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subgroup-icon {
  font-size: 9px;
  flex-shrink: 0;
  color: var(--as-text-tertiary);
  transition: transform var(--as-duration);
}
.subgroup-icon.collapsed {
  transform: rotate(-90deg);
}
.subgroup-count {
  min-width: 18px;
  padding: 0 5px;
  font-family: var(--as-font-mono);
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  text-align: center;
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-pill);
  flex-shrink: 0;
}
.subgroup-items {
  margin-left: 24px;
  padding: 2px 0 4px 6px;
  border-left: 1px solid var(--as-border-soft);
}
.group-items > .api-item {
  width: calc(100% - 24px);
  margin-left: 24px;
}
.group-items > .api-item::after {
  content: "";
  position: absolute;
  left: -6px;
  top: 50%;
  width: 6px;
  height: 1px;
  background: var(--as-border-soft);
}
.api-item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  font: inherit;
  color: inherit;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--as-radius);
  cursor: pointer;
  transition: background var(--as-duration);
}
.api-item::before {
  content: "";
  position: absolute;
  left: 2px;
  top: 6px;
  bottom: 6px;
  width: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background var(--as-duration);
}
.api-item:hover {
  background: var(--as-hover);
}
.api-item.active {
  background: var(--as-primary-soft);
}
.api-item.active::before {
  background: var(--as-primary);
}
.api-item .as-method {
  width: 46px;
  min-width: 46px;
  padding: 0 4px;
  margin-top: 1px;
}
.api-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.api-summary {
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--as-text);
}
.api-item.active .api-summary {
  color: var(--as-primary);
  font-weight: 600;
}
.api-item-path {
  font-family: var(--as-font-mono);
  font-size: 11px;
  line-height: 1.35;
  color: var(--as-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.as-method--xs {
  min-width: 40px;
  height: 18px;
  font-size: 10px;
  padding: 0 5px;
}
/* 最近访问：FAB 悬浮钮 + 弹出面板，收起时仅右下角小圆钮 */
.recent-fab {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  color: var(--as-text-secondary);
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: 50%;
  box-shadow: var(--as-shadow-pop);
  cursor: pointer;
  transition:
    color var(--as-duration),
    border-color var(--as-duration),
    transform var(--as-duration);
}
.recent-fab:hover {
  color: var(--as-primary);
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
  transform: translateY(-1px);
}
.recent-fab .el-icon {
  font-size: 17px;
}
.fab-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 16px;
  color: var(--as-on-primary);
  background: var(--as-primary);
  border-radius: var(--as-radius-pill);
  padding: 0 4px;
}
.recent-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: transparent;
}
.recent-panel {
  position: fixed;
  right: 16px;
  bottom: 64px;
  z-index: 41;
  display: flex;
  flex-direction: column;
  width: min(380px, calc(100vw - 32px));
  max-height: min(420px, 60vh);
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: 12px;
  box-shadow: var(--as-shadow-pop);
  overflow: hidden;
}
.recent-panel:focus {
  outline: none;
}
.recent-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  padding: 10px 14px;
  border-bottom: 1px solid var(--as-border-soft);
  font-size: var(--as-fs-secondary);
  font-weight: 600;
  color: var(--as-text);
}
.recent-clear {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-text-tertiary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 3px 8px;
  border-radius: 6px;
  transition:
    color var(--as-duration),
    background var(--as-duration);
}
.recent-clear:hover {
  color: var(--as-danger-text);
  background: var(--as-danger-bg);
}
.recent-panel-list {
  overflow-y: auto;
  padding: 6px;
}
.recent-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  transition: background var(--as-duration);
}
.recent-row:hover {
  background: var(--as-hover);
}
.recent-row.active {
  background: var(--as-primary-soft);
}
.recent-row-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.recent-row-name {
  font-size: var(--as-fs-secondary);
  color: var(--as-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recent-row-path {
  font-family: var(--as-font-mono);
  font-size: 11px;
  color: var(--as-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sidebar-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 32px 12px;
  text-align: center;
  font-size: var(--as-fs-secondary);
  color: var(--as-text-tertiary);
}
.sidebar-empty-clear {
  font-size: var(--as-fs-aux);
  font-weight: 500;
  color: var(--as-primary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 3px 10px;
  border-radius: 6px;
  transition: background var(--as-duration);
}
.sidebar-empty-clear:hover {
  background: var(--as-primary-soft);
}
.api-summary :deep(mark),
.api-item-path :deep(mark) {
  background: transparent;
  color: var(--as-primary);
  font-weight: 600;
}
.sidebar-bottom {
  flex-shrink: 0;
  border-top: 1px solid var(--as-border-soft);
  background: var(--as-bg-sidebar);
}
.sidebar-settings {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 10px 16px;
  font-size: var(--as-fs-secondary);
  color: var(--as-text-secondary);
  background: transparent;
  border: none;
  cursor: pointer;
  text-align: left;
  transition: background var(--as-duration);
}
.sidebar-settings:hover {
  background: var(--as-hover);
}
.ss-label {
  flex: 1;
}
.ss-state {
  font-size: var(--as-fs-aux);
  color: var(--as-text-tertiary);
  background: var(--as-bg-subtle);
  border-radius: var(--as-radius-pill);
  padding: 0 8px;
  line-height: 18px;
}
.ss-state.is-on {
  color: var(--as-success-text);
  background: var(--as-success-bg);
}

/* ===== 主区 ===== */
.main {
  flex: 1;
  overflow-y: auto;
  padding: var(--as-page-padding) var(--as-page-padding) 64px;
  background: var(--as-bg-main);
}
/* 接口详情与分组详情保持适中正文宽度，避免长行难读 */
.main-inner {
  max-width: 1080px;
  margin: 0 auto;
}
/* 首页单独放宽：三列分组卡拥有更舒展的横向空间 */
.main-inner.home {
  max-width: var(--as-home-max-w);
}
.protocol-alert {
  margin-bottom: 16px;
  max-width: 1080px;
  margin-left: auto;
  margin-right: auto;
}
.search-reset {
  padding: 0;
  font: inherit;
  font-weight: 500;
  color: var(--as-primary);
  background: transparent;
  border: none;
  cursor: pointer;
}
.error-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
}
@media (min-width: 1600px) {
  .main {
    padding: 28px 28px 64px;
  }
}

/* ===== 首页：标题与操作左右分区，分组卡保持紧凑 ===== */
.home-hero {
  position: relative;
  overflow: hidden;
  border-radius: var(--as-radius-lg);
  padding: 28px 30px;
  margin-bottom: var(--as-gap);
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  box-shadow: var(--as-shadow-sm);
  animation: as-rise 0.4s var(--as-ease) backwards;
}
.home-hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(var(--as-grid-line) 1px, transparent 1px),
    linear-gradient(90deg, var(--as-grid-line) 1px, transparent 1px);
  background-size: 28px 28px;
  -webkit-mask-image:
    radial-gradient(120% 120% at 100% 0%, #000 0%, transparent 62%),
    radial-gradient(80% 90% at 0% 100%, #000 0%, transparent 70%);
  mask-image:
    radial-gradient(120% 120% at 100% 0%, #000 0%, transparent 62%),
    radial-gradient(80% 90% at 0% 100%, #000 0%, transparent 70%);
  pointer-events: none;
}
.hero-glow {
  position: absolute;
  top: -80px;
  right: -60px;
  width: 320px;
  height: 320px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--as-hero-glow), transparent 68%);
  pointer-events: none;
}
.hero-glow--left {
  top: auto;
  right: auto;
  bottom: 0;
  left: 0;
  width: 360px;
  height: 150px;
  border-radius: 0;
  background: radial-gradient(
    ellipse 360px 150px at 0% 100%,
    color-mix(in srgb, var(--as-primary) 20%, transparent),
    transparent 72%
  );
}

.hero-content {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
}
.hero-main {
  flex: 1;
  min-width: 0;
}
.hero-aside {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  flex-shrink: 0;
  width: 220px;
  padding-left: 28px;
  border-left: 1px solid var(--as-border-soft);
}
.hero-spec {
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-text-secondary);
  margin-bottom: 14px;
}
.hero-export-hint {
  margin-top: 10px;
  font-size: var(--as-fs-aux);
  line-height: 1.5;
  color: var(--as-text-tertiary);
  text-align: right;
}
.home-title {
  font-family: var(--as-font-display);
  font-size: var(--as-fs-hero-title);
  font-weight: 600;
  margin: 0 0 10px;
  letter-spacing: -0.02em;
  line-height: 1.3;
  color: var(--as-text);
}
.home-desc {
  font-size: var(--as-fs-body);
  line-height: 1.7;
  color: var(--as-text-secondary);
  margin: 0 0 20px;
  max-width: 720px;
  white-space: pre-wrap;
}
.home-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 32px;
}
.stat {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.stat b {
  font-family: var(--as-font-display);
  font-size: var(--as-fs-hero-stat);
  font-weight: 600;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--as-text);
}
.stat span {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-tertiary);
}
.group-page-tools {
  margin-top: 12px;
}
.export-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 36px;
  padding: 0 16px;
  font: inherit;
  font-size: var(--as-fs-secondary);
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
.export-btn:hover {
  color: var(--as-primary);
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
  background: var(--as-hover);
}
.home-section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--as-fs-card-title);
  font-weight: 600;
  color: var(--as-text);
  margin-bottom: 14px;
  letter-spacing: -0.01em;
  animation: as-rise 0.4s var(--as-ease) 0.05s backwards;
}
/* 同行卡片等高，所有分组以两条接口预览 + 查看全部作为统一入口 */
.home-groups {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: var(--as-gap);
  align-items: stretch;
}
.home-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
  padding: 20px;
  box-shadow: var(--as-shadow-sm);
  transition:
    border-color var(--as-duration),
    box-shadow var(--as-duration);
  animation: as-rise 0.4s var(--as-ease) backwards;
}
.home-group:hover {
  border-color: color-mix(in srgb, var(--as-primary) 40%, transparent);
  box-shadow: var(--as-shadow-hover);
}
.home-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.home-group-name {
  min-width: 0;
  font-size: var(--as-fs-card-title);
  font-weight: 600;
  color: var(--as-text);
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.home-group-index {
  margin-right: 6px;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-tertiary);
}
.home-group-count {
  flex-shrink: 0;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--as-primary);
  background: var(--as-primary-soft);
  border-radius: var(--as-radius-pill);
  padding: 0 10px;
  line-height: 22px;
}
.home-group-desc {
  font-size: var(--as-fs-secondary);
  color: var(--as-text-tertiary);
  margin-top: 6px;
  line-height: 1.6;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.home-group-list {
  list-style: none;
  margin: 12px -6px 12px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.home-group-list li {
  min-width: 0;
}
.home-group-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 3px 6px;
  font: inherit;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  transition: background var(--as-duration);
}
.home-group-item:hover {
  background: var(--as-hover);
}
.home-group-item:focus-visible {
  outline: 2px solid var(--as-primary);
  outline-offset: -2px;
}
.home-group-item:hover .preview-name {
  color: var(--as-text);
}
.preview-name {
  min-width: 0;
  font-size: var(--as-fs-body);
  color: var(--as-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--as-duration);
}
.home-group-more {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin-top: auto;
  padding: 12px 0 0;
  font-family: inherit;
  font-size: var(--as-fs-secondary);
  font-weight: 500;
  color: var(--as-primary);
  background: transparent;
  border: none;
  border-top: 1px solid var(--as-border-soft);
  cursor: pointer;
}
.home-group-more .el-icon {
  flex-shrink: 0;
  transition: transform var(--as-duration);
}
.home-group-more:hover .el-icon {
  transform: translateX(2px);
}

/* 分组详情：返回入口 + 分组信息 + 全部接口 */
.group-page {
  max-width: 880px;
}
.group-back {
  margin-bottom: 16px;
}
.group-page-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.group-page-title {
  margin: 0;
  font-size: var(--as-fs-page-title);
  font-weight: 600;
  color: var(--as-text);
  letter-spacing: -0.02em;
}
.group-page-desc {
  margin: 8px 0 0;
  font-size: var(--as-fs-secondary);
  line-height: 1.7;
  color: var(--as-text-tertiary);
}
.group-page-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 20px;
  padding: 10px;
  background: var(--as-bg);
  border: 1px solid var(--as-border);
  border-radius: var(--as-radius-lg);
  box-shadow: var(--as-shadow-sm);
}
.group-page-subhead {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 16px 0 4px;
  padding: 1px 8px;
  font-size: var(--as-fs-aux);
  font-weight: 600;
  color: var(--as-text-secondary);
  border-left: 2px solid var(--as-primary-soft-2);
}
.group-page-subhead:first-child {
  margin-top: 0;
}
.group-page-subcount {
  color: var(--as-text-tertiary);
  font-variant-numeric: tabular-nums;
}
.group-page-list .api-item.is-sub {
  width: calc(100% - 14px);
  margin-left: 14px;
}
.group-page-title:focus,
.home:focus {
  outline: none;
}

.nav-scrim {
  display: none;
}
@media (max-width: 1100px) {
  .hero-content {
    align-items: flex-start;
    gap: 24px;
  }
  .hero-aside {
    width: 190px;
    padding-left: 20px;
  }
}
@media (max-width: 900px) {
  .nav-toggle {
    display: inline-flex;
  }
  .sidebar {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 30;
    width: min(var(--sidebar-width, var(--as-sidebar-w)), 84vw);
    transform: translateX(-100%);
    transition: transform 0.24s ease;
    box-shadow: var(--as-shadow-pop);
  }
  .sidebar.is-open {
    transform: translateX(0);
  }
  .sidebar-resizer {
    display: none;
  }
  .nav-scrim {
    display: block;
    position: absolute;
    inset: 0;
    z-index: 25;
    background: var(--as-scrim);
  }
  .main {
    padding: 20px 16px 56px;
  }
  .settings-label {
    display: none;
  }
  .settings-btn {
    padding: 0 9px;
  }
  .openapi-label {
    display: none;
  }
  .openapi-btn {
    padding: 0 8px;
  }
  .home-hero {
    padding: 24px 20px;
  }
  .hero-content {
    flex-direction: column;
    gap: 20px;
  }
  .hero-aside {
    width: 100%;
    padding: 16px 0 0;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 10px 16px;
    border-left: 0;
    border-top: 1px solid var(--as-border-soft);
  }
  .hero-spec {
    margin: 0;
  }
  .hero-export-hint {
    margin: 0;
    text-align: left;
  }
  .home-title {
    font-size: 24px;
  }
  .home-desc {
    font-size: var(--as-fs-secondary);
  }
  .stat b {
    font-size: 24px;
  }
  .home-group-item {
    min-height: 38px;
  }
  .group-page-list .api-item {
    padding: 10px 8px;
  }
}

/* 顶部操作按钮占满宽度时只保留图标，避免品牌名被挤成单个字符 */
@media (max-width: 560px) {
  .brand-text {
    display: none;
  }
}
</style>
