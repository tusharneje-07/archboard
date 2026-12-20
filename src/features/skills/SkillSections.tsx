import { Download, Eye, Search, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { SKILL_DOWNLOADS } from "./skills.constants";
import type { SkillDownload } from "./skills.constants";
import type { SkillVersion } from "./skills.model";

type CommunitySkillsProps = {
  published: Array<SkillVersion>;
  isLoading: boolean;
  onDownload: (skill: SkillVersion) => void;
  onPreview: (skill: SkillDownload | SkillVersion) => void;
  onUseAsStartingPoint: (skill: SkillVersion) => void;
};

export function CommunitySkillsSection({
  published,
  isLoading,
  onDownload,
  onPreview,
  onUseAsStartingPoint,
}: CommunitySkillsProps) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return published.filter((skill) =>
      `${skill.name} ${skill.description} ${skill.publisherName ?? ""}`.toLocaleLowerCase().includes(normalized),
    );
  }, [published, query]);
  return (
    <section className="mt-10" aria-labelledby="community-skills-title">
      <h2 id="community-skills-title" className="text-2xl font-bold">
        Community published skills
      </h2>
      <p className="mt-2 text-sm leading-6 text-[#526a72]">
        Explore diagram specific skills and other resources published by the community.
      </p>
      <label className="mt-5 flex max-w-xl items-center gap-3 rounded-xl border border-[#cbd9dc] bg-white px-4 py-3 text-[#71878e] focus-within:border-[#176b7d] focus-within:ring-2 focus-within:ring-[#176b7d]/15">
        <Search size={18} aria-hidden="true" />
        <span className="sr-only">Search community skills</span>
        <input
          className="min-w-0 flex-1 bg-transparent text-sm text-[#173746] outline-none placeholder:text-[#71878e]"
          type="search"
          placeholder="Search community skills"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {isLoading && Array.from({ length: 4 }, (_, index) => <CommunitySkillSkeleton key={index} />)}
        {!isLoading &&
          filtered.map((skill) => (
            <article
              key={`${skill.id}-${skill.version}`}
              className="flex min-h-[220px] flex-col rounded-2xl border border-[#dce5e7] bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-xl font-bold">{skill.name}</h3>
                <span className="rounded-full bg-[#eaf5f6] px-3 py-1 text-xs font-bold text-[#176b7d]">Published</span>
              </div>
              <p className="mt-2 text-sm font-semibold text-[#71878e]">Version {skill.version}</p>
              <p className="mt-2 text-sm text-[#526a72]">
                Published by{" "}
                <span className="font-semibold text-[#173746]">
                  {skill.publisherName ?? "Archboard community member"}
                </span>
              </p>
              <p className="mt-4 flex-1 text-sm leading-6 text-[#526a72]">{skill.description}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <ViewSkillButton skill={skill} onPreview={onPreview} />
                <button className="skill-download-button" type="button" onClick={() => onDownload(skill)}>
                  <Download size={16} aria-hidden="true" /> Download
                </button>
                <button className="skill-secondary-button" type="button" onClick={() => onUseAsStartingPoint(skill)}>
                  Use as starting point
                </button>
              </div>
            </article>
          ))}
        {!isLoading && published.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#cbd9dc] p-5 text-sm text-[#71878e]">
            No community skills have been published yet.
          </p>
        )}
        {!isLoading && published.length > 0 && filtered.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#cbd9dc] p-5 text-sm text-[#71878e]">
            No community skills match “{query}”.
          </p>
        )}
      </div>
    </section>
  );
}

function CommunitySkillSkeleton() {
  return (
    <article
      aria-hidden="true"
      className="min-h-[220px] animate-pulse rounded-2xl border border-[#dce5e7] bg-white p-6 shadow-sm"
    >
      <div className="h-6 w-2/3 rounded bg-[#e6edef]" />
      <div className="mt-4 h-4 w-1/3 rounded bg-[#edf2f3]" />
      <div className="mt-4 h-4 w-full rounded bg-[#edf2f3]" />
      <div className="mt-2 h-4 w-4/5 rounded bg-[#edf2f3]" />
      <div className="mt-7 flex gap-2">
        <div className="h-10 w-24 rounded-lg bg-[#e6edef]" />
        <div className="h-10 w-28 rounded-lg bg-[#e6edef]" />
      </div>
    </article>
  );
}

export function ArchboardSkillsSection({ onPreview }: { onPreview: (skill: SkillDownload) => void }) {
  return (
    <section className="mt-10" aria-labelledby="archboard-skills-title">
      <h2 id="archboard-skills-title" className="text-2xl font-bold">
        Archboard system skills
      </h2>
      <p className="mt-2 text-sm leading-6 text-[#526a72]">
        Core instructions maintained by Archboard for generating diagrams.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {SKILL_DOWNLOADS.map((skill) => (
          <BuiltInSkillCard key={skill.version} skill={skill} onPreview={onPreview} />
        ))}
      </div>
    </section>
  );
}

