import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { AgentInputRequest, AgentAnswer } from "@fal-ai/client";
import type { AnswerCommand } from "./types";
import { restoredAnswers } from "./recovery";

export function Questions({
  request,
  onAnswer,
  disabled,
  saved,
}: {
  request: AgentInputRequest;
  onAnswer: (answer: AgentAnswer) => void;
  disabled: boolean;
  saved?: AnswerCommand;
}) {
  const [answers, setAnswers] = useState<
    Record<string, { ids: string[]; text: string }>
  >(() => restoredAnswers(saved));
  if (request.kind === "approval")
    return (
      <div className="question">
        <h3>Review before continuing</h3>
        <p>{request.prompt}</p>
        {saved?.answer.kind === "approval" && (
          <p>
            Saved decision: {saved.answer.decision}. Use Check saved answer
            below to see the current task state.
          </p>
        )}
        <div className="row">
          {request.accepted_answers.map((decision) => (
            <button
              disabled={disabled}
              className={decision === "approve" ? "primary" : "secondary"}
              key={decision}
              onClick={() => onAnswer({ kind: "approval", decision })}
            >
              {decision === "approve" ? "Approve & continue" : "Decline"}
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <form
      className="question"
      onSubmit={(e) => {
        e.preventDefault();
        onAnswer({
          kind: "answers",
          answers: request.questions.map((q) => ({
            question_id: q.id,
            selected_option_ids: answers[q.id]?.ids || [],
            ...(q.allow_text && answers[q.id]?.text
              ? { text: answers[q.id].text }
              : {}),
          })),
        });
      }}
    >
      <h3>A little direction?</h3>
      <p>{request.prompt}</p>
      {request.questions.map((q) => (
        <fieldset key={q.id} disabled={disabled}>
          <legend>{q.text}</legend>
          {q.options.map((o) => (
            <label className="option" key={o.id}>
              <input
                type={q.multiple ? "checkbox" : "radio"}
                name={q.id}
                checked={answers[q.id]?.ids.includes(o.id) || false}
                onChange={() =>
                  setAnswers((a) => {
                    const old = a[q.id] || { ids: [], text: "" };
                    return {
                      ...a,
                      [q.id]: {
                        ...old,
                        ids: q.multiple
                          ? old.ids.includes(o.id)
                            ? old.ids.filter((id) => id !== o.id)
                            : [...old.ids, o.id]
                          : [o.id],
                      },
                    };
                  })
                }
              />
              <span>
                {o.label}
                {o.description && <small>{o.description}</small>}
              </span>
            </label>
          ))}
          {q.allow_text && (
            <input
              aria-label={`Your answer: ${q.text}`}
              placeholder="Or describe what you have in mind…"
              maxLength={2000}
              value={answers[q.id]?.text || ""}
              onChange={(e) =>
                setAnswers((a) => ({
                  ...a,
                  [q.id]: { ids: a[q.id]?.ids || [], text: e.target.value },
                }))
              }
            />
          )}
        </fieldset>
      ))}
      <button
        className="primary"
        disabled={
          disabled ||
          request.questions.some(
            (q) => !answers[q.id]?.ids.length && !answers[q.id]?.text.trim(),
          )
        }
      >
        Continue <ArrowUpRight size={15} />
      </button>
    </form>
  );
}
