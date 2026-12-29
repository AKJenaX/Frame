import { useId, useRef, useState } from "react";
import { FolderOpen, History, X } from "lucide-react";
import { artworkLabel } from "./ArtworkVersions";
import {
  CAMPAIGN_NAME_LIMIT,
  campaignVersions,
  type Campaign,
} from "./campaign-workspaces";
import { hasCampaignBrief } from "./campaign-brief";
import { referenceIssue } from "./references";
import type { Conversation } from "./types";

export function CampaignDraftSummary({ campaign }: { campaign: Campaign }) {
  const { brief, name } = campaign;
  const issue = brief.reference && referenceIssue(brief.reference);
  return (
    <aside className="draft-campaign" aria-label="Active campaign brief">
      <strong className="draft-campaign-name">{name}</strong>
      {hasCampaignBrief(brief) ? (
        <div
          className="draft-campaign-details"
          tabIndex={0}
          role="region"
          aria-label="Saved brief instructions"
        >
          <dl>
            {brief.keep.trim() && (
              <div>
                <dt>Keep</dt>
                <dd>{brief.keep}</dd>
              </div>
            )}
            {brief.change.trim() && (
              <div>
                <dt>Change</dt>
                <dd>{brief.change}</dd>
              </div>
            )}
            {brief.reference && (
              <div>
                <dt>Reference</dt>
                <dd title={issue || undefined}>
                  {brief.reference.name || "Saved image"}
                  {issue ? " · Unavailable" : ""}
                </dd>
              </div>
            )}
          </dl>
        </div>
      ) : (
        <small>No brief saved</small>
      )}
    </aside>
  );
}

export function CampaignWorkspace({
  campaigns,
  active,
  conversations,
  switchingBlocked,
  onSwitch,
  onCreate,
  onRename,
  onOpenRequest,
}: {
  campaigns: Campaign[];
  active: Campaign;
  conversations: Conversation[];
  switchingBlocked: boolean;
  onSwitch: (id: string) => boolean | string;
  onCreate: (name: string) => boolean | string;
  onRename: (name: string) => boolean | string;
  onOpenRequest: (chat: Conversation, request: number) => boolean | string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [view, setView] = useState<"campaigns" | "versions">("campaigns");
  const [chosen, setChosen] = useState(active.id);
  const [newName, setNewName] = useState("");
  const [rename, setRename] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const groups =
    open && view === "versions" ? campaignVersions(conversations) : [];
  function show(next: typeof view) {
    setError("");
    setChosen(active.id);
    setNewName("");
    setRename(active.name);
    setView(next);
    setOpen(true);
    dialog.current?.showModal();
  }
  function finish(result: boolean | string) {
    setError(typeof result === "string" ? result : "");
    if (result === true) dialog.current?.close();
  }
  return (
    <>
      <button
        type="button"
        className="campaign-brief-trigger"
        aria-haspopup="dialog"
        onClick={() => show("campaigns")}
      >
        <FolderOpen size={14} aria-hidden="true" /> Campaigns
      </button>
      <button
        type="button"
        className="campaign-brief-trigger"
        aria-haspopup="dialog"
        onClick={() => show("versions")}
      >
        <History size={14} aria-hidden="true" /> Campaign versions
      </button>
      <dialog
        ref={dialog}
        className="modal campaign-brief-dialog campaign-workspaces-dialog"
        aria-labelledby={title}
        onClose={() => setOpen(false)}
      >
        <button
          className="modal-close icon-button"
          type="button"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X size={19} aria-hidden="true" />
        </button>
        <h2 id={title}>
          {view === "campaigns" ? "Campaigns" : "Campaign versions"}
        </h2>
        {view === "campaigns" ? (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                finish(onSwitch(chosen));
              }}
            >
              <label>
                Open a campaign
                <select
                  value={chosen}
                  onChange={(event) => setChosen(event.target.value)}
                >
                  {campaigns.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="secondary"
                disabled={switchingBlocked || chosen === active.id}
              >
                Open campaign
              </button>
            </form>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                finish(onCreate(newName));
              }}
            >
              <label>
                New campaign name
                <input
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  maxLength={CAMPAIGN_NAME_LIMIT}
                  required
                />
              </label>
              <button
                type="submit"
                className="primary"
                disabled={switchingBlocked || !newName.trim()}
              >
                Create campaign
              </button>
            </form>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                finish(onRename(rename));
              }}
            >
              <label>
                Rename current campaign
                <input
                  value={rename}
                  onChange={(event) => setRename(event.target.value)}
                  maxLength={CAMPAIGN_NAME_LIMIT}
                  required
                />
              </label>
              <button
                type="submit"
                className="secondary"
                disabled={!rename.trim() || rename.trim() === active.name}
              >
                Save name
              </button>
            </form>
          </>
        ) : (
          <>
            <p>{active.name}</p>
            {groups.length ? (
              groups.map(({ chat, versions }) => (
                <section className="campaign-versions-group" key={chat.id}>
                  <h3>{chat.title}</h3>
                  <ul>
                    {versions.map((art) => (
                      <li key={art.key}>
                        <button
                          className="secondary"
                          type="button"
                          disabled={switchingBlocked}
                          onClick={() =>
                            finish(onOpenRequest(chat, art.request))
                          }
                        >
                          <span>{artworkLabel(art)}</span>
                          {art.editSource && (
                            <small>
                              Edited from {artworkLabel(art.editSource)}
                            </small>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            ) : (
              <p>Edits with a saved source image will appear here.</p>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {switchingBlocked && (
          <p>
            Wait for the active request or upload before opening another draft.
          </p>
        )}
      </dialog>
    </>
  );
}
