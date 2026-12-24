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
package io.agentscope.harness.agent.context;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ModelCallInput;
import io.agentscope.core.middleware.ModelRequestPreparer;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.session.InMemorySessionLogStore;
import io.agentscope.core.session.SessionKey;
import io.agentscope.core.session.SessionLog;
import io.agentscope.core.session.SessionRecorder;
import io.agentscope.core.state.AgentState;
import io.agentscope.harness.agent.memory.compaction.CompactionConfig;
import io.agentscope.harness.agent.memory.compaction.ConversationCompactor;
import io.agentscope.harness.agent.middleware.CompactionMiddleware;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BiFunction;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class ContextCompactionConvergenceTest {
    private static final String FACTS =
            "project=service-ll; context=16384; no-service-restart; artifact=F:/agent/report.md;"
                    + " completed=upload; pending=review; date=2026-12-23";

    @Test
    void retriesOriginalHistoryUntilTheCompleteRequestFits() {
        var state = AgentState.builder().build();
        Msg current = msg(MsgRole.USER, "Keep my exact request");
        var history =
                List.of(
                        msg(MsgRole.USER, FACTS),
                        msg(MsgRole.ASSISTANT, "old".repeat(1800)),
                        current);
        state.contextMutable().addAll(history);
        var calls = new AtomicInteger();
        var summary =
                model(
                        (messages, options) -> {
                            assertEquals(
                                    history,
                                    state.getContext(),
                                    "No unvalidated candidate may be committed");
                            String prompt = messages.get(0).getTextContent();
                            assertTrue(prompt.contains(FACTS));
                            assertFalse(prompt.contains("OVERSIZED_CANDIDATE"));
                            return response(
                                    calls.incrementAndGet() == 1
                                            ? "OVERSIZED_CANDIDATE".repeat(100)
                                            : FACTS,
                                    "stop");
                        });
        var builder = builder(summary, 700, new ArrayList<>());
        var rc = RuntimeContext.builder().agentState(state).build();
        var prepared = prepare(builder, rc, request(history), "retry");
        assertTrue(calls.get() >= 2);
        assertTrue(calls.get() <= 4);
        assertFits(prepared, 700);
        assertTrue(state.getContext().contains(current));
        assertTrue(state.getContext().get(0).getTextContent().contains(FACTS));
    }

    @Test
    void fortyTurnsKeepCriticalFactsCurrentInputAndTransitiveProvenance() {
        var state = AgentState.builder().build();
        Msg first = msg(MsgRole.USER, FACTS);
        state.contextMutable().add(first);
        var calls = new AtomicInteger();
        var summary =
                model(
                        (messages, options) -> {
                            assertTrue(
                                    messages.get(0).getTextContent().contains(FACTS),
                                    "Prior facts must be supplied at every compaction");
                            calls.incrementAndGet();
                            return response(FACTS, "stop");
                        });
        var manifests = new ArrayList<ContextManifest>();
        var builder = builder(summary, 2200, manifests);
        var rc = RuntimeContext.builder().agentState(state).build();
        for (int turn = 0; turn < 40; turn++) {
            state.contextMutable().add(msg(MsgRole.ASSISTANT, "verbose work detail ".repeat(400)));
            Msg current = msg(MsgRole.USER, "Continue step " + turn + " with the same constraints");
            state.contextMutable().add(current);
            var prepared =
                    prepare(builder, rc, request(List.copyOf(state.getContext())), "turn-" + turn);
            assertFits(prepared, 2200);
            assertTrue(state.getContext().contains(current));
            assertTrue(state.getContext().get(0).getTextContent().contains(FACTS));
            long summaries =
                    state.getContext().stream()
                            .filter(m -> ConversationCompactor.SUMMARY_MSG_NAME.equals(m.getName()))
                            .count();
            assertEquals(1, summaries);
            assertTrue(
                    ((List<?>)
                                    state.getContext()
                                            .get(0)
                                            .getMetadata()
                                            .get("context.covered_messages"))
                            .contains(first.getId()));
            assertEquals("passed", manifests.get(manifests.size() - 1).validation());
        }
        assertTrue(calls.get() >= 40);
    }

    @Test
    void completedLargeToolActivityIsArchivedAndSummarizedWithoutLosingCurrentUser() {
        var state = AgentState.builder().build();
        Msg current = msg(MsgRole.USER, "Write the report and remember its path");
        Msg call =
                Msg.builder()
                        .role(MsgRole.ASSISTANT)
                        .content(
                                ToolUseBlock.builder()
                                        .id("write-1")
                                        .name("write_file")
                                        .input(
                                                Map.of(
                                                        "path",
                                                        "F:/agent/report.md",
                                                        "content",
                                                        "data".repeat(2000)))
                                        .build())
                        .build();
        Msg result =
                Msg.builder()
                        .role(MsgRole.TOOL)
                        .content(
                                ToolResultBlock.of(
                                        "write-1",
                                        "write_file",
                                        TextBlock.builder()
                                                .text(
                                                        "completed: F:/agent/report.md "
                                                                + "detail".repeat(1000)
                                                                + " END-OF-RESULT: verified")
                                                .build()))
                        .build();
        var original = List.of(current, call, result);
        state.contextMutable().addAll(original);
        var rc = RuntimeContext.builder().agentState(state).sessionId("tool-session").build();
        SessionLog log = new InMemorySessionLogStore().open(new SessionKey("u", "a", "s"), rc);
        SessionRecorder recorder = new SessionRecorder(log, "turn");
        rc.put(SessionRecorder.CONTEXT_KEY, recorder);
        try {
            var summary =
                    model(
                            (messages, options) -> {
                                String prompt = messages.get(0).getTextContent();
                                assertTrue(prompt.contains("F:/agent/report.md"));
                                assertTrue(prompt.contains("END-OF-RESULT: verified"));
                                assertTrue(prompt.contains("[tool_call: write_file]"));
                                return response(
                                        "write_file completed: F:/agent/report.md; next: review",
                                        "stop");
                            });
            var prepared =
                    prepare(
                            builder(summary, 2200, new ArrayList<>()),
                            rc,
                            request(original),
                            "tools");
            assertFits(prepared, 2200);
            assertTrue(state.getContext().contains(current));
            assertTrue(state.getContext().get(0).getTextContent().contains("session_history"));
            assertDoesNotThrow(() -> HarnessContextBuilder.validateToolPairs(prepared.messages()));
            assertTrue(
                    log.readAfter(0, 1000).stream()
                            .anyMatch(
                                    e ->
                                            e.type().equals("compaction/start")
                                                    && e.payloadJson()
                                                            .contains("data".repeat(2000))),
                    "Exact original tool arguments remain recoverable in the native journal");
        } finally {
            recorder.close();
        }
    }

    @Test
    void truncatedSummaryIsRegeneratedInsteadOfCommitted() {
        var state = AgentState.builder().build();
        var original =
                List.of(
                        msg(MsgRole.USER, FACTS),
                        msg(MsgRole.ASSISTANT, "old".repeat(3000)),
                        msg(MsgRole.USER, "continue"));
        state.contextMutable().addAll(original);
        var calls = new AtomicInteger();
        var summary =
                model(
                        (messages, options) ->
                                response(
                                        calls.incrementAndGet() == 1 ? "INCOMPLETE" : FACTS,
                                        calls.get() == 1 ? "length" : "stop"));
        var prepared =
                prepare(
                        builder(summary, 2200, new ArrayList<>()),
                        RuntimeContext.builder().agentState(state).build(),
                        request(original),
                        "truncated");
        assertFits(prepared, 2200);
        assertEquals(2, calls.get());
        assertFalse(state.getContext().get(0).getTextContent().contains("INCOMPLETE"));
        assertTrue(state.getContext().get(0).getTextContent().contains(FACTS));
    }

    @Test
    void exhaustedRecoveryIsBoundedAndPreservesOriginalHistory() {
        var state = AgentState.builder().build();
        var original =
                List.of(
                        msg(MsgRole.USER, FACTS),
                        msg(MsgRole.ASSISTANT, "old".repeat(1500)),
                        msg(MsgRole.USER, "continue"));
        state.contextMutable().addAll(original);
        var calls = new AtomicInteger();
        var summary =
                model(
                        (messages, options) -> {
                            calls.incrementAndGet();
                            return response("too verbose ".repeat(2000), "stop");
                        });
        assertThrows(
                ContextBudgetExceededException.class,
                () ->
                        prepare(
                                builder(summary, 700, new ArrayList<>()),
                                RuntimeContext.builder().agentState(state).build(),
                                request(original),
                                "exhausted"));
        assertTrue(calls.get() <= 4);
        assertEquals(original, state.getContext());
    }

    @Test
    void unresolvedToolsCannotDisappearThroughCompaction() {
        var state = AgentState.builder().build();
        Msg call =
                Msg.builder()
                        .role(MsgRole.ASSISTANT)
                        .content(
                                ToolUseBlock.builder()
                                        .id("pending")
                                        .name("write_file")
                                        .input(Map.of())
                                        .build())
                        .build();
        var original =
                List.of(msg(MsgRole.USER, "old".repeat(3000)), call, msg(MsgRole.USER, "continue"));
        state.contextMutable().addAll(original);
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        prepare(
                                builder(
                                        model((m, o) -> response(FACTS, "stop")),
                                        700,
                                        new ArrayList<>()),
                                RuntimeContext.builder().agentState(state).build(),
                                request(original),
                                "pending"));
        assertEquals(original, state.getContext());
    }

    private static HarnessContextBuilder builder(
            Model summary, int limit, List<ContextManifest> manifests) {
        var config =
                CompactionConfig.builder()
                        .flushBeforeCompact(false)
                        .keepTokens(0)
                        .keepMessages(3)
                        .build();
        return new HarnessContextBuilder(
                new ContextPolicy(limit, 0, 0, ContextTokenEstimator.approximate(), manifests::add),
                new CompactionMiddleware(null, summary, config),
                null);
    }

    private static ModelCallInput request(List<Msg> history) {
        var messages = new ArrayList<Msg>();
        messages.add(msg(MsgRole.SYSTEM, "Required instructions ".repeat(12)));
        messages.addAll(history);
        return new ModelCallInput(
                messages,
                List.of(
                        ToolSchema.builder()
                                .name("read_file")
                                .description("Read a workspace file")
                                .parameters(Map.of())
                                .build()),
                null,
                model((m, o) -> response("unused", "stop")));
    }

    private static ModelCallInput prepare(
            HarnessContextBuilder builder, RuntimeContext rc, ModelCallInput input, String id) {
        Agent agent = mock(Agent.class);
        when(agent.getName()).thenReturn("test");
        return builder.prepare(agent, rc, input, id, ModelRequestPreparer.Purpose.REASONING)
                .block(Duration.ofSeconds(15));
    }

    private static void assertFits(ModelCallInput request, int limit) {
        assertTrue(ContextTokenEstimator.approximate().estimate(request).tokens() <= limit);
    }

    private static Msg msg(MsgRole role, String text) {
        return Msg.builder().role(role).textContent(text).build();
    }

    private static ChatResponse response(String text, String reason) {
        return ChatResponse.builder()
                .content(List.of(TextBlock.builder().text(text).build()))
                .finishReason(reason)
                .build();
    }

    private static Model model(BiFunction<List<Msg>, GenerateOptions, ChatResponse> answer) {
        return new Model() {
            public String getModelName() {
                return "test-context";
            }

            public int getContextWindowSize() {
                return 16384;
            }

            public Flux<ChatResponse> stream(
                    List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
                return Flux.defer(() -> Flux.just(answer.apply(messages, options)));
            }
        };
    }
}
