---
title: 配置参考
en_link: /v2/en/service/configuration
---

<Note>
此为预览文档，正式版本尚未发布。
</Note>

Docker 在 `.env` 中配置；Kubernetes 将敏感项放入已有 Secret，通过 Chart values 配置入口与存储。

| 配置 | 用途 | 注意事项 |
| --- | --- | --- |
| `IMAGE_REPOSITORY` / `SERVICE_VERSION` | Compose 镜像命名空间与版本 | 使用发布说明中的明确版本 |
| `BIND_ADDRESS` / `GATEWAY_PORT` | Compose 对外监听 | 默认 `127.0.0.1` / `18080`，改变后同步公开 URL |
| `POSTGRES_DB` | Compose 数据库名称 | 默认 `agentscope`，恢复后可切换到新数据库 |
| `POSTGRES_PASSWORD` | Compose 内置数据库密码 | 初始化后保持稳定，使用 URL-safe 值 |
| `CONTROL_PLANE_PRODUCT_DSN` | 控制面产品数据库 | 使用 `cp` schema |
| `CONTROL_PLANE_STORAGE_DSN` | 控制面运行状态数据库 | 设置 `search_path=rt` |
| `BUILDER_DB_URL` / `USER` / `PASSWORD` | Java JDBC 连接 | 完整名称为 `BUILDER_DB_USER`、`BUILDER_DB_PASSWORD`；使用 `dp` |
| `BUILDER_JWT_SECRET` | 用户令牌签名 | 至少 32 字符，相关组件一致 |
| `BUILDER_INTERNAL_TOKEN` | 组件间认证 | 至少 32 字符，不用于用户登录 |
| `BUILDER_VAULT_MASTER_KEY` | 凭据加密 | 各组件一致，随数据备份 |
| `CONTROL_PLANE_BOOTSTRAP_ADMIN` / `PASSWORD` | 空数据库初始管理员 | 密码完整名称为 `CONTROL_PLANE_BOOTSTRAP_PASSWORD`，12–72 字节 |
| `CONTROL_PLANE_SEED_USERS` | Go 演示账号初始化 | 发布配置固定为 `false` |
| `BUILDER_SEED_USERS` | Java 演示账号初始化 | 发布配置固定为 `false` |
| `BUILDER_ALLOW_LOCAL_ENVIRONMENT` | 是否允许 Local Environment | 默认 `false` |
| `BUILDER_OAUTH_PUBLIC_URL` | 用户可访问的公开 origin | 必须与 OAuth 回调配置一致 |
| `DASHSCOPE_API_KEY` | 默认 DashScope 模型凭据 | 只在使用该模型路径时需要 |
| `BUILDER_E2B_API_KEY` | E2B 环境凭据 | 仅对应 Sandbox 路径需要 |

<span id="agent-api-配置" />

## 统一服务调用的配置

Session / Turn 在控制面保存调用、事件、命令和 Webhook 状态，使用持久 Store 后可跨进程恢复。以下属于控制面进程配置，与后面的 Managed Dataplane 配置分别生效：

| 配置 | 默认或来源 | 用途 |
| --- | --- | --- |
| `service-controlplane --service-event-retention` | `720h`，`0` 关闭清理 | 清理超过保留期的终态 Turn 增量事件，累计快照保留；旧 cursor 返回 410 后重新读取 snapshot |
| `CONTROL_PLANE_ENDPOINT_CREDENTIAL_KEY` | 未设置时回退平台 JWT secret | 加密 Webhook 签名密钥；保留历史配置名，多副本和备份恢复时保持一致。应用 API key 只保存哈希 |
| `service-controlplane --enable-asdp` | `true` | 初始化运行通道处理器；当前 HTTP worker 也复用它，HTTP 传输不要求 worker 可访问 gRPC 端口 |

Application 的并发和 token 预算通过 Application API 管理；Session 的超时、单次任务预算和输入输出契约在创建会话时确定。公共 Session Webhook 使用控制面的 HTTPS 目标校验和签名投递，数据面原生 Webhook 的 allowed-hosts 配置不控制这条公共调用路径。

## Managed 原生会话 API 配置

这些是 **Dataplane 的 Spring 配置项**。通过实际加载的 application.yml、启动参数或传入进程的环境配置设置；仅往 Compose 的 `.env` 加一行不会自动传给容器，需要在服务定义中映射并重建 data 容器。

