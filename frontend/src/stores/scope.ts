import { ref } from "vue";
import { scopedKey } from "../utils/scoped-storage";

/** 当前文档作用域：单体保持旧键，网关由 App 在确认服务后切换。 */
export const storageScope = ref("");

export function scopedStorageKey(base: string): string {
  return storageScope.value ? scopedKey(base, storageScope.value) : base;
}

export function getScopedItem(base: string): string | null {
  try {
    return localStorage.getItem(scopedStorageKey(base));
  } catch {
    return null;
  }
}

export function setScopedItem(base: string, value: string): void {
  try {
    localStorage.setItem(scopedStorageKey(base), value);
  } catch {
    // 存储不可用时保持内存状态
  }
}

export function removeScopedItem(base: string): void {
  try {
    localStorage.removeItem(scopedStorageKey(base));
  } catch {
    // 忽略存储异常
  }
}
