package tech.youlai.apishow.spring.core.util;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Page loading and resource path prefix rewriting
 */
class DocPageLoaderTest {

    @Test
    void renderKeepsAbsolutePathsWhenNoPrefix() {
        String html = new DocPageLoader().render("");

        assertThat(html).contains("\"/apishow/assets/");
    }

    @Test
    void renderRewritesResourcePathsWithPrefix() {
        String html = new DocPageLoader().render("/app");

        assertThat(html).contains("\"/app/apishow/assets/");
        assertThat(html).doesNotContain("\"/apishow/assets/");
    }

    @Test
    void rootPrefixIsTreatedAsEmpty() {
        String html = new DocPageLoader().render("/");

        assertThat(html).contains("\"/apishow/assets/");
    }

    @Test
    void nullPrefixIsTreatedAsEmpty() {
        String html = new DocPageLoader().render(null);

        assertThat(html).contains("\"/apishow/assets/");
    }
}
