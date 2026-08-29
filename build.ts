import { minify } from "html-minifier-terser";
import { readdirSync, existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { articleListT } from "./src/types/article";
import { contentPerPage } from "./src/consts";
import { redirects } from "./src/redirects";

const pf = performance;
let pf_start: number;
let start: number;

interface pageT {
  loc: string;
  lastmod?: Date;
}

const pages: pageT[] = [];
const getURL = (path: string) => "https://5seg.top" + path;
pages.push({ loc: getURL("/") });
pages.push({ loc: getURL("/articles") });

const buildSitemap = () => {
  const tab = (size = 1) => " ".repeat(2 * size);
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const page of pages) {
    xml += tab() + "<url>\n";
    xml += tab(2) + `<loc>${page.loc}</loc>\n`;
    if (page.lastmod) xml += tab(2) + `<lastmod>${page.lastmod}</lastmod>\n`;
    xml += tab() + "</url>\n";
  }
  xml += "</urlset>";
  return xml;
};

const log = (...data: any[]) => {
  console.log(`[${(pf.now() - pf_start).toFixed(5)}]`, ...data);
};

const resetTimer = () => (start = new Date().getTime());
const estimated = (epoch: number = start) => new Date().getTime() - epoch;

const awaitForServer_startUp = () =>
  new Promise<void>(async (_) => {
    while (1) {
      try {
        const res = await fetch("http://127.0.0.1:9555", {
          signal: AbortSignal.timeout(1000),
        });
        if (res.ok) break;
      } catch {}
    }
    _();
  });

const awaitForServer_stop = (proc: Bun.Subprocess<any>) =>
  new Promise<void>(async (_) => {
    while (!proc.killed) {
      await new Promise<void>((_) =>
        setTimeout(() => {
          _();
        }, 1000),
      );
    }
    _();
  });

const minifier = async (html: string) => {
  const minified = await minify(html, {
    removeAttributeQuotes: false, //prettier will fails parsing when enabled
    noNewlinesBeforeTagClose: true,
    collapseWhitespace: true,
    useShortDoctype: true,
    removeEmptyElements: true,
    removeRedundantAttributes: true,
    minifyCSS: {
      level: 0,
    },
  });
  return minified;
};

const build = async (endpoint: string) => {
  pf_start = pf.now();
  const buildTime_0 = new Date().getTime();
  log("🔄 Building");
  resetTimer();
  const proc = Bun.spawn(["bun", "dev"], { stdout: "ignore" });
  const resp = await fetch(endpoint + "/articles?limit=99999");
  const data = (await resp.json()) as articleListT;
  const pageCount = Math.ceil(data.meta.total / contentPerPage);
  let otherPages: string[] = [];
  for (let i = 0; i < pageCount; i++) {
    pages.push({
      loc: getURL(`/articles/page/${i + 1}`),
    });
    otherPages.push(`/articles/page/${i + 1}`);
  }
  data.data.reverse().forEach((data) => {
    pages.push({
      loc: getURL(`/articles/${data.slug}`),
      lastmod: new Date(data.createdAt),
    });
  });
  const articles = data.data.map((x) => x.slug);
  log(`✅ Found ${articles.length} articles`);
  await awaitForServer_startUp();
  log(`🕓 Server started (${estimated()}ms)`);

  const locations: string[] = [
    "/",
    "/articles",
    ...otherPages,
    ...articles.map((x) => "/articles/" + x),
  ];

  if (existsSync("dist")) await rm("dist", { recursive: true });
  await mkdir("dist");

  const fetchPromises = locations.map(async (x) => {
    const raw = await (await fetch("http://127.0.0.1:9555" + x)).text();
    const filename = x;
    const path = "dist" + (filename.length > 1 ? filename : "/index") + ".html";
    try {
      const res = await minifier(raw);
      await Bun.write(path, res);
    } catch (e) {
      console.error("Minify failed. Fallback to raw html", e);
      await Bun.write(path, raw);
    }
    log("📥", path);
  });
  resetTimer();
  await Promise.all(fetchPromises).then(() =>
    log(`✅ Fetched ${fetchPromises.length} pages (${estimated()}ms)`),
  );

  const redirectPromises = Object.entries(redirects).map(async ([from, to]) => {
    const url = getURL(`/articles/${to}`);
    const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>Redirecting…</title>
<link rel="canonical" href="${url}">
<script>location.replace("${url}");</script>
<meta http-equiv="refresh" content="0; url=${url}">
<meta name="robots" content="noindex">
</head>
<body>
<a href="${url}">Redirecting to ${url}</a>
</body>
</html>`;
    const path = `dist/articles/${from}/index.html`;
    const res = await minifier(html);
    await Bun.write(path, res);
    log("↩️", path);
  });
  resetTimer();
  await Promise.all(redirectPromises).then(() =>
    log(`✅ Built ${redirectPromises.length} redirects (${estimated()}ms)`),
  );

  const publicFiles = readdirSync("public");
  const copyPromises = publicFiles.map(async (x) => {
    const file = Bun.file("public/" + x);
    const canMinify = file.name && file.name.endsWith(".css");
    const minified = canMinify ? await minifier(await file.text()) : null;
    const path = "dist/public/" + x;
    await Bun.write(path, canMinify ? minified! : file);
    log("💾", path);
  });
  resetTimer();
  await Promise.all(copyPromises).then(() =>
    log(`✅ Copied ${copyPromises.length} public files (${estimated()}ms)`),
  );

  resetTimer();
  const cssFile = Bun.file("src/index.css");
  await Bun.write("dist/index.css", cssFile).then(() =>
    log(`✅ Copied index.css (${estimated()}ms)`),
  );
  resetTimer();
  const faviconFile = Bun.file("src/favicon.ico");
  await Bun.write("dist/favicon.ico", faviconFile).then(() =>
    log(`✅ Copied favicon.ico (${estimated()}ms)`),
  );
  resetTimer();
  const robotFile = Bun.file("src/robots.txt");
  await Bun.write("dist/robots.txt", robotFile).then(() =>
    log(`✅ Copied robots.txt (${estimated()}ms)`),
  );
  resetTimer();
  const indexNowKey = Bun.env.INDEXNOW_KEY!;
  await Bun.write(`dist/${indexNowKey}.txt`, indexNowKey).then(() =>
    log(`✅ Copied indexNow API Key (${estimated()}ms)`),
  );

  resetTimer();
  const xml = buildSitemap();
  await Bun.write("dist/sitemap.xml", xml).then(() =>
    log(`✅️ Built sitemap.xml (${estimated()}ms)`),
  );
  log(`✨ Done! (${estimated(buildTime_0)}ms)`);
  proc.kill();
  await awaitForServer_stop(proc);
  process.exit(0);
};

if (!process.env.API_ENDPOINT) {
  console.error("API_ENDPOINT is not defined at .env");
  process.exit(1);
}

build(process.env.API_ENDPOINT);
