import type { ReactNode } from "react";

interface TextBlock {
  kind: "heading" | "paragraph";
  text: string;
}

interface ListBlock {
  kind: "list";
  items: string[];
}

type NotesBlock = TextBlock | ListBlock;

/**
 * Strip sections that only make sense on the GitHub Releases webpage (like the manual Downloads
 * table or "Already running Studio..." / checksum footer) so in-app update dialogs focus on what
 * actually changed.
 */
export function cleanReleaseNotes(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let skipSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const title = headingMatch[1].trim().toLowerCase();
      skipSection = title === "downloads" || title === "checksums";
      if (skipSection) continue;
    }
    if (skipSection) continue;
    // Drop raw markdown tables that slip outside a Downloads heading
    if (/^\|.*\|$/.test(trimmed)) continue;
    // Drop boilerplate footer lines ("The full list is in the changelog...", "SHA256SUMS.txt lists...")
    if (
      /^the full list is in the \[changelog\]/i.test(trimmed) ||
      /^`?sha256sums\.txt`?\s+lists/i.test(trimmed) ||
      /^already running\s+\*\*studio/i.test(trimmed)
    ) {
      continue;
    }
    kept.push(line);
  }

  return kept.join("\n").trim();
}

function parseBlocks(markdown: string): NotesBlock[] {
  const cleaned = cleanReleaseNotes(markdown);
  if (!cleaned) return [];

  const blocks: NotesBlock[] = [];
  const lines = cleaned.split("\n");
  let paragraph: string[] = [];
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ").trim() });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ kind: "list", items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "heading", text: heading[1].trim() });
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      flushParagraph();
      listItems.push(bullet[1].trim());
      continue;
    }
    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  return blocks;
}

const INLINE_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;

function renderInline(text: string, onOpenLink?: (url: string) => void): ReactNode[] {
  const parts = text.split(INLINE_RE);
  const out: ReactNode[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const key = `${i}-${part.slice(0, 12)}`;

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(<strong key={key}>{renderInline(part.slice(2, -2), onOpenLink)}</strong>);
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push(<code key={key}>{part.slice(1, -1)}</code>);
    } else if (part.startsWith("[") && part.includes("](") && part.endsWith(")")) {
      const mid = part.indexOf("](");
      const label = part.slice(1, mid);
      const url = part.slice(mid + 2, -1);
      if (
        onOpenLink &&
        /^https:\/\/(github\.com\/maxritter\/diy-thermocam|www\.diy-thermocam\.net)\//.test(url)
      ) {
        out.push(
          <button
            key={key}
            type="button"
            className="st-upd-inline-link"
            onClick={() => onOpenLink(url)}
          >
            {label}
          </button>,
        );
      } else {
        out.push(<span key={key}>{label}</span>);
      }
    } else {
      out.push(part);
    }
  }
  return out;
}

export interface ReleaseNotesProps {
  markdown: string;
  label?: string;
  onOpenLink?: (url: string) => void;
}

export function ReleaseNotes({
  markdown,
  label = "Release notes",
  onOpenLink,
}: ReleaseNotesProps): React.JSX.Element | null {
  const blocks = parseBlocks(markdown);
  if (blocks.length === 0) return null;

  return (
    <section className="st-upd-notes" aria-label={label}>
      {blocks.map((block) => {
        const key =
          block.kind === "list"
            ? `list-${block.items[0] ?? ""}`
            : `${block.kind}-${block.text.slice(0, 32)}`;
        if (block.kind === "heading") {
          return <h4 key={key}>{block.text}</h4>;
        }
        if (block.kind === "list") {
          return (
            <ul key={key}>
              {block.items.map((item) => (
                <li key={item}>{renderInline(item, onOpenLink)}</li>
              ))}
            </ul>
          );
        }
        return <p key={key}>{renderInline(block.text, onOpenLink)}</p>;
      })}
    </section>
  );
}
