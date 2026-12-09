package tech.youlai.apishow.spring.starter.autoconfigure;

import tech.youlai.apishow.spring.core.properties.ApishowProperties;
import tech.youlai.apishow.spring.starter.controller.DocEntryController;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.time.Duration;

/**
 * Auto-configuration for single-application documentation.
 *
 * <p>When {@code apishow-spring-boot-starter} is on the classpath:</p>
 * <ul>
 *   <li>registers {@code /apishow/**} from {@code META-INF/resources/apishow/}</li>
 *   <li>registers {@link DocEntryController} for the {@code /doc.html} entry</li>
 * </ul>
 *
 * <p>Set {@code apishow.enabled=false} to disable the UI.</p>
 *
 * @author youlai
 * @since 0.4.0
 */
@AutoConfiguration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(prefix = "apishow", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(ApishowProperties.class)
public class ApishowAutoConfiguration implements WebMvcConfigurer {

    private static final String RESOURCE_LOCATION = "classpath:/META-INF/resources/apishow/";

    /**
     * Registers static resource handlers.
     *
     * <p>The explicit {@code /apishow/**} mapping keeps the UI available when the host disables
     * default static resource mappings ({@code spring.web.resources.add-mappings=false}).</p>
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
    public DocEntryController docEntryController() {
        return new DocEntryController();
    }
}
