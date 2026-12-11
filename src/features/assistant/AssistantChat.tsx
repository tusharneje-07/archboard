import { ArrowDown, Check, ChevronDown, FileText, Image as ImageIcon, Paperclip, Send, Square, X } from "lucide-react";
import { marked } from "marked";
import type { ChangeEvent, DragEvent, FormEvent, KeyboardEvent, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { RichMarkdown } from "../../components/richText";
import { Button } from "../../components/ui/Button";
import { Textarea } from "../../components/ui/Textarea";
import { useLatestValue } from "../../components/useLatestValue";

const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }
};

export type ChatAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  textContent?: string;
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

type AssistantChatProps = {
  messages: Array<ChatMessage>;
  busy: boolean;
  input: string;
  attachments: Array<ChatAttachment>;
  error: string;
  onInputChange: (value: string) => void;
  onAttachmentsChange: (attachments: Array<ChatAttachment>) => void;
  onSend: (text: string, attachments: Array<ChatAttachment>) => void;
  onStop: () => void;
};

function TooltipIconButton({
  label,
  children,
  onClick,
  disabled,
  className = "",
  type = "button",
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  return (
    <Button
      variant="bare"
      type={type === "submit" ? "submit" : "button"}
      className={`assistant-tooltip-button motion-reduce:[transition:none] relative [display:inline-grid] [width:32px] [height:32px] [flex:0_0_32px] [place-items:center] [padding:0] [color:#607780] [background:transparent] [border:1px_solid_transparent] [border-radius:7px] cursor-pointer disabled:[opacity:0.45] disabled:cursor-not-allowed focus-visible:[outline:2px_solid_#78bcc6] focus-visible:[outline-offset:2px] ${className}`}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      <span
        className="assistant-tooltip absolute [z-index:8] [right:0] [bottom:calc(100%_+_7px)] [width:max-content] [max-width:220px] [padding:6px_8px] [color:#fff] [background:#203b45] [border-radius:5px] [box-shadow:0_3px_10px_rgb(23_49_61_/_18%)] [font-size:10px] font-medium [line-height:1.3] [opacity:0] [pointer-events:none] [transform:translateY(3px)] [transition:opacity_0.12s,_transform_0.12s]"
        role="tooltip"
      >
        {label}
      </span>
    </Button>
  );
}

function AssistantMarkdown({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }), [text]);
  return (
    <div className="assistant-markdown">
      <RichMarkdown html={html} />
    </div>
  );
}