| 配置项 | 默认值 | 用途 |
| --- | --- | --- |
| `builder.agent-api.files.max-bytes` | `16777216` | 单文件上传上限（16 MiB），不改变模型或上下文限制 |
| `builder.agent-api.webhooks.allowed-hosts` | 空 | 允许投递的精确主机名，多个以逗号分隔；仅 HTTPS 443，默认不允许注册目的地址 |
| `builder.agent-api.webhooks.poll-ms` | `2000` | Webhook 投递轮询间隔（毫秒） |
| `builder.agent-api.pricing.models` | `{}` | JSON 字符串：模型名到每百万输入/输出 token 单价的映射 |
| `builder.agent-api.pricing.currency` | `USD` | 估算费用币种；应与 max_cost 预算一致 |
| `builder.agent-api.trace-enabled` | `false` | 管理员诊断；启用后仍检查 session 所有者及 ROLE_ADMIN / ROLE_SESSION_TRACE |
| `builder.agent-api.inbox-poll-ms` | `1000` | 持久任务队列的派发轮询间隔（毫秒） |
| `builder.agent-api.export-poll-ms` | `5000` | 原生日志公共事件补导出轮询间隔（毫秒），不是 SSE token 刷新周期 |

在 Dataplane 实际加载的 YAML 中，例如：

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

替换为你的通知主机和模型标识。示例价格只用于展示格式，实际价格由部署方维护。未配置价格时费用显示不完整，不能按零费用处理。SSE 消息与工具增量默认持久保存，无需开启 preview。

多副本共享 Data Plane 数据库及支持条件写入的 BaseStore；工作文件的 Filesystem 也可使用分布式后端。日志位置见[存储说明](/v2/zh/service/session-event-log)。代理应关闭 SSE 缓冲、及时转发并配置足够的读取超时；15 秒心跳只保持连接，不表示模型有输出。

## 文件与组件地址

发布配置统一挂载 `/data/workspaces`。控制面使用 `CONTROL_PLANE_WORKSPACE_ROOT`，Java 使用 `BUILDER_WORKSPACE_ROOT`。产物目录由 `CONTROL_PLANE_ARTIFACT_ROOT` 指定。

`BUILDER_CONTROL_URL`、`BUILDER_DATA_URL`、`BUILDER_SCHEDULER_URL` 是组件内部可达地址。不要用浏览器里的 `localhost` 替代它们。

## 版本与迁移

Dataplane/Scheduler 默认使用 Hibernate `update`，Go 在启动时执行迁移。`BUILDER_JPA_DDL_AUTO=validate` 只校验已有表，不初始化新数据库；仅在已自行完成 schema 管理时使用。升级前按[运维指南](/v2/zh/service/operations)备份和演练。

## 修改后如何确认生效

先区分部署配置和 Agent 配置，按下面的范围验证：

| 修改位置 | 操作与验证 |
| --- | --- |
| Compose `.env` | 重新创建受影响容器；仅 `docker compose restart` 不会把新的环境变量应用到已有容器 |
| Helm values / Secret | 按生产安装流程更新，并确认受影响 Pod 使用新配置；环境变量不会在已有进程中自动刷新 |
| Agent Instructions / Definition | 通过 definition API 更新；按需发布 Workspace revision，并创建新 Session 验证 |
| Session defaults | 新建 Session 验证继承值；已有 Session 的显式选择需要单独检查 |
| Memory 文档正文 | 要求 Agent 再次读取；旧回复不会因知识更新自动改写 |

例如修改默认模型凭据后，在安装目录按[部署准备](/v2/zh/service/quickstart)的 Compose 流程重新创建服务，检查健康状态，再通过 API 创建新 Managed 会话并提交简单请求。模型请求成功后，再执行[CRM 方案交付案例](/v2/zh/service/cases/in-product-delivery)的固定输入检查；如果进一步接入 Memory，再验证资源读取，可以分别定位模型配置和资源绑定问题。

验收记录保留修改项名称、应用版本、重建时间和新 Session ID；不记录密钥原文。修改 bootstrap 配置不会覆盖数据库中已存在的管理员密码，处理方式见[账号参考](/v2/zh/service/access)。


## 本地源码构建：Ollama

