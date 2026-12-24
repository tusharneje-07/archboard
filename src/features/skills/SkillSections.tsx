import { Download, Eye, Search, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "../../components/ui/Button";
import { Heading } from "../../components/ui/Heading";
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
      <Heading id="community-skills-title" size="section">
        Community published skills
      </Heading>
      <p className="mt-2 text-sm leading-6 text-ui-slate-280">
        Explore diagram specific skills and other resources published by the community.
      </p>
      <label className="mt-5 flex w-full items-center gap-3 rounded-xl border border-ui-teal-470 bg-white px-4 py-3 text-ui-slate-160 focus-within:border-ui-teal-840 focus-within:ring-2 focus-within:ring-ui-teal-840/15">
        <Search size={18} aria-hidden="true" />
        <span className="sr-only">Search community skills</span>
        <input
          className="min-w-0 flex-1 bg-transparent text-sm text-ui-blue-210 outline-none placeholder:text-ui-slate-160"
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
              className="flex min-h-[220px] flex-col rounded-2xl border border-ui-teal-330 bg-white p-6 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-xl font-bold">{skill.name}</h3>
                <span className="rounded-full bg-ui-teal-170 px-3 py-1 text-xs font-bold text-ui-teal-840">
                  Published
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold text-ui-slate-160">Version {skill.version}</p>
              <p className="mt-2 text-sm text-ui-slate-280">
                Published by{" "}
                <span className="font-semibold text-ui-blue-210">
                  {skill.publisherName ?? "Archboard community member"}
                </span>
              </p>
              <p className="mt-4 flex-1 text-sm leading-6 text-ui-slate-280">{skill.description}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <ViewSkillButton skill={skill} onPreview={onPreview} />
                <Button variant="primary" type="button" onClick={() => onDownload(skill)}>
                  <Download size={16} aria-hidden="true" /> Download
                </Button>
                <Button variant="secondary" type="button" onClick={() => onUseAsStartingPoint(skill)}>
                  Use as starting point
                </Button>
              </div>
            </article>
          ))}
        {!isLoading && published.length === 0 && (
          <p className="col-span-full rounded-xl border border-dashed border-ui-teal-470 p-5 text-sm text-ui-slate-160">
            No community skills have been published yet.
          </p>
        )}
        {!isLoading && published.length > 0 && filtered.length === 0 && (
          <p className="col-span-full rounded-xl border border-dashed border-ui-teal-470 p-5 text-sm text-ui-slate-160">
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
      className="min-h-[220px] animate-pulse rounded-2xl border border-ui-teal-330 bg-white p-6 shadow-sm"
    >
      <div className="h-6 w-2/3 rounded bg-ui-teal-200 [.layer-kind-icon&]:bg-ui-green-40 [.layer-kind-icon&]:text-ui-teal-820 [.shape-icon&]:rounded-[7px] [.shape-icon&]:border-ui-green-60 [.shape-icon&]:bg-ui-green-50 [.shape-icon&]:text-ui-teal-780" />
      <div className="mt-4 h-4 w-1/3 rounded bg-ui-teal-180 [.layer-kind-icon&]:bg-ui-green-40 [.layer-kind-icon&]:text-ui-teal-820 [.shape-icon&]:rounded-[7px] [.shape-icon&]:border-ui-green-60 [.shape-icon&]:bg-ui-green-50 [.shape-icon&]:text-ui-teal-780" />
      <div className="mt-4 h-4 w-full rounded bg-ui-teal-180 [.layer-kind-icon&]:bg-ui-green-40 [.layer-kind-icon&]:text-ui-teal-820 [.shape-icon&]:rounded-[7px] [.shape-icon&]:border-ui-green-60 [.shape-icon&]:bg-ui-green-50 [.shape-icon&]:text-ui-teal-780" />
      <div className="mt-2 h-4 w-4/5 rounded bg-ui-teal-180 [.layer-kind-icon&]:bg-ui-green-40 [.layer-kind-icon&]:text-ui-teal-820 [.shape-icon&]:rounded-[7px] [.shape-icon&]:border-ui-green-60 [.shape-icon&]:bg-ui-green-50 [.shape-icon&]:text-ui-teal-780" />
      <div className="mt-7 flex gap-2">
        <div className="h-10 w-24 rounded-lg bg-ui-teal-200" />
        <div className="h-10 w-28 rounded-lg bg-ui-teal-200" />
      </div>
    </article>
  );
}

