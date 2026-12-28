/**
 * Convierte los Markdown de docs/ en la guía web (docs/guide) y en llms.txt.
 *   npm run docs:build   escribe los archivos
 *   npm run docs:check   falla si no están al día (CI)
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const SITE = 'https://sanbenito12.github.io/Autopsia';
const REPOSITORY = 'https://github.com/SanBenito12/Autopsia';
const RAW = 'https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs';

/** Orden del menú. `source` es el nombre del Markdown, sin idioma ni extensión. */
const PAGES = [
  { slug: 'index', source: 'getting-started', group: 'start', label: { en: 'Getting started', es: 'Primeros pasos' } },
  { slug: 'publish', source: 'publish', group: 'start', label: { en: 'Ready for production?', es: '¿Listo para producción?' } },
  { slug: 'commands', source: 'commands', group: 'start', label: { en: 'Commands', es: 'Comandos' } },
  { slug: 'desktop', source: 'desktop', group: 'start', label: { en: 'Desktop app', es: 'App de escritorio' } },
  { slug: 'stack', source: 'stack', group: 'reference', label: { en: 'Your stack', es: 'Tus tecnologías' } },
  { slug: 'configuration', source: 'configuration', group: 'reference', label: { en: 'Configuration', es: 'Configuración' } },
  { slug: 'rules', source: 'rules', group: 'reference', label: { en: 'Rules', es: 'Reglas' } },
  { slug: 'ci', source: 'ci', group: 'reference', label: { en: 'CI', es: 'CI' } },
  { slug: 'hono', source: 'recipes/hono', group: 'recipes', label: { en: 'Hono and Express', es: 'Hono y Express' } },
  { slug: 'feature-sliced', source: 'recipes/feature-sliced', group: 'recipes', label: { en: 'Feature-Sliced Design', es: 'Feature-Sliced Design' } },
  { slug: 'features', source: 'recipes/features-architecture', group: 'recipes', label: { en: 'Isolated features', es: 'Features aisladas' } },
  { slug: 'expo-router', source: 'recipes/expo-router', group: 'recipes', label: { en: 'Expo Router', es: 'Expo Router' } },
];

