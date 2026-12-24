---
title: "文件与产物"
description: "把文件作为任务输入交给 Agent，并读取、下载和检查实际交付的产物。"
en_link: /v2/en/service/files
---

当一项任务需要处理报告、图片或其他文件时，应用可以先把材料上传到 Session，再在任务输入中引用返回的文件 ID。任务完成后，应用读取实际产物记录，将能够访问的结果交付给用户。本页沿着这个过程说明如何传入材料和取得文件结果。

Agent 通过工具读写文件时，工作位置由 Environment 决定；上传到 Session 的文件用于传递材料，而 Artifact 记录明确交付的结果。因此，Agent 在工作目录里写出了一个文件，并不意味着业务应用已经能下载它。应用应根据服务返回的文件或产物记录获取内容。

## 上传会话文件

以下示例沿用[通过 Session API 接入应用](/v2/zh/service/service-api)中的 Session 和应用凭据，并假设本地已有 `report.pdf`。上传接口返回文件的 `id`；应用保存这个值，随后以 `file_id` 放入结构化消息。文件最多为 16 MiB，并归属于当前 Session，其他 Session 不能直接引用它。

```bash
FILE_JSON=$(curl --fail-with-body -sS "$SESSION_URL/files" \
  -H "X-API-Key: $AGENTSCOPE_API_KEY" -H 'Idempotency-Key: report-file-001' \
  -H 'X-File-Name: report.pdf' -H 'Content-Type: application/pdf' \
  --data-binary @report.pdf)
FILE_ID=$(printf '%s' "$FILE_JSON" | jq -er '.id')
curl --fail-with-body -sS "$SESSION_URL/turns" \
  -H "X-API-Key: $AGENTSCOPE_API_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: review-report-001' \
  -d "$(jq -n --arg id "$FILE_ID" \
    '{input:[{role:"user",content:[{type:"text",text:"Review this report"},{type:"file",file_id:$id}]}]}')"
```

这个输入格式适用于 Managed Agent。Team 和 Workflow 接收业务定义的任务输入，Service 会将其中的会话文件关联为任务附件；执行器仍需具备读取和处理附件的能力。External 或 Hosted 的直接对话不自动获得 Managed 的文件输入能力，接入前检查 `file_input`。

上传重试时使用相同的 key、文件名、内容类型和字节内容。如果其中任意一项改变，应使用新 key。`X-File-Name` 的非 ASCII 字符需要 UTF-8 百分号编码。上传只负责保存文件，模型是否能够理解 PDF、图片或音频，还取决于模型和工具配置。

## 下载与交付

调用 `GET /files` 可以列出会话输入文件；下载内容仍需 Session 的读取权限。下载地址不是可公开转发的永久链接。

```bash
curl --fail-with-body -sS "$SESSION_URL/files/$FILE_ID/content" \
  -H "X-API-Key: $AGENTSCOPE_API_KEY" -o downloaded-report.pdf
```

Managed Session 可以通过 `POST /artifacts` 将已上传的文件显式发布为产物，请求体为 `{"file_id":"RETURNED_FILE_ID"}`，并提供幂等键。产物也可以引用可访问的外部 HTTPS 资源。应用从快照或 `/artifacts` 中取得实际产物记录，再按照它的文件引用下载；不要根据 Agent 回复中猜测的路径拼接下载地址。

Team 和 Workflow 的任务产物由执行器回报，应用可以从 Turn 的 `/artifacts` 查看，再使用 `/turns/{turnId}/artifacts/{artifactId}` 下载。验收时应检查文件内容、版本和访问权限，不能仅凭任务返回 `completed` 判断交付物正确。[文档核验](/v2/zh/service/cases/document-verification)和[产品内文件交付](/v2/zh/service/cases/in-product-delivery)说明了业务端如何使用这些结果。

## 控制台对话附件

在“对话”输入框点击附件按钮选择文件，也可以拖入文件或粘贴截图。发送前可以查看文件名、图片缩略图并移除附件；允许仅发送附件。每条消息最多 5 个文件，单个文件最多 16 MiB。上传或解析失败时保留草稿与附件，重试复用已上传文件和同一提交标识。

当前此入口支持 Managed Agent。图片以原生多模态消息传给模型，因此需要支持视觉的模型；本地已核对的 `qwen4:35b-a3b` 报告包含 `vision` 能力。文本文档、PDF、Word、Excel 和 PowerPoint 由数据面通过 Apache Tika 提取正文后传给模型，单个文档正文最多 60,000 字符，超过上限会报错而不静默截断。图片中的文字依赖视觉模型；没有可提取文字的扫描文档需要 OCR，或者将页面截图作为图片发送。图表布局、公式和嵌入图片不保证随正文提取保留。大量正文仍会占用模型上下文预算。

附件保存在当前会话的文件存储中；不会自动成为共享记忆库。聊天附件接口先校验 Chat 的所有者和命名空间，再代理到原生 Session API，防止直接跨会话读取文件。文件上传使用 `POST /api/v1/chats/{chatId}/files`；发送时在原有 `message` 外提供 `fileIds` 数组和 `Idempotency-Key`。

assistant-ui 官方的 [File Attachments](https://www.assistant-ui.com/docs/guides/attachments) 和 [ExternalStoreRuntime](https://www.assistant-ui.com/docs/runtimes/custom/external-store) 支持附件选择、拖拽、粘贴、预览及自定义上传适配器，可对接现有后端，无须使用其云服务。它的附件界面不代替文档解析后端。本次复用现有 ConversationSurface 和原生 Session 文件接口，未引入第二套聊天运行时。

自动历史压缩会根据剩余对话预算约束摘要输出长度，但无法保证必要指令、工具定义和单次过大的当前输入一定能放下。最终预算校验仍然生效，超限会明确报错。附件消息入库后会替换临时预览，智能体可以继续处理，不再重复显示用户气泡。
