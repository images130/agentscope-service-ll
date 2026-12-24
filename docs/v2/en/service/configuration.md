---
title: Configuration reference
zh_link: /v2/zh/service/configuration
---

<Note>
This is preview documentation. The official release is not yet available.
</Note>

Use `.env` for Docker. On Kubernetes, keep sensitive settings in an existing Secret and configure ingress and storage through Chart values.

| Setting | Purpose | Notes |
| --- | --- | --- |
| `IMAGE_REPOSITORY` / `SERVICE_VERSION` | Compose image namespace and version | Use a specific published release |
| `BIND_ADDRESS` / `GATEWAY_PORT` | Compose listener | Defaults to `127.0.0.1` / `18080`; update public URL when changed |
| `POSTGRES_DB` | Compose database name | Defaults to `agentscope`; can select a restored database |
| `POSTGRES_PASSWORD` | Compose database password | Preserve after initialization; use URL-safe values |
| `CONTROL_PLANE_PRODUCT_DSN` | Product database | Uses schema `cp` |
| `CONTROL_PLANE_STORAGE_DSN` | Control-plane runtime database | Set `search_path=rt` |
| `BUILDER_DB_URL` / `USER` / `PASSWORD` | Java JDBC connection | Full credential names: `BUILDER_DB_USER`, `BUILDER_DB_PASSWORD`; schema `dp` |
| `BUILDER_JWT_SECRET` | User token signing | At least 32 characters; consistent across components |
| `BUILDER_INTERNAL_TOKEN` | Internal service authentication | At least 32 characters; not a user credential |
| `BUILDER_VAULT_MASTER_KEY` | Credential encryption | Shared across components; back up with data |
| `CONTROL_PLANE_BOOTSTRAP_ADMIN` / `PASSWORD` | Initial administrator | Full password name: `CONTROL_PLANE_BOOTSTRAP_PASSWORD`; 12–72 bytes |
| `CONTROL_PLANE_SEED_USERS` | Go demo-account seeding | Release configuration sets `false` |
| `BUILDER_SEED_USERS` | Java demo-account seeding | Release configuration sets `false` |
| `BUILDER_ALLOW_LOCAL_ENVIRONMENT` | Permit Local Environments | Defaults to `false` |
| `BUILDER_OAUTH_PUBLIC_URL` | Public origin | Must match OAuth callback configuration |
| `DASHSCOPE_API_KEY` | Default DashScope model credentials | Required only for that model path |
| `BUILDER_E2B_API_KEY` | E2B environment credentials | Required only for the corresponding Sandbox path |

<span id="agent-api-settings" />

## Unified service invocation settings

Session/Turn calls, events, commands, and Webhooks are stored by the control plane. Durable storage supports process recovery. These settings are separate from Managed Dataplane settings below:

| Configuration | Default / source | Purpose |
| --- | --- | --- |
| `service-controlplane --service-event-retention` | `720h`; `0` disables pruning | Prunes old terminal Turn event increments while retaining cumulative snapshots; reload snapshot after cursor expiry (410) |
| `CONTROL_PLANE_ENDPOINT_CREDENTIAL_KEY` | Falls back to platform JWT secret | Encrypts Webhook signing secrets; this compatibility name remains. Keep it consistent across replicas and backups. Application keys are stored as hashes |
| `service-controlplane --enable-asdp` | `true` | Initializes execution-channel handlers also used by HTTP workers; HTTP workers need no gRPC port access |

Manage Application concurrency and token budgets through its API. Session timeout, per-task budget, and input/output contracts are selected at creation. Public Session Webhooks use control-plane HTTPS validation and signed delivery; native dataplane Webhook allowed-hosts settings do not govern this public path.

## Native Managed session API settings

These are **Dataplane Spring properties**. Supply them through a loaded application.yml, startup arguments or process environment configuration. Adding a line only to Compose `.env` does not pass it to a container; map it in the service definition and recreate the data container.