本地 Dataplane 已引入原生 `agentscope-extensions-model-ollama` 适配器。
`BUILDER_MODEL_PROVIDER` 默认是 `ollama`，`OLLAMA_MODEL` 默认是 `qwen4:35b-a3b`。
宿主机直接运行 JVM 时，`OLLAMA_BASE_URL` 默认是 `http://127.0.0.1:11434`；
源码 Compose 为 Docker Desktop 传入 `http://host.docker.internal:11434`。
地址不同时，请在 Dataplane 进程设置此环境变量；显式指定提供商的模型 ID 也读取它。

Agent 的模型留空时使用默认 Spring 模型；填写 `ollama:qwen4:35b-a3b` 时，
使用原生 Ollama 提供商。切换 DashScope 时设置 `BUILDER_MODEL_PROVIDER=dashscope`
和 `DASHSCOPE_API_KEY`。Ollama 不需要公有云账号。Service 的存储独立于 `claw.home`。

在仓库根目录构建修改后的源码并启动 Service：

```bash
docker compose -f agentscope-service/docker-compose.yml up -d --build
```

打开 `http://localhost:18080`。需要先启动 Docker Desktop，并在 Ollama 安装相应模型。
上游发布的镜像不包含这些本地改动；`deploy/compose.yaml` 不会构建修改后的源码。

## 控制台语言（本地改造）

登录页和控制台顶部支持英文 / 简体中文切换。有效的已保存偏好优先，否则按 `navigator.languages` 顺序选择首个支持的语言，最终回退英文。选择保存为 `agentscope.console.locale`，兼容此前的 `agentscope.language`；浏览器存储不可用时仍可切换。

保留 i18next / react-i18next，参考示例 Service 工程的语言选择规则、选择器样式及公共术语。英文原文作为回退，无需维护重复的英文词典；`frontend/src/i18n/zh-CN.ts` 按需加载，首次渲染等待语言初始化，加载失败回退英文。切换失败时保留当前语言并提示重试。切换不会重建表单，已输入内容保留。

当前翻译覆盖登录、导航、对话、智能体、团队、工作流、事项、资源管理及账号设置，并包含常见状态和角色标签。已识别的界面错误会翻译，未知服务端消息保留原文。用户定义的资源名称、用户名和技术标识保持原样；详细后端运行状态仍需联调验证。扩展时在 `agentscope-service/frontend/src/i18n/zh-CN.ts` 添加中文条目，页面使用 `react-i18next` 的 `useTranslation()`；动态参数采用命名 `{{placeholder}}`，与参考工程的 `{0}` 语法不同。资源 ID、接口字段、用户输入及模型输出保持原样。

语言选择使用现有 Radix 下拉菜单。基础表单样式放入 CSS base 层，使 Tailwind 尺寸工具类正常生效；边框统一使用主题颜色，并收紧对话页间距、空态和侧栏账号操作区。

在 `agentscope-service/frontend` 依次运行 `npm test`、`npm run lint`、`npm run build`、`npm run test:i18n:offline`。离线浏览器检查拦截所有请求，不启动服务器、不占端口，使用模拟数据验证八个页面、语言持久化、表单草稿和响应式布局。Windows 默认使用已安装的 Microsoft Edge，可通过 `CONSOLE_BROWSER_CHANNEL` 覆盖；截图输出到 `CONSOLE_SCREENSHOT_DIR` 或临时目录。此检查不代表真实后端联调已通过。

修改前端源码后，在仓库根目录重建控制台：`docker compose -f agentscope-service/docker-compose.yml up -d --build control`。

前端依赖安装使用 `agentscope-service/frontend/.npmrc` 配置的公共 npm 源。`package-lock.json` 中公共依赖的 `resolved` 地址应可匿名下载；写入宿主机私有制品库地址会导致 Docker 内 `npm ci` 报 E401。无需将宿主机 npm 凭据复制进镜像。

## 托管会话无回复排查（本地修复）

容器健康或 Ollama 模型列表可达，不代表 Turn 已成功执行。若 Dataplane 报 `Invalid agentId`，且实例 ID 含 `namespace:...`，故障发生在模型调用前：Service 将命名空间 owner 直接拼入仅允许安全路径字符的内部 ID。本地修复保留合法旧 ID，对不合法或超长组合使用确定性的元组标识；运行实例和原生日志共用相同标识，不修改数据库中的 Agent/Session ID，也不放宽底层校验。此问题与 Ollama 适配器无关。

