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
import { marked } from "marked";
import type { ChangeEvent, DragEvent, FormEvent, ReactNode, RefObject } from "react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StickToBottomContext } from "use-stick-to-bottom";

import { RichMarkdown } from "../../components/richText";
import { Button } from "../../components/ui/Button";
import { useLatestValue } from "../../components/useLatestValue";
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
  skillChoices: Array<{ id: string; name: string; source: "system" | "mine"; content?: string; href?: string }>;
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

function TooltipIconButton({
  label,
  children,
  onClick,
  disabled,
  pressed,
  className = "",
  type = "button",
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <Button
      variant="bare"
      type={type === "submit" ? "submit" : "button"}
      className={`assistant-tooltip-button relative [display:inline-grid] [height:32px] [width:32px] [flex:0_0_32px] cursor-pointer [place-items:center] [border-radius:var(--ui-radius)] [padding:0] [color:#607780] [background:transparent] [border:1px_solid_transparent] focus-visible:[outline:2px_solid_#78bcc6] focus-visible:[outline-offset:2px] disabled:cursor-not-allowed disabled:[opacity:0.45] motion-reduce:[transition:none] ${className}`}
      aria-label={label}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      <span
        className="assistant-tooltip [pointer-events:none] absolute [right:0] [bottom:calc(100%_+_7px)] [z-index:8] [width:max-content] [max-width:220px] [transform:translateY(3px)] [border-radius:var(--ui-radius)] [padding:6px_8px] [font-size:10px] [line-height:1.3] font-medium [color:#fff] [opacity:0] [box-shadow:0_3px_10px_rgb(23_49_61_/_18%)] [background:#203b45] [transition:opacity_0.12s,_transform_0.12s]"
        role="tooltip"
      >
        {label}
      </span>
    </Button>
  );
}

const AssistantMarkdown = memo(function AssistantMarkdown({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }), [text]);
  return (
    <div className="assistant-markdown">
      <RichMarkdown html={html} />
    </div>
  );
});

function skillMarkdownBody(markdown: string) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trimStart();
}