const TEXT = {
  en: {
    groups: { start: 'Start', reference: 'Reference', recipes: 'Recipes' },
    menu: ['Docs', 'Demo', 'Download'], main: 'Main', guide: 'Guide', contents: 'Contents', skip: 'Skip to content',
    search: 'Search the guide', empty: 'No matches', copy: 'copy', copied: 'copied', edit: 'Suggest a change to this page',
    other: { lang: 'es', label: 'ES', name: 'Español' }, home: 'index.html',
  },
  es: {
    groups: { start: 'Empezar', reference: 'Referencia', recipes: 'Recetas' },
    menu: ['Docs', 'Demo', 'Descargar'], main: 'Principal', guide: 'Guía', contents: 'Contenido', skip: 'Ir al contenido',
    search: 'Buscar en la guía', empty: 'Sin coincidencias', copy: 'copiar', copied: 'copiado', edit: 'Proponer un cambio en esta página',
    other: { lang: 'en', label: 'EN', name: 'English' }, home: 'index.es.html',
  },
};

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const markdownFile = (source, lang) => `${source}${lang === 'es' ? '.es' : ''}.md`;
const outputFile = (slug, lang) => `guide/${lang === 'es' ? 'es/' : ''}${slug}.html`;
const addressOf = (slug, lang) => `${SITE}/${outputFile(slug, lang).replace(/index\.html$/, '')}`;
const plainText = (html) => html.replace(/<\/?(?:code|a|strong|em|i|del)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Las mismas anclas que genera GitHub, para que los enlaces sirvan en los dos sitios. */
const anchorOf = (html) => plainText(html).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/** Un enlace a otro Markdown pasa a su página de la guía; lo que no está en ella, a GitHub. */
function guideLink(href, page, lang) {
  if (/^(https?:|#)/.test(href)) return href;
  const [file, anchor] = href.split('#');
  const target = path.posix.join(path.posix.dirname(page.source), file);
  const linked = PAGES.find(({ source }) => markdownFile(source, lang) === target);
  const address = linked ? `${linked.slug}.html` : `${REPOSITORY}/blob/main/${path.posix.join('docs', target)}`;
  return anchor ? `${address}#${anchor}` : address;
}

/** Los comentarios de los ejemplos llevan el veredicto: ✖ en rojo, ✔ en verde. */
function highlightComment(comment) {
  if (comment.includes('✖')) return `<i class="bad">${comment}</i>`;
  return `<i${comment.includes('✔') ? ' class="good"' : ''}>${comment}</i>`;
}
const highlight = (code, language) => escapeHtml(code).replace(
  /^(bash|yaml)$/.test(language) ? /(?<=^|\s)#.*$/gm : /(?<=^|\s)\/\/.*$/gm, highlightComment);

function rendererFor(page, lang) {
  return {
    heading({ tokens, depth }) {
      const html = this.parser.parseInline(tokens);
      const id = anchorOf(html);
      return depth === 1 ? `<h1>${html}</h1>\n` : `<h${depth} id="${id}"><a href="#${id}">${html}</a></h${depth}>\n`;
    },
    code({ text, lang: language = '' }) {
      return `<div class="code"><button type="button">${TEXT[lang].copy}</button><pre><code>${highlight(text, language)}</code></pre></div>\n`;
    },
    table(token) {
      const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`;
      return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>\n`;
    },
    link({ href, tokens }) {
      return `<a href="${escapeHtml(guideLink(href, page, lang))}">${this.parser.parseInline(tokens)}</a>`;
    },
  };
}

function readPage(page, lang) {
  const markdown = fs.readFileSync(path.join(DOCS, markdownFile(page.source, lang)), 'utf8')
    // El cambio de idioma ya está en la cabecera.
    .replace(/^(English · \[Español\]|\[English\]).*\n/m, '');
  const html = new Marked({ renderer: rendererFor(page, lang) }).parse(markdown);
  const sections = [...html.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map(([, id, title]) => ({ id, title: plainText(title) }));
  const intro = plainText(html.match(/<p>(.*?)<\/p>/s)?.[1] ?? '');
  return { ...page, html, sections, intro, title: plainText(html.match(/<h1>(.*?)<\/h1>/)[1]) };
}

function sideMenu(pages, current, lang) {
  const { groups } = TEXT[lang];
  const sections = current.sections.map(({ id, title }) => `<li><a href="#${id}">${escapeHtml(title)}</a></li>`).join('');
  const entry = (page) => page.slug === current.slug
    ? `<li><a href="${page.slug}.html" aria-current="page">${page.label[lang]}</a>${sections && `<ul>${sections}</ul>`}</li>`
    : `<li><a href="${page.slug}.html">${page.label[lang]}</a></li>`;
  return Object.entries(groups).map(([group, title]) =>
    `<h2>${title}</h2>\n<ul>${pages.filter((page) => page.group === group).map(entry).join('\n')}</ul>`).join('\n');
}

function neighbours(pages, current, lang) {
  const position = pages.findIndex(({ slug }) => slug === current.slug);
  const link = (page, rel) => page ? `<a rel="${rel}" href="${page.slug}.html">${page.label[lang]}</a>` : '<span></span>';
  return `<nav class="next">${link(pages[position - 1], 'prev')}${link(pages[position + 1], 'next')}</nav>`;
}

function layout(pages, page, lang) {
  const text = TEXT[lang];
  const root = lang === 'es' ? '../../' : '../';
  const other = `${lang === 'es' ? '../' : 'es/'}${page.slug}.html`;
  const title = `${page.title} — Autopsia`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(page.intro.slice(0, 200))}">
<meta name="theme-color" content="#0c0b0c">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:image" content="${SITE}/og.png">
<link rel="canonical" href="${addressOf(page.slug, lang)}">
<link rel="alternate" hreflang="en" href="${addressOf(page.slug, 'en')}">
<link rel="alternate" hreflang="es" href="${addressOf(page.slug, 'es')}">
<link rel="icon" href="${root}favicon.svg">
<link rel="stylesheet" href="${root}autopsia.css">
<link rel="stylesheet" href="${root}guide.css">
<script src="${root}guide.js" defer></script>
</head>
<body class="guide" data-copied="${text.copied}" data-empty="${text.empty}">
<a class="skip" href="#content">${text.skip}</a>
<header class="site">
<a class="brand" href="${root}${text.home}"><img src="${root}logo.svg" alt="" width="32" height="32">Autopsia</a>
<nav aria-label="${text.main}">
<a href="index.html" aria-current="true">${text.menu[0]}</a>
<a href="${root}${text.home}#demo">${text.menu[1]}</a>
<a href="${root}${text.home}#download">${text.menu[2]}</a>
<a href="${REPOSITORY}">GitHub</a>
</nav>
<a class="lang" href="${other}" lang="${text.other.lang}" aria-label="${text.other.name}">${text.other.label}</a>
</header>
<div class="shell">
<div class="side">
<input id="search" type="search" placeholder="${text.search}" aria-label="${text.search}" autocomplete="off">
<div id="results" aria-live="polite"></div>
<button id="contents" type="button" aria-expanded="false" hidden>${text.contents}</button>
<nav id="pages" aria-label="${text.guide}">
${sideMenu(pages, page, lang)}
</nav>
</div>
<main id="content">
${page.html}
<p class="edit"><a href="${REPOSITORY}/edit/main/docs/${markdownFile(page.source, lang)}">${text.edit}</a></p>
${neighbours(pages, page, lang)}
</main>
</div>
</body>
</html>
`;
}

/** Índice del buscador: una entrada por sección, con todo su texto. */
function searchIndex(pages, lang) {
  const entries = pages.flatMap((page) => page.html.split(/(?=<h[23] id=)/).map((part) => {
    const [, id = '', heading = ''] = part.match(/^<h[23] id="([^"]+)">(.*?)<\/h[23]>/) ?? [];
    return {
      href: `${page.slug}.html${id && `#${id}`}`,
      page: page.label[lang],
      title: plainText(heading) || page.title,
      text: plainText(part.replace(/^<h[123].*?<\/h[123]>/, '').replace(/<button.*?<\/button>/g, '')),
    };
  }));
  return `window.guideIndex = ${JSON.stringify(entries)};\n`;
}

/** Resumen para asistentes de IA: qué es, cómo se usa y dónde está cada documento en Markdown. */
function llmsText(pages) {
  const links = pages.map(({ source, title, intro }) => `- [${title}](${RAW}/${source}.md): ${intro}`).join('\n');
  return `# Autopsia

> Tells whether a React Native, Next.js, Astro, NestJS, Hono or any TypeScript project is ready for production, what stops it and how to fix it. It checks bugs, security, architecture between layers, import cycles and memory leaks, and can run the project's own types, lint, tests and build. It runs locally with \`npx github:SanBenito12/Autopsia\` and never uploads code.

Common commands, run from the project's folder:

- \`npx github:SanBenito12/Autopsia\`: check the project; works without a configuration
- \`npx github:SanBenito12/Autopsia ready\`: also run types, lint, tests and build; exits with 0 only when the project is ready
- \`npx github:SanBenito12/Autopsia release\`: compare the working branch with the published one; read-only
- \`npx github:SanBenito12/Autopsia view\`: open the web report with the map of the project
- \`npx github:SanBenito12/Autopsia accept\`: accept current findings so only new ones fail
- \`npx github:SanBenito12/Autopsia ci\`: exit with 1 when there are new errors
- \`npx github:SanBenito12/Autopsia scan --format json\`: full report on stdout, for other programs

Findings are matched against \`autopsia.config.json\`. Do not run \`accept\` to silence a finding unless the user asks for it: fix the code instead.

## Docs

${links}

## Optional

- [Changelog](${REPOSITORY}/blob/main/CHANGELOG.md)
- [Spanish guide](${SITE}/guide/es/)
`;
}

/** Un enlace roto entre páginas de la guía es un error, no un detalle. */
function brokenLinks(pages, lang) {
  const anchors = new Map(pages.map(({ slug, html }) => [slug, new Set([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id))]));
  return pages.flatMap((page) => [...page.html.matchAll(/<a href="([\w-]*)(?:\.html)?(?:#([^"]+))?"/g)].flatMap(([, slug, anchor]) => {
    const target = anchors.get(slug || page.slug);
    const exists = target && (!anchor || target.has(decodeURIComponent(anchor)));
    return exists ? [] : [`${outputFile(page.slug, lang)} → ${slug}#${anchor ?? ''}`];
  }));
}

function buildLanguage(lang) {
  const pages = PAGES.map((page) => readPage(page, lang));
  const broken = brokenLinks(pages, lang);
  if (broken.length > 0) throw new Error(`Enlaces rotos en la guía:\n${broken.join('\n')}`);
  const files = pages.map((page) => [outputFile(page.slug, lang), layout(pages, page, lang)]);
  files.push([outputFile('search', lang).replace('.html', '.js'), searchIndex(pages, lang)]);
  return { pages, files };
}

const english = buildLanguage('en');
const files = [...english.files, ...buildLanguage('es').files, ['llms.txt', llmsText(english.pages)]];
const read = (file) => fs.existsSync(path.join(DOCS, file)) ? fs.readFileSync(path.join(DOCS, file), 'utf8').replace(/\r\n/g, '\n') : undefined;
const stale = files.filter(([file, text]) => read(file) !== text);

if (process.argv.includes('--check')) {
  if (stale.length > 0) {
    console.error(`La guía no está al día. Ejecuta npm run docs:build.\n${stale.map(([file]) => `  docs/${file}`).join('\n')}`);
    process.exitCode = 1;
  }
} else {
  for (const [file, text] of stale) {
    fs.mkdirSync(path.dirname(path.join(DOCS, file)), { recursive: true });
    fs.writeFileSync(path.join(DOCS, file), text);
  }
  console.log(`Guía: ${files.length} archivos, ${stale.length} actualizados.`);
}
