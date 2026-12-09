<script setup lang="ts">
/**
 * 手动复制兜底弹窗：宿主环境禁止写入剪贴板时，
 * 展示已全选的文本供用户 Ctrl+C / ⌘C 复制。
 */
import { nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { fallbackVisible, fallbackText } from "@/utils/copy";

const { t } = useI18n();
const textareaRef = ref<HTMLTextAreaElement>();

watch(fallbackVisible, async (visible) => {
  if (visible) {
    await nextTick();
    textareaRef.value?.focus();
    textareaRef.value?.select();
  }
});
</script>

<template>
  <el-dialog v-model="fallbackVisible" :title="t('cf.title')" width="640px" top="10vh" append-to-body class="cf-dialog">
    <i18n-t keypath="cf.blocked" tag="p" scope="global" class="cf-tip">
      <template #ctrl><kbd>Ctrl</kbd></template>
      <template #copy><kbd>C</kbd></template>
      <template #cmd><kbd>⌘</kbd></template>
      <template #copyMac><kbd>C</kbd></template>
    </i18n-t>
    <textarea
      ref="textareaRef"
      class="cf-area"
      readonly
      :value="fallbackText"
      @focus="($event.target as HTMLTextAreaElement).select()"
    ></textarea>
    <template #footer>
      <el-button type="primary" @click="fallbackVisible = false">{{ t("common.close") }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.cf-tip {
  margin: 0 0 12px;
  font-size: var(--as-fs-secondary);
  line-height: 1.7;
  color: var(--as-text-secondary);
}
.cf-tip kbd {
  display: inline-block;
  padding: 0 5px;
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  color: var(--as-text-secondary);
  background: var(--as-bg-subtle);
  border: 1px solid var(--as-border-strong);
  border-bottom-width: 2px;
  border-radius: var(--as-radius-sm);
}
.cf-area {
  display: block;
  width: 100%;
  height: 280px;
  padding: 14px 16px;
  box-sizing: border-box;
  background: var(--as-bg-code);
  color: var(--as-text);
  border: 1px solid var(--as-border-soft);
  border-radius: var(--as-radius);
  font-family: var(--as-font-mono);
  font-size: var(--as-fs-aux);
  line-height: 1.7;
  resize: vertical;
  outline: none;
  transition:
    border-color var(--as-duration),
    box-shadow var(--as-duration);
}
.cf-area:focus {
  border-color: var(--as-primary);
  box-shadow:
    0 0 0 1px var(--as-primary) inset,
    0 0 0 3px var(--as-primary-soft) inset;
}
</style>
