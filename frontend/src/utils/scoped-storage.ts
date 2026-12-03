export interface ScopeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 网关存储统一使用服务名作用域；特殊字符不参与键名拼接。 */
export function scopedKey(prefix: string, scope: string): string {
  return `${prefix}:${encodeURIComponent(scope)}`;
}

export function readScoped(store: ScopeStore, prefix: string, scope: string): string | null {
  return store.getItem(scopedKey(prefix, scope));
}

export function writeScoped(store: ScopeStore, prefix: string, scope: string, value: string): void {
  store.setItem(scopedKey(prefix, scope), value);
}

export function removeScoped(store: ScopeStore, prefix: string, scope: string): void {
  store.removeItem(scopedKey(prefix, scope));
}

/**
 * 首次进入网关模式时将现有单服务配置迁移到首个服务。
 * 已存在目标配置则不覆盖；其他服务不复用此凭据或 Base URL。
 */
export function adoptLegacyScope(
  store: ScopeStore,
  prefix: string,
  scope: string,
  legacyKey: string
): void {
  if (readScoped(store, prefix, scope) !== null) return;
  const legacy = store.getItem(legacyKey);
  if (legacy !== null) writeScoped(store, prefix, scope, legacy);
}