| Property | Default | Purpose |
| --- | --- | --- |
| `builder.agent-api.files.max-bytes` | `16777216` | Upload limit per file (16 MiB); independent of model/context limits |
| `builder.agent-api.webhooks.allowed-hosts` | Empty | Comma-separated exact destination hosts; HTTPS port 443 only; no destinations allowed by default |
| `builder.agent-api.webhooks.poll-ms` | `2000` | Webhook delivery poll interval in milliseconds |
| `builder.agent-api.pricing.models` | `{}` | JSON string mapping model IDs to per-million input/output token prices |
| `builder.agent-api.pricing.currency` | `USD` | Estimated cost currency; must match max_cost budgets |
| `builder.agent-api.trace-enabled` | `false` | Administrator diagnostics; ownership and ROLE_ADMIN / ROLE_SESSION_TRACE are still required |
| `builder.agent-api.inbox-poll-ms` | `1000` | Durable task dispatch polling interval in milliseconds |
| `builder.agent-api.export-poll-ms` | `5000` | Native-to-public event catch-up interval in milliseconds, not a token refresh interval |

For example, in YAML actually loaded by Dataplane:

```yaml
builder:
  agent-api:
    files:
      max-bytes: 16777216
    webhooks:
      allowed-hosts: notify.example.com
    pricing:
      currency: USD
      models: '{"your-model":{"input_per_million":1,"output_per_million":2}}'
```

Use your own notification host and model ID. Example prices illustrate format only; operators maintain actual prices. Missing prices mean incomplete cost data, not zero cost. Message/tool deltas are durable by default; preview is not required.

Replicas share the Data Plane database and a BaseStore supporting conditional writes. Filesystem storage can also be distributed. See [record locations](/v2/en/service/session-event-log). Disable proxy buffering for SSE, flush promptly and allow a sufficient read timeout. The 15-second heartbeat keeps the connection alive without promising model output.

## Paths and internal addresses

Release deployments share `/data/workspaces`. The control plane uses `CONTROL_PLANE_WORKSPACE_ROOT`; Java uses `BUILDER_WORKSPACE_ROOT`. `CONTROL_PLANE_ARTIFACT_ROOT` selects the artifact directory.

`BUILDER_CONTROL_URL`, `BUILDER_DATA_URL` and `BUILDER_SCHEDULER_URL` are internally reachable addresses. Do not replace them with the browser's localhost address.

## Schema management

Dataplane and Scheduler default to Hibernate `update`; Go runs migrations on startup. `BUILDER_JPA_DDL_AUTO=validate` checks existing tables without initializing a new database; use it only when you manage the schema separately. Back up and rehearse upgrades with the [operations guide](/v2/en/service/operations).

## Verify a configuration change

Distinguish deployment settings from Agent configuration before choosing a check:

| Change | Apply and verify |
| --- | --- |
| Compose `.env` | Recreate affected containers; `docker compose restart` does not apply new environment variables to existing containers |
| Helm values / Secret | Follow the production installation procedure and confirm affected Pods use the new configuration; environment variables do not refresh in running processes |
| Agent Instructions / Definition | Update through definition APIs; publish the appropriate Workspace revision and verify a new Session |
| Session defaults | Start a new Session to check inheritance; inspect explicit selections in existing Sessions separately |
| Memory document content | Ask the Agent to read it again; previous replies do not update automatically |

For example, after changing default model credentials, recreate services using the Compose procedure in [deployment setup](/v2/en/service/quickstart), check health, and create a new Managed session through the API and submit a simple request. Once model access works, run the fixed inputs in the [CRM proposal case](/v2/en/service/cases/in-product-delivery). If you then connect Memory, verify its reads separately to isolate resource-binding problems.

Record setting names, application version, recreation time, and the new Session ID without secret values. Changing bootstrap settings does not overwrite an existing administrator password; see [accounts](/v2/en/service/access).


## Local source build: Ollama