export function ArchboardSkillsSection({ onPreview }: { onPreview: (skill: SkillDownload) => void }) {
  return (
    <section className="mt-10" aria-labelledby="archboard-skills-title">
      <Heading id="archboard-skills-title" size="section">
        Archboard system skills
      </Heading>
      <p className="mt-2 text-sm leading-6 text-ui-slate-280">
        Core instructions maintained by Archboard for generating diagrams.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {SKILL_DOWNLOADS.filter((skill) => !("section" in skill && skill.section === "specialized")).map((skill) => (
          <BuiltInSkillCard key={skill.version} skill={skill} onPreview={onPreview} />
        ))}
      </div>
      <div className="mt-10">
        <Heading id="specialized-skills-title" size="section">
          Specialized skills
        </Heading>
      </div>
      <p className="mt-2 text-sm leading-6 text-ui-slate-280">Focused guidance for creating specific diagram types.</p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {SKILL_DOWNLOADS.filter((skill) => "section" in skill && skill.section === "specialized").map((skill) => (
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
          <Heading id="my-skills-title" size="section">
            My skills
          </Heading>
          <p className="mt-2 text-sm text-ui-slate-280">
            Save drafts locally or to your signed-in account. Publish from a hosted account.
          </p>
        </div>
        {!user && !isDev && (
          <Button variant="secondary" type="button" onClick={onSignIn}>
            Sign in to publish
          </Button>
        )}
        <Button variant="primary" size="large" type="button" onClick={onCreate}>
          <Upload size={16} aria-hidden="true" /> Create a skill
        </Button>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {saved.map((skill) => (
          <article
            key={`${skill.id}-${skill.version}`}
            className="rounded-2xl border border-ui-teal-330 bg-white p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold">{skill.name}</h3>
              <span className="text-xs font-bold text-ui-slate-160">{skill.publishedAt ? "Published" : "Draft"}</span>
            </div>
            <p className="mt-2 text-sm text-ui-slate-160">Version {skill.version}</p>
            <p className="mt-3 text-sm text-ui-slate-280">{skill.description}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <ViewSkillButton skill={skill} onPreview={onPreview} />
              <Button variant="primary" type="button" onClick={() => onDownload(skill)}>
                <Download size={16} aria-hidden="true" /> Download
              </Button>
              {!skill.publishedAt && user && !isDev && (
                <Button variant="secondary" type="button" disabled={isBusy} onClick={() => onPublish(skill)}>
                  <Upload size={15} aria-hidden="true" /> Publish
                </Button>
              )}
              <Button variant="secondary" type="button" disabled={isBusy} onClick={() => onNewVersion(skill)}>
                New version
              </Button>
              <Button variant="secondary" type="button" disabled={isBusy} onClick={() => onDelete(skill)}>
                Delete version
              </Button>
            </div>
          </article>
        ))}
        {saved.length === 0 && (
          <p className="col-span-full rounded-xl border border-dashed border-ui-teal-470 p-5 text-sm text-ui-slate-160">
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
    <Button
      variant="subtle"
      iconOnly
      size="spacious"
      type="button"
      onClick={() => onPreview(skill)}
      aria-label={`View ${skill.name} ${skill.version}`}
    >
      <Eye size={17} aria-hidden="true" />
    </Button>
  );
}

function BuiltInSkillCard({ skill, onPreview }: { skill: SkillDownload; onPreview: (skill: SkillDownload) => void }) {
  return (
    <article className="flex min-h-[220px] flex-col rounded-2xl border border-ui-teal-330 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl font-bold">
          {"section" in skill && skill.section === "specialized" ? "Use case diagrams" : "Diagram generation"}
        </h3>
        <span className="rounded-full bg-ui-teal-170 px-3 py-1 text-xs font-bold text-ui-teal-840">{skill.status}</span>
      </div>
      <p className="mt-2 text-sm font-semibold text-ui-slate-160">Version {skill.version}</p>
      <p className="mt-4 flex-1 text-sm leading-6 text-ui-slate-280">{skill.description}</p>
      <div className="mt-5 flex items-center gap-2">
        <Button
          variant="subtle"
          iconOnly
          size="spacious"
          type="button"
          aria-label={`View version ${skill.version} SKILL`}
          title="View SKILL"
          onClick={() => onPreview(skill)}
        >
          <Eye size={17} aria-hidden="true" />
        </Button>
        <a
          className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-[9px] bg-ui-teal-840 p-[8px_14px] text-ui-14 font-bold [color:white] [border:1px_solid_var(--color-ui-teal-840)] [text-decoration:none] hover:bg-ui-teal-930 focus-visible:[outline:2px_solid_var(--color-ui-teal-840)] focus-visible:[outline-offset:2px] disabled:cursor-not-allowed disabled:[opacity:0.55]"
          href={skill.href}
          download={skill.filename}
        >
          <Download size={16} aria-hidden="true" /> Download SKILL
        </a>
      </div>
    </article>
  );
}
