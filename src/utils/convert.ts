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
    const { pathname } = new URL(url, "https://example.com");
    const match = pathname.match(/\.([a-z0-9]+)$/i);
    return match !== null && videoExtensions.has(match[1].toLowerCase());
  } catch {
    return false;
  }
};

const decodeHtmlEntities = (value: string) =>
  value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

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
  return highlight(normalizeLinks(convertVideos(html)));
};