The local Dataplane includes the native `agentscope-extensions-model-ollama` adapter.
`BUILDER_MODEL_PROVIDER` defaults to `ollama`; `OLLAMA_MODEL` defaults to `qwen4:35b-a3b`.
For a JVM running on the host, `OLLAMA_BASE_URL` defaults to `http://127.0.0.1:11434`.
The source Compose file passes `http://host.docker.internal:11434` for Docker Desktop.
Set this environment variable on the Dataplane process when using a different address;
provider-qualified model IDs also read it.

Leave the Agent model empty to use the default Spring model, or enter
`ollama:qwen4:35b-a3b` to select the native Ollama provider explicitly.
Set `BUILDER_MODEL_PROVIDER=dashscope` and `DASHSCOPE_API_KEY` to select DashScope.
No cloud account is required for Ollama. Service storage is separate from `claw.home`.

From the repository root, build the modified source and start the Service:

```bash
docker compose -f agentscope-service/docker-compose.yml up -d --build
```

Open `http://localhost:18080`. Docker Desktop must be running, and the model must
already be installed in Ollama. Published upstream images do not include these local changes;
`deploy/compose.yaml` does not build the modified source.

## Console language (local customization)

The login page and console header provide English / Simplified Chinese selection. A valid saved preference wins; otherwise the first supported language in `navigator.languages` is used, falling back to English. The selection is stored as `agentscope.console.locale`; the earlier `agentscope.language` preference is also recognized. Browser storage failures do not prevent switching.

The i18next / react-i18next implementation reuses the reference Service project's locale rules, language selector style and shared terminology. English source text serves as the fallback, without a duplicate English catalog. `frontend/src/i18n/zh-CN.ts` is loaded on demand; initial rendering waits for localization, falling back to English if loading fails. A failed switch keeps the current language and displays a retry message. Switching preserves mounted form state.

Translation covers login, navigation, chat, agents, teams, workflows, work items, resource management and account settings, including common status and role labels. Recognized UI errors are translated; unknown server messages retain their original text. User-defined resource names, usernames and technical identifiers remain unchanged. Detailed live backend states still require integration verification. Add Chinese entries to `agentscope-service/frontend/src/i18n/zh-CN.ts` and use `useTranslation()` from `react-i18next`; dynamic values use named `{{placeholders}}`, not the reference project's `{0}` syntax. Keep resource IDs, API fields, user input and model output unchanged.

The compact language menu uses the existing Radix dropdown. Base form styles are scoped to the CSS base layer so Tailwind sizing utilities apply correctly; borders use the shared border color. Chat spacing, empty states and sidebar account actions use a compact layout.

From `agentscope-service/frontend`, run `npm test`, `npm run lint`, `npm run build`, then `npm run test:i18n:offline`. The offline browser check intercepts all requests without starting a server or occupying a port, using synthetic fixtures for eight pages, language persistence, form drafts and responsive layout. Windows uses installed Microsoft Edge by default; override with `CONSOLE_BROWSER_CHANNEL` if needed. Screenshots go to `CONSOLE_SCREENSHOT_DIR` or the temporary directory. This verifies the UI, not live backend integration.

After editing frontend source, rebuild the console from the repository root: `docker compose -f agentscope-service/docker-compose.yml up -d --build control`.

Frontend dependency installation uses the public npm registry configured in `agentscope-service/frontend/.npmrc`. Keep public dependency `resolved` URLs in `package-lock.json` accessible without authentication; host-specific private registry URLs can cause Docker `npm ci` to fail with E401. Do not copy host npm credentials into images.

## Managed sessions without replies (local fixes)

Healthy containers or a reachable Ollama model list do not prove that a Turn executed. A Dataplane `Invalid agentId` error containing `namespace:...` occurs before model invocation: Service concatenated a namespace owner into an internal ID restricted to safe path characters. The local fix preserves valid legacy IDs and deterministically encodes invalid or oversized tuples. Runtime instances and native logs use the same ID; database Agent/Session IDs and core validation stay unchanged. This failure is independent of the Ollama adapter.

