import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { SkillEditorPanel } from "./SkillEditorPanel";
import { SkillPreviewDialog } from "./SkillPreviewDialog";
import {
  deleteRemoteSkill,
  getPublishedSkills,
  getSavedSkills,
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

  const loadSkills = useCallback(async () => {
    const [communityResult, owned] = await Promise.all([
      getPublishedSkills()
        .then((community) => ({ community, communityError: "" }))
        .catch(() => ({
          community: [],
          communityError: "Community skills are temporarily unavailable. Your own drafts are still available.",
        })),
      user && !isDev ? getSavedSkills(getAccessToken) : Promise.resolve(readLocalSkills()),
    ]);
    return { ...communityResult, owned };
  }, [getAccessToken, isDev, user]);

  const refresh = useCallback(async () => {
    setIsCommunityLoading(true);
    const { community, communityError, owned } = await loadSkills();
    setPublished(community);
    setSaved(owned);
    setNotice(communityError);
    setIsCommunityLoading(false);
  }, [loadSkills]);

  useEffect(() => {
    let isActive = true;
    void loadSkills()
      .then(({ community, communityError, owned }) => {
        if (!isActive) {
          return;
        }
        setPublished(community);
        setSaved(owned);
        setNotice(communityError);
        setIsCommunityLoading(false);
      })
      .catch((error: unknown) => {
        if (isActive) {
          setNotice(error instanceof Error ? error.message : "Could not load your saved skills.");
          setIsCommunityLoading(false);
        }
      });
    void fetch("/SKILL.md")
      .then((response) => (response.ok ? response.text() : ""))
      .then((markdown) => {
        if (isActive) {
          setSourceSkill(markdown);
        }
      });
    return () => {
      isActive = false;
    };
  }, [loadSkills]);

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

  const saveDraft = async () => {
    if (!draft || isBusy) {
      return;
    }
    setIsBusy(true);
    setNotice("");
    try {
      const normalized = { ...draft, name: draft.name.trim(), description: draft.description.trim() };
      if (!normalized.name || !normalized.content.trim()) {
        setNotice("Add a skill name and Markdown content before saving.");
        return;
      }
      if (user && !isDev) {
        await saveRemoteSkill(getAccessToken, normalized);
        await refresh();
        setNotice("Draft version saved to your account.");
      } else {
        const local = saveLocalSkill(normalized, readLocalSkills());
        if (!local) {
          throw new Error("Local storage is full. Download a copy and remove older drafts.");
        }
        setSaved(readLocalSkills());
        setNotice("Draft saved on this device.");
      }
      setDraft(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this skill.");
    } finally {
      setIsBusy(false);
    }
  };

  const publishVersion = async (skill: SkillVersion) => {
    if (!user || isDev) {
      return;
    }
    setIsBusy(true);
    try {
      await updateRemotePublication(getAccessToken, { skillId: skill.id, version: skill.version, action: "publish" });
      await refresh();
      setNotice(`${skill.name} ${skill.version} is now published.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not publish this version.");
    } finally {
      setIsBusy(false);
    }
  };

  const removeSkill = async (skill: SkillVersion) => {
    setIsBusy(true);
    try {
      if (user && !isDev) {
        await deleteRemoteSkill(getAccessToken, skill.id, skill.version);
        await refresh();
      } else {
        const next = deleteLocalSkill(skill.id, skill.version, readLocalSkills());
        if (!next) {
          throw new Error("Could not update local skill storage.");
        }
        setSaved(next);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not delete this draft.");
    } finally {
      setIsBusy(false);
    }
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
    <main className="min-h-screen overflow-y-auto bg-[#f5f7f7] text-[#173746]">
      <header className="flex min-h-[68px] items-center border-b border-[#dce5e7] bg-white px-6 sm:px-10">
        <a
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#176b7d] hover:bg-[#edf7f8]"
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
          <p className="mt-4 max-w-2xl text-base leading-7 text-[#526a72]">
            Browse published skills, download versions, or create your own from the Archboard diagram skill.
          </p>
          {notice && (
            <p className="mt-4 rounded-lg bg-[#edf7f8] p-3 text-sm text-[#315e68]" role="status">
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
        <aside className="mt-10 rounded-2xl border border-[#cfe2e5] bg-[#edf7f8] p-6">
          <h2 className="text-lg font-bold">Specialized skills are planned</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#526a72]">
            This library can grow to include focused skills for different diagram types.
          </p>
        </aside>
      </div>
      {previewSkill && <SkillPreviewDialog skill={previewSkill} onClose={() => setPreviewSkill(null)} />}
    </main>
  );
}
