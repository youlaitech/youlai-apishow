package tech.youlai.apishow.spring.gateway.properties;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.ArrayList;
import java.util.List;

/**
 * Gateway documentation aggregation properties.
 *
 * <p>Configure under the {@code apishow.gateway} prefix in application.yml:</p>
 * <pre>
 * apishow:
 *   gateway:
 *     services:
 *       - system-service
 *       - order-service
 *     api-docs-path: /v3/api-docs
 * </pre>
 *
 * @author youlai
 * @since 0.4.0
 */
@Data
@ConfigurationProperties(prefix = "apishow.gateway")
public class ApishowGatewayProperties {

    /**
     * Services whose OpenAPI documents are aggregated; each name matches a Gateway route serviceId
     */
    private List<String> services = new ArrayList<>();

    /**
     * OpenAPI endpoint path on each service, default /v3/api-docs
     */
    private String apiDocsPath = "/v3/api-docs";
}
