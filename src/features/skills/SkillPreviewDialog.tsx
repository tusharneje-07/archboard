import { X } from "lucide-react";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";

import { RichMarkdown } from "../../components/richText";
import type { SkillDownload } from "./skills.constants";
import type { SkillVersion } from "./skills.model";

type SkillContent = { status: "loading" } | { status: "ready"; markdown: string } | { status: "error" };

function removeFrontMatter(markdown: string) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trimStart();
}

type PreviewSkill = SkillDownload | SkillVersion;

function isSavedSkill(skill: PreviewSkill): skill is SkillVersion {
  return "content" in skill;
}

export function SkillPreviewDialog({ skill, onClose }: { skill: PreviewSkill; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState<SkillContent>({ status: "loading" });
  const previewMarkdown = isSavedSkill(skill)
    ? removeFrontMatter(skill.content)
    : content.status === "ready"
      ? content.markdown
      : null;
  const renderedMarkdown = useMemo(
    () => (previewMarkdown === null ? "" : marked.parse(previewMarkdown, { async: false })),
    [previewMarkdown],
  );

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) {
      return;
    }
    element.showModal();
    return () => {
      if (element.open) {
        element.close();
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (isSavedSkill(skill)) {
      return () => controller.abort();
    }
    void fetch(skill.href, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Skill preview request failed (${response.status}).`);
        }
        return response.text();
      })
      .then((markdown) => setContent({ status: "ready", markdown: removeFrontMatter(markdown) }))
      .catch(() => {
        if (!controller.signal.aborted) {
          setContent({ status: "error" });
        }
      });
    return () => controller.abort();
  }, [skill]);

  return (
    <dialog
      ref={dialog}
      className="skill-preview-dialog"
      aria-labelledby="skill-preview-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dialog.current?.close();
        }
      }}
    >
      <header className="skill-preview-header">
        <div>
          <h2 id="skill-preview-title">
            {"name" in skill ? skill.name : "Diagram generation"} · {skill.version}
          </h2>
          <p>{"status" in skill ? skill.status : skill.publishedAt ? "Published skill" : "Saved skill"}</p>
        </div>
        <button className="skill-preview-close" type="button" aria-label="Close skill preview" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="skill-preview-content" aria-live="polite">
        {previewMarkdown === null && content.status === "loading" && <p role="status">Loading skill…</p>}
        {previewMarkdown === null && content.status === "error" && (
          <p role="alert">This skill preview could not be loaded.</p>
        )}
        {previewMarkdown !== null && <RichMarkdown html={renderedMarkdown} />}
      </div>
    </dialog>
  );
}
