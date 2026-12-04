import { ArrowDown, Check, ChevronDown, FileText, Image as ImageIcon, Paperclip, Send, Square, X } from "lucide-react";
import { marked } from "marked";
import {
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RichMarkdown } from "../../components/richText";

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
      result?: ChatPart[];
      status?: "running" | "done" | "error";
    }
  | { type: "image"; data: string; mimeType: string; alt?: string }
  | { type: "file"; name: string; mimeType?: string; size?: number; dataUrl?: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  parts: ChatPart[];
  status?: string;
};

type AssistantChatProps = {
  messages: ChatMessage[];
  busy: boolean;
  input: string;
  attachments: ChatAttachment[];
  error: string;
  onInputChange: (value: string) => void;
  onAttachmentsChange: (attachments: ChatAttachment[]) => void;
  onSend: (text: string, attachments: ChatAttachment[]) => void;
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
    <button
      type={type}
      className={`assistant-tooltip-button ${className}`}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      <span className="assistant-tooltip" role="tooltip">
        {label}
      </span>
    </button>
  );
}

function AssistantMarkdown({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false }) as string, [text]);
  return (
    <div className="assistant-markdown">
      <RichMarkdown html={html} />
    </div>
  );
}

function AttachmentPreview({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }) {
  const isImage = attachment.mimeType.startsWith("image/");
  return (
    <div className={`assistant-attachment ${isImage ? "image" : "file"}`}>
      {isImage ? (
        <img src={attachment.dataUrl} alt={attachment.name} />
      ) : (
        <span className="assistant-file-icon">
          <FileText size={17} />
        </span>
      )}
      <span className="assistant-attachment-name" title={attachment.name}>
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
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PartImage({ data, mimeType, alt = "Diagram attachment" }: { data: string; mimeType: string; alt?: string }) {
  const src = data.startsWith("data:") ? data : `data:${mimeType};base64,${data}`;
  return (
    <a className="assistant-image-preview" href={src} target="_blank" rel="noreferrer" aria-label={`Open ${alt}`}>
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
    <details className={`assistant-tool-card ${status}`} open={status === "running" || status === "error"}>
      <summary>
        <span className="assistant-tool-status-dot" />
        <span>{status === "running" ? `${title}…` : status === "error" ? `${title} failed` : title}</span>
        <ChevronDown size={14} />
      </summary>
      <div className="assistant-tool-body">
        {part.args !== undefined && <pre className="assistant-tool-json">{JSON.stringify(part.args, null, 2)}</pre>}
        {part.result?.map((result) =>
          result.type === "text" ? (
            <div className={`assistant-tool-result ${status === "error" ? "error" : ""}`} key={partKey(result)}>
              {result.text}
            </div>
          ) : result.type === "image" ? (
            <PartImage key={partKey(result)} data={result.data} mimeType={result.mimeType} alt="Diagram export" />
          ) : null,
        )}
        {!part.result?.length && status === "running" && <span className="assistant-tool-wait">Working…</span>}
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
  const labels: Record<string, string> = {
    read_diagram: "Read diagram",
    edit_diagram: "Edited diagram",
    look_diagram: "Viewed diagram",
  };
  return labels[name] ?? `Used ${name.replaceAll("_", " ") || "diagram tool"}`;
}

function MessageParts({ parts }: { parts: ChatPart[] }) {
  type ToolCall = Extract<ChatPart, { type: "tool-call" }>;
  const groups: Array<{ type: "part"; part: ChatPart } | { type: "tools"; parts: [ToolCall, ...ToolCall[]] }> = [];
  for (const part of parts) {
    if (part.type === "tool-call") {
      const last = groups.at(-1);
      if (last?.type === "tools") last.parts.push(part);
      else groups.push({ type: "tools", parts: [part] });
    } else groups.push({ type: "part", part });
  }
  return (
    <div className="assistant-message-parts">
      {groups.map((group) => {
        if (group.type === "tools")
          return (
            <details className="assistant-tool-group" key={`tools-${group.parts[0].id}`}>
              <summary>
                <span className="assistant-tool-group-mark">
                  <Check size={12} />
                </span>
                {group.parts.length === 1 ? "Used 1 tool" : `Used ${group.parts.length} tools`}
                <ChevronDown size={14} />
              </summary>
              <div className="assistant-tool-group-list">
                {group.parts.map((part) => (
                  <ToolCallCard key={part.id} part={part} />
                ))}
              </div>
            </details>
          );
        const { part } = group;
        if (part.type === "text") return <AssistantMarkdown key={partKey(part)} text={part.text} />;
        if (part.type === "reasoning")
          return (
            <details className="assistant-reasoning" key={partKey(part)}>
              <summary>
                <span className="assistant-reasoning-mark">✳</span>Reasoning
                <ChevronDown size={14} />
              </summary>
              <div>
                <AssistantMarkdown text={part.text} />
              </div>
            </details>
          );
        if (part.type === "image")
          return (
            <PartImage
              key={partKey(part)}
              data={part.data}
              mimeType={part.mimeType}
              {...(part.alt === undefined ? {} : { alt: part.alt })}
            />
          );
        if (part.type === "file")
          return part.dataUrl ? (
            <a className="assistant-message-file" href={part.dataUrl} download={part.name} key={partKey(part)}>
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
            <div className="assistant-message-file" key={partKey(part)}>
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
    if (!viewport) return;
    if (wasAtBottom.current) viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
  }, []);

  const handleFiles = async (files: FileList | File[]) => {
    const next: ChatAttachment[] = [];
    const rejected: string[] = [];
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
      if (!dataUrl) continue;
      const textContent = isText ? await file.text() : undefined;
      next.push({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type || (isText ? "text/plain" : "application/octet-stream"),
        size: file.size,
        dataUrl,
        ...(textContent !== undefined ? { textContent } : {}),
      });
    }
    if (next.length) onAttachmentsChange([...attachments, ...next]);
    setAttachmentError(rejected.join(". "));
  };

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.currentTarget.files) void handleFiles(event.currentTarget.files);
    event.currentTarget.value = "";
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragActive(false);
    void handleFiles(event.dataTransfer.files);
  };
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  useEffect(() => {
    const onDragEnter = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragActive(true);
    };
    const onDragOver = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    const onDropDocument = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      onDropRef.current(event as unknown as DragEvent);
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
    if (busy || (!input.trim() && attachments.length === 0)) return;
    onSend(input, attachments);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const suggestions = messages.length === 0 ? starterPrompts : followUpPrompts;
  return (
    <div className={`assistant-thread ${dragActive ? "drag-active" : ""}`}>
      <div
        className="assistant-thread-viewport"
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
          <div className="assistant-welcome">
            <span className="assistant-welcome-mark">
              <ImageIcon size={18} />
            </span>
            <h2>What are you designing?</h2>
            <p>Explore your architecture, refine the layout, or ask for a diagram edit.</p>
            <div className="assistant-suggestions">
              {suggestions.map((prompt) => (
                <button type="button" key={prompt} onClick={() => onSend(prompt, [])}>
                  {prompt}
                  <span>↗</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message) => (
          <article key={message.id} className={`assistant-message ${message.role}`}>
            <div className="assistant-message-meta">
              <span>{message.role === "user" ? "You" : "Archboard assistant"}</span>
            </div>
            <MessageParts parts={message.parts} />
            {message.status && <small className="assistant-interrupted">{message.status}</small>}
          </article>
        ))}
        {busy && (
          <div className="assistant-working" role="status">
            <span className="assistant-working-indicator" />
            Thinking through your diagram…{" "}
            <button type="button" onClick={onStop}>
              Stop
            </button>
          </div>
        )}
        {hasLatestAssistant && (
          <section className="assistant-followups" aria-label="Suggested follow-up prompts">
            {followUpPrompts.map((prompt) => (
              <button type="button" key={prompt} onClick={() => onSend(prompt, [])}>
                {prompt}
              </button>
            ))}
          </section>
        )}
        {error && (
          <p className="assistant-error" role="alert">
            {error}
          </p>
        )}
      </div>
      {showScrollButton && (
        <TooltipIconButton
          className="assistant-scroll-bottom"
          label="Scroll to latest message"
          onClick={() => viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "smooth" })}
        >
          <ArrowDown size={16} />
        </TooltipIconButton>
      )}
      {dragActive && <div className="assistant-drop-overlay">Drop images or text files to attach</div>}
      <form className="assistant-compose" onSubmit={onSubmit}>
        {attachments.length > 0 && (
          <section className="assistant-attachments" aria-label="Attachments">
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
          <p className="assistant-attachment-error" role="alert">
            {attachmentError}
          </p>
        )}
        <div className="assistant-compose-box">
          <textarea
            aria-label="Message"
            placeholder="Message the assistant…"
            value={input}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
          />
          <div className="assistant-compose-actions">
            <TooltipIconButton
              label="Attach image or text file"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <Paperclip size={17} />
            </TooltipIconButton>
            <input
              ref={fileRef}
              className="assistant-file-input"
              type="file"
              accept="image/*,.txt,.md,.markdown,.json,.csv,.xml,.yaml,.yml,.log,.ts,.tsx,.js,.jsx,.css,.html,.sql"
              multiple
              onChange={onFileInput}
            />
            {busy ? (
              <TooltipIconButton className="assistant-send-button stop" label="Stop response" onClick={onStop}>
                <Square size={13} fill="currentColor" />
              </TooltipIconButton>
            ) : (
              <TooltipIconButton
                type="submit"
                className="assistant-send-button"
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
