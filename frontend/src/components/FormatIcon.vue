<script setup lang="ts">
/**
 * 导出格式图标：按类型渲染 Word 或 Markdown 的本地 SVG
 */
import word from "../assets/icons/word.svg?raw";
import markdown from "../assets/icons/markdown.svg?raw";

defineProps<{ type: "word" | "markdown" }>();
const sources = { word, markdown };
</script>

<template>
  <span class="format-icon" aria-hidden="true" v-html="sources[type]"></span>
</template>

<style scoped>
.format-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.format-icon :deep(svg) {
  width: 1em;
  height: 1em;
  fill: currentColor;
}
</style>
