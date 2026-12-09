package tech.youlai.apishow.spring.gateway.controller;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * OpenAPI document merging
 */
class GatewayDocMergerTest {

    @Test
    void emptyDocumentsProduceValidEmptyDocument() {
        Map<String, Object> merged = GatewayDocMerger.merge(Map.of());

        assertThat(merged.get("openapi")).isEqualTo("3.1.0");
        assertThat((Map<?, ?>) merged.get("paths")).isEmpty();
        assertThat(merged).doesNotContainKey("info");
    }

    @Test
    @SuppressWarnings("unchecked")
    void prefixesPathsAndMergesTagsAndSchemas() {
        Map<String, Map<String, Object>> documents = new LinkedHashMap<>();
        documents.put("alpha", doc("3.1.0", "/users", "users", "User"));
        documents.put("beta", doc("3.0.3", "/users", "users", "Order"));

        Map<String, Object> merged = GatewayDocMerger.merge(documents);
        Map<String, Object> paths = (Map<String, Object>) merged.get("paths");
        Map<String, Object> schemas = (Map<String, Object>) ((Map<String, Object>) merged.get("components")).get("schemas");
        List<Map<String, Object>> tags = (List<Map<String, Object>>) merged.get("tags");

        assertThat(merged.get("openapi")).isEqualTo("3.1.0");
        assertThat((Map<String, Object>) merged.get("info")).containsEntry("title", "alpha");
        assertThat(paths).containsKeys("/alpha/users", "/beta/users");
        assertThat(tags).hasSize(1);
        assertThat(schemas).containsOnlyKeys("Shared").containsEntry("Shared", "Order");
    }

    private static Map<String, Object> doc(String version, String path, String tag, String schema) {
        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("openapi", version);
        doc.put("info", Map.of("title", version.equals("3.1.0") ? "alpha" : "beta"));
        doc.put("paths", Map.of(path, Map.of("get", Map.of())));
        doc.put("tags", List.of(Map.of("name", tag)));
        doc.put("components", Map.of("schemas", Map.of("Shared", schema)));
        return doc;
    }
}
