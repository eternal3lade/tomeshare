/** Render validated schema blocks to sanitized Foundry HTML. */
import type { Block } from "@tomeshare/schema";
import { escapeHtml, sanitizeHtml } from "./html.js";

export function blocksToHtml(blocks: readonly Block[]): string {
  return blocks.map(renderBlock).join("\n");
}

function renderBlock(b: Block): string {
  switch (b.type) {
    case "heading": {
      const level = Math.min(4, Math.max(2, b.level === 1 ? 2 : b.level));
      return `<h${level}>${sanitizeHtml(b.text)}</h${level}>`;
    }
    case "paragraph":
      return `<p>${sanitizeHtml(b.text)}</p>`;
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      return `<${tag}>${b.items.map((i) => `<li>${sanitizeHtml(i.text)}</li>`).join("")}</${tag}>`;
    }
    case "definition":
      return `<p><strong>${escapeHtml(b.term)}.</strong> ${sanitizeHtml(b.text)}</p>`;
    case "quote":
      return `<blockquote>${sanitizeHtml(b.text)}</blockquote>`;
    case "image": {
      // P34: a dataUrl payload is self-contained (extractor-produced map) —
      // render it directly. Without one, keep the placeholder figure.
      if (b.dataUrl) {
        const alt = escapeHtml(b.alt ?? `map on page ${b.page}`);
        return `<figure class="tomeshare-image"><img src="${b.dataUrl}" alt="${alt}"><figcaption>${alt}</figcaption></figure>`;
      }
      // Placeholder figure: replaced with an extracted asset path when image
      // extraction lands; never fabricate a source we have not produced.
      const rect = b.rect ? ` data-tomeshare-rect="${b.rect.join(",")}"` : "";
      const alt = escapeHtml(b.alt ?? `image on page ${b.page}`);
      return `<figure class="tomeshare-image-placeholder" data-tomeshare-page="${b.page}"${rect}><figcaption>${alt}</figcaption></figure>`;
    }
    case "table": {
      const head = b.header.length
        ? `<thead><tr>${b.header.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>`
        : "";
      const body = b.rows
        .map(
          (row) =>
            `<tr>${row
              .map((c) => {
                const span = c.colspan ? ` colspan="${c.colspan}"` : "";
                return `<td${span}>${sanitizeHtml(c.text)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("");
      return `<table>${head}<tbody>${body}</tbody></table>`;
    }
  }
}
