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
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	model "github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/controlplane/model"
	"github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/conversation"
	"github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/product"
	"github.com/agentscope-ai/agentscope-java/agentscope-service/service-controlplane/v2/internal/store"
	"github.com/gin-gonic/gin"
)

// Attachment access is authorized through the Chat, then delegated to the native session API.
func (s *Server) chatFileSession(c *gin.Context, writing bool) (*store.Session, string, bool) {
	chat, ok := s.ownedChat(c)
	if !ok {
		return nil, "", false
	}
	if writing && chat.Status != model.ChatActive {
		c.JSON(409, ErrorResponse{Error: "Restore this Chat before sending a message"})
		return nil, "", false
	}
	if a := accessFrom(c); a != nil && len(a.Namespace.Resources) > 0 {
		if err := s.checkResourceUse(c, a.Namespace, a.User, "agent:"+chat.AgentID.String()); err != nil {
			c.JSON(403, ErrorResponse{Error: err.Error()})
			return nil, "", false
		}
	}
	session, err := s.store.Sessions().GetByID(c, chat.SessionID)
	if err != nil || session.AgentID != chat.AgentID || session.Tenant != chat.Tenant || session.Namespace != chat.Namespace {
		c.JSON(409, ErrorResponse{Error: "Chat runtime session is unavailable"})
		return nil, "", false
	}
	owner, err := s.chatManagedOwner(c, session)
	if err != nil {
		c.JSON(400, ErrorResponse{Error: err.Error()})
		return nil, "", false
	}
	return session, owner, true
}

func (s *Server) chatManagedOwner(ctx context.Context, session *store.Session) (string, error) {
	binding, err := s.store.AgentCatalog().GetBinding(ctx, session.BindingID)
	if err != nil || !binding.Enabled || binding.ArchivedAt != nil || binding.AgentID != session.AgentID {
		return "", fmt.Errorf("conversation Binding is unavailable")
	}
	if binding.Kind != model.DataPlaneManaged || s.product == nil {
		return "", fmt.Errorf("Chat attachments currently require a Managed Agent")
	}
	var cfg model.ManagedBindingConfiguration
	if err := json.Unmarshal(binding.Configuration, &cfg); err != nil {
		return "", err
	}
	return cfg.OwnerRef, nil
}

func (s *Server) uploadChatFile(c *gin.Context)   { s.proxyChatFile(c, true) }
func (s *Server) downloadChatFile(c *gin.Context) { s.proxyChatFile(c, false) }
func (s *Server) proxyChatFile(c *gin.Context, upload bool) {
	session, owner, ok := s.chatFileSession(c, upload)
	if !ok {
		return
	}
	suffix := "/files"
	var body io.Reader
	if upload {
		body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<20)
	} else {
		suffix += "/" + url.PathEscape(c.Param("fileId")) + "/content"
	}
	response, err := s.product.ManagedSessionResource(c, owner, session.SessionID,
		c.Request.Method, suffix, c.Request.Header, body)
	if err != nil {
		c.JSON(502, ErrorResponse{Error: err.Error()})
		return
	}
	defer response.Body.Close()
	for _, name := range []string{"Content-Type", "Content-Disposition"} {
		if value := response.Header.Get(name); value != "" {
			c.Header(name, value)
		}
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Status(response.StatusCode)
	_, _ = io.Copy(c.Writer, response.Body)
}

func (s *Server) sendChatAttachments(c *gin.Context, session *store.Session, text string, ids []string) error {
	owner, err := s.chatManagedOwner(c, session)
	if err != nil {
		return err
	}
	key := c.GetHeader("Idempotency-Key")
	if strings.TrimSpace(key) == "" {
		return fmt.Errorf("Idempotency-Key is required for attachments")
	}
	blocks := []map[string]any{}
	if text != "" {
		blocks = append(blocks, map[string]any{"type": "text", "text": text})
	}
	for _, id := range ids {
		if strings.TrimSpace(id) == "" {
			return fmt.Errorf("Attachment file ID must not be blank")
		}
		blocks = append(blocks, map[string]any{"type": "file", "file_id": id})
	}
	lock := session.Tenant + "\x00" + session.Namespace + "\x00" + session.AgentID.String() + "\x00" + session.SessionID
	return s.store.WithSessionLock(c, lock, func(ctx context.Context) error {
		if err := conversation.CheckChatActive(ctx, s.store, session); err != nil {
			return err
		}
		_, err := s.product.ManagedServiceRequest(ctx, owner, session.SessionID, "POST", "/turns", key,
			map[string]any{"input": []map[string]any{{"role": "user", "content": blocks}}})
		return err
	})
}

func writeChatAttachmentError(c *gin.Context, err error) bool {
	var native *product.ManagedServiceError
	if errors.As(err, &native) && native.StatusCode >= 400 && native.StatusCode < 500 {
		c.JSON(native.StatusCode, ErrorResponse{Error: native.Message})
		return true
	}
	return false
}