function AttachmentPreview({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }) {
  const isImage = attachment.mimeType.startsWith("image/");
  return (
    <div
      className={`assistant-attachment relative flex [height:48px] [width:150px] [min-width:150px] items-center gap-2 [border-radius:var(--ui-radius)] [padding:5px_7px] [background:#f7fafb] [border:1px_solid_#e1e9eb] ${isImage ? "image" : "file"}`}
    >
      {isImage ? (
        <img src={attachment.dataUrl} alt={attachment.name} />
      ) : (
        <span className="assistant-file-icon grid [height:32px] [width:32px] [flex:0_0_32px] [place-items:center] [border-radius:var(--ui-radius)] [color:#347987] [background:#e8f3f4]">
          <FileText size={17} />
        </span>
      )}
      <span
        className="assistant-attachment-name grid [min-width:0] flex-1 gap-0.5 overflow-hidden [font-size:9px] font-semibold [text-overflow:ellipsis] whitespace-nowrap [color:#36545e]"
        title={attachment.name}
      >
        {attachment.name}
        <small>{formatBytes(attachment.size)}</small>
      </span>
      {onRemove && (
        <TooltipIconButton label={`Remove ${attachment.name}`} onClick={onRemove}>
          <X size={14} />
        </TooltipIconButton>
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
      className="assistant-image-preview relative [margin:4px_0_10px] block [width:min(100%,_300px)] overflow-hidden [border-radius:var(--ui-radius)] [background:#f4f8f9] [border:1px_solid_#dce7e9]"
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
      className={`assistant-tool-card overflow-hidden [border-radius:var(--ui-radius)] [color:#4d666e] [background:#fff] [border:1px_solid_#e3ebed] ${status}`}
      open={isArgsOpen}
      onToggle={(event) => setIsArgsOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="assistant-tool-status-dot [height:7px] [width:7px] [border-radius:50%] [background:#4b9b71]" />
        <span>{status === "running" ? `${title}…` : status === "error" ? `${title} failed` : title}</span>
        <ChevronDown size={14} />
      </summary>
      <div className="assistant-tool-body grid [gap:7px] p-2 [border-top:1px_solid_#e8eef0]">
        {isArgsOpen && part.args !== undefined && (
          <pre className="assistant-tool-json">{JSON.stringify(part.args, null, 2)}</pre>
        )}
        {part.result?.map((result, resultIndex) =>
          result.type === "text" ? (
            <div
              className={`assistant-tool-result [max-height:160px] overflow-auto [font-size:10px] [line-height:1.5] whitespace-pre-wrap [color:#5b737a] ${status === "error" ? "error" : ""}`}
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
        {!part.result?.length && status === "running" && (
          <span className="assistant-tool-wait [font-size:10px] [color:#809297]">Working…</span>
        )}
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
    <div className="assistant-message-parts [font-size:12px] [line-height:1.65] [overflow-wrap:anywhere] [color:#294650]">
      {groups.map((group) => {
        if (group.type === "tools") {
          return (
            <details
              className="assistant-tool-group [margin:0_0_12px] overflow-hidden [border-radius:var(--ui-radius)] [color:#4d666e] [background:#f8fafb] [border:1px_solid_#e3ebed]"
              key={`tools-${group.parts[0].id}`}
            >
              <summary>
                <span className="assistant-tool-group-mark grid [height:19px] [width:19px] [place-items:center] [border-radius:50%] [color:#397b60] [background:#e7f3ed]">
                  <Check size={12} />
                </span>
                {group.parts.length === 1 ? "Used 1 tool" : `Used ${group.parts.length} tools`}
                <ChevronDown size={14} />
              </summary>
              <div className="assistant-tool-group-list grid gap-1.5 [padding:0_7px_7px]">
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
              className="assistant-reasoning [margin:0_0_10px] overflow-hidden [border-radius:var(--ui-radius)] [color:#4d666e] [background:#f8fafb] [border:1px_solid_#e3ebed]"
              key={partKey(part, index)}
            >
              <summary>
                <span className="assistant-reasoning-mark [font-size:14px] [color:#758e94]">✳</span>Reasoning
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
              className="assistant-message-file flex [min-width:0] items-center [gap:9px] [border-radius:var(--ui-radius)] [padding:8px_10px] [font-size:10px] [color:#47616a] [background:#fff] [border:1px_solid_#dce7e9] [text-decoration:none] hover:[border-color:#a8d0d6]"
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
              className="assistant-message-file flex [min-width:0] items-center [gap:9px] [border-radius:var(--ui-radius)] [padding:8px_10px] [font-size:10px] [color:#47616a] [background:#fff] [border:1px_solid_#dce7e9] [text-decoration:none] hover:[border-color:#a8d0d6]"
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
    async (files: FileList | Array<File>) => {
      const next: Array<ChatAttachment> = [];
      const rejected: Array<string> = [];
      for (const file of Array.from(files)) {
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
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        }).catch(() => "");
        if (!dataUrl) {
          continue;
        }
        const textContent = isText ? await file.text() : undefined;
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
      className={`assistant-thread relative flex [min-height:0] flex-1 flex-col [background:#fff] ${dragActive ? "drag-active" : ""}`}
    >
      <ChatContainerRoot
        className="assistant-thread-viewport relative [min-height:0] flex-1 overflow-auto [overscroll-behavior:contain] [scroll-behavior:smooth] [padding:22px_18px_18px] motion-reduce:[scroll-behavior:auto]"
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
            <div className="assistant-welcome flex [min-height:100%] flex-col items-center justify-center [padding:16px_4px_34px] text-center">
              <span className="assistant-welcome-mark grid [height:42px] [width:42px] [place-items:center] [border-radius:var(--ui-radius)] [color:#176b7d] [background:#eaf5f6] [border:1px_solid_#d6ebed]">
                <ImageIcon size={18} />
              </span>
              <h2>What are you designing?</h2>
              <p>Explore your architecture, refine the layout, or ask for a diagram edit.</p>
              <div className="assistant-suggestions mt-5 flex [width:100%] flex-wrap justify-center gap-2">
                {suggestions.map((prompt) => (
                  <Button variant="bare" type="button" key={prompt} onClick={() => onSend(prompt, [])}>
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
              className={`assistant-message [margin:0_0_20px] [max-width:100%] ${message.role}`}
            >
              <div className="assistant-message-meta [margin:0_0_6px] flex items-center [gap:7px] [font-size:10px] font-bold [letter-spacing:0.035em] [color:#74888e]">
                <span>{message.role === "user" ? "You" : "Archboard assistant"}</span>
              </div>
              <MessageParts parts={message.parts} />
              {message.status && (
                <small className="assistant-interrupted mt-1.5 block [font-size:10px] [line-height:1.5] [color:#8a6767]">
                  {message.status}
                </small>
              )}
            </article>
          ))}
          {busy && (
            <div
              className="assistant-working [margin:4px_0_14px] flex items-center gap-2 [font-size:11px] [color:#60777e]"
              role="status"
            >
              <span className="assistant-working-indicator [height:7px] [width:7px] [animation:assistant-pulse_1.2s_ease-in-out_infinite] [border-radius:50%] [background:#3e91a0] motion-reduce:[animation:none]" />
              Thinking through your diagram…{" "}
              <Button variant="bare" type="button" onClick={onStop}>
                Stop
              </Button>
            </div>
          )}
          {hasLatestAssistant && (
            <section
              className="assistant-followups [margin:-2px_0_15px] mt-5 flex [width:100%] flex-wrap justify-start gap-2"
              aria-label="Suggested follow-up prompts"
            >
              {followUpPrompts.map((prompt) => (
                <Button variant="bare" type="button" key={prompt} onClick={() => onSend(prompt, [])}>
                  {prompt}
                </Button>
              ))}
            </section>
          )}
          {error && (
            <p
              className="assistant-error [margin:0] [padding:8px_16px] [font-size:12px] [color:#a32828] [background:#fff3f1]"
              role="alert"
            >
              {error}
            </p>
          )}
          <ChatContainerScrollAnchor />
        </ChatContainerContent>
      </ChatContainerRoot>
      {showScrollButton && (
        <TooltipIconButton
          className="assistant-scroll-bottom absolute [right:16px] [bottom:116px] [z-index:2] [box-shadow:0_2px_9px_rgb(23_49_61_/_14%)]"
          label="Scroll to latest message"
          onClick={() => void chatContainerRef.current?.scrollToBottom({ animation: "smooth" })}
        >
          <ArrowDown size={16} />
        </TooltipIconButton>
      )}
      {dragActive && (
        <div className="assistant-drop-overlay [pointer-events:none] absolute [inset:8px] [z-index:4] grid [place-items:center] [border-radius:var(--ui-radius)] [font-size:13px] [font-weight:650] [color:#176b7d] [background:rgb(234_245_246_/_94%)] [border:2px_dashed_#79b8c2]">
          Drop images or text files to attach
        </div>
      )}
      <form
        className="assistant-compose grid [flex:0_0_auto] gap-2 [padding:10px_13px_8px] [background:#fff] [border-top:1px_solid_#e8eef0]"
        onSubmit={onSubmit}
      >
        {attachments.length > 0 && (
          <section
            className="assistant-attachments flex [gap:7px] [overflow-x:auto] [padding:0_1px_2px]"
            aria-label="Attachments"
          >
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
          <p
            className="assistant-attachment-error [margin:0_2px] [font-size:10px] [line-height:1.4] [color:#a33a3a]"
            role="alert"
          >
            {attachmentError}
          </p>
        )}
        {shapePicking && (
          <p className="assistant-shape-pick-hint" role="status">
            Click a shape on the canvas to add it to your prompt.
          </p>
        )}
        <PromptInput
          className="assistant-prompt-kit"
          value={input}
          onValueChange={handleInputChange}
          onSubmit={submitPrompt}
          maxHeight={140}
          isLoading={busy}
        >
          <div className="assistant-compose-box grid [grid-template-columns:minmax(0,_1fr)_auto] [align-items:end] [gap:5px] [border-radius:var(--ui-radius)] [padding:7px] [background:#fff] [border:1px_solid_#d4e0e3] [transition:border-color_0.15s,_box-shadow_0.15s] focus-within:[border-color:#70b4bf] focus-within:[box-shadow:0_0_0_3px_rgb(23_107_125_/_9%)]">
            <PromptInputTextarea
              aria-label="Message"
              placeholder="Message the assistant…"
              highlightedTerms={highlightedTerms}
              shapeOptions={shapeOptions}
              onSelectShape={onSelectShapeMention}
            />
            <PromptInputActions className="assistant-compose-actions flex items-center [gap:5px] [padding-bottom:1px]">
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
                  <div className="assistant-config-menu absolute [right:0] [bottom:calc(100%_+_8px)] [z-index:12] [width:210px] overflow-hidden [border-radius:var(--ui-radius)] [padding:5px] [box-shadow:0_8px_24px_rgb(25_56_67_/_16%)] [background:#fff] [border:1px_solid_#dce7e9]">
                    {skillStep === "root" ? (
                      <>
                        <button
                          type="button"
                          className="assistant-config-item"
                          onClick={() => {
                            fileRef.current?.click();
                            setConfigOpen(false);
                          }}
                        >
                          <span className="assistant-config-icon">
                            <Paperclip size={16} />
                          </span>
                          <span>Attach image or file</span>
                        </button>
                        <button
                          type="button"
                          className="assistant-config-item"
                          onClick={() => {
                            onToggleShapePicking();
                            setConfigOpen(false);
                          }}
                        >
                          <span className="assistant-config-icon">
                            <span className="assistant-shape-picker-icon" />
                          </span>
                          <span>Pick canvas shape</span>
                        </button>
                        <div className="assistant-config-divider" />
                        <button type="button" className="assistant-config-item" onClick={() => setSkillStep("system")}>
                          <span className="assistant-config-icon">
                            <FileText size={16} />
                          </span>
                          <span>Skill</span>
                          <ChevronDown className="assistant-config-chevron" size={14} />
                        </button>
                        <button type="button" className="assistant-config-item" onClick={() => setSkillStep("models")}>
                          <span className="assistant-config-icon">
                            <Settings2 size={16} />
                          </span>
                          <span>Model · {modelId}</span>
                          <ChevronDown className="assistant-config-chevron" size={14} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="assistant-config-back" onClick={() => setSkillStep("root")}>
                          <ArrowLeft size={16} /> {skillStep === "models" ? "Model" : "Skills"}
                        </button>
                        {skillStep === "models" ? (
                          modelChoices.map((model) => (
                            <button
                              key={model}
                              type="button"
                              className={`assistant-config-item${model === modelId ? " selected" : ""}`}
                              onClick={() => {
                                onSelectModel(model);
                                setConfigOpen(false);
                                setSkillStep("root");
                              }}
                            >
                              <span className="assistant-config-icon" />
                              <span>{model}</span>
                            </button>
                          ))
                        ) : (
                          <>
                            <p className="assistant-config-section">Archboard system skills</p>
                            {skillChoices
                              .filter((skill) => skill.source === "system")
                              .map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  className={`assistant-config-item${skill.id === skillId ? " selected" : ""}`}
                                  onClick={() => {
                                    onSelectSkill(skill);
                                    setConfigOpen(false);
                                    setSkillStep("root");
                                  }}
                                >
                                  <span className="assistant-config-icon" />
                                  <span>{skill.name}</span>
                                  {skill.id === skillId && (
                                    <CircleCheck className="assistant-config-selected-check" size={17} />
                                  )}
                                </button>
                              ))}
                            <p className="assistant-config-section">My skills</p>
                            {skillChoices
                              .filter((skill) => skill.source === "mine")
                              .map((skill) => (
                                <button
                                  key={skill.id}
                                  type="button"
                                  className={`assistant-config-item${skill.id === skillId ? " selected" : ""}`}
                                  onClick={() => {
                                    onSelectSkill(skill);
                                    setConfigOpen(false);
                                    setSkillStep("root");
                                  }}
                                >
                                  <span className="assistant-config-icon" />
                                  <span>{skill.name}</span>
                                  {skill.id === skillId && (
                                    <CircleCheck className="assistant-config-selected-check" size={17} />
                                  )}
                                </button>
                              ))}
                            {!skillChoices.some((skill) => skill.source === "mine") && (
                              <p className="assistant-config-empty">No saved skills yet.</p>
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
                className="assistant-file-input hidden"
                type="file"
                accept="image/*,.txt,.md,.markdown,.json,.csv,.xml,.yaml,.yml,.log,.ts,.tsx,.js,.jsx,.css,.html,.sql"
                multiple
                onChange={onFileInput}
              />
              {busy ? (
                <PromptInputAction
                  className="assistant-send-button stop [border-color:#176b7d] [color:#fff] [background:#176b7d] disabled:[border-color:#a8b9bd] disabled:[color:#f4f7f7] disabled:[background:#a8b9bd]"
                  label="Stop response"
                  onClick={onStop}
                >
                  <Square size={13} fill="currentColor" />
                </PromptInputAction>
              ) : (
                <PromptInputAction
                  type="submit"
                  className="assistant-send-button [border-color:#176b7d] [color:#fff] [background:#176b7d] disabled:[border-color:#a8b9bd] disabled:[color:#f4f7f7] disabled:[background:#a8b9bd]"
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
        <div className="assistant-compose-meta">
          <button
            type="button"
            className="assistant-active-skill"
            onClick={() => {
              const skill = skillChoices.find((choice) => choice.name === skillName);
              setPreviewMarkdown(skill?.content ?? "Loading skill…");
              setSkillPreviewOpen(true);
              if (skill?.href) {
                void fetch(skill.href)
                  .then((response) => (response.ok ? response.text() : "Could not load skill."))
                  .then(setPreviewMarkdown)
                  .catch(() => setPreviewMarkdown("Could not load skill."));
              }
            }}
          >
            {skillName}
          </button>
          <span className="assistant-active-model" title="Current assistant model">
            {modelId || "Loading model…"}
          </span>
        </div>
        {skillPreviewOpen &&
          createPortal(
            <div
              className="assistant-skill-preview-backdrop"
              role="presentation"
              onClick={() => setSkillPreviewOpen(false)}
            >
              <section
                ref={previewRef}
                className="assistant-skill-preview"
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
                <div className="assistant-skill-preview-body">
                  {previewMarkdown ? (
                    <AssistantMarkdown text={skillMarkdownBody(previewMarkdown)} />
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
