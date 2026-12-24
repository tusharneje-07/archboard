import { Effect } from "effect";
import {
  ArrowDown,
  ArrowLeft,
  Check,
  ChevronDown,
  CircleCheck,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Send,
  Settings2,
  Square,
  X,
} from "lucide-react";
import type { ChangeEvent, DragEvent, FormEvent, RefObject } from "react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StickToBottomContext } from "use-stick-to-bottom";

import { Button } from "../../components/ui/Button";
import { Heading } from "../../components/ui/Heading";
import { useLatestValue } from "../../components/useLatestValue";
import { readDataUrl, readText } from "../../lib/readFile";
import { getSkillMarkdown } from "../skills/skills-api";
import { ConfigurationIcon } from "./AssistantFields";
import { AssistantMarkdown } from "./AssistantMarkdown";
import { ChatContainerContent } from "./ChatContainerContent";
import { ChatContainerRoot } from "./ChatContainerRoot";
import { ChatContainerScrollAnchor } from "./ChatContainerScrollAnchor";
import { PromptInput } from "./PromptInput";
import { PromptInputAction, PromptInputActions } from "./PromptInputActions";
import { PromptInputTextarea } from "./PromptInputTextarea";

export type ChatAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  textContent?: string;
};

export type AssistantShapeMention = {
  id: string;
  name: string;
  kind?: string;
};

export type ChatPart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "tool-call";
      id: string;
      name: string;
      args: unknown;
      result?: Array<ChatPart>;
      status?: "running" | "done" | "error";
    }
  | { type: "image"; data: string; mimeType: string; alt?: string }
  | { type: "file"; name: string; mimeType?: string; size?: number; dataUrl?: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  parts: Array<ChatPart>;
  status?: string;
};

export type AssistantChatProps = {
  messages: Array<ChatMessage>;
  busy: boolean;
  initialInput?: string;
  attachments: Array<ChatAttachment>;
  shapeMentions: Array<AssistantShapeMention>;
  shapeOptions: Array<AssistantShapeMention>;
  shapePicking: boolean;
  error: string;
  onInputChange?: (value: string) => void;
  appendMentionRef?: RefObject<((name: string) => void) | null>;
  onAttachmentsChange: (attachments: Array<ChatAttachment>) => void;
  onToggleShapePicking: () => void;
  onSelectShapeMention: (shape: AssistantShapeMention) => void;
  onSend: (text: string, attachments: Array<ChatAttachment>) => void;
  onStop: () => void;
  skillName: string;
  skillId: string;
  skillChoices: Array<{
    id: string;
    name: string;
    source: "system" | "mine";
    content?: string;
    href?: string;
    section?: "core" | "specialized";
  }>;
  onSelectSkill: (skill: {
    id: string;
    name: string;
    source: "system" | "mine";
    content?: string;
    href?: string;
  }) => void;
  modelId: string;
  modelChoices: Array<string>;
  onSelectModel: (modelId: string) => void;
};

function skillMarkdownBody(markdown: string) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trimStart();
}

function AttachmentPreview({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }) {
  const isImage = attachment.mimeType.startsWith("image/");
  return (
    <div
      className={`assistant-attachment relative flex [height:48px] [width:150px] [min-width:150px] items-center gap-2 [border-radius:var(--ui-radius)] [padding:5px_7px] [background:var(--color-ui-blue-20)] [border:1px_solid_var(--color-ui-teal-260)] [&.image]:w-42.5 [&.image]:min-w-42.5 [&>img]:h-9 [&>img]:w-9 [&>img]:rounded-(--ui-radius) [&>img]:bg-ui-teal-160 [&>img]:[object-fit:cover] ${isImage ? "image" : ""}`}
    >
      {isImage ? (
        <img src={attachment.dataUrl} alt={attachment.name} />
      ) : (
        <span className="grid [height:32px] [width:32px] [flex:0_0_32px] [place-items:center] [border-radius:var(--ui-radius)] [color:#347987] [background:#e8f3f4]">
          <FileText size={17} />
        </span>
      )}
      <span
        className="grid [min-width:0] flex-1 gap-0.5 overflow-hidden text-ui-9 font-semibold [text-overflow:ellipsis] whitespace-nowrap [color:#36545e] [&_small]:text-ui-9 [&_small]:font-normal [&_small]:text-[#84969b]"
        title={attachment.name}
      >
        {attachment.name}
        <small>{formatBytes(attachment.size)}</small>
      </span>
      {onRemove && (
        <PromptInputAction label={`Remove ${attachment.name}`} onClick={onRemove}>
          <X size={14} />
        </PromptInputAction>
      )}
    </div>
  );
}

function formatBytes(bytes = 0) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PartImage({ data, mimeType, alt = "Diagram attachment" }: { data: string; mimeType: string; alt?: string }) {
  const src = data.startsWith("data:") ? data : `data:${mimeType};base64,${data}`;
  return (
    <a
      className="relative [margin:4px_0_10px] block [width:min(100%,_300px)] overflow-hidden [border-radius:var(--ui-radius)] [background:var(--color-ui-teal-60)] [border:1px_solid_var(--color-ui-teal-290)] [&_img]:m-auto [&_img]:block [&_img]:max-h-60 [&_img]:max-w-full [&_img]:[object-fit:contain] [&>span]:flex [&>span]:items-center [&>span]:gap-ui-5 [&>span]:bg-ui-blue-10 [&>span]:p-[6px_8px] [&>span]:text-ui-9 [&>span]:text-ui-slate-230 [&>span]:[border-top:1px_solid_var(--color-ui-teal-200)]"
      href={src}
      target="_blank"
      rel="noreferrer"
      aria-label={`Open ${alt}`}
    >
      <img src={src} alt={alt} loading="lazy" />
      <span>
        <ImageIcon size={13} /> Open image
      </span>
    </a>
  );
}