function AttachmentPreview({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }) {
  const isImage = attachment.mimeType.startsWith("image/");
  return (
    <div
      className={`assistant-attachment relative flex [width:150px] [min-width:150px] [height:48px] items-center gap-2 [padding:5px_7px] [background:#f7fafb] [border:1px_solid_#e1e9eb] [border-radius:7px] ${isImage ? "image" : "file"}`}
    >
      {isImage ? (
        <img src={attachment.dataUrl} alt={attachment.name} />
      ) : (
        <span className="assistant-file-icon grid [width:32px] [height:32px] [flex:0_0_32px] [place-items:center] [color:#347987] [background:#e8f3f4] [border-radius:5px]">
          <FileText size={17} />
        </span>
      )}
      <span
        className="assistant-attachment-name grid [min-width:0] flex-1 gap-0.5 overflow-hidden [color:#36545e] [font-size:9px] font-semibold [text-overflow:ellipsis] whitespace-nowrap"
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
      className="assistant-image-preview relative block [width:min(100%,_300px)] [margin:4px_0_10px] overflow-hidden [background:#f4f8f9] [border:1px_solid_#dce7e9] [border-radius:7px]"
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

function ToolCallCard({ part }: { part: Extract<ChatPart, { type: "tool-call" }> }) {
  const title = toolLabel(part.name);
  const status = part.status ?? "done";
  return (
    <details
      className={`assistant-tool-card overflow-hidden [color:#4d666e] [background:#fff] [border:1px_solid_#e3ebed] [border-radius:7px] ${status}`}
      open={status === "running" || status === "error"}
    >
      <summary>
        <span className="assistant-tool-status-dot [width:7px] [height:7px] [border-radius:50%] [background:#4b9b71]" />
        <span>{status === "running" ? `${title}…` : status === "error" ? `${title} failed` : title}</span>
        <ChevronDown size={14} />
      </summary>
      <div className="assistant-tool-body grid [gap:7px] p-2 [border-top:1px_solid_#e8eef0]">
        {part.args !== undefined && <pre className="assistant-tool-json">{JSON.stringify(part.args, null, 2)}</pre>}
        {part.result?.map((result) =>
          result.type === "text" ? (
            <div
              className={`assistant-tool-result [max-height:160px] overflow-auto [color:#5b737a] [font-size:10px] [line-height:1.5] whitespace-pre-wrap ${status === "error" ? "error" : ""}`}
              key={partKey(result)}
            >
              {result.text}
            </div>
          ) : result.type === "image" ? (
            <PartImage key={partKey(result)} data={result.data} mimeType={result.mimeType} alt="Diagram export" />
          ) : null,
        )}
        {!part.result?.length && status === "running" && (
          <span className="assistant-tool-wait [color:#809297] [font-size:10px]">Working…</span>
        )}
      </div>
    </details>
  );
}

function partKey(part: ChatPart): string {
  switch (part.type) {
    case "text":
      return `text-${part.text.slice(0, 64)}`;
    case "reasoning":
      return `reasoning-${part.text.slice(0, 64)}`;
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

function MessageParts({ parts }: { parts: Array<ChatPart> }) {
  type ToolCall = Extract<ChatPart, { type: "tool-call" }>;
  const groups: Array<{ type: "part"; part: ChatPart } | { type: "tools"; parts: [ToolCall, ...Array<ToolCall>] }> = [];
  for (const part of parts) {
    if (part.type === "tool-call") {
      const last = groups.at(-1);
      if (last?.type === "tools") {
        last.parts.push(part);
      } else {
        groups.push({ type: "tools", parts: [part] });
      }
    } else {
      groups.push({ type: "part", part });
    }
  }
  return (
    <div className="assistant-message-parts [color:#294650] [font-size:12px] [line-height:1.65] [overflow-wrap:anywhere]">
      {groups.map((group) => {
        if (group.type === "tools") {
          return (
            <details
              className="assistant-tool-group overflow-hidden [color:#4d666e] [background:#f8fafb] [border:1px_solid_#e3ebed] [border-radius:7px] [margin:0_0_12px]"
              key={`tools-${group.parts[0].id}`}
            >
              <summary>
                <span className="assistant-tool-group-mark grid [width:19px] [height:19px] [place-items:center] [color:#397b60] [background:#e7f3ed] [border-radius:50%]">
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
        const { part } = group;
        if (part.type === "text") {
          return <AssistantMarkdown key={partKey(part)} text={part.text} />;
        }
        if (part.type === "reasoning") {
          return (
            <details
              className="assistant-reasoning overflow-hidden [color:#4d666e] [background:#f8fafb] [border:1px_solid_#e3ebed] [border-radius:7px] [margin:0_0_10px]"
              key={partKey(part)}
            >
              <summary>
                <span className="assistant-reasoning-mark [color:#758e94] [font-size:14px]">✳</span>Reasoning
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
              key={partKey(part)}
              data={part.data}
              mimeType={part.mimeType}
              {...(part.alt === undefined ? {} : { alt: part.alt })}
            />
          );
        }
        if (part.type === "file") {
          return part.dataUrl ? (
            <a
              className="assistant-message-file flex [min-width:0] items-center [gap:9px] [padding:8px_10px] [color:#47616a] [background:#fff] [border:1px_solid_#dce7e9] rounded-md [font-size:10px] [text-decoration:none] hover:[border-color:#a8d0d6]"
              href={part.dataUrl}
              download={part.name}
              key={partKey(part)}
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
              className="assistant-message-file flex [min-width:0] items-center [gap:9px] [padding:8px_10px] [color:#47616a] [background:#fff] [border:1px_solid_#dce7e9] rounded-md [font-size:10px] [text-decoration:none] hover:[border-color:#a8d0d6]"
              key={partKey(part)}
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
}

const starterPrompts = [
  "Explain this architecture",
  "Find duplicate or disconnected shapes",
  "Check spacing and alignment",
];
const followUpPrompts = ["Check the diagram for overlaps", "Explain the main flow", "Review the connections"];

export function AssistantChat({
  messages,
  busy,
  input,
  attachments,
  error,
  onInputChange,
  onAttachmentsChange,
  onSend,
  onStop,
}: AssistantChatProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const wasAtBottom = useRef(true);
  const latestAssistantIndex = messages.map((message) => message.role).lastIndexOf("assistant");
  const hasLatestAssistant = latestAssistantIndex === messages.length - 1 && !busy;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    if (wasAtBottom.current) {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
    }
  }, []);

  const handleFiles = async (files: FileList | Array<File>) => {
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
  };

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.currentTarget.files) {
      void handleFiles(event.currentTarget.files);
    }
    event.currentTarget.value = "";
  };
  const onDrop = (event: Pick<DragEvent, "preventDefault" | "dataTransfer">) => {
    event.preventDefault();
    setDragActive(false);
    void handleFiles(event.dataTransfer.files);
  };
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
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || (!input.trim() && attachments.length === 0)) {
      return;
    }
    onSend(input, attachments);
  };

  const suggestions = messages.length === 0 ? starterPrompts : followUpPrompts;
  return (
    <div
      className={`assistant-thread relative flex [min-height:0] flex-1 flex-col [background:#fff] ${dragActive ? "drag-active" : ""}`}
    >
      <div
        className="assistant-thread-viewport motion-reduce:[scroll-behavior:auto] relative [min-height:0] flex-1 overflow-auto [overscroll-behavior:contain] [padding:22px_18px_18px] [scroll-behavior:smooth]"
        ref={viewportRef}
        onScroll={(event) => {
          const viewport = event.currentTarget;
          const distanceToBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
          wasAtBottom.current = distanceToBottom < 100;
          setShowScrollButton(distanceToBottom > 160);
        }}
        aria-live="polite"
      >
        {messages.length === 0 && (
          <div className="assistant-welcome flex [min-height:100%] flex-col items-center justify-center [padding:16px_4px_34px] text-center">
            <span className="assistant-welcome-mark grid [width:42px] [height:42px] [place-items:center] [color:#176b7d] [background:#eaf5f6] [border:1px_solid_#d6ebed] [border-radius:13px]">
              <ImageIcon size={18} />
            </span>
            <h2>What are you designing?</h2>
            <p>Explore your architecture, refine the layout, or ask for a diagram edit.</p>
            <div className="assistant-suggestions flex [width:100%] flex-wrap justify-center gap-2 mt-5">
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
          <article key={message.id} className={`assistant-message [max-width:100%] [margin:0_0_20px] ${message.role}`}>
            <div className="assistant-message-meta flex items-center [gap:7px] [margin:0_0_6px] [color:#74888e] [font-size:10px] font-bold [letter-spacing:0.035em]">
              <span>{message.role === "user" ? "You" : "Archboard assistant"}</span>
            </div>
            <MessageParts parts={message.parts} />
            {message.status && (
              <small className="assistant-interrupted block mt-1.5 [color:#8a6767] [font-size:10px] [line-height:1.5]">
                {message.status}
              </small>
            )}
          </article>
        ))}
        {busy && (
          <div
            className="assistant-working flex items-center gap-2 [margin:4px_0_14px] [color:#60777e] [font-size:11px]"
            role="status"
          >
            <span className="assistant-working-indicator motion-reduce:[animation:none] [width:7px] [height:7px] [border-radius:50%] [background:#3e91a0] [animation:assistant-pulse_1.2s_ease-in-out_infinite]" />
            Thinking through your diagram…{" "}
            <Button variant="bare" type="button" onClick={onStop}>
              Stop
            </Button>
          </div>
        )}
        {hasLatestAssistant && (
          <section
            className="assistant-followups flex [width:100%] flex-wrap justify-start gap-2 mt-5 [margin:-2px_0_15px]"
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
            className="assistant-error [margin:0] [padding:8px_16px] [color:#a32828] [background:#fff3f1] [font-size:12px]"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
      {showScrollButton && (
        <TooltipIconButton
          className="assistant-scroll-bottom absolute [right:16px] [bottom:116px] [z-index:2] [box-shadow:0_2px_9px_rgb(23_49_61_/_14%)]"
          label="Scroll to latest message"
          onClick={() => viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "smooth" })}
        >
          <ArrowDown size={16} />
        </TooltipIconButton>
      )}
      {dragActive && (
        <div className="assistant-drop-overlay absolute [z-index:4] [inset:8px] grid [place-items:center] [color:#176b7d] [background:rgb(234_245_246_/_94%)] [border:2px_dashed_#79b8c2] [border-radius:10px] [font-size:13px] [font-weight:650] [pointer-events:none]">
          Drop images or text files to attach
        </div>
      )}
      <form
        className="assistant-compose grid [flex:0_0_auto] gap-2 [padding:10px_13px_8px] [border-top:1px_solid_#e8eef0] [background:#fff]"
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
            className="assistant-attachment-error [margin:0_2px] [color:#a33a3a] [font-size:10px] [line-height:1.4]"
            role="alert"
          >
            {attachmentError}
          </p>
        )}
        <div className="assistant-compose-box grid [grid-template-columns:minmax(0,_1fr)_auto] [align-items:end] [gap:5px] [padding:7px] [background:#fff] [border:1px_solid_#d4e0e3] [border-radius:10px] [transition:border-color_0.15s,_box-shadow_0.15s] focus-within:[border-color:#70b4bf] focus-within:[box-shadow:0_0_0_3px_rgb(23_107_125_/_9%)]">
          <Textarea
            aria-label="Message"
            placeholder="Message the assistant…"
            value={input}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
          />
          <div className="assistant-compose-actions flex items-center [gap:5px] [padding-bottom:1px]">
            <TooltipIconButton
              label="Attach image or text file"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Paperclip size={17} />
            </TooltipIconButton>
            <input
              ref={fileRef}
              className="assistant-file-input hidden"
              type="file"
              accept="image/*,.txt,.md,.markdown,.json,.csv,.xml,.yaml,.yml,.log,.ts,.tsx,.js,.jsx,.css,.html,.sql"
              multiple
              onChange={onFileInput}
            />
            {busy ? (
              <TooltipIconButton
                className="assistant-send-button [color:#fff] [background:#176b7d] [border-color:#176b7d] disabled:[color:#f4f7f7] disabled:[background:#a8b9bd] disabled:[border-color:#a8b9bd] stop"
                label="Stop response"
                onClick={onStop}
              >
                <Square size={13} fill="currentColor" />
              </TooltipIconButton>
            ) : (
              <TooltipIconButton
                type="submit"
                className="assistant-send-button [color:#fff] [background:#176b7d] [border-color:#176b7d] disabled:[color:#f4f7f7] disabled:[background:#a8b9bd] disabled:[border-color:#a8b9bd]"
                label="Send message"
                onClick={() => {}}
                disabled={!input.trim() && attachments.length === 0}
              >
                <Send size={16} />
              </TooltipIconButton>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
