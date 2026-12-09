package tech.youlai.apishow.spring.gateway.controller;

import tech.youlai.apishow.spring.gateway.properties.ApishowGatewayProperties;
import io.swagger.v3.oas.annotations.Hidden;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Gateway document aggregation controller.
 *
 * <p>Exposes three endpoints:</p>
 * <ul>
 *   <li>{@code GET /v3/api-docs/swagger-config} — service list for the UI switcher</li>
 *   <li>{@code GET /v3/api-docs/{serviceName}} — raw OpenAPI document of one service</li>
 *   <li>{@code GET /v3/api-docs/aggregate} — all service documents merged into one</li>
 * </ul>
 *
 * <p>{@link Hidden} keeps these UI endpoints out of the OpenAPI document. {@link GatewayDocMerger}
 * defines the merge rules.</p>
 *
 * <p>Documents are fetched from {@code lb://service-name} using the gateway's load balancer.</p>
 *
 * @author youlai
 * @since 0.4.0
 */
@Slf4j
@Hidden
@RestController
public class GatewayDocController {

    private static final ParameterizedTypeReference<Map<String, Object>> DOC_TYPE =
            new ParameterizedTypeReference<>() {};

    private final ApishowGatewayProperties properties;
    private final WebClient webClient;

    public GatewayDocController(ApishowGatewayProperties properties,
                                @Qualifier("apishowWebClientBuilder") WebClient.Builder webClientBuilder) {
        this.properties = properties;
        this.webClient = webClientBuilder.build();
    }

    /**
     * Returns the service list in the springdoc swagger-config shape.
     */
    @GetMapping(value = "/v3/api-docs/swagger-config", produces = MediaType.APPLICATION_JSON_VALUE)
    public Mono<Map<String, Object>> swaggerConfig() {
        List<Map<String, String>> urls = new ArrayList<>();
        for (String service : properties.getServices()) {
            Map<String, String> url = new LinkedHashMap<>();
            url.put("name", service);
            url.put("url", "/v3/api-docs/" + service);
            urls.add(url);
        }

        Map<String, Object> config = new LinkedHashMap<>();
        config.put("configUrl", "/v3/api-docs/swagger-config");
        config.put("urls", urls);
        return Mono.just(config);
    }

    /**
     * Fetches the OpenAPI document of one service.
     *
     * @param serviceName service name resolved by Spring Cloud LoadBalancer
     * @return the raw OpenAPI document
     */
    @GetMapping(value = "/v3/api-docs/{serviceName}", produces = MediaType.APPLICATION_JSON_VALUE)
    public Mono<Map<String, Object>> getServiceDoc(@PathVariable String serviceName) {
        return webClient.get()
                .uri(serviceDocUri(serviceName))
                .retrieve()
                .bodyToMono(DOC_TYPE);
    }

    /**
     * Fetches all service documents in parallel and merges them.
     *
     * <p>A failed service is skipped; the other services still appear in the result.</p>
     */
    @GetMapping(value = "/v3/api-docs/aggregate", produces = MediaType.APPLICATION_JSON_VALUE)
    public Mono<Map<String, Object>> getAggregatedDoc() {
        List<String> services = properties.getServices();
        if (services.isEmpty()) {
            return Mono.just(GatewayDocMerger.merge(Collections.emptyMap()));
        }

        return Flux.fromIterable(services)
                .flatMap(service -> fetchServiceDocSafely(service)
                        .map(doc -> Map.entry(service, doc)))
                .collectMap(Map.Entry::getKey, Map.Entry::getValue, LinkedHashMap::new)
                .map(GatewayDocMerger::merge);
    }

    /**
     * Fetches one service document, returning an empty map on failure.
     *
     * <p>The failure is logged so a missing block in the aggregate can be traced to a service.</p>
     */
    private Mono<Map<String, Object>> fetchServiceDocSafely(String serviceName) {
        return webClient.get()
                .uri(serviceDocUri(serviceName))
                .retrieve()
                .bodyToMono(DOC_TYPE)
                .onErrorResume(e -> {
                    log.warn("Failed to fetch the OpenAPI document of {}, skipping it in the aggregate", serviceName, e);
                    return Mono.just(Collections.emptyMap());
                });
    }

    /**
     * Builds the document URL for a service.
     */
    private String serviceDocUri(String serviceName) {
        return "lb://" + serviceName + properties.getApiDocsPath();
    }
}
