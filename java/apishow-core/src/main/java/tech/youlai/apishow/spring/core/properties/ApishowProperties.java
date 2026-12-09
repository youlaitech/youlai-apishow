package tech.youlai.apishow.spring.core.properties;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Apishow documentation properties.
 *
 * <p>Configure under the {@code apishow} prefix in application.yml:</p>
 * <pre>
 * apishow:
 *   enabled: true
 *   path: /doc.html
 * </pre>
 *
 * @author youlai
 * @since 0.4.0
 */
@Data
@ConfigurationProperties(prefix = "apishow")
public class ApishowProperties {

    /**
     * Default documentation entry path, shared by the controller mapping and this class
     */
    public static final String DEFAULT_PATH = "/doc.html";

    /**
     * Whether the documentation UI is enabled, default true
     */
    private boolean enabled = true;

    /**
     * Documentation entry path, default /doc.html
     */
    private String path = DEFAULT_PATH;
}
