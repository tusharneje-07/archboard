import { Download, Eye, Upload } from "lucide-react";

import { SKILL_DOWNLOADS } from "./skills.constants";
import type { SkillDownload } from "./skills.constants";
import type { SkillVersion } from "./skills.model";

type CommunitySkillsProps = {
  published: Array<SkillVersion>;
  onDownload: (skill: SkillVersion) => void;
  onPreview: (skill: SkillDownload | SkillVersion) => void;
  onUseAsStartingPoint: (skill: SkillVersion) => void;
};

export function CommunitySkillsSection({
  published,
  onDownload,
  onPreview,
  onUseAsStartingPoint,
}: CommunitySkillsProps) {
  return (
    <section className="mt-10" aria-labelledby="community-skills-title">
      <h2 id="community-skills-title" className="text-2xl font-bold">
        Published skills
      </h2>
      <p className="mt-2 text-sm leading-6 text-[#526a72]">
        Community skills are available in both hosted and local mode.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {SKILL_DOWNLOADS.map((skill) => (
          <BuiltInSkillCard key={skill.version} skill={skill} onPreview={onPreview} />
        ))}
        {published.map((skill) => (
          <article
            key={`${skill.id}-${skill.version}`}
            className="flex min-h-[220px] flex-col rounded-2xl border border-[#dce5e7] bg-white p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-xl font-bold">{skill.name}</h3>
              <span className="rounded-full bg-[#eaf5f6] px-3 py-1 text-xs font-bold text-[#176b7d]">Published</span>
            </div>
            <p className="mt-2 text-sm font-semibold text-[#71878e]">Version {skill.version}</p>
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
        {published.length === 0 && (
          <p className="rounded-xl border border-dashed border-[#cbd9dc] p-5 text-sm text-[#71878e]">
            No community skills have been published yet.
          </p>
        )}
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
