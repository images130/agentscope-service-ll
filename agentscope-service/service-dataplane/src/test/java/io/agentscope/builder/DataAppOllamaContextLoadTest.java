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

import io.agentscope.core.model.Model;
import io.agentscope.core.model.ModelRegistry;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.extensions.model.ollama.OllamaChatModel;
import io.agentscope.harness.agent.filesystem.remote.store.BaseStore;
import io.agentscope.harness.agent.filesystem.remote.store.InMemoryStore;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

@SpringBootTest(classes = DataApp.class, webEnvironment = SpringBootTest.WebEnvironment.NONE)
@Import(DataAppOllamaContextLoadTest.StubModelConfig.class)
@ActiveProfiles("test")
@TestPropertySource(
        properties = {
            "builder.jwt.secret=test-jwt-secret-must-be-at-least-32-characters-long",
            "builder.internal-token=test-internal-token-must-be-at-least-32-chars",
            "builder.dataplane.register-enabled=false",
            "builder.workspace=${java.io.tmpdir}/agentscope-builder-data-ctx",
            "builder.dashscope.api-key=unused-cloud-key",
            "builder.model-provider=ollama",
            "builder.ollama.base-url=http://127.0.0.1:11434",
            "builder.ollama.model-name=qwen4:35b-a3b",
            "builder.ollama.context-length=16384",
            // INIT pre-creates the dp schema required by hibernate.default_schema (see
            // application.yml); without it schema-qualified H2 statements fail.
            "spring.datasource.url=jdbc:h2:mem:ollamaCtx;DB_CLOSE_DELAY=-1;MODE=MYSQL;INIT=CREATE"
                    + " SCHEMA IF NOT EXISTS dp",
            "spring.datasource.driver-class-name=org.h2.Driver",
            "spring.datasource.username=sa",
            "spring.datasource.password=",
            "spring.jpa.hibernate.ddl-auto=create-drop",
            "spring.sql.init.mode=never"
        })
class DataAppOllamaContextLoadTest {

    @Autowired private ApplicationContext context;

    @Test
    void usesNativeOllamaWithoutCreatingDashScopeModel() {
        assertThat(context.getBeansOfType(Model.class)).hasSize(1);
        Model model = context.getBean(Model.class);
        assertThat(model).isInstanceOf(OllamaChatModel.class);
        assertThat(model.getModelName()).isEqualTo("qwen4:35b-a3b");
        assertThat(context.containsBean("dashscopeModel")).isFalse();
        var options =
                (io.agentscope.extensions.model.ollama.options.OllamaOptions)
                        org.springframework.test.util.ReflectionTestUtils.getField(
                                model, "defaultOptions");
        assertThat(options.getNumCtx()).isEqualTo(16384);
        assertThat(model.getContextWindowSize()).isEqualTo(16384);
    }

    @Test
    void resolvesAgentModelThroughNativeProvider() {
        Model model = ModelRegistry.resolve("ollama:qwen4:35b-a3b");
        assertThat(model).isInstanceOf(OllamaChatModel.class);
        assertThat(model.getModelName()).isEqualTo("qwen4:35b-a3b");
    }

    @TestConfiguration
    static class StubModelConfig {
        @Bean
        AgentStateStore agentStateStore() {
            return new InMemoryAgentStateStore();
        }

        @Bean
        BaseStore baseStore() {
            return new InMemoryStore();
        }
    }
}
