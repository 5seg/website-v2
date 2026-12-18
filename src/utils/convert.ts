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

export const convert = async (md: string) => {
  const html = Bun.markdown.html(md, { autolinks: true });
  return highlight(html);
};
