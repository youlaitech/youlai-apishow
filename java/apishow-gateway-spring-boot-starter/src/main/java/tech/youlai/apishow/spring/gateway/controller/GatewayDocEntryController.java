package tech.youlai.apishow.spring.gateway.controller;

import tech.youlai.apishow.spring.core.properties.ApishowProperties;
import tech.youlai.apishow.spring.core.util.DocPageLoader;
import io.swagger.v3.oas.annotations.Hidden;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Gateway documentation entry controller.
 *
 * <p>Returns the UI page at the configured path (default {@code /doc.html}) without changing the
 * address in the browser. Assets stay under {@code /apishow/} regardless of the entry path.</p>
 *
 * <p>{@link Hidden} keeps this UI endpoint out of the OpenAPI document, where it would otherwise
 * appear as an extra group.</p>
 *
 * @author youlai
 * @since 0.4.0
 */
@Hidden
@RestController
public class GatewayDocEntryController {

    private final String basePath;

    private final DocPageLoader docPageLoader = new DocPageLoader();

    public GatewayDocEntryController(String basePath) {
        this.basePath = basePath;
    }

    /**
     * Returns the documentation page.
     *
     * <p>The mapping placeholder uses {@link ApishowProperties#DEFAULT_PATH} so the configuration
     * class and the controller share one default.</p>
     */
    @GetMapping("${apishow.path:" + ApishowProperties.DEFAULT_PATH + "}")
    public ResponseEntity<String> docEntry() {
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_HTML)
                .body(docPageLoader.render(basePath));
    }
}
