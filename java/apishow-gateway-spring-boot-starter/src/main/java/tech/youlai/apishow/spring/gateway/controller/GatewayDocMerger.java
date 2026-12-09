package tech.youlai.apishow.spring.gateway.controller;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Merges OpenAPI documents from multiple services.
 */
final class GatewayDocMerger {

    private GatewayDocMerger() {
    }

    /**
     * Merges documents keyed by service name.
     *
     * <p>Paths are prefixed with {@code /<serviceName>} to avoid collisions. Tags are de-duplicated
     * by name, schemas with the same name are overwritten by later services, and {@code openapi}
     * and {@code info} come from the first document.</p>
     *
     * @param documents documents keyed by service name, in aggregation order
     * @return one OpenAPI document
     */
    @SuppressWarnings("unchecked")
    static Map<String, Object> merge(Map<String, Map<String, Object>> documents) {
        Map<String, Object> merged = new LinkedHashMap<>();
        Map<String, Object> mergedPaths = new LinkedHashMap<>();
        Map<String, Object> mergedTags = new LinkedHashMap<>();
        Map<String, Object> mergedSchemas = new LinkedHashMap<>();

        for (Map.Entry<String, Map<String, Object>> entry : documents.entrySet()) {
            Map<String, Object> doc = entry.getValue();
            if (doc == null || doc.isEmpty()) {
                continue;
            }

            if (!merged.containsKey("openapi") && doc.get("openapi") instanceof String openapi) {
                merged.put("openapi", openapi);
            }
            if (!merged.containsKey("info") && doc.containsKey("info")) {
                merged.put("info", doc.get("info"));
            }

            String serviceName = entry.getKey();
            Map<String, Object> paths = (Map<String, Object>) doc.getOrDefault("paths", Collections.emptyMap());
            for (Map.Entry<String, Object> pathEntry : paths.entrySet()) {
                mergedPaths.put("/" + serviceName + pathEntry.getKey(), pathEntry.getValue());
            }

            List<Map<String, Object>> tags = (List<Map<String, Object>>) doc.getOrDefault("tags", Collections.emptyList());
            for (Map<String, Object> tag : tags) {
                if (tag.get("name") instanceof String name) {
                    mergedTags.putIfAbsent(name, tag);
                }
            }

            Map<String, Object> components = (Map<String, Object>) doc.get("components");
            if (components != null) {
                Map<String, Object> schemas = (Map<String, Object>) components.get("schemas");
                if (schemas != null) {
                    mergedSchemas.putAll(schemas);
                }
            }
        }

        merged.putIfAbsent("openapi", "3.1.0");
        merged.put("paths", mergedPaths);
        if (!mergedTags.isEmpty()) {
            merged.put("tags", new ArrayList<>(mergedTags.values()));
        }
        if (!mergedSchemas.isEmpty()) {
            Map<String, Object> components = new LinkedHashMap<>();
            components.put("schemas", mergedSchemas);
            merged.put("components", components);
        }
        return merged;
    }
}