若网关日志出现 `/api/v1/events` WebSocket 403，检查浏览器 Origin 和转发 Host 是否一致。control-api 路由使用 `PreserveHostHeader` 保留外部 Host，同时继续移除内部认证头和 Environment key；不要关闭控制面的同源或身份校验。

由本人备份未持久化工作区后，重建 data 和 gateway：`docker compose -f agentscope-service/docker-compose.yml up -d --build data gateway`。完成后新建会话验证实际回复与事件连接；离线回归测试不等于已完成真实模型联调。

### Ollama 上下文超限与聊天错误提示

普通 Chat 的消息和失败事件也通过持久化 outbox 投递到控制面；任务会话继续使用原有 attempt/generation/turn 隔离校验。聊天收到 `session.error` 后显示失败原因并结束等待。若网页仍显示旧状态，刷新页面后重新发送；升级前未投递的旧事件不会自动补发。

数据面使用原生 `OllamaOptions.numCtx` 设置上下文，默认 `8192`。默认模型与 Agent 中显式填写的 `ollama:<模型名>` 均使用该配置。同一数值也写入原生模型的 `contextWindowSize` 元数据，使 Harness 的预算与 Ollama 请求容量保持一致。上下文包括系统提示、工具说明、历史和当前输入，并需留出输出空间；它不等于最大输出 token 数。

在仓库根目录的 PowerShell 中设置并重建镜像，然后由操作者更新容器：

```powershell
$env:OLLAMA_CONTEXT_LENGTH = "8192"
docker compose -f agentscope-service/docker-compose.yml build data control
docker compose -f agentscope-service/docker-compose.yml up -d --no-deps data control
```

源码与前端变更需要先构建；以后仅调整该变量时，不需要重建镜像，执行上面的 `up` 更新 data 即可。也可以将 `OLLAMA_CONTEXT_LENGTH=8192` 写入 `agentscope-service/.env`（Compose 默认读取该项目目录的 `.env`；当前 shell 同名变量优先）。直接运行 Java 时使用 `builder.ollama.context-length` 或 `OLLAMA_CONTEXT_LENGTH`。这通过每次请求的 `options.num_ctx` 生效，无需修改 Windows 全局环境变量或重启 Ollama。

Harness 会在最终模型请求边界自动压缩较早的对话：扣除系统指令、注入材料、工具说明、输出预留和安全余量后，再计算可用的历史预算。压缩保留摘要与近期对话，不删除聊天的持久化事件历史。缺少模型窗口元数据时，预算无法跟随 Ollama 请求的实际容量。压缩后仍可能因为必要指令、本次输入或工具结果过大，以及摘要生成失败而超限。应先检查启用的工具和注入材料、核实实际模型窗口，再根据资源调整容量，无需常规手动删除聊天历史。模型处理请求后可读取 `http://127.0.0.1:11434/api/ps` 中的 `context_length` 核实实际加载值。更长上下文增加 KV 缓存内存/显存占用和长输入处理时间；可能增加系统内存卸载、降低并发能力，资源不足时也可能加载失败。不会自动提升模型能力，不建议直接调到标称最大上下文。

聊天对话区按原生消息 ID 识别内部上下文压缩摘要，不将其作为真实用户发言展示；原始事件仍保留在诊断视图。压缩完成事件也不会生成空助手气泡。原生文本增量按 item ID 合并，最终消息替换增量，避免重复助手回复。

### 聊天历史浏览

聊天页首次会跨事件分页读取，在历史足够时展示至少 20 条可读的用户或助手消息，避免将 100 条流式事件误当成一页对话。每次最多读取 20 页、每页 500 条事件，极长流式记录仍可能需要继续加载。向上滚动接近顶部时自动补充历史，并保持当前可见消息的位置；保留手动加载按钮作为备用。只有位于底部附近时才跟随新回复，阅读历史时可点击“回到最新”。对话区域按视口高度展开，输入框随多行内容增高。原始事件仍可切换到诊断视图查看。

对话列表与对话工作区使用相同的可用视窗高度，并各自滚动；窄屏下可在列表与当前对话之间切换。在 `agentscope-service/frontend` 运行 `npm run check:i18n` 检查源码词条、硬编码文本和插值参数；构建后运行 `npm run test:i18n:offline`，无需启动服务即可验证语言切换与对话布局。
