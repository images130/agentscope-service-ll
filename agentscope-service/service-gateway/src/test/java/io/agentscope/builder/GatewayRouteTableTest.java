/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package io.agentscope.builder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.cloud.gateway.support.ServerWebExchangeUtils.PRESERVE_HOST_HEADER_ATTRIBUTE;

import java.net.URI;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

@SpringBootTest(classes = GatewayApp.class, webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(
        properties = {
            "builder.control-plane-url=http://control:8081",
            "builder.data-plane-url=http://data:8082",
            "builder.scheduler-plane-url=http://scheduler:8083"
        })
class GatewayRouteTableTest {

    @Autowired RouteLocator routeLocator;

    @Test
    void routeTableCoversPlanesAndRejectsInternal() {
        StepVerifier.create(routeLocator.getRoutes().collectList())
                .assertNext(
                        routes -> {
                            assertThat(find(routes, "reject-internal").getUri())
                                    .isEqualTo(URI.create("no://op"));
                            assertThat(find(routes, "data-session-turn").getUri())
                                    .isEqualTo(URI.create("http://data:8082"));
                            assertThat(find(routes, "control-api").getUri())
                                    .isEqualTo(URI.create("http://control:8081"));
                            assertThat(find(routes, "scheduler-outbound").getUri())
                                    .isEqualTo(URI.create("http://scheduler:8083"));
                            assertThat(find(routes, "scheduler-channel-callbacks").getUri())
                                    .isEqualTo(URI.create("http://scheduler:8083"));
                            assertThat(find(routes, "agent-session-lifecycle").getUri())
                                    .isEqualTo(URI.create("http://control:8081"));
                            assertThat(find(routes, "reject-internal").getOrder())
                                    .isLessThan(find(routes, "data-session-turn").getOrder());
                            assertThat(find(routes, "data-session-turn").getOrder())
                                    .isLessThan(find(routes, "control-api").getOrder());
                            assertThat(find(routes, "scheduler-channel-callbacks").getOrder())
                                    .isLessThan(find(routes, "control-api").getOrder());
                            assertThat(find(routes, "agent-session-lifecycle").getOrder())
                                    .isLessThan(find(routes, "control-api").getOrder());
                        })
                .verifyComplete();
    }

    @Test
    void automationWebhookUsesControlApiRoute() {
        StepVerifier.create(
                        routeLocator
                                .getRoutes()
                                .filter(route -> "control-api".equals(route.getId()))
                                .flatMap(
                                        route ->
                                                route.getPredicate()
                                                        .apply(
                                                                MockServerWebExchange.from(
                                                                        MockServerHttpRequest.post(
                                                                                "/hooks/v1/automations/rule/trigger")))))
                .expectNext(true)
                .verifyComplete();
    }

    @Test
    void allPublicSessionResourcesUseTheControlPlane() {
        for (String path :
                List.of(
                        "/api/v1/agent-sessions",
                        "/api/v1/agent-sessions/session/turns",
                        "/api/v1/agent-sessions/session/events/stream",
                        "/api/v1/agent-sessions/session/files/file/content")) {
            StepVerifier.create(
                            routeLocator
                                    .getRoutes()
                                    .filter(
                                            route ->
                                                    "agent-session-lifecycle".equals(route.getId()))
                                    .flatMap(
                                            route ->
                                                    route.getPredicate()
                                                            .apply(
                                                                    MockServerWebExchange.from(
                                                                            MockServerHttpRequest
                                                                                    .get(path)))))
                    .expectNext(true)
                    .verifyComplete();
        }
        StepVerifier.create(routeLocator.getRoutes().map(Route::getId).collectList())
                .assertNext(ids -> assertThat(ids).doesNotContain("endpoint-invocation"))
                .verifyComplete();
    }

    @Test
    void eventProxyPreservesBrowserHostForControlPlaneOriginValidation() {
        var exchange =
                MockServerWebExchange.from(
                        MockServerHttpRequest.get(
                                        "http://localhost:18080/api/v1/events?tenant=default&namespace=default")
                                .header("Origin", "http://localhost:18080")
                                .header("X-Builder-Environment-Key", "untrusted")
                                .header("Sec-WebSocket-Protocol", "controlplane.v1"));
        Route route =
                routeLocator
                        .getRoutes()
                        .filter(candidate -> "control-api".equals(candidate.getId()))
                        .single()
                        .block();
        assertThat(route).isNotNull();
        StepVerifier.create(route.getPredicate().apply(exchange)).expectNext(true).verifyComplete();
        GatewayFilterChain chain =
                request -> {
                    var headers = request.getRequest().getHeaders();
                    assertThat(headers.getFirst("X-Builder-Environment-Key")).isNull();
                    assertThat(headers.getFirst("Origin")).isEqualTo("http://localhost:18080");
                    assertThat(headers.getFirst("Sec-WebSocket-Protocol"))
                            .isEqualTo("controlplane.v1");
                    return Mono.empty();
                };
        var filters = route.getFilters();
        for (int i = filters.size() - 1; i >= 0; i--) {
            var filter = filters.get(i);
            var next = chain;
            chain = request -> filter.filter(request, next);
        }
        StepVerifier.create(chain.filter(exchange)).verifyComplete();
        assertThat(exchange.<Boolean>getAttribute(PRESERVE_HOST_HEADER_ATTRIBUTE)).isTrue();
    }

    private static Route find(List<Route> routes, String id) {
        return routes.stream()
                .filter(r -> id.equals(r.getId()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("Missing route id: " + id));
    }
}
