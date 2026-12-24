/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { useTranslation } from 'react-i18next';
import {
  entityDisplayName,
  useEntityIdentities,
} from "@/components/EntityIdentity";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ArrowLeft, Play, RefreshCw } from "lucide-react";
import {
  createDefinition,
  getDefinition,
  listDefinitions,
  listRevisions,
  listWorkflowPage,
  listWorkflowRuns,
  publishDefinition,
  startRun,
  updateDefinition,
  validateDefinition,
  type OrchestrationDefinition,
} from "@/api/orchestration";
import { listTeams } from "@/api/collaboration";
import { namespaceCan } from "@/lib/namespaceScope";
import { useControlPlaneScope } from "@/app/ScopeContext";
import { AgentPicker } from "@/components/AgentPicker";
import { SessionUsageCard } from "@/components/SessionUsageCard";
import { EmptyState } from "@/components/EmptyState";
import { Page, PageHeader } from "@/components/Page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { formatRelative } from "@/lib/format";
import { collectActivityPages } from "@/features/build/agents/useAgentActivity";
import {
  stateLabel,
  teamTone,
  terminalRun,
} from "@/features/teams/teamActivity";
import { parseWorkflow, summarizeOutput } from "./workflowModel";
import { WorkflowGraph } from "./WorkflowGraph";
import { WorkflowDesigner } from "./WorkflowDesigner";
const tabs = [
  "overview",
  "design",
  "activity",
  "versions",
  "connections",
  "settings",
];
function ErrorMessage({ error }: { error: unknown }) {
  return error ? (
    <p
      role="alert"
      className="rounded-md bg-red-50 p-3 text-sm text-destructive"
    >
      {String(error)}
    </p>
  ) : null;
}
export default function DefinitionsPage() {
  const { definitionId } = useParams();
  return definitionId ? (
    <WorkflowDetail key={definitionId} id={definitionId} />
  ) : (
    <WorkflowList />
  );
}
function WorkflowList() {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const canCreate = namespaceCan(scope.roles, "configure");
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [agent, setAgent] = useState("");
  const query = useQuery({
    queryKey: ["workflow-list", scope.tenant, scope.namespace, page, archived],
    queryFn: () =>
      listWorkflowPage(scope.tenant, scope.namespace, page * 20, archived),
  });
  const create = useMutation({
    mutationFn: () =>
      createDefinition({
        tenant: scope.tenant,
        namespace: scope.namespace,
        name: name.trim(),
        draftSpec: {
          nodes: [
            {
              key: "work",
              type: "agent",
              agentId: agent,
              issueMode: "inherit",
              failurePolicy: "fail_fast",
            },
          ],
          edges: [],
        },
      }),
    onSuccess: (result) =>
      navigate(
        scope.scopedPath(
          `/agent-center/workflows/${result.definition.id}?tab=design`,
        ),
      ),
  });
  return (
    <Page>
      <PageHeader
        title={translate("Workflows")}
        description={translate("Design repeatable work, publish a version and follow each execution.")}
        actions={
          canCreate && (
            <Button onClick={() => setCreating(true)}>{translate("Create Workflow")}</Button>
          )
        }
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={archived}
          onChange={(e) => {
            setArchived(e.target.checked);
            setPage(0);
          }}
        />
        {translate("Include archived")}
      </label>
      <ErrorMessage error={query.error} />
      {query.isLoading ? (
        <p>{translate("Loading Workflows…")}</p>
      ) : query.data?.definitions.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {query.data.definitions.slice(0, 20).map((d) => (
            <Link
              className="rounded-xl border border-border bg-white p-5 hover:border-primary"
              key={d.id}
              to={scope.scopedPath(`/agent-center/workflows/${d.id}`)}
            >
              <div className="flex justify-between gap-3">
                <span className="font-semibold">{d.name}</span>
                <Badge>
                  {d.archivedAt ? translate("Archived") : translate("Draft {{value0}}", { value0: (d.draftVersion) })}
                </Badge>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                {d.description || translate("No description yet.")}
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                {d.draftSpec.nodes.length} {translate("steps · Updated")}{" "}
                {formatRelative(d.updatedAt)}
              </p>
            </Link>
          ))}
        </div>
      ) : (
        !query.isError && (
          <EmptyState
            title={translate("No Workflows")}
            description={canCreate
              ? translate("Create a Workflow, configure its steps, then publish a version to run it.")
              : translate("No workflows are available in this namespace yet.")}
            action={canCreate && (
              <Button onClick={() => setCreating(true)}>{translate("Create Workflow")}</Button>
            )}
          />
        )
      )}
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={!page}
          onClick={() => setPage(page - 1)}
        >{translate("Previous")}</Button>
        <Button
          variant="outline"
          disabled={(query.data?.definitions.length || 0) <= 20}
          onClick={() => setPage(page + 1)}
        >{translate("Next")}</Button>
      </div>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{translate("Create Workflow")}</DialogTitle>
            <DialogDescription>{translate("Start with an Agent step, then add branches, approvals or other steps.")}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <form
              className="min-w-0 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <label className="block text-sm">
                {translate("Name")}
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>
              <AgentPicker
                value={agent}
                onChange={setAgent}
                required
                aria-label={translate("Initial Workflow Agent")}
              />
              <ErrorMessage error={create.error} />
              <Button disabled={!name.trim() || !agent || create.isPending}>{translate("Create")}</Button>
            </form>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
function WorkflowDetail({ id }: { id: string }) {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = tabs.includes(params.get("tab") || "")
    ? params.get("tab")!
    : "overview";
  const detail = useQuery({
    queryKey: ["workflow", scope.tenant, scope.namespace, id],
    queryFn: () => getDefinition(id),
  });
  const revisions = useQuery({
    queryKey: ["workflow-revisions", scope.tenant, scope.namespace, id],
    queryFn: () => listRevisions(id),
  });
  const history = useQuery({
    queryKey: ["workflow-history", scope.tenant, scope.namespace, id],
    queryFn: ({ signal }) =>
      collectActivityPages(
        async (offset) =>
          (await listWorkflowRuns(scope.tenant, scope.namespace, id, offset))
            .runs || [],
        signal,
      ),
    enabled: tab === "overview" || tab === "activity",
    refetchInterval: tab === "overview" || tab === "activity" ? 15000 : false,
    refetchIntervalInBackground: false,
  });
  const teams = useQuery({
    queryKey: ["workflow-teams", scope.tenant, scope.namespace],
    queryFn: () => listTeams(scope.tenant, scope.namespace),
    enabled: tab === "design",
  });
  const subrevisions = useQuery({
    queryKey: ["workflow-sub-revisions", scope.tenant, scope.namespace],
    queryFn: async () => {
      const all = await listDefinitions(scope.tenant, scope.namespace);
      const values = [];
      for (const d of all.definitions.filter((d) => !d.archivedAt)) {
        const result = await listRevisions(d.id);
        values.push(
          ...result.revisions.map((r) => ({
            id: r.id,
            name: `${d.name} · v${r.revision}`,
          })),
        );
      }
      return values;
    },
    enabled: tab === "design",
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [baseVersion, setBaseVersion] = useState<number>();
  const [validation, setValidation] = useState("");
  const [revisionId, setRevisionId] = useState("");
  const [launch, setLaunch] = useState(false);
  const [input, setInput] = useState("{}");
  const [issueMode, setIssueMode] = useState("new");
  const [issue, setIssue] = useState("");
  const [requestKey, setRequestKey] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState("all");
  const [page, setPage] = useState(0);
  const definition = detail.data?.definition;
  const text =
    draft ??
    JSON.stringify(definition?.draftSpec || { nodes: [], edges: [] }, null, 2);
  const parsed = parseWorkflow(text);
  const dirty = draft !== null;
  const canEdit = namespaceCan(scope.roles, "configure") && !definition?.archivedAt;
  const versions = revisions.data?.revisions || [];
  const selectedRevision =
    versions.find((r) => r.id === revisionId) || versions[0];
  const change = (value: string) => {
    if (draft === null) setBaseVersion(definition?.version);
    setDraft(value);
    setValidation("");
  };
  const refresh = () => {
    void qc.invalidateQueries({
      queryKey: ["workflow", scope.tenant, scope.namespace, id],
    });
    void qc.invalidateQueries({
      queryKey: ["workflow-revisions", scope.tenant, scope.namespace, id],
    });
    void qc.invalidateQueries({
      queryKey: ["workflow-history", scope.tenant, scope.namespace, id],
    });
    void qc.invalidateQueries({ queryKey: ["workflow-list"] });
  };
  const save = useMutation({
    mutationFn: () =>
      updateDefinition(id, {
        draftSpec: parsed.spec,
        expectedVersion: baseVersion ?? definition?.version,
      }),
    onSuccess: () => {
      setDraft(null);
      setBaseVersion(undefined);
      setValidation("Draft saved. Validate and publish when ready.");
      refresh();
    },
  });
  const validate = useMutation({
    mutationFn: () => validateDefinition(id, parsed.spec!),
    onSuccess: () => setValidation("Valid workflow"),
    onError: (error) => setValidation(String(error)),
  });
  const publish = useMutation({
    mutationFn: () => publishDefinition(id, definition?.version),
    onSuccess: (r) => {
      setRevisionId(r.revision.id);
      setValidation(`Published version ${r.revision.revision}`);
      refresh();
    },
  });
  const start = useMutation({
    mutationFn: () => {
      const value = JSON.parse(input);
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Input must be a JSON object.");
      return startRun(id, {
        revisionId: selectedRevision?.id,
        idempotencyKey: requestKey,
        input: value,
        ...(issueMode === "existing"
          ? { issueId: issue.trim() }
          : {
              issue: {
                title: issue.trim(),
                description: "Started from Workflow " + definition?.name,
              },
            }),
      });
    },
    onSuccess: (r) =>
      navigate(scope.scopedPath(`/work/executions/${r.run.id}`)),
  });
  const selectTab = (value: string) => {
    const p = new URLSearchParams(params);
    p.set("tab", value);
    setParams(p);
  };
  const records = history.data || [];
  const identities = useEntityIdentities(
    records.map((r) => ({ type: "issue", ref: r.rootIssueId })),
  );
  if (detail.isLoading) return <Page>{translate("Loading Workflow…")}</Page>;
  if (!definition)
    return (
      <Page>
        <ErrorMessage error={detail.error || "Workflow unavailable"} />
        <Button onClick={() => detail.refetch()}>{translate("Retry")}</Button>
      </Page>
    );
  const filtered = records.filter(
    (r) =>
      (state === "all" ||
        (state === "active" && !terminalRun(r.state)) ||
        r.state === state) &&
      `${r.id} ${entityDisplayName(identities, "issue", r.rootIssueId)} ${summarizeOutput(r.input)} ${summarizeOutput(r.output)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const safePage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 12) - 1),
  );
  const runList = (compact = false) => (
    <div className="rounded-xl border border-border bg-white p-5">
      <h3 className="font-semibold">
        {compact ? translate("Recent executions") : translate("Executions")}
      </h3>
      <ErrorMessage error={history.error} />
      {!compact && (
        <div className="my-4 flex flex-wrap gap-2">
          <Input
            className="min-w-48 flex-1"
            aria-label={translate("Search executions")}
            placeholder={translate("Search work item, input, result or Run ID")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
          <select
            aria-label={translate("Execution status")}
            className="rounded border border-border p-2 text-sm"
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">{translate("All states")}</option>
            <option value="active">{translate("In progress")}</option>
            {["succeeded", "partial_succeeded", "failed", "cancelled"].map(
              (v) => (
                <option key={v} value={v}>
                  {stateLabel(v)}
                </option>
              ),
            )}
          </select>
        </div>
      )}
      {history.isLoading ? (
        <p className="py-4 text-sm">{translate("Loading executions…")}</p>
      ) : (
        (compact
          ? records.slice(0, 5)
          : filtered.slice(safePage * 12, (safePage + 1) * 12)
        ).map((r) => (
          <Link
            key={r.id}
            to={scope.scopedPath(`/work/executions/${r.id}`)}
            className="mt-3 block rounded-lg border border-border p-3 hover:bg-muted/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {entityDisplayName(identities, "issue", r.rootIssueId)}
              </span>
              <Badge tone={teamTone(r.state)}>{stateLabel(r.state)}</Badge>
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
              {r.failureMessage ||
                r.waitReason ||
                summarizeOutput(r.output) ||
                summarizeOutput(r.input) ||
                translate("No output yet.")}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {translate("Version")}{" "}
              {versions.find((v) => v.id === r.definitionRevisionId)
                ?.revision || "—"}{" "}
              {translate("· Run")} {r.id.slice(0, 8)} · {formatRelative(r.createdAt)}
            </p>
          </Link>
        ))
      )}
      {!history.isLoading &&
        !history.error &&
        !(compact ? records : filtered).length && (
          <p className="py-5 text-sm text-muted-foreground">{translate("No matching executions.")}</p>
        )}
      {!compact && filtered.length > 12 && (
        <div className="mt-4 flex items-center justify-between text-xs">
          <span>
            {safePage * 12 + 1}–{Math.min((safePage + 1) * 12, filtered.length)}{" "}
            {translate("of")} {filtered.length}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!safePage}
              onClick={() => setPage(safePage - 1)}
            >{translate("Previous")}</Button>
            <Button
              size="sm"
              variant="outline"
              disabled={(safePage + 1) * 12 >= filtered.length}
              onClick={() => setPage(safePage + 1)}
            >{translate("Next")}</Button>
          </div>
        </div>
      )}
    </div>
  );
  return (
    <Page className="space-y-5">
      <Link
        className="inline-flex items-center gap-2 text-sm text-muted-foreground"
        to={scope.scopedPath("/agent-center/workflows")}
      >
        <ArrowLeft className="h-4 w-4" />
        {translate("Workflows")}
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {definition.name}
            <Badge>
              {definition.archivedAt
                ? translate("Archived")
                : selectedRevision
                  ? translate("Published v{{revision}}", { revision: versions[0].revision })
                  : translate("Unpublished")}
            </Badge>
          </span>
        }
        description={
          definition.description || translate("A versioned workflow for repeatable work.")
        }
        actions={
          <>
            <Button size="sm" variant="outline" onClick={refresh}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {translate("Refresh")}
            </Button>
            {namespaceCan(scope.roles, "write") && (
              <Button
                size="sm"
                disabled={!selectedRevision || !!definition.archivedAt}
                onClick={() => {
                  setRequestKey(crypto.randomUUID());
                  setLaunch(true);
                }}
              >
                <Play className="mr-2 h-4 w-4" />
                {translate("Run Workflow")}
              </Button>
            )}
          </>
        }
      />
      <nav
        aria-label={translate("Workflow sections")}
        className="flex overflow-x-auto border-b border-border"
      >
        {tabs.map((t) => (
          <button
            key={t}
            aria-current={tab === t ? "page" : undefined}
            onClick={() => selectTab(t)}
            className={`whitespace-nowrap border-b-2 px-4 py-3 text-sm capitalize ${tab === t ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
          >
            {t === "design" ? translate("Workflow design") : t}
          </button>
        ))}
      </nav>
      <ErrorMessage error={detail.error || revisions.error} />
      {dirty && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {translate("You have unsaved changes in Workflow design. Save the draft before publishing.")}
          {baseVersion !== definition.version
            ? translate("The server version has changed; save will detect the conflict.")
            : ""}
        </p>
      )}
      {tab === "overview" && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              [
                "Published version",
                versions[0] ? `v${versions[0].revision}` : "None",
              ],
              [
                "Steps",
                String(
                  selectedRevision?.spec.nodes.length ??
                    definition.draftSpec.nodes.length,
                ),
              ],
              [
                "In progress",
                history.isLoading || history.error
                  ? "—"
                  : String(records.filter((r) => !terminalRun(r.state)).length),
              ],
              [
                "Failed executions",
                history.isLoading || history.error
                  ? "—"
                  : String(records.filter((r) => r.state === "failed").length),
              ],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border p-4">
                <div className="text-2xl font-semibold">{translate(value || '')}</div>
                <p className="mt-1 text-sm text-muted-foreground">{translate(label || '')}</p>
              </div>
            ))}
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div>
              <p className="mb-3 text-sm font-medium">
                {selectedRevision
                  ? translate("Published topology · v{{value0}}", { value0: (selectedRevision.revision) })
                  : translate("Draft topology")}
              </p>
              <WorkflowGraph
                nodes={(
                  selectedRevision?.spec || definition.draftSpec
                ).nodes.map((n) => ({ id: n.key, label: n.key, type: n.type }))}
                edges={
                  (selectedRevision?.spec || definition.draftSpec).edges || []
                }
                onSelect={() => selectTab("design")}
              />
              <Button
                className="mt-3"
                variant="outline"
                onClick={() => selectTab("design")}
              >{translate("Open design")}</Button>
            </div>
            {runList(true)}
          </div>
        </>
      )}
      {tab === "design" && (
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <>
                <Button
                  disabled={!parsed.spec || !dirty || save.isPending}
                  onClick={() => save.mutate()}
                >{translate("Save draft")}</Button>
                <Button
                  variant="outline"
                  disabled={!parsed.spec || validate.isPending}
                  onClick={() => validate.mutate()}
                >{translate("Validate")}</Button>
                <Button
                  variant="outline"
                  disabled={
                    dirty || publish.isPending || save.isPending || !parsed.spec
                  }
                  onClick={() => publish.mutate()}
                >{translate("Publish saved draft")}</Button>
                {dirty && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setDraft(null);
                      setBaseVersion(undefined);
                      setValidation("");
                    }}
                  >{translate("Discard changes")}</Button>
                )}
              </>
            )}
            <span className="self-center text-xs text-muted-foreground">
              {translate("Draft")} {definition.draftVersion} {translate("· Changes apply to future published versions.")}
            </span>
          </div>
          <ErrorMessage error={save.error || publish.error || parsed.error} />
          {validation && (
            <p role="status" className="text-sm">
              {validation}
            </p>
          )}
          <ErrorMessage error={teams.error || subrevisions.error} />
          {parsed.spec && (
            <WorkflowDesigner
              spec={parsed.spec}
              onChange={(v) => change(JSON.stringify(v, null, 2))}
              readOnly={!canEdit}
              teams={teams.data?.items || []}
              revisions={subrevisions.data || []}
            />
          )}
          <details open={!parsed.spec}>
            <summary className="cursor-pointer text-sm font-medium">{translate("Advanced Workflow JSON")}</summary>
            <Textarea
              aria-label={translate("Workflow JSON")}
              className="mt-3 min-h-80 font-mono text-xs"
              disabled={!canEdit}
              value={text}
              onChange={(e) => change(e.target.value)}
            />
          </details>
        </div>
      )}
      {tab === "activity" && runList()}
      {tab === "versions" && (
        <div className="min-w-0 space-y-4">
          <p className="text-sm text-muted-foreground">{translate("Published versions are immutable. Existing runs and APIs keep their selected version.")}</p>
          {versions.map((r) => (
            <div key={r.id} className="rounded-xl border border-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-semibold">{translate("Version")} {r.revision}</span>
                  <span className="ml-3 text-xs text-muted-foreground">
                    {formatRelative(r.publishedAt)} · {r.spec.nodes.length}{" "}
                    {translate("steps")}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRevisionId(r.id);
                      selectTab("connections");
                    }}
                  >{translate("API target")}</Button>
                  {canEdit && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={dirty}
                      onClick={() => {
                        change(JSON.stringify(r.spec, null, 2));
                        selectTab("design");
                      }}
                    >{translate("Copy to draft")}</Button>
                  )}
                </div>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm">{translate("View immutable definition")}</summary>
                <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">
                  {JSON.stringify(r.spec, null, 2)}
                </pre>
              </details>
            </div>
          ))}
          {!versions.length && (
            <EmptyState
              title={translate("No published versions")}
              description={translate("Save and validate your draft, then publish it from Workflow design.")}
            />
          )}
        </div>
      )}
      {tab === "connections" &&
        (selectedRevision ? (
          <div className="min-w-0 space-y-4">
            <label className="block text-sm">
              {translate("API target version")}
              <select
                className="ml-3 rounded border border-border p-2"
                value={selectedRevision.id}
                onChange={(e) => setRevisionId(e.target.value)}
              >
                {versions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {translate("Version")} {r.revision}
                  </option>
                ))}
              </select>
            </label>
            <SessionUsageCard
              targetType="workflow"
              targetRef={id!}
              revisionId={selectedRevision.id}
              targetName={definition.name}
            />
          </div>
        ) : (
          <EmptyState
            title={translate("Publish a version first")}
            description={translate("An API always targets a published Workflow version.")}
          />
        ))}
      {tab === "settings" && (
        <WorkflowSettings
          key={definition.version}
          definition={definition}
          onSaved={refresh}
        />
      )}
      <Dialog open={launch} onOpenChange={setLaunch}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{translate("Run")} {definition.name}</DialogTitle>
            <DialogDescription>{translate("Execute a published version with explicit input. Each request creates a new Run.")}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <form
              className="min-w-0 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                start.mutate();
              }}
            >
              <label className="block text-sm">
                {translate("Version")}
                <select
                  className="mt-1 block w-full rounded border border-border p-2"
                  value={selectedRevision?.id || ""}
                  onChange={(e) => setRevisionId(e.target.value)}
                >
                  {versions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {translate("Version")} {r.revision}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                {translate("Work item")}
                <select
                  className="mt-1 block w-full rounded border border-border p-2"
                  value={issueMode}
                  onChange={(e) => {
                    setIssueMode(e.target.value);
                    setIssue("");
                  }}
                >
                  <option value="new">{translate("Create an Issue")}</option>
                  <option value="existing">{translate("Use an existing Issue")}</option>
                </select>
              </label>
              <Input
                aria-label={
                  issueMode === "new" ? translate("Issue title") : translate("Existing Issue ID")
                }
                value={issue}
                onChange={(e) => setIssue(e.target.value)}
                placeholder={
                  issueMode === "new"
                    ? translate("What should this workflow accomplish?")
                    : translate("Existing Issue UUID")
                }
                required
              />
              <label className="block text-sm">
                {translate("Input JSON")}
                <Textarea
                  className="mt-1 min-h-32 font-mono text-xs"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </label>
              <ErrorMessage error={start.error} />
              <Button
                disabled={!issue.trim() || !selectedRevision || start.isPending}
              >
                {translate("Start version")} {selectedRevision?.revision}
              </Button>
            </form>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
function WorkflowSettings({
  definition,
  onSaved,
}: {
  definition: OrchestrationDefinition;
  onSaved: () => void;
}) {
  const { t: translate } = useTranslation();
  const scope = useControlPlaneScope();
  const canEdit = namespaceCan(scope.roles, "configure");
  const [name, setName] = useState(definition.name);
  const [description, setDescription] = useState(definition.description || "");
  const [archived, setArchived] = useState(!!definition.archivedAt);
  const save = useMutation({
    mutationFn: () =>
      updateDefinition(definition.id, {
        name: name.trim(),
        description,
        archived,
        expectedVersion: definition.version,
      }),
    onSuccess: onSaved,
  });
  return (
    <form
      className="max-w-2xl space-y-4 rounded-xl border border-border p-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <fieldset
        disabled={!canEdit || save.isPending}
        className="min-w-0 space-y-4"
      >
        <label className="block text-sm">
          {translate("Name")}
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label className="block text-sm">
          {translate("Description")}
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => setArchived(e.target.checked)}
          />
          {translate("Archived · prevents starting or publishing new versions")}
        </label>
      </fieldset>
      <p className="break-all text-xs text-muted-foreground">
        {definition.id} {translate("· Version")} {definition.version}
      </p>
      <ErrorMessage error={save.error} />
      {canEdit && (
        <Button disabled={!name.trim() || save.isPending}>{translate("Save settings")}</Button>
      )}
    </form>
  );
}
