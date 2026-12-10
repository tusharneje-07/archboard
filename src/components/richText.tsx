import DOMPurify from "dompurify";
import { Fragment, useMemo } from "react";
import type { ReactNode } from "react";

const SAFE_LINK = /^(?:https?:|mailto:|tel:)/i;
const SAFE_IMAGE = /^(?:https?:|data:image\/(?:png|jpe?g|gif|webp|svg\+xml)[;,]|blob:)/i;

const tableTags = ["table", "tbody", "td", "th", "thead", "tr"] as const;

const labelTags = ["a", "b", "br", "code", "em", "i", "li", "ol", "p", "span", "strong", "u", "ul"] as const;

const labelTagsWithTables = [...labelTags, ...tableTags] as const;

const markdownTags = [
  ...labelTagsWithTables,
  "blockquote",
  "del",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "pre",
  "s",
] as const;

const allowedAttributes = ["href", "src", "alt", "title"];
const fullHtmlAttributes = [
  "allow",
  "allowfullscreen",
  "class",
  "colspan",
  "frameborder",
  "height",
  "id",
  "loading",
  "referrerpolicy",
  "rowspan",
  "style",
  "title",
  "width",
];

type Tag = (typeof markdownTags)[number];

function isElement(node: ChildNode): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

function isTag(value: string): value is Tag {
  return (markdownTags as ReadonlyArray<string>).includes(value);
}

function childrenOf(element: Element, tags: ReadonlyArray<string>, key: string): Array<ReactNode> {
  return Array.from(element.childNodes).map((node, index) => renderNode(node, tags, `${key}-${index}`));
}

function linkOf(element: Element, tags: ReadonlyArray<string>, key: string): ReactNode {
  const children = childrenOf(element, tags, key);
  const href = element.getAttribute("href") ?? "";
  if (!SAFE_LINK.test(href)) {
    return <Fragment key={key}>{children}</Fragment>;
  }
  return (
    <a key={key} href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

function imageOf(element: Element, key: string): ReactNode {
  const src = element.getAttribute("src") ?? "";
  if (!SAFE_IMAGE.test(src)) {
    return null;
  }
  return <img key={key} src={src} alt={element.getAttribute("alt") ?? ""} loading="lazy" />;
}

function renderNode(node: ChildNode, tags: ReadonlyArray<string>, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (!isElement(node)) {
    return null;
  }
  const element = node;
  const tag = element.tagName.toLowerCase();
  if (!tags.includes(tag) || !isTag(tag)) {
    return element.textContent;
  }
  const children = childrenOf(element, tags, key);
  switch (tag) {
    case "a":
      return linkOf(element, tags, key);
    case "img":
      return imageOf(element, key);
    case "br":
      return <br key={key} />;
    case "hr":
      return <hr key={key} />;
    case "b":
    case "strong":
      return <strong key={key}>{children}</strong>;
    case "i":
    case "em":
      return <em key={key}>{children}</em>;
    case "u":
      return <u key={key}>{children}</u>;
    case "s":
    case "del":
      return <del key={key}>{children}</del>;
    case "code":
      return <code key={key}>{children}</code>;
    case "pre":
      return <pre key={key}>{children}</pre>;
    case "p":
      return <p key={key}>{children}</p>;
    case "span":
      return <span key={key}>{children}</span>;
    case "div":
      return <div key={key}>{children}</div>;
    case "ul":
      return <ul key={key}>{children}</ul>;
    case "ol":
      return <ol key={key}>{children}</ol>;
    case "li":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "h1":
      return <h1 key={key}>{children}</h1>;
    case "h2":
      return <h2 key={key}>{children}</h2>;
    case "h3":
      return <h3 key={key}>{children}</h3>;
    case "h4":
      return <h4 key={key}>{children}</h4>;
    case "h5":
      return <h5 key={key}>{children}</h5>;
    case "h6":
      return <h6 key={key}>{children}</h6>;
    case "table":
      return <table key={key}>{children}</table>;
    case "thead":
      return <thead key={key}>{children}</thead>;
    case "tbody":
      return <tbody key={key}>{children}</tbody>;
    case "tr":
      return <tr key={key}>{children}</tr>;
    case "th":
      return <th key={key}>{children}</th>;
    case "td":
      return <td key={key}>{children}</td>;
  }
}

function renderHtml(html: string, tags: ReadonlyArray<string>): Array<ReactNode> {
  if (typeof DOMParser === "undefined") {
    return [];
  }
  const sanitized = DOMPurify.sanitize(html, { ALLOWED_TAGS: [...tags], ALLOWED_ATTR: allowedAttributes });
  const parsed = new DOMParser().parseFromString(sanitized, "text/html");
  return Array.from(parsed.body.childNodes).map((node, index) => renderNode(node, tags, `rich-${index}`));
}

function isSafeEmbed(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function sanitizeFullHtml(html: string) {
  const sanitized = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["iframe"],
    ADD_ATTR: fullHtmlAttributes,
    FORBID_TAGS: ["style"],
  });
  if (typeof DOMParser === "undefined") {
    return sanitized;
  }

  const parsed = new DOMParser().parseFromString(sanitized, "text/html");
  for (const iframe of parsed.querySelectorAll("iframe")) {
    if (!isSafeEmbed(iframe.getAttribute("src") ?? "")) {
      iframe.remove();
    }
  }
  return parsed.body.innerHTML;
}

function FullHtmlLabel({ html }: { html: string }) {
  const sanitized = useMemo(() => sanitizeFullHtml(html), [html]);
  // oxlint-disable-next-line react/no-danger -- DOMPurify + iframe allowlist run in sanitizeFullHtml above.
  return <div dangerouslySetInnerHTML={{ __html: sanitized }} />;
}

export function RichLabel({ html, fullHtml = false }: { html: string; fullHtml?: boolean }) {
  const nodes = useMemo(() => renderHtml(html, labelTags), [html]);
  if (fullHtml) {
    return <FullHtmlLabel html={html} />;
  }
  return <>{nodes}</>;
}

export function RichMarkdown({ html }: { html: string }) {
  const nodes = useMemo(() => renderHtml(html, markdownTags), [html]);
  return <>{nodes}</>;
}
