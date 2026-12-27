const { copied, empty } = document.body.dataset;

for (const button of document.querySelectorAll(".code button")) {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    const code = button.nextElementSibling;
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = copied;
      setTimeout(() => (button.textContent = label), 1800);
    } catch {
      // Without clipboard access, leave the code selected for Ctrl/Cmd + C.
      window.getSelection().selectAllChildren(code);
    }
  });
}

// On small screens the page list starts closed.
const contents = document.getElementById("contents");
const pages = document.getElementById("pages");
function toggle(open) {
  pages.classList.toggle("closed", !open);
  contents.setAttribute("aria-expanded", open);
}
contents.addEventListener("click", () =>
  toggle(contents.getAttribute("aria-expanded") !== "true"),
);
const narrow = matchMedia("(max-width: 900px)");
function adapt() {
  contents.hidden = !narrow.matches;
  toggle(!narrow.matches);
}
narrow.addEventListener("change", adapt);
adapt();

// Mark the section being read.
const links = new Map(
  [...pages.querySelectorAll("ul ul a")].map((a) => [
    decodeURIComponent(a.hash.slice(1)),
    a,
  ]),
);
const reading = new IntersectionObserver(
  (entries) => {
    const entry = entries.find(({ isIntersecting }) => isIntersecting);
    if (!entry) return;
    for (const link of links.values()) link.classList.remove("here");
    links.get(entry.target.id)?.classList.add("here");
  },
  { rootMargin: "-70px 0px -70% 0px" },
);
for (const heading of document.querySelectorAll("main h2"))
  reading.observe(heading);

const search = document.getElementById("search");
const results = document.getElementById("results");
const normalize = (text) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
let index;
function loadIndex() {
  index ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "search.js";
    script.onload = () =>
      resolve(
        window.guideIndex.map((entry) => ({
          ...entry,
          heading: normalize(entry.page + " " + entry.title),
          body: normalize(entry.text),
        })),
      );
    script.onerror = reject;
    document.head.append(script);
  });
  return index;
}

// A few words around the first match, with the match marked.
function excerpt({ text, body }, word) {
  const small = document.createElement("small");
  const at = Math.max(0, body.indexOf(word));
  const start = Math.max(0, at - 34);
  const mark = document.createElement("mark");
  const found = body.includes(word);
  mark.textContent = found ? text.slice(at, at + word.length) : "";
  small.append((start > 0 ? "…" : "") + text.slice(start, at));
  if (found) small.append(mark);
  small.append(text.slice(at + (found ? word.length : 0), at + 90) + "…");
  return small;
}
function result(entry, word) {
  const link = document.createElement("a");
  link.href = entry.href;
  const title = document.createElement("b");
  title.textContent =
    entry.title === entry.page ? entry.page : entry.page + " · " + entry.title;
  link.append(title, excerpt(entry, word));
  return link;
}
search.addEventListener("focus", () => loadIndex().catch(() => {}), {
  once: true,
});
search.addEventListener("input", async () => {
  const words = normalize(search.value).split(/\s+/).filter(Boolean);
  pages.hidden = words.length > 0;
  results.replaceChildren();
  if (words.length === 0) return;
  const typed = search.value;
  const entries = await loadIndex();
  if (typed !== search.value) return;
  const score = ({ heading, body }) =>
    words.every((word) => heading.includes(word) || body.includes(word))
      ? 1 + words.filter((word) => heading.includes(word)).length * 10
      : 0;
  const matches = entries
    .map((entry) => ({ entry, points: score(entry) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 9);
  results.replaceChildren(
    ...(matches.length > 0
      ? matches.map(({ entry }) => result(entry, words[0]))
      : [empty]),
  );
});
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.target.closest("input,textarea")) {
    event.preventDefault();
    search.focus();
  }
  if (event.key === "Escape" && document.activeElement === search) {
    search.value = "";
    search.dispatchEvent(new Event("input"));
  }
});
