import { ARCHBOARD_GITHUB_URL, ASSISTANT_DISABLED_MESSAGE } from "./assistant.constants";

type AssistantUnavailableNoticeProps = {
  className?: string;
};

export function AssistantUnavailableNotice({ className = "" }: AssistantUnavailableNoticeProps) {
  return (
    <div
      className={`grid [gap:8px] [border-radius:var(--ui-radius)] p-4 [background:#f2f8f9] [border:1px_solid_#dce5e7] [color:#294650]${className ? ` ${className}` : ""}`}
      role="status"
    >
      <p className="[margin:0] [line-height:1.5]">{ASSISTANT_DISABLED_MESSAGE}</p>
      <a href={ARCHBOARD_GITHUB_URL} target="_blank" rel="noopener noreferrer">
        Open Archboard on GitHub to run it locally ↗
      </a>
    </div>
  );
}