For `/api/v1/events` WebSocket 403 responses, check whether the browser Origin matches the forwarded Host. The control-api route uses `PreserveHostHeader` to retain the external Host while still stripping internal authentication headers and Environment keys. Keep control-plane origin and identity checks enabled.

After backing up non-persistent workspace files, rebuild data and gateway yourself: `docker compose -f agentscope-service/docker-compose.yml up -d --build data gateway`. Verify a new session's actual reply and event connection afterwards; offline regression tests do not establish live model interoperability.

### Ollama context overflow and Chat errors

Ordinary Chat messages and failures use the durable outbox to reach the control plane. Task sessions retain their attempt/generation/turn fences. A `session.error` displays the failure and ends the pending turn. Refresh a stale page before retrying; events skipped before this upgrade are not automatically backfilled.

The data plane uses native `OllamaOptions.numCtx`, defaulting to `8192`, for both its default model and explicit Agent models named `ollama:<model>`. The same value is supplied as native model `contextWindowSize` metadata so Harness budgets and Ollama requests agree. Context includes system instructions, tool schemas, history and current input, with room needed for output. It is separate from the maximum output token setting.

From the repository root in PowerShell, build the changes and let the operator update containers:

```powershell
$env:OLLAMA_CONTEXT_LENGTH = "8192"
docker compose -f agentscope-service/docker-compose.yml build data control
docker compose -f agentscope-service/docker-compose.yml up -d --no-deps data control
```

Source and frontend changes require a build. Later changes to this variable alone require recreating data through `up`, without rebuilding. Alternatively set `OLLAMA_CONTEXT_LENGTH=8192` in `agentscope-service/.env`, the Compose project directory; an existing shell variable takes precedence. Direct Java runs accept `builder.ollama.context-length` or `OLLAMA_CONTEXT_LENGTH`. Requests send `options.num_ctx`, so Windows global environment changes and Ollama restarts are unnecessary.

Harness automatically compacts older conversation at the final model-request boundary. It subtracts system instructions, injected materials, tool schemas, an output reserve and a safety margin before computing the conversation allowance. Compression preserves a summary and recent turns; it does not delete the durable Chat event history. Without model window metadata the budget cannot follow the actual Ollama request capacity. Even after compression, required instructions, a large current input, tool results or a failed summary can still exceed the limit. Check enabled tools and injected material, verify the loaded model window, then adjust context capacity if resources permit. There is no need to routinely delete Chat history. After a request, inspect `context_length` from `http://127.0.0.1:11434/api/ps` to verify the loaded value. Larger context increases KV cache memory/VRAM requirements and long-input processing time, may cause more CPU offload, reduce concurrency or fail to load under memory pressure. It does not inherently improve model capability; avoid jumping to the model's advertised maximum.

Chat identifies internal compaction summaries by their reserved native message IDs and excludes them from user messages while retaining raw diagnostic events. Compaction lifecycle events do not create empty assistant bubbles. Native text deltas merge by item ID and the final message replaces the streamed prefix without duplicating replies.

### Chat history navigation

Chat initially reads enough event pages to display at least 20 readable user/assistant messages when available, rather than treating 100 streaming events as a conversation page. Each load is capped at 20 pages of 500 events; extremely long streams may require another load. Scrolling near the top automatically loads older history and preserves the visible message position. A manual load button remains as a fallback. New replies follow the viewport only while it is near the bottom; use **Jump to latest** while reading earlier messages. The conversation panel fills the available viewport and the input grows across multiple lines. Event diagnostics remain available separately.

The chat list and conversation workspace share the available viewport height and scroll independently. On narrow screens, switch between the conversation list and the selected chat. Console source translations can be checked from `agentscope-service/frontend` with `npm run check:i18n`; after building, `npm run test:i18n:offline` verifies language switching and responsive chat behavior without starting a server.