const ToolCallCard = memo(function ToolCallCard({ part }: { part: Extract<ChatPart, { type: "tool-call" }> }) {
  const title = toolLabel(part.name);
  const status = part.status ?? "done";
  const [isArgsOpen, setIsArgsOpen] = useState(status === "running" || status === "error");
  const [previousStatus, setPreviousStatus] = useState(status);
  if (previousStatus !== status) {
    setPreviousStatus(status);
    setIsArgsOpen(status === "running" || status === "error");
  }
  return (
    <details
      className={`assistant-tool-card overflow-hidden [border-radius:var(--ui-radius)] text-ui-blue-100 [background:#fff] [border:1px_solid_var(--color-ui-teal-240)] [&>summary]:flex [&>summary]:min-h-8.5 [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:gap-2 [&>summary]:p-[7px_10px] [&>summary]:text-ui-10 [&>summary]:[font-weight:650] [&>summary]:text-ui-blue-120 [&>summary]:[list-style:none] [&>summary::-webkit-details-marker]:hidden [&>summary>svg:last-child]:ml-auto [&>summary>svg:last-child]:[transition:transform_0.15s] [&[open]>summary>svg:last-child]:[transform:rotate(180deg)] ${status}`}
      open={isArgsOpen}
      onToggle={(event) => setIsArgsOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="[height:7px] [width:7px] [border-radius:50%] [background:#4b9b71] [.assistant-tool-card.error_&]:bg-[#c24e4e] [.assistant-tool-card.running_&]:[animation:assistant-pulse_1.2s_ease-in-out_infinite] [.assistant-tool-card.running_&]:bg-[#c8953c] motion-reduce:[.assistant-tool-card.running_&]:[animation:none]" />
        <span>{status === "running" ? `${title}…` : status === "error" ? `${title} failed` : title}</span>
        <ChevronDown size={14} />
      </summary>
      <div className="grid gap-ui-7 p-2 [border-top:1px_solid_var(--color-ui-blue-60)]">
        {isArgsOpen && part.args !== undefined && (
          <pre className="m-0 max-h-35 overflow-auto rounded-(--ui-radius) bg-ui-blue-30 p-2 whitespace-pre-wrap text-ui-slate-270 [font:var(--text-ui-10)_/_1.5_'Google_Sans',_monospace]">
            {JSON.stringify(part.args, null, 2)}
          </pre>
        )}
        {part.result?.map((result, resultIndex) =>
          result.type === "text" ? (
            <div
              className={`assistant-tool-result [max-height:160px] overflow-auto text-ui-10 [line-height:1.5] whitespace-pre-wrap [color:#5b737a] ${status === "error" ? "error" : ""}`}
              key={partKey(result, resultIndex)}
            >
              {result.text}
            </div>
          ) : result.type === "image" ? (
            <PartImage
              key={partKey(result, resultIndex)}
              data={result.data}
              mimeType={result.mimeType}
              alt="Diagram export"
            />
          ) : null,
        )}
        {!part.result?.length && status === "running" && <span className="text-ui-10 [color:#809297]">Working…</span>}
      </div>
    </details>
  );
});

function partKey(part: ChatPart, index: number): string {
  switch (part.type) {
    case "text":
      return `${part.type}-${index}`;
    case "reasoning":
      return `${part.type}-${index}`;
    case "tool-call":
      return `tool-${part.id}`;
    case "image":
      return `image-${part.data.slice(0, 64)}`;
    case "file":
      return `file-${part.name}`;
  }
}

function toolLabel(name: string) {
  const labels = new Map<string, string>(
    Object.entries({
      read_diagram: "Read diagram",
      edit_diagram: "Edited diagram",
      look_diagram: "Viewed diagram",
    }),
  );
  return labels.get(name) ?? `Used ${name.replaceAll("_", " ") || "diagram tool"}`;
}

const MessageParts = memo(function MessageParts({ parts }: { parts: Array<ChatPart> }) {
  type ToolCall = Extract<ChatPart, { type: "tool-call" }>;
  const groups: Array<
    { type: "part"; part: ChatPart; index: number } | { type: "tools"; parts: [ToolCall, ...Array<ToolCall>] }
  > = [];
  for (const [index, part] of parts.entries()) {
    if (part.type === "tool-call") {
      const last = groups.at(-1);
      if (last?.type === "tools") {
        last.parts.push(part);
      } else {
        groups.push({ type: "tools", parts: [part] });
      }
    } else {
      groups.push({ type: "part", part, index });
    }
  }
  return (
    <div className="text-ui-12 [line-height:1.65] [overflow-wrap:anywhere] text-ui-blue-160 [.assistant-message.user_&]:inline-flex [.assistant-message.user_&]:max-w-[94%] [.assistant-message.user_&]:flex-col [.assistant-message.user_&]:items-start [.assistant-message.user_&]:gap-ui-7 [.assistant-message.user_&]:rounded-[var(--ui-radius)_var(--ui-radius)_var(--ui-radius)_var(--ui-radius)] [.assistant-message.user_&]:bg-ui-teal-120 [.assistant-message.user_&]:p-[10px_12px] [.assistant-message.user_&]:text-[#25434d] [.assistant-message.user_&]:[border:1px_solid_#e1f0f1]">
      {groups.map((group) => {
        if (group.type === "tools") {
          return (
            <details
              className="[margin:0_0_12px] overflow-hidden [border-radius:var(--ui-radius)] text-ui-blue-100 [background:var(--color-ui-blue-10)] [border:1px_solid_var(--color-ui-teal-240)] [&>summary]:flex [&>summary]:min-h-8.5 [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:gap-2 [&>summary]:bg-ui-blue-30 [&>summary]:p-[7px_10px] [&>summary]:text-ui-10 [&>summary]:[font-weight:650] [&>summary]:text-[#49636c] [&>summary]:[list-style:none] [&>summary::-webkit-details-marker]:hidden [&>summary>svg:last-child]:ml-auto [&>summary>svg:last-child]:[transition:transform_0.15s] [&[open]>summary>svg:last-child]:[transform:rotate(180deg)]"
              key={`tools-${group.parts[0].id}`}
            >
              <summary>
                <span className="grid [height:19px] [width:19px] [place-items:center] [border-radius:50%] [color:#397b60] [background:#e7f3ed]">
                  <Check size={12} />
                </span>
                {group.parts.length === 1 ? "Used 1 tool" : `Used ${group.parts.length} tools`}
                <ChevronDown size={14} />
              </summary>
              <div className="grid gap-1.5 [padding:0_7px_7px]">
                {group.parts.map((part) => (
                  <ToolCallCard key={part.id} part={part} />
                ))}
              </div>
            </details>
          );
        }
        const { part, index } = group;
        if (part.type === "text") {
          return <AssistantMarkdown key={partKey(part, index)} text={part.text} />;
        }
        if (part.type === "reasoning") {
          return (
            <details
              className="[margin:0_0_10px] overflow-hidden [border-radius:var(--ui-radius)] text-ui-blue-100 [background:var(--color-ui-blue-10)] [border:1px_solid_var(--color-ui-teal-240)] [&>div]:p-[9px_11px] [&>div]:text-ui-11 [&>div]:text-ui-slate-170 [&>div]:[border-top:1px_solid_var(--color-ui-teal-210)] [&>summary]:flex [&>summary]:min-h-8.5 [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:gap-2 [&>summary]:p-[7px_10px] [&>summary]:text-ui-10 [&>summary]:[font-weight:650] [&>summary]:[list-style:none] [&>summary::-webkit-details-marker]:hidden [&>summary>svg:last-child]:ml-auto [&>summary>svg:last-child]:[transition:transform_0.15s] [&[open]>summary>svg:last-child]:[transform:rotate(180deg)]"
              key={partKey(part, index)}
            >
              <summary>
                <span className="text-ui-14 [color:#758e94]">✳</span>Reasoning
                <ChevronDown size={14} />
              </summary>
              <div>
                <AssistantMarkdown text={part.text} />
              </div>
            </details>
          );
        }
        if (part.type === "image") {
          return (
            <PartImage
              key={partKey(part, index)}
              data={part.data}
              mimeType={part.mimeType}
              {...(part.alt === undefined ? {} : { alt: part.alt })}
            />
          );
        }
        if (part.type === "file") {
          return part.dataUrl ? (
            <a
              className="flex [min-width:0] items-center gap-ui-9 [border-radius:var(--ui-radius)] [padding:8px_10px] text-ui-10 text-ui-blue-110 [background:#fff] [border:1px_solid_var(--color-ui-teal-290)] [text-decoration:none] hover:border-ui-teal-550 [&_small]:text-ui-9 [&_small]:text-ui-slate-130 [&>span]:grid [&>span]:min-w-0 [&>span]:gap-0.5 [&>span]:[overflow-wrap:anywhere]"
              href={part.dataUrl}
              download={part.name}
              key={partKey(part, index)}
            >
              <FileText size={15} />
              <span>
                {part.name}
                <small>
                  {part.mimeType ?? "File"}
                  {part.size ? ` · ${formatBytes(part.size)}` : ""} · Download
                </small>
              </span>
            </a>
          ) : (
            <div
              className="flex [min-width:0] items-center gap-ui-9 [border-radius:var(--ui-radius)] [padding:8px_10px] text-ui-10 text-ui-blue-110 [background:#fff] [border:1px_solid_var(--color-ui-teal-290)] [text-decoration:none] hover:border-ui-teal-550 [&_small]:text-ui-9 [&_small]:text-ui-slate-130 [&>span]:grid [&>span]:min-w-0 [&>span]:gap-0.5 [&>span]:[overflow-wrap:anywhere]"
              key={partKey(part, index)}
            >
              <FileText size={15} />
              <span>
                {part.name}
                <small>
                  {part.mimeType ?? "File"}
                  {part.size ? ` · ${formatBytes(part.size)}` : ""}
                </small>
              </span>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
});

const starterPrompts = [
  "Explain this architecture",
  "Find duplicate or disconnected shapes",
  "Check spacing and alignment",
];
const followUpPrompts = ["Check the diagram for overlaps", "Explain the main flow", "Review the connections"];

export function AssistantChat({
  messages,
  busy,
  initialInput = "",
  attachments,
  shapeMentions,
  shapeOptions,
  shapePicking,
  error,
  onInputChange,
  appendMentionRef,
  onAttachmentsChange,
  onToggleShapePicking,
  onSelectShapeMention,
  onSend,
  onStop,
  skillName,
  skillId,
  skillChoices,
  onSelectSkill,
  modelId,
  modelChoices,
  onSelectModel,
}: AssistantChatProps) {
  const [input, setInput] = useState(initialInput);
  const handleInputChange = useCallback(
    (next: string) => {
      setInput(next);
      onInputChange?.(next);
    },
    [onInputChange],
  );
  useLayoutEffect(() => {
    if (!appendMentionRef) {
      return;
    }
    appendMentionRef.current = (name: string) => {
      setInput((current) => {
        const separator = current && !/\s$/u.test(current) ? " " : "";
        const next = `${current}${separator}#${name} `;
        onInputChange?.(next);
        return next;
      });
    };
    return () => {
      appendMentionRef.current = null;
    };
  }, [appendMentionRef, onInputChange]);
  const chatContainerRef = useRef<StickToBottomContext | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [skillStep, setSkillStep] = useState<"root" | "system" | "models">("root");
  const [skillPreviewOpen, setSkillPreviewOpen] = useState(false);
  const [previewMarkdown, setPreviewMarkdown] = useState("");
  const configRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!configOpen && !skillPreviewOpen) {
      return;
    }
    const dismissOutside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (configOpen && configRef.current && !path.includes(configRef.current)) {
        setConfigOpen(false);
      }
      if (skillPreviewOpen && previewRef.current && !path.includes(previewRef.current)) {
        setSkillPreviewOpen(false);
      }
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfigOpen(false);
        setSkillPreviewOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, [configOpen, skillPreviewOpen]);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  let latestAssistantIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "assistant") {
      latestAssistantIndex = index;
      break;
    }
  }
  const hasLatestAssistant = latestAssistantIndex === messages.length - 1 && !busy;
  const highlightedTerms = useMemo(() => shapeMentions.map((mention) => mention.name), [shapeMentions]);

  const handleFiles = useCallback(
    (files: FileList | Array<File>) => {
      const selected = Array.from(files);
      Effect.runFork(
        Effect.gen(function* () {
          const next: Array<ChatAttachment> = [];
          const rejected: Array<string> = [];
          for (const file of selected) {
            const isImage = file.type.startsWith("image/");
            const isText =
              file.type.startsWith("text/") ||
              /\.(txt|md|markdown|json|csv|xml|yaml|yml|log|ts|tsx|js|jsx|css|html|sql)$/i.test(file.name);
            if (!isImage && !isText) {
              rejected.push(`${file.name}: unsupported file type`);
              continue;
            }
            const sizeLimit = isText ? 1024 * 1024 : 8 * 1024 * 1024;
            if (file.size > sizeLimit) {
              rejected.push(`${file.name}: over the ${isText ? "1 MB text" : "8 MB image"} limit`);
              continue;
            }
            const result = yield* Effect.result(
              Effect.all([readDataUrl(file), isText ? readText(file) : Effect.succeed(undefined)]),
            );
            if (result._tag === "Failure") {
              rejected.push(`${file.name}: could not read file`);
              continue;
            }
            const [dataUrl, textContent] = result.success;
            const attachment: ChatAttachment = {
              id: crypto.randomUUID(),
              name: file.name,
              mimeType: file.type || (isText ? "text/plain" : "application/octet-stream"),
              size: file.size,
              dataUrl,
            };
            if (textContent !== undefined) {
              attachment.textContent = textContent;
            }
            next.push(attachment);
          }
          if (next.length) {
            onAttachmentsChange([...attachments, ...next]);
          }
          setAttachmentError(rejected.join(". "));
        }).pipe(Effect.withSpan("assistant.attachFiles")),
      );
    },
    [attachments, onAttachmentsChange],
  );

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.currentTarget.files) {
      void handleFiles(event.currentTarget.files);
    }
    event.currentTarget.value = "";
  };
  const onDrop = useCallback(
    (event: Pick<DragEvent, "preventDefault" | "dataTransfer">) => {
      event.preventDefault();
      setDragActive(false);
      void handleFiles(event.dataTransfer.files);
    },
    [handleFiles],
  );
  const onDropRef = useRef(onDrop);
  useLatestValue(onDropRef, onDrop);
  useEffect(() => {
    const onDragEnter = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) {
        return;
      }
      event.preventDefault();
      setDragActive(true);
    };
    const onDragOver = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) {
        event.preventDefault();
      }
    };
    const onDropDocument = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) {
        return;
      }
      if (event.dataTransfer) {
        onDropRef.current({ preventDefault: () => event.preventDefault(), dataTransfer: event.dataTransfer });
      }
    };
    document.addEventListener("dragenter", onDragEnter);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", onDropDocument);
    return () => {
      document.removeEventListener("dragenter", onDragEnter);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", onDropDocument);
    };
  }, []);
  const submitPrompt = useCallback(() => {
    if (busy || (!input.trim() && attachments.length === 0)) {
      return;
    }
    const textToSend = input;
    handleInputChange("");
    onSend(textToSend, attachments);
  }, [attachments, busy, handleInputChange, input, onSend]);
  const onSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      submitPrompt();
    },
    [submitPrompt],
  );

  const suggestions = messages.length === 0 ? starterPrompts : followUpPrompts;
  return (
    <div
      className={`assistant-thread relative flex [min-height:0] flex-1 flex-col [background:#fff] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&.drag-active]:bg-[#f5fbfc] ${dragActive ? "drag-active" : ""}`}
    >
      <ChatContainerRoot
        className="relative [min-height:0] flex-1 overflow-auto [overscroll-behavior:contain] [scroll-behavior:smooth] [padding:22px_18px_18px] motion-reduce:[scroll-behavior:auto]"
        contextRef={chatContainerRef}
        onScroll={(event) => {
          const viewport = event.currentTarget;
          const distanceToBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
          setShowScrollButton(distanceToBottom > 160);
        }}
        aria-live="polite"
      >
        <ChatContainerContent>
          {messages.length === 0 && (
            <div className="flex [min-height:100%] flex-col items-center justify-center [padding:16px_4px_34px] text-center [&_h2]:m-[16px_0_6px] [&_h2]:text-ui-18 [&_h2]:[font-weight:650] [&_h2]:tracking-[-0.025em] light:[&_h2]:text-ui-blue-200 [&_p]:m-0 [&_p]:max-w-67.5 [&_p]:text-ui-12 [&_p]:leading-[1.55] [&_p]:text-[#72858b] dark:[&_p]:text-(--text-primary)">
              <span className="grid [height:42px] [width:42px] [place-items:center] [border-radius:var(--ui-radius)] text-ui-teal-840 [background:var(--color-ui-teal-170)] [border:1px_solid_#d6ebed] dark:bg-ui-teal-960 dark:text-ui-teal-510">
                <ImageIcon size={18} />
              </span>
              <Heading>What are you designing?</Heading>
              <p>Explore your architecture, refine the layout, or ask for a diagram edit.</p>
              <div className="mt-5 flex [width:100%] flex-wrap justify-center gap-2">
                {suggestions.map((prompt) => (
                  <Button variant="pill" type="button" key={prompt} onClick={() => onSend(prompt, [])}>
                    {prompt}
                    <span>↗</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message) => (
            <article
              key={message.id}
              className={`assistant-message [margin:0_0_20px] [max-width:100%] dark:[.assistant-thread_&]:text-(--text-primary) ${message.role}`}
            >
              <div className="[margin:0_0_6px] flex items-center gap-ui-7 text-ui-10 font-bold [letter-spacing:0.035em] [color:#74888e] [.assistant-message.assistant_&]:text-ui-teal-840 dark:[.assistant-thread_&]:text-(--text-secondary)">
                <span>{message.role === "user" ? "You" : "Archboard assistant"}</span>
              </div>
              <MessageParts parts={message.parts} />
              {message.status && (
                <small className="mt-1.5 block text-ui-10 [line-height:1.5] [color:#8a6767]">{message.status}</small>
              )}
            </article>
          ))}
          {busy && (
            <div
              className="[margin:4px_0_14px] flex items-center gap-2 text-ui-11 text-ui-slate-230 [&_button]:ml-auto"
              role="status"
            >
              <span className="[height:7px] [width:7px] [animation:assistant-pulse_1.2s_ease-in-out_infinite] [border-radius:50%] [background:#3e91a0] motion-reduce:[animation:none]" />
              Thinking through your diagram…{" "}
              <Button variant="quiet" size="compact" type="button" onClick={onStop}>
                Stop
              </Button>
            </div>
          )}
          {hasLatestAssistant && (
            <section
              className="[margin:-2px_0_15px] mt-5 flex [width:100%] flex-wrap justify-start gap-2"
              aria-label="Suggested follow-up prompts"
            >
              {followUpPrompts.map((prompt) => (
                <Button variant="pill" type="button" key={prompt} onClick={() => onSend(prompt, [])}>
                  {prompt}
                </Button>
              ))}
            </section>
          )}
          {error && (
            <p
              className="[margin:0] [padding:8px_16px] text-ui-12 text-ui-rose-120 [background:var(--color-ui-rose-20)]"
              role="alert"
            >
              {error}
            </p>
          )}
          <ChatContainerScrollAnchor />
        </ChatContainerContent>
      </ChatContainerRoot>
      {showScrollButton && (
        <div className="absolute right-4 bottom-[116px] z-2 shadow-[0_2px_9px_rgb(23_49_61_/_14%)]">
          <PromptInputAction
            label="Scroll to latest message"
            onClick={() => void chatContainerRef.current?.scrollToBottom({ animation: "smooth" })}
          >
            <ArrowDown size={16} />
          </PromptInputAction>
        </div>
      )}
      {dragActive && (
        <div className="[pointer-events:none] absolute [inset:8px] [z-index:4] grid [place-items:center] [border-radius:var(--ui-radius)] text-ui-13 [font-weight:650] text-ui-teal-840 [background:rgb(234_245_246_/_94%)] [border:2px_dashed_#79b8c2]">
          Drop images or text files to attach
        </div>
      )}
      <form
        className="assistant-compose relative z-[3] grid [flex:0_0_auto] gap-2 [padding:10px_13px_8px] [background:#fff] [border-top:1px_solid_var(--color-ui-blue-60)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary) [&_textarea]:max-h-35 [&_textarea]:min-h-9.5 [&_textarea]:w-full [&_textarea]:[resize:vertical] [&_textarea]:bg-transparent [&_textarea]:p-[8px_9px] [&_textarea]:[font-family:inherit] [&_textarea]:text-ui-12 [&_textarea]:leading-[1.5] [&_textarea]:text-[#243e48] [&_textarea]:[outline:0] [&_textarea]:[border:0] [&_textarea::placeholder]:text-ui-slate-80 [&_textarea:focus]:border-ui-teal-840 [&_textarea:focus]:[outline:0] [&_textarea:focus]:[outline-offset:1px]"
        onSubmit={onSubmit}
      >
        {attachments.length > 0 && (
          <section className="flex gap-ui-7 [overflow-x:auto] [padding:0_1px_2px]" aria-label="Attachments">
            {attachments.map((attachment) => (
              <AttachmentPreview
                key={attachment.id}
                attachment={attachment}
                onRemove={() => onAttachmentsChange(attachments.filter((item) => item.id !== attachment.id))}
              />
            ))}
          </section>
        )}
        {attachmentError && (
          <p className="[margin:0_2px] text-ui-10 [line-height:1.4] text-ui-rose-100" role="alert">
            {attachmentError}
          </p>
        )}
        {shapePicking && (
          <p className="m-[0_2px] text-ui-10 leading-[1.4] text-(--button-hover-color)" role="status">
            Click a shape on the canvas to add it to your prompt.
          </p>
        )}
        <PromptInput
          className="w-full min-w-0"
          value={input}
          onValueChange={handleInputChange}
          onSubmit={submitPrompt}
          maxHeight={140}
          isLoading={busy}
        >
          <div className="grid [grid-template-columns:minmax(0,_1fr)_auto] [align-items:end] gap-ui-5 [border-radius:var(--ui-radius)] [padding:7px] [background:#fff] [border:1px_solid_var(--color-ui-teal-390)] [transition:border-color_0.15s,_box-shadow_0.15s] focus-within:[border-color:#70b4bf] focus-within:[box-shadow:0_0_0_3px_rgb(23_107_125_/_9%)] dark:border-(--border-subtle) dark:bg-(--surface-panel) dark:text-(--text-primary)">
            <PromptInputTextarea
              aria-label="Message"
              placeholder="Message the assistant…"
              highlightedTerms={highlightedTerms}
              shapeOptions={shapeOptions}
              onSelectShape={onSelectShapeMention}
            />
            <PromptInputActions>
              <div className="relative" ref={configRef}>
                <PromptInputAction
                  label="Assistant settings"
                  onClick={() => {
                    setConfigOpen((open) => !open);
                    setSkillStep("root");
                  }}
                  disabled={busy}
                >
                  <Settings2 size={17} />
                </PromptInputAction>
                {configOpen && (
                  <div className="absolute [right:0] [bottom:calc(100%_+_8px)] [z-index:12] max-h-[min(60vh,_520px)] w-72.5 [scrollbar-gutter:stable] overflow-hidden overflow-x-hidden overflow-y-auto [overscroll-behavior:contain] [border-radius:var(--ui-radius)] p-2 text-ui-blue-130 [box-shadow:0_8px_24px_rgb(25_56_67_/_16%)] [background:#fff] [border:1px_solid_var(--color-ui-teal-290)] [&::-webkit-scrollbar]:w-[7px] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#b8cbd0] [&::-webkit-scrollbar-thumb]:[border:2px_solid_#fff]">
                    {skillStep === "root" ? (
                      <>
                        <button
                          type="button"
                          className="assistant-config-item grid min-h-12 w-full cursor-pointer grid-cols-[22px_minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span:nth-child(2)]:[justify-self:start] [&>span:nth-child(2)]:text-left [&>span:nth-child(2)]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px]"
                          onClick={() => {
                            fileRef.current?.click();
                            setConfigOpen(false);
                          }}
                        >
                          <ConfigurationIcon>
                            <Paperclip size={16} />
                          </ConfigurationIcon>
                          <span>Attach image or file</span>
                        </button>
                        <button
                          type="button"
                          className="assistant-config-item grid min-h-12 w-full cursor-pointer grid-cols-[22px_minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span:nth-child(2)]:[justify-self:start] [&>span:nth-child(2)]:text-left [&>span:nth-child(2)]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px]"
                          onClick={() => {
                            onToggleShapePicking();
                            setConfigOpen(false);
                          }}
                        >
                          <ConfigurationIcon>
                            <span className="block h-[19px] w-[19px] [flex:0_0_19px] [background-color:currentColor] [-webkit-mask:url('/icons/assistant-shape-picker.svg')_center_/_contain_no-repeat] [mask:url('/icons/assistant-shape-picker.svg')_center_/_contain_no-repeat] [.assistant-config-icon_&]:block" />
                          </ConfigurationIcon>
                          <span>Pick canvas shape</span>
                        </button>
                        <div className="m-[7px_4px] h-[1px] bg-ui-teal-210" />
                        <button
                          type="button"
                          className="assistant-config-item grid min-h-12 w-full cursor-pointer grid-cols-[22px_minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span:nth-child(2)]:[justify-self:start] [&>span:nth-child(2)]:text-left [&>span:nth-child(2)]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px]"
                          onClick={() => setSkillStep("system")}
                        >
                          <ConfigurationIcon>
                            <FileText size={16} />
                          </ConfigurationIcon>
                          <span>Skill</span>
                          <ChevronDown
                            className="assistant-config-chevron ml-auto [flex:0_0_16px] [transform:rotate(-90deg)] [.assistant-config-item_&]:[grid-column:3] [.assistant-config-item_&]:[transform:rotate(-90deg)] [.assistant-config-item_&]:[justify-self:end]"
                            size={14}
                          />
                        </button>
                        <button
                          type="button"
                          className="assistant-config-item grid min-h-12 w-full cursor-pointer grid-cols-[22px_minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span:nth-child(2)]:[justify-self:start] [&>span:nth-child(2)]:text-left [&>span:nth-child(2)]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px]"
                          onClick={() => setSkillStep("models")}
                        >
                          <ConfigurationIcon>
                            <Settings2 size={16} />
                          </ConfigurationIcon>
                          <span>Model · {modelId}</span>
                          <ChevronDown
                            className="assistant-config-chevron ml-auto [flex:0_0_16px] [transform:rotate(-90deg)] [.assistant-config-item_&]:[grid-column:3] [.assistant-config-item_&]:[transform:rotate(-90deg)] [.assistant-config-item_&]:[justify-self:end]"
                            size={14}
                          />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="flex min-h-10 w-full cursor-pointer items-center [justify-content:flex-start] gap-ui-9 rounded-(--ui-radius) bg-transparent p-[8px_12px] text-left [font-family:inherit] text-ui-12 font-bold text-ui-teal-840 [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840"
                          onClick={() => setSkillStep("root")}
                        >
                          <ArrowLeft size={16} /> {skillStep === "models" ? "Model" : "Skills"}
                        </button>
                        {skillStep === "models" ? (
                          modelChoices.map((model) => (
                            <button
                              key={model}
                              type="button"
                              className={`grid min-h-12 w-full cursor-pointer grid-cols-[22px_minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span:nth-child(2)]:[justify-self:start] [&>span:nth-child(2)]:text-left [&>span:nth-child(2)]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px] assistant-config-item${model === modelId ? " selected" : ""}`}
                              onClick={() => {
                                onSelectModel(model);
                                setConfigOpen(false);
                                setSkillStep("root");
                              }}
                            >
                              <span className="assistant-config-icon grid h-5.5 w-5.5 place-items-center [&>svg]:block" />
                              <span>{model}</span>
                            </button>
                          ))
                        ) : (
                          <>
                            <p className="m-[10px_12px_4px] text-ui-10 font-bold tracking-[0.04em] text-ui-slate-160 uppercase">
                              Core diagram skills
                            </p>
                            {skillChoices
                              .filter((skill) => skill.source === "system" && skill.section !== "specialized")
                              .map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  className={`grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span]:[justify-self:start] [&>span]:text-left [&>span]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px] assistant-config-item${skill.id === skillId ? " selected" : ""}`}
                                  onClick={() => {
                                    onSelectSkill(skill);
                                    setConfigOpen(false);
                                    setSkillStep("root");
                                  }}
                                >
                                  <span>{skill.name}</span>
                                  {skill.id === skillId && (
                                    <CircleCheck
                                      className="[.assistant-config-item_&]:[grid-column:2] [.assistant-config-item_&]:m-0! [.assistant-config-item_&]:[transform:none]! [.assistant-config-item_&]:[justify-self:end]"
                                      size={17}
                                    />
                                  )}
                                </button>
                              ))}
                            <p className="m-[10px_12px_4px] text-ui-10 font-bold tracking-[0.04em] text-ui-slate-160 uppercase">
                              Specialized skills
                            </p>
                            {skillChoices
                              .filter((skill) => skill.source === "system" && skill.section === "specialized")
                              .map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  className={`grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-130 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span]:[justify-self:start] [&>span]:text-left [&>span]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px] assistant-config-item${skill.id === skillId ? " selected" : ""}`}
                                  onClick={() => {
                                    onSelectSkill(skill);
                                    setConfigOpen(false);
                                    setSkillStep("root");
                                  }}
                                >
                                  <span>{skill.name}</span>
                                  {skill.id === skillId && (
                                    <CircleCheck
                                      className="[.assistant-config-item_&]:[grid-column:2] [.assistant-config-item_&]:m-0! [.assistant-config-item_&]:[transform:none]! [.assistant-config-item_&]:[justify-self:end]"
                                      size={17}
                                    />
                                  )}
                                </button>
                              ))}
                            <p className="m-[10px_12px_4px] text-ui-10 font-bold tracking-[0.04em] text-ui-slate-160 uppercase">
                              My skills
                            </p>
                            {skillChoices
                              .filter((skill) => skill.source === "mine")
                              .map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  className={`grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,_1fr)_18px] items-center [justify-content:stretch] gap-ui-9 [column-gap:12px] rounded-(--ui-radius) bg-transparent p-[9px_12px] text-left [font-family:inherit] text-ui-12 leading-[1.35] whitespace-nowrap text-inherit [border:0] hover:bg-ui-teal-130 hover:text-ui-teal-840 [&_svg:last-child]:ml-auto [&_svg:last-child]:[transform:rotate(-90deg)] [&.selected]:bg-ui-teal-170 [&.selected]:font-bold [&.selected]:text-ui-teal-840 [&>span]:[justify-self:start] [&>span]:text-left [&>span]:whitespace-nowrap [&>svg:not(.assistant-config-chevron)]:[flex:0_0_18px] assistant-config-item${skill.id === skillId ? " selected" : ""}`}
                                  onClick={() => {
                                    onSelectSkill(skill);
                                    setConfigOpen(false);
                                    setSkillStep("root");
                                  }}
                                >
                                  <span>{skill.name}</span>
                                  {skill.id === skillId && (
                                    <CircleCheck
                                      className="[.assistant-config-item_&]:[grid-column:2] [.assistant-config-item_&]:m-0! [.assistant-config-item_&]:[transform:none]! [.assistant-config-item_&]:[justify-self:end]"
                                      size={17}
                                    />
                                  )}
                                </button>
                              ))}
                            {!skillChoices.some((skill) => skill.source === "mine") && (
                              <p className="m-[6px_10px_9px] text-ui-11 text-[#788d93]">No saved skills yet.</p>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
              <input
                ref={fileRef}
                className="hidden"
                type="file"
                accept="image/*,.txt,.md,.markdown,.json,.csv,.xml,.yaml,.yml,.log,.ts,.tsx,.js,.jsx,.css,.html,.sql"
                multiple
                onChange={onFileInput}
              />
              {busy ? (
                <PromptInputAction variant="destructive" label="Stop response" onClick={onStop}>
                  <Square size={13} fill="currentColor" />
                </PromptInputAction>
              ) : (
                <PromptInputAction
                  type="submit"
                  variant="primary"
                  label="Send message"
                  onClick={() => {}}
                  disabled={!input.trim() && attachments.length === 0}
                >
                  <Send size={16} />
                </PromptInputAction>
              )}
            </PromptInputActions>
          </div>
        </PromptInput>
        <div className="flex min-w-0 items-center justify-between gap-3 p-[0_2px]">
          <Button
            type="button"
            variant="text"
            onClick={() => {
              const skill = skillChoices.find((choice) => choice.name === skillName);
              setPreviewMarkdown(skill?.content ?? "");
              setSkillPreviewOpen(true);
              if (skill?.href) {
                Effect.runFork(
                  getSkillMarkdown(skill.href).pipe(
                    Effect.match({
                      onSuccess: setPreviewMarkdown,
                      onFailure: () => setPreviewMarkdown("Could not load skill."),
                    }),
                  ),
                );
              }
            }}
          >
            {skillName}
          </Button>
          <span
            className="min-w-0 overflow-hidden text-ui-10 leading-[1.4] text-ellipsis whitespace-nowrap text-ui-slate-160 [.profile-assistant-settings_&]:rounded-full [.profile-assistant-settings_&]:bg-(--surface-hover) [.profile-assistant-settings_&]:p-[5px_9px] [.profile-assistant-settings_&]:text-(--button-primary-background) [.profile-assistant-settings_&]:[border:1px_solid_var(--border-subtle)]"
            title="Current assistant model"
          >
            {modelId || "Loading model…"}
          </span>
        </div>
        {skillPreviewOpen &&
          createPortal(
            <div
              className="fixed inset-0 z-[2147483000] grid place-items-center p-6 [background:rgb(19_39_46_/_48%)] max-[600px]:p-2.5"
              role="presentation"
              onClick={() => setSkillPreviewOpen(false)}
            >
              <section
                ref={previewRef}
                className="relative z-[15] flex h-[min(86vh,_900px)] max-h-[none] w-[min(900px,_calc(100vw_-_48px))] flex-col overflow-hidden rounded-[18px] bg-white p-0 text-ui-blue-130 shadow-[0_24px_70px_rgb(12_32_39_/_30%)] [border:1px_solid_var(--color-ui-teal-290)] max-[600px]:h-[calc(100dvh_-_20px)] max-[600px]:w-[calc(100vw_-_20px)] max-[600px]:rounded-[14px] [&>header]:flex [&>header]:[flex:0_0_auto] [&>header]:items-center [&>header]:justify-between [&>header]:gap-5 [&>header]:p-[22px_28px] [&>header]:[border-bottom:1px_solid_#e2eaec] max-[600px]:[&>header]:p-4 [&>header_h3]:m-0 [&>header_h3]:text-ui-20 [&>header_p]:m-[4px_0_0] [&>header_p]:text-ui-12 [&>header_p]:text-ui-slate-160 [&>header>button]:[float:none] [&>header>button]:grid [&>header>button]:h-9.5 [&>header>button]:w-9.5 [&>header>button]:[flex:0_0_38px] [&>header>button]:place-items-center [&>header>button]:rounded-[10px] [&>header>button]:bg-[#f2f7f8] [&>header>button]:text-[26px]"
                role="dialog"
                aria-modal="true"
                aria-label={`${skillName} skill`}
                onClick={(event) => event.stopPropagation()}
              >
                <header>
                  <div>
                    <h3>{skillName}</h3>
                    <p>Skill instructions</p>
                  </div>
                  <button type="button" onClick={() => setSkillPreviewOpen(false)} aria-label="Close skill">
                    ×
                  </button>
                </header>
                <div className="min-h-0 overflow-auto p-[24px_30px_36px] max-[600px]:p-[18px_16px_28px]">
                  {previewMarkdown ? (
                    <AssistantMarkdown text={skillMarkdownBody(previewMarkdown)} preview />
                  ) : (
                    <p>Loading skill…</p>
                  )}
                </div>
              </section>
            </div>,
            document.body,
          )}
      </form>
    </div>
  );
}
