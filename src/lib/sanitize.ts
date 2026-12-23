/**
 * Strict allowlist HTML sanitizer for academic exam content.
 * Preserves <u>, <b>, <strong>, <i>, <em>, tables, lists, paragraphs, line breaks,
 * and neutral <span>/<mark> formatting while removing scripts, styles, iframes,
 * event handlers, and unsafe URLs.
 */

const ALLOWED_TAGS = new Set([
  "u",
  "b",
  "strong",
  "i",
  "em",
  "p",
  "br",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "span",
  "mark",
  "sub",
  "sup",
  "h3",
  "h4",
  "blockquote",
]);

const VOID_TAGS = new Set(["br"]);

export function sanitizeHtml(input: string | undefined | null): string {
  if (!input) return "";

  // Remove script/style/iframe/object/embed blocks completely including inner content
  let cleaned = input.replace(
    /<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ""
  );
  // Remove self-closing dangerous tags
  cleaned = cleaned.replace(
    /<\s*(script|style|iframe|object|embed|link|meta|img|input|button|form)[^>]*\/?\s*>/gi,
    ""
  );

  // Process remaining tags strictly against the allowlist
  cleaned = cleaned.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_match, slash, rawTag, rawAttrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }
    if (slash) {
      return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
    }
    if (VOID_TAGS.has(tag)) {
      return "<br />";
    }

    // Preserve only safe colspan/rowspan on table cells, and safe highlight class/data-blank on span/mark
    const keptAttrs: string[] = [];
    if (tag === "td" || tag === "th") {
      const colspan = String(rawAttrs).match(/\bcolspan\s*=\s*["']?(\d+)["']?/i);
      const rowspan = String(rawAttrs).match(/\browspan\s*=\s*["']?(\d+)["']?/i);
      if (colspan) keptAttrs.push(`colspan="${colspan[1]}"`);
      if (rowspan) keptAttrs.push(`rowspan="${rowspan[1]}"`);
    }
    if (tag === "span" || tag === "mark") {
      const dataClass = String(rawAttrs).match(/\bclass\s*=\s*["']([a-zA-Z0-9_\- ]+)["']/i);
      if (dataClass) {
        const safeClasses = dataClass[1]
          .split(/\s+/)
          .filter((c) => /^(blank-chip|hl-yellow|hl-green|hl-pink|underline|font-bold|italic)$/.test(c));
        if (safeClasses.length > 0) {
          keptAttrs.push(`class="${safeClasses.join(" ")}"`);
        }
      }
    }

    return keptAttrs.length > 0 ? `<${tag} ${keptAttrs.join(" ")}>` : `<${tag}>`;
  });

  // Final defense against stray javascript: strings
  return cleaned.replace(/javascript\s*:/gi, "");
}

export function stripHtml(input: string | undefined | null): string {
  if (!input) return "";
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}
