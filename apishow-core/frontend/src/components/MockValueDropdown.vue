<script setup lang="ts">
/**
 * 示例值生成器面板：按分类选择数据生成器并插入值
 */
import { computed, nextTick, ref } from "vue";
import { MagicStick, Search, Refresh } from "@element-plus/icons-vue";
import { mockCategories, findMockValue } from "../utils/mock-values";

const modelValue = defineModel<string>({ default: "" });
const visible = ref(false);
const keyword = ref("");
const expression = ref("");
const expanded = ref<string[]>([mockCategories[0].name]);
const searchRef = ref<HTMLInputElement>();

const filteredCategories = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  if (!text) return mockCategories;
  return mockCategories
    .map((category) => ({
      ...category,
      items: category.items.filter((item) => item.label.toLowerCase().includes(text) || category.name.toLowerCase().includes(text)),
    }))
    .filter((category) => category.items.length);
});

/**
 * 打开面板并聚焦搜索框
 */
async function openPanel() {
  visible.value = true;
  await nextTick();
  searchRef.value?.focus();
}

/**
 * 选择生成项，生成表达式预览
 */
function selectItem(label: string) {
  const item = findMockValue(label);
  if (item) expression.value = item.generate();
}

const lastSelected = ref("");

/**
 * 重新生成当前表达式
 */
function regenerate() {
  const item = lastSelected.value ? findMockValue(lastSelected.value) : undefined;
  if (item) expression.value = item.generate();
}

/**
 * 记录选中项并生成值
 */
function choose(label: string) {
  lastSelected.value = label;
  selectItem(label);
}

/**
 * 插入表达式到输入框并关闭面板
 */
function insert() {
  modelValue.value = expression.value;
  visible.value = false;
}
</script>

<template>
  <el-popover v-model:visible="visible" trigger="click" placement="bottom-end" :width="340" popper-class="mock-popover" @show="openPanel">
    <template #reference>
      <button class="mock-trigger" title="插入示例值" aria-label="插入示例值">
        <el-icon><MagicStick /></el-icon>
      </button>
    </template>

    <div class="mock-panel">
      <div class="mock-head">
        <span class="mock-title">数据生成器</span>
        <button class="mock-close" aria-label="关闭" @click="visible = false">×</button>
      </div>

      <el-input ref="searchRef" v-model="keyword" class="mock-search" placeholder="选择一个类型或函数" clearable>
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>

      <div class="mock-categories">
        <div v-for="category in filteredCategories" :key="category.name" class="mock-category">
          <button class="mock-category-head" @click="expanded = expanded.includes(category.name) ? expanded.filter((n) => n !== category.name) : [...expanded, category.name]">
            <span class="mock-caret" :class="{ open: expanded.includes(category.name) }">›</span>
            <span class="mock-category-name">{{ category.name }}</span>
            <span class="mock-category-type">{{ category.type }}</span>
          </button>
          <div v-if="expanded.includes(category.name)" class="mock-items">
            <button v-for="item in category.items" :key="item.label" class="mock-item" @click="choose(item.label)">
              {{ item.label }}
            </button>
          </div>
        </div>
        <div v-if="!filteredCategories.length" class="mock-empty">无匹配的类型</div>
      </div>

      <div class="mock-expression">
        <div class="mock-expression-label">表达式</div>
        <div class="mock-expression-row">
          <el-input v-model="expression" class="mock-expression-input" placeholder="选择一个类型或函数" />
          <el-button class="mock-refresh" title="重新生成" :disabled="!lastSelected" @click="regenerate">
            <el-icon><Refresh /></el-icon>
          </el-button>
        </div>
        <el-button type="primary" class="mock-insert" :disabled="!expression" @click="insert">插入</el-button>
      </div>
    </div>
  </el-popover>
</template>

<style scoped>
.mock-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  padding: 0;
  font-size: 13px;
  color: var(--ad-text-tertiary);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--ad-radius);
  cursor: pointer;
  transition: color var(--ad-duration), background var(--ad-duration), border-color var(--ad-duration);
}
.mock-trigger:hover {
  color: var(--ad-primary);
  background: var(--ad-primary-soft);
  border-color: color-mix(in srgb, var(--ad-primary) 30%, transparent);
}
.mock-panel { display: flex; flex-direction: column; gap: 10px; }
.mock-head { display: flex; align-items: center; justify-content: space-between; }
.mock-title { font-size: 14px; font-weight: 600; color: var(--ad-text); }
.mock-close { padding: 0 4px; font-size: 18px; line-height: 1; color: var(--ad-text-tertiary); background: transparent; border: none; cursor: pointer; }
.mock-close:hover { color: var(--ad-text); }
.mock-search { font-size: 12px; }
.mock-categories { max-height: 300px; overflow-y: auto; border: 1px solid var(--ad-border-soft); border-radius: var(--ad-radius); }
.mock-category + .mock-category { border-top: 1px solid var(--ad-border-soft); }
.mock-category-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 8px 10px; text-align: left; background: transparent; border: none; cursor: pointer; }
.mock-category-head:hover { background: var(--ad-hover); }
.mock-caret { flex-shrink: 0; font-size: 16px; color: var(--ad-text-tertiary); transition: transform var(--ad-duration); }
.mock-caret.open { transform: rotate(90deg); }
.mock-category-name { flex: 1; font-size: 12px; color: var(--ad-text); }
.mock-category-type { font-size: 11px; color: var(--ad-text-tertiary); }
.mock-items { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; padding: 2px 10px 8px 24px; }
.mock-item { padding: 5px 9px; text-align: center; font-size: 11px; color: var(--ad-text-secondary); background: var(--ad-bg-subtle); border: 1px solid var(--ad-border-soft); border-radius: var(--ad-radius); cursor: pointer; }
.mock-item:hover { color: var(--ad-primary); border-color: var(--ad-primary); }
.mock-empty { padding: 16px; text-align: center; font-size: 12px; color: var(--ad-text-tertiary); }
.mock-expression { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid var(--ad-border-soft); }
.mock-expression-label { font-size: 11px; font-weight: 600; color: var(--ad-text-tertiary); }
.mock-expression-row { display: flex; gap: 6px; }
.mock-expression-input { flex: 1; font-size: 12px; }
.mock-refresh { flex-shrink: 0; }
.mock-insert { width: 100%; }
</style>
