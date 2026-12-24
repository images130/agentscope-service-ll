// Copyright 2024-2026 the original author or authors.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Copyright 2024-2026 the original author or authors.
// Licensed under the Apache License, Version 2.0.

package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	model "github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/controlplane/model"
	"github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/product"
	"github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/store"
	"github.com/google/uuid"
)

type chatAttachmentTransport func(*http.Request) (*http.Response, error)

func (fn chatAttachmentTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

func TestChatAttachmentsUseAuthorizedNativeSessionAndPreserveInput(t *testing.T) {
	st, agent, _, _ := setupConversationAgent(t)
	binding, err := st.AgentCatalog().CreateBinding(t.Context(), &model.AgentBinding{AgentID: agent.ID,
		Tenant: "t", Namespace: "n", Kind: model.DataPlaneManaged, Enabled: true, Configuration: json.RawMessage(`{"ownerRef":"owner-a","managedDefinitionRef":"definition-a"}`)})
	if err != nil {
		t.Fatal(err)
	}
	session, err := st.Sessions().Upsert(t.Context(), &store.Session{Tenant: "t", Namespace: "n", AgentID: agent.ID,
		BindingID: binding.ID, SessionID: "native-chat", Phase: store.SessionPhaseIdle})
	if err != nil {
		t.Fatal(err)
	}
	chat, err := st.Chats().Create(t.Context(), &model.Chat{ID: uuid.New(), Tenant: "t", Namespace: "n", CreatorRef: "system",
		AgentID: agent.ID, AgentName: agent.DisplayName, SessionID: session.ID, RuntimeSession: session.SessionID, Status: model.ChatActive})
	if err != nil {
		t.Fatal(err)
	}
	server := NewServer(ServerOptions{Store: st, AuthToken: "console", Product: &product.Server{}})
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	calls := 0
	http.DefaultTransport = chatAttachmentTransport(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.Header.Get("X-Builder-Internal-User") != "owner-a" {
			t.Error("native owner identity was lost")
		}
		body, _ := io.ReadAll(request.Body)
		switch request.URL.Path {
		case "/api/v1/agent-sessions/native-chat/files":
			if string(body) != "source bytes" || request.Header.Get("X-File-Name") != "report.txt" {
				t.Errorf("upload corrupted: %s", body)
			}
			return &http.Response{StatusCode: 201, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"file_id":"file-a"}`))}, nil
		case "/api/v1/agent-sessions/native-chat/turns":
			if request.Header.Get("Idempotency-Key") != "stable-turn" || !strings.Contains(string(body), `"file_id":"file-a"`) || !strings.Contains(string(body), `"text":"Read this"`) {
				t.Errorf("structured input lost: %s", body)
			}
			return &http.Response{StatusCode: 202, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(`{"id":"turn-a"}`))}, nil
		}
		t.Fatalf("unexpected path: %s", request.URL.Path)
		return nil, nil
	})
	base := "/api/v1/chats/" + chat.ID.String()
	send := func(path, body, key string) *httptest.ResponseRecorder {
		request := httptest.NewRequest("POST", path, strings.NewReader(body))
		request.Header.Set("Authorization", "Bearer console")
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Idempotency-Key", key)
		request.Header.Set("X-File-Name", "report.txt")
		out := httptest.NewRecorder()
		server.router.ServeHTTP(out, request)
		return out
	}
	if out := send(base+"/files?tenant=t&namespace=n", "source bytes", "upload-a"); out.Code != 201 {
		t.Fatalf("upload: %d %s", out.Code, out.Body)
	}
	if out := send(base+"/turns?tenant=t&namespace=n", `{"message":"Read this","fileIds":["file-a"]}`, "stable-turn"); out.Code != 202 {
		t.Fatalf("turn: %d %s", out.Code, out.Body)
	}
	if out := send(base+"/files?tenant=t&namespace=other", "source bytes", "foreign"); out.Code != 404 {
		t.Fatalf("foreign scope accepted: %d", out.Code)
	}
	if calls != 2 {
		t.Fatalf("unexpected native calls: %d", calls)
	}
	chat.Status = model.ChatArchived
	if _, err = st.Chats().Update(t.Context(), chat, chat.Version); err != nil {
		t.Fatal(err)
	}
	if out := send(base+"/files?tenant=t&namespace=n", "source bytes", "archived"); out.Code != 409 {
		t.Fatalf("archived upload accepted: %d", out.Code)
	}
}
