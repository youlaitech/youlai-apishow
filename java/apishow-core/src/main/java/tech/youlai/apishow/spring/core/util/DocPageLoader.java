package tech.youlai.apishow.spring.core.util;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;

/**
 * Loader for the documentation UI page.
 *
 * <p>The page is packaged at {@code META-INF/resources/apishow/index.html}. Its asset references
 * start with {@code /apishow/}. When the application uses a context path, the browser requests
 * from the root, so the prefix is inserted before the page is returned.</p>
 *
 * @author youlai
 * @since 0.4.0
 */
public final class DocPageLoader {

    private static final String INDEX_PAGE = "META-INF/resources/apishow/index.html";

    private static final String RESOURCE_PREFIX = "\"/apishow/";

    private final String html;

    public DocPageLoader() {
        this.html = read();
    }

    /**
     * Reads the page text and rewrites asset references with the given prefix.
     *
     * @param pathPrefix application path prefix; an empty string for the root context
     */
    public String render(String pathPrefix) {
        if (pathPrefix == null || pathPrefix.isEmpty() || "/".equals(pathPrefix)) {
            return html;
        }
        return html.replace(RESOURCE_PREFIX, "\"" + pathPrefix + "/apishow/");
    }

    private static String read() {
        try (InputStream in = DocPageLoader.class.getClassLoader().getResourceAsStream(INDEX_PAGE)) {
            if (in == null) {
                throw new IllegalStateException("Apishow page missing: " + INDEX_PAGE);
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to read the Apishow page", e);
        }
    }
}
