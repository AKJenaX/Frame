import type { MetricTurn } from "./execution-metrics";
import { Fragment } from "react";
import { Check, CircleAlert, LoaderCircle, Sparkles } from "lucide-react";
import type { AgentAnswer, AgentInputRequest } from "@fal-ai/client";
import type { AnswerCommand, Snapshot } from "./types";
import { active, terminal } from "./recovery";
import { agentStatus, orderedOutput } from "./output";
import { ArtifactCards, MediaResults, type UseReference } from "./MediaResults";
import { Exposure } from "./Exposure";
import { Questions } from "./Questions";

function fallback(value: unknown, description: string) {
  const text =
    typeof value === "object" && value !== null && "fallback_text" in value
      ? value.fallback_text
      : undefined;
  return typeof text === "string" && text
    ? text
    : `Unsupported agent ${description}.`;
}

export function AgentOutput({
  metricTurn,
  observing = false,
  snapshot,
  prompt,
  label,
  onAnswer,
  saved,
  inputDisabled,
  agentAllowed = true,
  onRefresh,
  disabled,
  onUseReference,
  reuseDisabledReason,
}: {
  observing?: boolean;
  metricTurn?: MetricTurn;
  snapshot: Snapshot;
  prompt?: string;
  label?: string;
  onAnswer: (request: AgentInputRequest, answer: AgentAnswer) => void;
  saved?: AnswerCommand;
  inputDisabled: boolean;
  agentAllowed?: boolean;
  onRefresh: () => void;
  disabled: boolean;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
}) {
  const output = orderedOutput(snapshot);
  const status = agentStatus(snapshot, output);
  const live = observing && active(snapshot);
  const reported = new Set(snapshot.output.map((item) => item.id));
  const stage =
    live &&
    !output.some(
      (item) =>
        item.type === "fal.artifact" &&
        item.files?.some((file) => file.role !== "thumbnail"),
    )
      ? output.find(
          (item) =>
            item.type === "fal.operation" &&
            reported.has(item.id) &&
            item.status === "in_progress" &&
            item.kind === "generation",
        )
      : undefined;
  const linked = new Map<string, string[]>();
  for (const op of output) {
    if (op.type !== "fal.operation") continue;
    for (const id of new Set(op.artifact_ids)) {
      if (!linked.has(id)) linked.set(id, []);
      linked.get(id)!.push(op.id);
    }
  }
  const artifacts = output.filter((item) => item.type === "fal.artifact");
  // Keep streaming output in provider order. Once settled, group this request's
  // artwork at the first result without changing the order of messages or inputs.
  const settled = terminal(snapshot);
  return (
    <>
      <div
        className="status"
        role="status"
        data-state={snapshot.status}
        data-failures={status.failed > 0}
      >
        <span className={live ? "pulse" : ""} />
        {status.label}
      </div>
      {output.map((item) => (
        <Fragment key={item.id}>
          {item.type === "message" ? (
            item.content.map((part, index) =>
              part.type === "output_text" ? (
                <p className="assistant-text" key={`text:${index}`}>
                  {part.text}
                </p>
              ) : (
                <p
                  className="block-fallback"
                  key={part.type === "fal.block" ? part.id : `unknown:${index}`}
                >
                  {fallback(part, "block")}
                </p>
              ),
            )
          ) : item.type === "fal.operation" ? (
            <div
              className="operation"
              data-state={item.status}
              data-stage={stage === item}
              data-live={
                live &&
                reported.has(item.id) &&
                item.status === "in_progress" &&
                item.kind === "generation"
              }
            >
              <span>
                {item.status === "completed" ? (
                  <Check size={15} />
                ) : item.status === "failed" ? (
                  <CircleAlert size={16} />
                ) : item.status === "in_progress" ? (
                  <LoaderCircle size={16} />
                ) : (
                  <Sparkles size={15} />
                )}
              </span>
              {stage === item && <Exposure />}
              <div>
                {item.name}
                <small>
                  {!reported.has(item.id) && "Last reported: "}
                  {item.status.replaceAll("_", " ")}
                  {item.progress
                    ? ` · ${item.progress.message || `${item.progress.completed}${item.progress.total === undefined ? "" : `/${item.progress.total}`} completed`}`
                    : ""}
                  {item.error ? ` · ${item.error.message}` : ""}
                </small>
                {item.progress &&
                  typeof item.progress.total === "number" &&
                  item.progress.total > 0 &&
                  item.progress.completed >= 0 &&
                  item.progress.completed <= item.progress.total && (
                    <progress
                      aria-label={item.name}
                      max={item.progress.total}
                      value={item.progress.completed}
                    />
                  )}
                <details className="trace">
                  <summary>Operation ID</summary>
                  <small className="operation-id">Operation {item.id}</small>
                </details>
              </div>
            </div>
          ) : item.type === "fal.artifact" ? (
            !settled || item === artifacts[0] ? (
              <ArtifactCards
                metricTurn={metricTurn}
                artifacts={settled ? artifacts : [item]}
                prompt={prompt}
                label={label}
                onUseReference={onUseReference}
                reuseDisabledReason={reuseDisabledReason}
                artifactDetails={(artifact) =>
                  [
                    "Artifact " + artifact.id,
                    ...(artifact.produced_by
                      ? ["Produced by " + artifact.produced_by]
                      : (linked.get(artifact.id) ?? []).map(
                          (id) => "Linked operation " + id,
                        )),
                  ].join(" \u00b7 ")
                }
              />
            ) : null
          ) : item.type === "fal.input_request" ? (
            (() => {
              const pending = snapshot.pending.find(
                (request) =>
                  request.id === item.id && request.status === "pending",
              );
              return pending ? (
                <Questions
                  request={pending}
                  onAnswer={(answer) => onAnswer(pending, answer)}
                  disabled={inputDisabled || !agentAllowed}
                  saved={saved}
                />
              ) : (
                <section className="question">
                  <p>{item.prompt}</p>
                  <small>
                    {item.status === "pending"
                      ? "This input is no longer awaiting an answer."
                      : `Input ${item.status}.`}
                  </small>
                </section>
              );
            })()
          ) : (
            <p className="block-fallback">{fallback(item, "output")}</p>
          )}
        </Fragment>
      ))}
      {status.failed > 0 &&
        artifacts.some((artifact) =>
          artifact.files?.some((file) => file.role !== "thumbnail"),
        ) && (
          <p className="result-warning">
            {status.failed} {status.failed === 1 ? "operation" : "operations"}{" "}
            failed in this response. See operation details.
          </p>
        )}
      <MediaResults
        snapshot={{
          ...snapshot,
          artifacts,
        }}
        onRefresh={onRefresh}
        disabled={disabled}
        showCards={false}
      />
      {snapshot.error && (
        <div className="error" role="alert">
          {snapshot.error.message}
        </div>
      )}
    </>
  );
}
