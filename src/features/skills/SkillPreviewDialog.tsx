import { Effect, Fiber } from "effect";
import { X } from "lucide-react";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";

import { RichMarkdown } from "../../components/richText";
import { Button } from "../../components/ui/Button";
import { Heading } from "../../components/ui/Heading";
import { SkillMarkdown } from "./SkillMarkdown";
import { getSkillMarkdown } from "./skills-api";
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
    if (isSavedSkill(skill)) {
      return;
    }
    const load = Effect.gen(function* () {
      const markdown = yield* getSkillMarkdown(skill.href);
      setContent({ status: "ready", markdown: removeFrontMatter(markdown) });
    });
    const loading = Effect.runFork(load.pipe(Effect.catch(() => Effect.sync(() => setContent({ status: "error" })))));
    return () => {
      Effect.runFork(Fiber.interrupt(loading));
    };
  }, [skill]);

  return (
    <dialog
      ref={dialog}
      className="fixed top-1/2 left-1/2 m-0 max-h-[min(88vh,_960px)] w-[min(920px,_calc(100vw_-_32px))] max-w-[none] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[18px] bg-white p-0 text-ui-blue-210 shadow-[0_24px_80px_rgb(11_39_49_/_24%)] [border:1px_solid_var(--color-ui-teal-330)] max-[600px]:max-h-[92vh] max-[600px]:w-[calc(100vw_-_20px)] max-[600px]:rounded-[14px] [&::backdrop]:[backdrop-filter:blur(3px)] [&::backdrop]:[background:rgb(10_28_38_/_56%)]"
      aria-labelledby="skill-preview-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dialog.current?.close();
        }
      }}
    >
      <header className="sticky top-0 z-[1] flex items-center justify-between gap-4 bg-white p-[18px_22px] [border-bottom:1px_solid_var(--color-ui-teal-330)] [&_h2]:m-0 [&_h2]:text-ui-16 [&_h2]:[font-weight:750] [&_p]:m-[4px_0_0] [&_p]:text-ui-12 [&_p]:text-ui-slate-160">
        <div>
          <Heading id="skill-preview-title">
            {"name" in skill ? skill.name : "Diagram generation"} · {skill.version}
          </Heading>
          <p>{"status" in skill ? skill.status : skill.publishedAt ? "Published skill" : "Saved skill"}</p>
        </div>
        <Button variant="secondary" iconOnly type="button" aria-label="Close skill preview" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </Button>
      </header>
      <SkillMarkdown>
        {previewMarkdown === null && content.status === "loading" && <p role="status">Loading skill…</p>}
        {previewMarkdown === null && content.status === "error" && (
          <p role="alert">This skill preview could not be loaded.</p>
        )}
        {previewMarkdown !== null && <RichMarkdown html={renderedMarkdown} />}
      </SkillMarkdown>
    </dialog>
  );
}
