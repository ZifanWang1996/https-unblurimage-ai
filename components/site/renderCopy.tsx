import type { ReactNode } from 'react';

/** Render the approved copy's inline Markdown without interpreting raw HTML. */
export function renderCopy(text?: string): ReactNode {
  if (!text) return null;
  const parts = text.split(/(\[[^\]\n]+\]\([^\s)]+\)|\*\*[^*\n]+\*\*)/g);
  return parts.map((part, index) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link && /^(?:\/(?![/\\])|#|https?:\/\/|mailto:)/i.test(link[2])) {
      return <a key={index} href={link[2]}>{renderCopy(link[1])}</a>;
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}
