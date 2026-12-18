import { bundledLanguages, createHighlighter } from "shiki";

const isHighlightable = (lang: string) =>
  Object.keys(bundledLanguages).find((k) => k === lang);

const highlight = async (html: string) => {
  const langs: string[] = [];
  new HTMLRewriter()
    .on("pre > code", {
      element(elem) {
        const cls = elem.getAttribute("class") ?? "";
        const match = cls.match(/language-(\S+)/);
        const lang = match?.[1] ?? "text";
        if (!langs.includes(lang)) langs.push(lang);
      },
    })
    .transform(html);

  const highlighter = await createHighlighter({
    themes: ["dark-plus"],
    langs: langs.map((lang) => (isHighlightable(lang) ? lang : "text")),
  });

  let lang = "text";
  const rewriter = new HTMLRewriter().on("pre > code", {
    element(elem) {
      const cls = elem.getAttribute("class") ?? "";
      const match = cls.match(/language-(\S+)/);
      lang = match?.[1] ?? "text";
    },
    text(text) {
      const code = text.text
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&")
        .replaceAll("&#x27;", "`")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">");
      if (code.length > 0) {
        text.replace(
          highlighter.codeToHtml(code, {
            theme: "dark-plus",
            lang: isHighlightable(lang) ? lang : "text",
          }),
          { html: true },
        );
      }
    },
  });
  return rewriter.transform(html);
};

const headingSelector = "h1, h2, h3, h4, h5, h6";

const decodeHtmlEntities = (value: string) => {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: "\u00a0",
    quot: '"',
  };
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi,
    (match, entity: string) => {
      if (entity.startsWith("#")) {
        const hex = entity[1] === "x" || entity[1] === "X";
        const code = Number.parseInt(
          hex ? entity.slice(2) : entity.slice(1),
          hex ? 16 : 10,
        );
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
          return match;
        }
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return namedEntities[entity.toLowerCase()] ?? match;
    },
  );
};

const slugifyHeading = (text: string) => {
  const slug = decodeHtmlEntities(text)
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, "")
    .replace(/[\s-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
};

const collectHeadingTexts = (html: string) => {
  const texts: string[] = [];
  let current = -1;
  new HTMLRewriter()
    .on(headingSelector, {
      element() {
        current += 1;
        texts.push("");
      },
      text(text) {
        if (current >= 0) texts[current] += text.text;
      },
    })
    .transform(html);
  return texts;
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const headingLabel = (text: string) => {
  const plain = decodeHtmlEntities(text).replace(/\s+/g, " ").trim();
  if (!plain) return "この見出しへのリンク";
  const chars = Array.from(plain);
  const excerpt =
    chars.length > 80 ? `${chars.slice(0, 79).join("")}…` : plain;
  return `「${excerpt}」へのリンク`;
};

// Bun.markdown の headings.ids は日本語見出しで id が空になるため、
// HTML 変換後に安定したスラッグを生成して id とアンカーを付与する
const addHeadingLinks = (html: string) => {
  const texts = collectHeadingTexts(html);
  const usedIds = new Set<string>();
  let index = 0;
  return new HTMLRewriter()
    .on(headingSelector, {
      element(elem) {
        const text = texts[index] ?? "";
        index += 1;
        const base = slugifyHeading(text);
        let id = base;
        let suffix = 1;
        while (usedIds.has(id)) {
          id = `${base}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(id);
        elem.setAttribute("id", id);
        elem.append(
          `<a class="heading-anchor" href="#${encodeURIComponent(id)}" aria-label="${escapeHtml(headingLabel(text))}">#</a>`,
          { html: true },
        );
      },
    })
    .transform(html);
};

const normalizeHref = (href: string) => {
  const value = href.trim();
  if (
    value === "" ||
    value.startsWith("/") ||
    value.startsWith("#") ||
    value.startsWith("?") ||
    value.startsWith(".") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)
  ) {
    return href;
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(value)) {
    return href;
  }
  return `https://${value}`;
};

const normalizeLinks = (html: string) =>
  new HTMLRewriter()
    .on("a[href]", {
      element(elem) {
        const href = elem.getAttribute("href");
        if (href !== null) elem.setAttribute("href", normalizeHref(href));
      },
    })
    .transform(html);

const videoExtensions = new Set([
  "mp4",
  "m4v",
  "mov",
  "webm",
  "ogv",
  "ogm",
  "mkv",
  "avi",
  "3gp",
  "mpeg",
  "mpg",
]);

const isVideoUrl = (url: string) => {
  try {
    const { pathname } = new URL(url);
    const match = pathname.match(/\.([a-z0-9]+)$/i);
    return match !== null && videoExtensions.has(match[1].toLowerCase());
  } catch {
    return false;
  }
};

const escapeHtmlAttribute = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const convertVideos = (html: string) =>
  new HTMLRewriter()
    .on("img[src]", {
      element(elem) {
        const rawSrc = elem.getAttribute("src");
        if (rawSrc === null) return;
        const src = decodeHtmlEntities(rawSrc);
        if (!isVideoUrl(src)) return;

        const alt = elem.getAttribute("alt");
        const title = elem.getAttribute("title");
        const attrs = [
          `src="${escapeHtmlAttribute(src)}"`,
          "controls",
          "playsinline",
          'preload="metadata"',
        ];
        if (alt !== null && alt !== "") {
          attrs.push(
            `aria-label="${escapeHtmlAttribute(decodeHtmlEntities(alt))}"`,
          );
        }
        if (title !== null && title !== "") {
          attrs.push(
            `title="${escapeHtmlAttribute(decodeHtmlEntities(title))}"`,
          );
        }
        elem.replace(`<video ${attrs.join(" ")}></video>`, { html: true });
      },
    })
    .transform(html);

export const convert = async (md: string) => {
  const html = Bun.markdown.html(md, { autolinks: true });
  return highlight(addHeadingLinks(normalizeLinks(convertVideos(html))));
};
