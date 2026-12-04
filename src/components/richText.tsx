import DOMPurify from "dompurify";
import { Fragment, type ReactNode, useMemo } from "react";

const SAFE_LINK = /^(?:https?:|mailto:|tel:)/i;
const SAFE_IMAGE = /^(?:https?:|data:image\/(?:png|jpe?g|gif|webp|svg\+xml)[;,]|blob:)/i;

const labelTags = ["a", "b", "br", "code", "em", "i", "li", "ol", "p", "span", "strong", "u", "ul"] as const;

const markdownTags = [
  ...labelTags,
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
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
] as const;

const allowedAttributes = ["href", "src", "alt", "title"];

type Tag = (typeof markdownTags)[number];

function childrenOf(element: Element, tags: readonly string[], key: string): ReactNode[] {
  return Array.from(element.childNodes).map((node, index) => renderNode(node, tags, `${key}-${index}`));
}

function linkOf(element: Element, tags: readonly string[], key: string): ReactNode {
  const children = childrenOf(element, tags, key);
  const href = element.getAttribute("href") ?? "";
  if (!SAFE_LINK.test(href)) return <Fragment key={key}>{children}</Fragment>;
  return (
    <a key={key} href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

function imageOf(element: Element, key: string): ReactNode {
  const src = element.getAttribute("src") ?? "";
  if (!SAFE_IMAGE.test(src)) return null;
  return <img key={key} src={src} alt={element.getAttribute("alt") ?? ""} loading="lazy" />;
}

function renderNode(node: ChildNode, tags: readonly string[], key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (!tags.includes(tag)) return element.textContent;
  const children = childrenOf(element, tags, key);
  switch (tag as Tag) {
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

function renderHtml(html: string, tags: readonly string[]): ReactNode[] {
  if (typeof DOMParser === "undefined") return [];
  const sanitized = DOMPurify.sanitize(html, { ALLOWED_TAGS: [...tags], ALLOWED_ATTR: allowedAttributes });
  const parsed = new DOMParser().parseFromString(sanitized, "text/html");
  return Array.from(parsed.body.childNodes).map((node, index) => renderNode(node, tags, `rich-${index}`));
}

export function RichLabel({ html }: { html: string }) {
  const nodes = useMemo(() => renderHtml(html, labelTags), [html]);
  return <>{nodes}</>;
}

export function RichMarkdown({ html }: { html: string }) {
  const nodes = useMemo(() => renderHtml(html, markdownTags), [html]);
  return <>{nodes}</>;
}
