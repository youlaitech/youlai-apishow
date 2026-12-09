package tech.youlai.apishow.spring.gateway.autoconfigure;

import tech.youlai.apishow.spring.core.properties.ApishowProperties;
import tech.youlai.apishow.spring.gateway.controller.GatewayDocController;
import tech.youlai.apishow.spring.gateway.controller.GatewayDocEntryController;
import tech.youlai.apishow.spring.gateway.properties.ApishowGatewayProperties;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.cloud.client.loadbalancer.LoadBalanced;
import org.springframework.http.CacheControl;
import org.springframework.web.reactive.config.ResourceHandlerRegistry;
import org.springframework.web.reactive.config.WebFluxConfigurer;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;

/**
 * Auto-configuration for gateway documentation aggregation.
 *
 * <p>When {@code apishow-gateway-spring-boot-starter} is added to a Spring Cloud Gateway app:</p>
 * <ul>
 *   <li>registers {@code /apishow/**} from {@code META-INF/resources/apishow/}</li>
 *   <li>registers the {@code /doc.html} entry</li>
 *   <li>registers the service list, per-service document and aggregate endpoints</li>
 * </ul>
 *
 * <p>The {@code RouteLocator} condition limits these endpoints to gateway applications.</p>
 *
 * @author youlai
 * @since 0.4.0
 */
@AutoConfiguration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.REACTIVE)
@ConditionalOnClass(name = "org.springframework.cloud.gateway.route.RouteLocator")
@ConditionalOnProperty(prefix = "apishow", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties({ApishowProperties.class, ApishowGatewayProperties.class})
public class ApishowGatewayAutoConfiguration implements WebFluxConfigurer {

    private static final String RESOURCE_LOCATION = "classpath:/META-INF/resources/apishow/";

    /**
     * Registers WebFlux static resource handlers.
     *
     * <p>Hashed assets under {@code assets/} are cacheable long term; the entry HTML is not cached.</p>
     */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/apishow/assets/**")
                .addResourceLocations(RESOURCE_LOCATION + "assets/")
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
        registry.addResourceHandler("/apishow/**")
                .addResourceLocations(RESOURCE_LOCATION)
                .setCacheControl(CacheControl.noStore());
    }

    /**
     * Registers the documentation entry controller at {@code apishow.path} (default {@code /doc.html}).
     */
    @Bean
    public GatewayDocEntryController gatewayDocEntryController(
            @Value("${spring.webflux.base-path:}") String basePath) {
        return new GatewayDocEntryController(basePath);
    }

    /**
     * Registers the aggregation endpoints: swagger-config, per-service document and aggregate document.
     */
    @Bean
    public GatewayDocController gatewayDocController(ApishowGatewayProperties properties, WebClient.Builder apishowWebClientBuilder) {
        return new GatewayDocController(properties, apishowWebClientBuilder);
    }

    /**
     * Load-balanced WebClient builder for document aggregation.
     *
     * <p>{@code lb://service-name} resolution requires spring-cloud-starter-loadbalancer on the host.</p>
     */
    @Bean("apishowWebClientBuilder")
    @LoadBalanced
    public WebClient.Builder apishowWebClientBuilder() {
        return WebClient.builder();
    }
}
