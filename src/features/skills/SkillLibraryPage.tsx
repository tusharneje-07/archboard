import { Effect } from "effect";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { SkillEditorPanel } from "./SkillEditorPanel";
import { SkillPreviewDialog } from "./SkillPreviewDialog";
import {
  deleteRemoteSkill,
  getPublishedSkills,
  getSavedSkills,
  getSkillMarkdown,
  SkillError,
  saveRemoteSkill,
  updateRemotePublication,
} from "./skills-api";
import type { GetSkillAccessToken } from "./skills-api";
import { deleteLocalSkill, readLocalSkills, saveLocalSkill } from "./skills-storage";
import type { SkillDraft, SkillVersion } from "./skills.model";
import { ArchboardSkillsSection, CommunitySkillsSection, MySkillsSection } from "./SkillSections";

type SkillLibraryPageProps = {
  isDev: boolean;
  user: null | { id: string; email: string };
  getAccessToken: GetSkillAccessToken;
  onSignIn: () => void;
};

const EMPTY_DRAFT: SkillDraft = { id: null, version: "0.0.1", name: "", description: "", content: "" };

function downloadSkill(skill: SkillVersion) {
  const url = URL.createObjectURL(new Blob([skill.content], { type: "text/markdown;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${skill.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${skill.version}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function SkillLibraryPage({ isDev, user, getAccessToken, onSignIn }: SkillLibraryPageProps) {
  const [published, setPublished] = useState<Array<SkillVersion>>([]);
  const [saved, setSaved] = useState<Array<SkillVersion>>(() => readLocalSkills());
  const [previewSkill, setPreviewSkill] = useState<Parameters<typeof SkillPreviewDialog>[0]["skill"] | null>(null);
  const [draft, setDraft] = useState<SkillDraft | null>(null);
  const [sourceSkill, setSourceSkill] = useState("");
  const [notice, setNotice] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isCommunityLoading, setIsCommunityLoading] = useState(true);

  const loadSkills = useCallback(
    () =>
      Effect.gen(function* () {
        const [communityResult, owned] = yield* Effect.all(
          [
            getPublishedSkills().pipe(
              Effect.match({
                onSuccess: (community) => ({ community, communityError: "" }),
                onFailure: () => ({
                  community: [],
                  communityError: "Community skills are temporarily unavailable. Your own drafts are still available.",
                }),
              }),
            ),
            user && !isDev ? getSavedSkills(getAccessToken) : Effect.sync(readLocalSkills),
          ],
          { concurrency: "unbounded" },
        );
        return { ...communityResult, owned };
      }).pipe(Effect.withSpan("skills.load")),
    [getAccessToken, isDev, user],
  );

  const refresh = useCallback(
    (isActive: () => boolean = () => true) =>
      Effect.gen(function* () {
        const { community, communityError, owned } = yield* loadSkills();
        if (isActive()) {
          setPublished(community);
          setSaved(owned);
          setNotice(communityError);
          setIsCommunityLoading(false);
        }
      }).pipe(Effect.withSpan("skills.refresh")),
    [loadSkills],
  );

  useEffect(() => {
    let active = true;
    Effect.runFork(
      refresh(() => active).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            if (active) {
              setNotice(error.message);
              setIsCommunityLoading(false);
            }
          }),
        ),
      ),
    );
    Effect.runFork(
      Effect.gen(function* () {
        const markdown = yield* getSkillMarkdown("/SKILL.md").pipe(Effect.catch(() => Effect.succeed("")));
        if (active) {
          setSourceSkill(markdown);
        }
      }),
    );
    return () => {
      active = false;
    };
  }, [refresh]);

  const beginNewSkill = () => {
    setDraft({ ...EMPTY_DRAFT, content: sourceSkill });
    setNotice("");
  };

  const beginVersion = (skill: SkillVersion) => {
    setDraft({
      id: skill.id,
      version: "0.0.2",
      name: skill.name,
      description: skill.description,
      content: skill.content,
    });
    setNotice("Edit the content and version, then save it as a draft.");
  };

  function runMutation<E extends { message: string }>(operation: Effect.Effect<void, E>) {
    setIsBusy(true);
    const handled = operation.pipe(Effect.catch((error) => Effect.sync(() => setNotice(error.message))));
    Effect.runFork(handled.pipe(Effect.ensuring(Effect.sync(() => setIsBusy(false)))));
  }

  const saveDraft = () => {
    if (!draft || isBusy) {
      return;
    }
    setNotice("");
    runMutation(
      Effect.gen(function* () {
        const normalized = { ...draft, name: draft.name.trim(), description: draft.description.trim() };
        if (!normalized.name || !normalized.content.trim()) {
          setNotice("Add a skill name and Markdown content before saving.");
          return;
        }
        if (user && !isDev) {
          yield* saveRemoteSkill(getAccessToken, normalized);
          setIsCommunityLoading(true);
          yield* refresh();
          setNotice("Draft version saved to your account.");
        } else {
          const local = yield* Effect.try({
            try: () => saveLocalSkill(normalized, readLocalSkills()),
            catch: (cause) =>
              new SkillError({ message: cause instanceof Error ? cause.message : "Could not save this skill.", cause }),
          });
          if (!local) {
            return yield* new SkillError({
              message: "Local storage is full. Download a copy and remove older drafts.",
            });
          }
          setSaved(readLocalSkills());
          setNotice("Draft saved on this device.");
        }
        setDraft(null);
      }).pipe(Effect.withSpan("skills.save")),
    );
  };

  const publishVersion = (skill: SkillVersion) => {
    if (!user || isDev) {
      return;
    }
    runMutation(
      Effect.gen(function* () {
        yield* updateRemotePublication(getAccessToken, {
          skillId: skill.id,
          version: skill.version,
          action: "publish",
        });
        setIsCommunityLoading(true);
        yield* refresh();
        setNotice(`${skill.name} ${skill.version} is now published.`);
      }).pipe(Effect.withSpan("skills.publish")),
    );
  };

  const removeSkill = (skill: SkillVersion) => {
    runMutation(
      Effect.gen(function* () {
        if (user && !isDev) {
          yield* deleteRemoteSkill(getAccessToken, skill.id, skill.version);
          setIsCommunityLoading(true);
          yield* refresh();
        } else {
          const next = deleteLocalSkill(skill.id, skill.version, readLocalSkills());
          if (!next) {
            return yield* new SkillError({ message: "Could not update local skill storage." });
          }
          setSaved(next);
        }
      }).pipe(Effect.withSpan("skills.delete")),
    );
  };

  const startFromPublished = (skill: SkillVersion) => {
    setDraft({
      id: null,
      version: "0.0.1",
      name: `${skill.name} copy`,
      description: skill.description,
      content: skill.content,
    });
  };
  const savedFileCount = new Set(saved.map((skill) => skill.id)).size;

  return (
    <main className="min-h-screen overflow-y-auto bg-ui-slate-10 text-ui-blue-210 scheme-light [--border-subtle:var(--color-ui-teal-330)] [--button-hover-color:var(--color-ui-teal-840)] [--control-border:#d2e0e2] [--control-text:var(--color-ui-blue-140)] [--surface-control:var(--color-ui-teal-10)] [--surface-hover:var(--color-ui-teal-120)] [--surface-panel:#fff] [--text-primary:#193c48] [--text-secondary:#61777e]">
      <header className="flex min-h-[68px] items-center border-b border-ui-teal-330 bg-white px-6 sm:px-10">
        <a
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-ui-teal-840 hover:bg-ui-teal-120"
          href="/"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to Archboard
        </a>
      </header>
      <div className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-10 sm:py-16">
        <section aria-labelledby="skill-library-title">
          <p className="mb-3 text-xs font-bold tracking-[0.16em] text-[#45808b] uppercase">Agent resources</p>
          <h1 id="skill-library-title" className="text-3xl font-bold tracking-tight sm:text-4xl">
            Archboard skills
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-ui-slate-280">
            Browse published skills, download versions, or create your own from the Archboard diagram skill.
          </p>
          {notice && (
            <p className="mt-4 rounded-lg bg-ui-teal-120 p-3 text-sm text-[#315e68]" role="status">
              {notice}
            </p>
          )}
        </section>
        <ArchboardSkillsSection onPreview={setPreviewSkill} />
        <CommunitySkillsSection
          published={published}
          isLoading={isCommunityLoading}
          onDownload={downloadSkill}
          onPreview={setPreviewSkill}
          onUseAsStartingPoint={startFromPublished}
        />
        <MySkillsSection
          isBusy={isBusy}
          isDev={isDev}
          saved={saved}
          user={user}
          onDelete={(skill) => void removeSkill(skill)}
          onDownload={downloadSkill}
          onNewVersion={beginVersion}
          onPreview={setPreviewSkill}
          onPublish={(skill) => void publishVersion(skill)}
          onSignIn={onSignIn}
          onCreate={beginNewSkill}
          editor={
            draft ? (
              <SkillEditorPanel
                draft={draft}
                isBusy={isBusy}
                isHosted={Boolean(user && !isDev)}
                savedFileCount={savedFileCount}
                onChange={setDraft}
                onClose={() => setDraft(null)}
                onSave={() => void saveDraft()}
              />
            ) : null
          }
        />
      </div>
      {previewSkill && <SkillPreviewDialog skill={previewSkill} onClose={() => setPreviewSkill(null)} />}
    </main>
  );
}