type MySkillsProps = {
  isBusy: boolean;
  isDev: boolean;
  saved: Array<SkillVersion>;
  user: { id: string; email: string } | null;
  onDelete: (skill: SkillVersion) => void;
  onDownload: (skill: SkillVersion) => void;
  onNewVersion: (skill: SkillVersion) => void;
  onPreview: (skill: SkillVersion) => void;
  onPublish: (skill: SkillVersion) => void;
  onSignIn: () => void;
  onCreate: () => void;
  editor: React.ReactNode;
};

export function MySkillsSection({
  isBusy,
  isDev,
  saved,
  user,
  onDelete,
  onDownload,
  onNewVersion,
  onPreview,
  onPublish,
  onSignIn,
  onCreate,
  editor,
}: MySkillsProps) {
  return (
    <section className="mt-12" aria-labelledby="my-skills-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="my-skills-title" className="text-2xl font-bold">
            My skills
          </h2>
          <p className="mt-2 text-sm text-[#526a72]">
            Save drafts locally or to your signed-in account. Publish from a hosted account.
          </p>
        </div>
        {!user && !isDev && (
          <button className="skill-secondary-button" type="button" onClick={onSignIn}>
            Sign in to publish
          </button>
        )}
        <button
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#176b7d] px-4 py-2 text-sm font-bold text-white hover:bg-[#0f596a]"
          type="button"
          onClick={onCreate}
        >
          <Upload size={16} aria-hidden="true" /> Create a skill
        </button>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {saved.map((skill) => (
          <article
            key={`${skill.id}-${skill.version}`}
            className="rounded-2xl border border-[#dce5e7] bg-white p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold">{skill.name}</h3>
              <span className="text-xs font-bold text-[#71878e]">{skill.publishedAt ? "Published" : "Draft"}</span>
            </div>
            <p className="mt-2 text-sm text-[#71878e]">Version {skill.version}</p>
            <p className="mt-3 text-sm text-[#526a72]">{skill.description}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <ViewSkillButton skill={skill} onPreview={onPreview} />
              <button className="skill-download-button" type="button" onClick={() => onDownload(skill)}>
                <Download size={16} aria-hidden="true" /> Download
              </button>
              {!skill.publishedAt && user && !isDev && (
                <button
                  className="skill-secondary-button"
                  type="button"
                  disabled={isBusy}
                  onClick={() => onPublish(skill)}
                >
                  <Upload size={15} aria-hidden="true" /> Publish
                </button>
              )}
              <button
                className="skill-secondary-button"
                type="button"
                disabled={isBusy}
                onClick={() => onNewVersion(skill)}
              >
                New version
              </button>
              <button
                className="skill-secondary-button"
                type="button"
                disabled={isBusy}
                onClick={() => onDelete(skill)}
              >
                Delete version
              </button>
            </div>
          </article>
        ))}
        {saved.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#cbd9dc] p-5 text-sm text-[#71878e]">
            Your saved skill versions will appear here.
          </p>
        )}
      </div>
      {editor}
    </section>
  );
}

function ViewSkillButton({ skill, onPreview }: { skill: SkillVersion; onPreview: (skill: SkillVersion) => void }) {
  return (
    <button
      className="skill-view-button"
      type="button"
      onClick={() => onPreview(skill)}
      aria-label={`View ${skill.name} ${skill.version}`}
    >
      <Eye size={17} aria-hidden="true" />
    </button>
  );
}

function BuiltInSkillCard({ skill, onPreview }: { skill: SkillDownload; onPreview: (skill: SkillDownload) => void }) {
  return (
    <article className="flex min-h-[220px] flex-col rounded-2xl border border-[#dce5e7] bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl font-bold">Diagram generation</h3>
        <span className="rounded-full bg-[#eaf5f6] px-3 py-1 text-xs font-bold text-[#176b7d]">{skill.status}</span>
      </div>
      <p className="mt-2 text-sm font-semibold text-[#71878e]">Version {skill.version}</p>
      <p className="mt-4 flex-1 text-sm leading-6 text-[#526a72]">{skill.description}</p>
      <div className="mt-5 flex items-center gap-2">
        <button
          className="skill-view-button"
          type="button"
          aria-label={`View version ${skill.version} SKILL`}
          title="View SKILL"
          onClick={() => onPreview(skill)}
        >
          <Eye size={17} aria-hidden="true" />
        </button>
        <a className="skill-download-button" href={skill.href} download={skill.filename}>
          <Download size={16} aria-hidden="true" /> Download SKILL
        </a>
      </div>
    </article>
  );
}
