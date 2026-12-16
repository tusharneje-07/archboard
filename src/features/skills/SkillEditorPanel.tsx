import { Save } from "lucide-react";

import type { SkillDraft } from "./skills.model";

type SkillEditorPanelProps = {
  draft: SkillDraft;
  isBusy: boolean;
  isHosted: boolean;
  savedFileCount: number;
  onChange: (draft: SkillDraft) => void;
  onClose: () => void;
  onSave: () => void;
};

export function SkillEditorPanel({
  draft,
  isBusy,
  isHosted,
  savedFileCount,
  onChange,
  onClose,
  onSave,
}: SkillEditorPanelProps) {
  return (
    <section
      className="mt-8 rounded-2xl border border-[#cfe0e3] bg-white p-5 shadow-sm sm:p-7"
      aria-label="Skill editor"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">Skill editor</h2>
          <p className="mt-1 text-sm text-[#526a72]">Write Markdown and save versions as drafts.</p>
        </div>
        <button
          type="button"
          className="rounded-md px-3 py-2 text-sm text-[#526a72] hover:bg-[#f2f6f6]"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-semibold">
          Skill name
          <input
            className="rounded-lg border border-[#cbd9dc] px-3 py-2 font-normal"
            maxLength={100}
            value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
          />
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Version
          <input
            className="rounded-lg border border-[#cbd9dc] px-3 py-2 font-normal"
            maxLength={32}
            value={draft.version}
            onChange={(event) => onChange({ ...draft, version: event.target.value })}
          />
        </label>
      </div>
      <label className="mt-4 grid gap-1 text-sm font-semibold">
        Description
        <input
          className="rounded-lg border border-[#cbd9dc] px-3 py-2 font-normal"
          maxLength={500}
          value={draft.description}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
        />
      </label>
      <label className="mt-4 grid gap-1 text-sm font-semibold">
        Skill Markdown
        <textarea
          className="min-h-[360px] rounded-lg border border-[#cbd9dc] p-3 font-mono text-sm leading-6 font-normal"
          value={draft.content}
          onChange={(event) => onChange({ ...draft, content: event.target.value })}
        />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#176b7d] px-4 text-sm font-bold text-white disabled:opacity-50"
          type="button"
          disabled={isBusy}
          onClick={onSave}
        >
          <Save size={16} aria-hidden="true" /> Save draft
        </button>
        <span className="self-center text-xs text-[#71878e]">
          {isHosted
            ? `Hosted account: ${savedFileCount} of 2 skill files used; versions are unlimited.`
            : "Local drafts are saved on this device with no skill count limit."}
        </span>
      </div>
    </section>
  );
}
