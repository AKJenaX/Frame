import type { MetricTurn } from "./execution-metrics";
import { Fragment } from "react";
import { Check, Sparkles } from "lucide-react";
import type { AgentAnswer, AgentInputRequest } from "@fal-ai/client";
import type { AnswerCommand, Snapshot } from "./types";
import { active } from "./recovery";
import { agentStatus, orderedOutput } from "./output";
import { ArtifactCards, MediaResults, type UseReference } from "./MediaResults";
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
  snapshot,
  prompt,
  onAnswer,
  saved,
  inputDisabled,
  onRefresh,
  disabled,
  onUseReference,
  reuseDisabledReason,
}: {
  metricTurn?: MetricTurn;
  snapshot: Snapshot;
  prompt?: string;
  onAnswer: (request: AgentInputRequest, answer: AgentAnswer) => void;
  saved?: AnswerCommand;
  inputDisabled: boolean;
  onRefresh: () => void;
  disabled: boolean;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
}) {
  const output = orderedOutput(snapshot);
  const status = agentStatus(snapshot, output);
  const reported = new Set(snapshot.output.map((item) => item.id));
  const linked = new Map<string, string[]>();
  for (const op of output) {
    if (op.type !== "fal.operation") continue;
    for (const id of new Set(op.artifact_ids)) {
      if (!linked.has(id)) linked.set(id, []);
      linked.get(id)!.push(op.id);
    }
  }
  return (
    <>
      <div
        className="status"
        role="status"
        data-state={snapshot.status}
        data-failures={status.failed > 0}
      >
        <span className={active(snapshot) ? "pulse" : ""} />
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
            <div className="operation" data-state={item.status}>
              <span>
                {item.status === "completed" ? (
                  <Check size={15} />
                ) : (
                  <Sparkles size={15} />
                )}
              </span>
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
                <small className="operation-id">Operation {item.id}</small>
              </div>
            </div>
          ) : item.type === "fal.artifact" ? (
            <>
              <small className="operation-id">
                Artifact {item.id}
                {item.produced_by
                  ? " · Produced by " + item.produced_by
                  : linked
                      .get(item.id)
                      ?.map((id) => " · Linked operation " + id)}
              </small>
              <ArtifactCards
                metricTurn={metricTurn}
                artifacts={[item]}
                prompt={prompt}
                onUseReference={onUseReference}
                reuseDisabledReason={reuseDisabledReason}
              />
              {status.failed > 0 &&
                item.files?.some((file) => file.role !== "thumbnail") && (
                  <p className="result-warning">
                    {status.failed}{" "}
                    {status.failed === 1 ? "operation" : "operations"} failed in
                    this response. See details above.
                  </p>
                )}
            </>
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
                  disabled={inputDisabled}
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
      <MediaResults
        snapshot={{
          ...snapshot,
          artifacts: output.filter((item) => item.type === "fal.artifact"),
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
