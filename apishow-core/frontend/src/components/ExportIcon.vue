<script setup lang="ts">
/**
 * 导出图标：渲染本地 SVG，颜色跟随 currentColor
 */
import icon from "../assets/icons/export.svg?raw";

withDefaults(defineProps<{ size?: string }>(), { size: "1em" });
</script>

<template>
  <span class="export-icon" :style="{ fontSize: size }" aria-hidden="true" v-html="icon"></span>
</template>

<style scoped>
.export-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.export-icon :deep(svg) {
  width: 1em;
  height: 1em;
  fill: currentColor;
}
</style>
