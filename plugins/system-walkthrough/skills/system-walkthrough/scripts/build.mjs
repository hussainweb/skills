#!/usr/bin/env node
// Build a single-file HTML walkthrough from <dir>/story.md and <dir>/scenes/*.d2.
// Usage: node build.mjs <dir> [--out file.html] [--layout tala|elk|dagre] [--lenient] [--fetch-d2]
//                            [--share] [--ask] [--source] [--excerpt-lines N]
//   --share   a copy that may leave this machine: no local paths, no editor links
//   --ask     embed the code around each cited line so a host that lets the page ask a model can answer from it
//   --source  --ask, plus source.json beside the page: every cited file in full, for the model to read on demand
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync, existsSync, mkdirSync, chmodSync, statSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir, platform, arch, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(here, '..', 'assets');
const D2_VERSION = 'v0.9.0';
const D2_LOCAL = join(here, '..', '.bin', `d2-${D2_VERSION}`, 'd2');

// D2 is the parser, layout engine (TALA, ELK, dagre) and SVG renderer; the
// build only needs it at build time. Resolve it without touching any global
// config: $D2_BIN, then PATH, then a copy inside this skill's .bin/ which
// --fetch-d2 downloads from the GitHub release.
function whichD2() {
  if (process.env.D2_BIN) return process.env.D2_BIN;
  try { execFileSync('d2', ['--version'], { stdio: 'ignore' }); return 'd2'; } catch {}
  if (existsSync(D2_LOCAL)) return D2_LOCAL;
  return null;
}
async function fetchD2() {
  const os = { linux: 'linux', darwin: 'macos', win32: 'windows' }[platform()];
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch()];
  if (!os || !cpu) throw new Error(`no D2 release for ${platform()}/${arch()}`);
  const name = `d2-${D2_VERSION}-${os}-${cpu}.tar.gz`;
  const url = `https://github.com/terrastruct/d2/releases/download/${D2_VERSION}/${name}`;
  const dir = dirname(D2_LOCAL); mkdirSync(dir, { recursive: true });
  process.stderr.write(`fetching ${url}\n`);
  const res = await fetch(url); if (!res.ok) throw new Error(`${res.status} fetching ${url}`);
  const tgz = join(dir, name); writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
  execFileSync('tar', ['-xzf', tgz, '-C', dir, '--strip-components=2', `d2-${D2_VERSION}/bin/d2`]);
  rmSync(tgz); chmodSync(D2_LOCAL, 0o755);
  return D2_LOCAL;
}
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const dir = resolve(argv.find((a) => !a.startsWith('--') && !['--out', '--layout', '--excerpt-lines'].includes(argv[argv.indexOf(a) - 1])) || '.');
const out = resolve(flag('--out', join(dir, 'index.html')));
const layout = flag('--layout', 'tala');
const lenient = argv.includes('--lenient');
const share = argv.includes('--share');
const withSource = argv.includes('--source');
const ask = withSource || argv.includes('--ask');
const CONTEXT = Math.max(0, Number(flag('--excerpt-lines', 12)) || 0);
let D2 = whichD2();
if (!D2 && argv.includes('--fetch-d2')) D2 = await fetchD2();
if (!D2) {
  console.error(`d2 not found. Put it on PATH, set D2_BIN, or run with --fetch-d2 to download ${D2_VERSION} into ${dirname(D2_LOCAL)} (nothing outside this skill directory is touched).`);
  process.exit(1);
}
const LIST = ['reveal', 'only', 'hide', 'highlight', 'flow'];
const DIRECTIVE = /^(scene|reveal|only|hide|highlight|camera|flow|evidence|all|reset|caption):\s*(.*)$/;

// ---- story -----------------------------------------------------------------
function parseKV(s) { const o = {}; for (const l of s.split('\n')) { const m = /^(\w+):\s*(.*)$/.exec(l); if (m) o[m[1]] = m[2].trim(); } return o; }
function parseStory(src) {
  let meta = {}, body = src;
  if (src.startsWith('---')) { const end = src.indexOf('\n---', 3); meta = parseKV(src.slice(3, end)); body = src.slice(end + 4); }
  const chapters = []; let chapter = null, step = null, lastScene = null;
  for (const line of body.split('\n')) {
    let m;
    if ((m = /^# (.+)/.exec(line))) { chapter = { title: m[1].trim(), intro: [], steps: [] }; chapters.push(chapter); step = null; continue; }
    if ((m = /^## (.+)/.exec(line))) {
      if (!chapter) throw new Error('A "## step" appeared before any "# chapter"');
      step = { title: m[1].trim(), d: {}, evidence: [], body: [] }; chapter.steps.push(step); continue;
    }
    if (step && (m = DIRECTIVE.exec(line))) {
      const [, k, v] = m;
      if (k === 'evidence') step.evidence.push(...v.split(',').map((s) => s.trim()).filter(Boolean));
      else if (LIST.includes(k)) step.d[k] = v.split(',').map((s) => s.trim()).filter(Boolean);
      else if (k === 'camera') step.d.camera = ['all', 'fit'].includes(v.trim()) ? v.trim() : v.split(',').map((s) => s.trim()).filter(Boolean);
      else if (k === 'all' || k === 'reset') step.d[k] = v.trim() !== 'false';
      else step.d[k] = v.trim();
      continue;
    }
    (step ? step.body : chapter ? chapter.intro : []).push(line);
  }
  for (const c of chapters) for (const s of c.steps) {
    if (!s.d.scene) s.d.scene = lastScene; lastScene = s.d.scene;
    if (!s.d.scene) throw new Error(`Step "${s.title}" has no scene and none to inherit`);
  }
  return { meta, chapters };
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
}
function md(lines) {
  const out = []; let para = [], list = [], table = [];
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const flush = () => {
    if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; }
    if (list.length) { out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`); list = []; }
    if (table.length) {
      const [head, ...rows] = table.filter((r) => !/^\|?\s*:?-+/.test(r));
      out.push(`<table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>` +
        rows.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('') + `</tbody></table>`);
      table = [];
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    if (/^\|/.test(line)) { if (para.length || list.length) flush(); table.push(line); continue; }
    if (table.length) flush();
    if (/^- /.test(line)) { if (para.length) flush(); list.push(line.slice(2)); continue; }
    if (list.length) flush();
    para.push(line.trim());
  }
  flush(); return out.join('\n');
}

// ---- scenes ----------------------------------------------------------------
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
function decodeId(cls) {
  if (!B64.test(cls) || cls.length % 4) return null;
  const s = Buffer.from(cls, 'base64').toString('utf8');
  return /^[\x20-\x7E]+$/.test(s) ? s : null;
}
function renderScene(name, src, tmp) {
  const d2 = join(tmp, name + '.d2'), svgPath = join(tmp, name + '.svg');
  writeFileSync(d2, readFileSync(join(ASSETS, 'c4.d2'), 'utf8') + '\n' + src);
  try {
    execFileSync(D2, ['--layout', layout, '--pad', '40', '--no-xml-tag', '--theme', '0', d2, svgPath], { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) { console.error(`d2 failed on scene ${name}:\n${e.stderr}`); process.exit(1); }
  let svg = readFileSync(svgPath, 'utf8').trim();
  const nodes = new Set(), edges = new Map();
  // D2 wraps the diagram in an outer <svg> whose viewBox differs from the inner
  // one. Unwrap it so getBBox() and the viewBox share one coordinate system.
  if (/^<svg[^>]*>\s*<svg/.test(svg)) svg = svg.slice(svg.indexOf('>') + 1).replace(/<\/svg>\s*$/, '');
  svg = svg.replace(/<svg([^>]*)>/, (m, attrs) => {
    attrs = attrs.replace(/\s(width|height)="[^"]*"/g, '');
    return `<svg xmlns="http://www.w3.org/2000/svg"${attrs} data-scene="${name}" preserveAspectRatio="xMidYMid meet">`;
  });
  svg = svg.replace(/<g class="([^"]+)">/g, (m, cls) => {
    const id = decodeId(cls.split(' ')[0]); if (!id) return m;
    const e = /^(?:(.*)\.)?\((.+?) (-&gt;|&lt;-|&lt;-&gt;|--) (.+?)\)\[(\d+)\]$/.exec(id);
    if (e) {
      const [, scope, a, , b, n] = e;
      const abs = (x) => (scope ? scope + '.' + x : x);
      const eid = `${abs(a)}->${abs(b)}` + (n !== '0' ? `#${n}` : '');
      edges.set(eid, [abs(a), abs(b)]);
      return `<g class="${cls}" data-id="${esc(eid)}" data-kind="edge" data-from="${esc(abs(a))}" data-to="${esc(abs(b))}">`;
    }
    nodes.add(id);
    return `<g class="${cls}" data-id="${esc(id)}" data-kind="node">`;
  });
  return { svg, nodes, edges };
}
function matchCount(pat, sc) {
  if (pat === '*') return sc.nodes.size;
  if (pat.includes('->')) {
    const [a, b] = pat.split('->').map((s) => s.trim());
    const one = (p, id) => p === '*' || (p.endsWith('.*') ? id === p.slice(0, -2) || id.startsWith(p.slice(0, -2) + '.') : id === p);
    return [...sc.edges.values()].filter(([f, t]) => one(a, f) && one(b, t)).length;
  }
  if (pat.endsWith('.*')) { const base = pat.slice(0, -2); return [...sc.nodes].filter((id) => id === base || id.startsWith(base + '.')).length; }
  return sc.nodes.has(pat) ? 1 : 0;
}

// ---- evidence --------------------------------------------------------------
// One evidence reference, "path:line". `shown` is what the page prints: in a
// shared copy an absolute path loses everything that names this machine.
function parseRef(ev) {
  const m = /^([^:]+)(?::(\d+))?/.exec(ev); const p = m[1], line = m[2] ? Number(m[2]) : null;
  const abs = p.startsWith('/') ? p : meta.repo ? join(meta.repo, p) : null;
  const root = meta.repo ? meta.repo.replace(/\/$/, '') + '/' : null;
  let path = p;
  if (share && p.startsWith('/')) path = root && p.startsWith(root) ? p.slice(root.length) : '…/' + basename(p);
  return { p, line, abs, path, shown: path + (line ? ':' + line : ''), inRepo: !p.startsWith('/') || path !== p && !path.startsWith('…/') };
}
// Best effort, line for line: values that look like secrets never reach the page.
function redact(text, p) {
  if (/(^|\/)\.env(\.|$)/.test(p) && !/example|sample|template|dist/i.test(basename(p)))
    text = text.replace(/^(\s*(?:export\s+)?[\w.-]+\s*=\s*).+$/gm, '$1‹masked›');
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, (m) => m.replace(/[^\n]+/g, '‹masked›'))
    .replace(/\b(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|sk-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/g, '‹masked›')
    .replace(/((?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|credential)\w*["']?\s*[:=]\s*)(["'`])[^"'`\s]{8,}\2/gi, '$1$2‹masked›$2');
}
const texts = new Map();
function readText(r) {
  if (!texts.has(r.path)) {
    let t = null;
    try { if (statSync(r.abs).isFile()) { const b = readFileSync(r.abs); if (b.length <= 1_000_000 && !b.includes(0)) t = redact(b.toString('utf8'), r.p); } } catch {}
    texts.set(r.path, t);
  }
  return texts.get(r.path);
}
// The lines around each cited line, merged per file: { path: [{ start, text }] }.
function excerptsOf(steps) {
  const ranges = new Map();
  for (const s of steps) for (const r of s.refs) {
    if (!r.abs || readText(r) == null) continue;
    const a = r.line ? Math.max(1, r.line - CONTEXT) : 1, b = r.line ? r.line + CONTEXT : 2 * CONTEXT + 1;
    if (!ranges.has(r.path)) ranges.set(r.path, []);
    ranges.get(r.path).push([a, b]);
  }
  const out = {};
  for (const [path, rs] of ranges) {
    const lines = texts.get(path).split('\n'), merged = [];
    for (const [a, b] of rs.sort((x, y) => x[0] - y[0])) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else merged.push([a, b]);
    }
    out[path] = merged.filter(([a]) => a <= lines.length).map(([a, b]) => ({ start: a, text: lines.slice(a - 1, b).join('\n') }));
  }
  return out;
}

// ---- main ------------------------------------------------------------------
const storyPath = join(dir, 'story.md');
if (!existsSync(storyPath)) { console.error(`No story.md in ${dir}`); process.exit(1); }
const { meta, chapters } = parseStory(readFileSync(storyPath, 'utf8'));
const sceneDir = join(dir, 'scenes');
const sceneFiles = existsSync(sceneDir) ? readdirSync(sceneDir).filter((f) => f.endsWith('.d2')).sort() : [];
if (!sceneFiles.length) { console.error(`No scenes/*.d2 in ${dir}`); process.exit(1); }
const tmp = mkdtempSync(join(tmpdir(), 'wt-'));
const scenes = {};
for (const f of sceneFiles) {
  const name = basename(f, '.d2');
  process.stderr.write(`rendering scene ${name} (${layout})\n`);
  scenes[name] = renderScene(name, readFileSync(join(sceneDir, f), 'utf8'), tmp);
}
rmSync(tmp, { recursive: true, force: true });

const problems = [];
let stepCount = 0;
for (const c of chapters) for (const s of c.steps) {
  stepCount++;
  const sc = scenes[s.d.scene];
  if (!sc) { problems.push(`step "${s.title}": unknown scene "${s.d.scene}"`); continue; }
  for (const k of ['reveal', 'only', 'hide', 'highlight', 'flow', ...(Array.isArray(s.d.camera) ? ['camera'] : [])])
    for (const pat of s.d[k] || []) if (!matchCount(pat, sc)) problems.push(`step "${s.title}": ${k} "${pat}" matches nothing in scene ${s.d.scene}`);
  s.refs = s.evidence.map(parseRef);
  for (const r of s.refs) if (r.abs && !existsSync(r.abs)) problems.push(`step "${s.title}": evidence file missing: ${r.p}`);
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n  ` + problems.join('\n  '));
  if (!lenient) { console.error('\nFix these or pass --lenient.'); process.exit(2); }
}
for (const [name, sc] of Object.entries(scenes)) process.stderr.write(`  ${name}: ${sc.nodes.size} nodes, ${sc.edges.size} edges\n`);
// Cited lines are read from the checkout, not from the story's commit: say so when the two differ.
if (meta.repo && meta.commit) {
  try {
    const head = execFileSync('git', ['-C', meta.repo, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (!head.startsWith(meta.commit)) process.stderr.write(`  note: the story is written against ${meta.commit}, the checkout is at ${head.slice(0, 7)}; cited lines may have moved\n`);
  } catch {}
}

const editorScheme = { vscode: 'vscode://file/', cursor: 'cursor://file/', zed: 'zed://file/', idea: 'idea://open?file=' }[meta.editor || 'vscode'];
function evidenceHtml(refs) {
  if (!refs.length) return '';
  return `<ul class="evidence">` + refs.map((r) => {
    const label = esc(r.shown), parts = [];
    const permalink = meta.remote && meta.commit && r.inRepo
      ? `${esc(meta.remote.replace(/\/$/, ''))}/blob/${esc(meta.commit)}/${esc(r.path)}${r.line ? '#L' + r.line : ''}` : null;
    // A shared copy has no editor links: they would carry this machine's path.
    if (share) parts.push(permalink ? `<a href="${permalink}" title="Open on remote">${label}</a>` : `<span>${label}</span>`);
    else {
      parts.push(r.abs ? `<a href="${editorScheme}${esc(r.abs)}${r.line ? ':' + r.line : ''}" title="Open in editor">${label}</a>` : `<span>${label}</span>`);
      if (permalink) parts.push(`<a class="gh" href="${permalink}" title="Open on remote">remote</a>`);
    }
    return `<li>${parts.join(' ')}</li>`;
  }).join('') + `</ul>`;
}
const attr = (o) => JSON.stringify(o).replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
let si = 0;
const text = chapters.map((c, ci) => `
<section class="chapter" id="ch-${ci}">
  <h2>${inline(c.title)}</h2>
  ${c.intro.join('').trim() ? `<div class="intro">${md(c.intro)}</div>` : ''}
  ${c.steps.map((s) => `
  <article class="step" id="s-${++si}" data-chapter="${ci}" data-state='${attr(s.d)}' data-evidence='${attr(s.refs.map((r) => r.shown))}'>
    <h3>${inline(s.title)}</h3>
    ${md(s.body)}
    ${evidenceHtml(s.refs)}
  </article>`).join('')}
</section>`).join('');

const css = readFileSync(join(ASSETS, 'style.css'), 'utf8');
const js = readFileSync(join(ASSETS, 'runtime.js'), 'utf8');
const title = meta.title || basename(dir);
const built = new Date().toISOString().slice(0, 10);
// What the page knows about itself: enough to write a prompt for a coding
// agent, and with --ask the code a model answering inside the page may read.
const allSteps = chapters.flatMap((c) => c.steps);
const page = { title, commit: meta.commit || null, ask, source: false, excerpts: ask ? excerptsOf(allSteps) : {} };
if (withSource) {
  const files = {}; let total = 0, skipped = 0;
  for (const path of Object.keys(page.excerpts)) {
    const t = texts.get(path);
    if (t.length > 100_000 || total + t.length > 3_000_000) { skipped++; continue; }
    files[path] = t; total += t.length;
  }
  const sourcePath = join(dirname(out), 'source.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(sourcePath, JSON.stringify(files));
  page.source = true;
  process.stderr.write(`wrote ${sourcePath} (${Object.keys(files).length} files, ${(total / 1024).toFixed(0)} KB${skipped ? `, ${skipped} too large and left as excerpts` : ''})\n`);
}
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const about = `Scroll-driven architecture walkthrough of ${title}${meta.subtitle ? ': ' + meta.subtitle.slice(0, 200) : ''}. ` +
  'Text on the left and a pinned diagram on the right that reveals, zooms and animates as you scroll; each step cites the code that proves it. Also called a system tour, an onboarding tour or a C4 walkthrough.';
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="claude:search" content="${esc(about).replace(/"/g, '&quot;')}">
<style>${css}</style>
</head>
<body>
<div class="wt-progress"></div>
<header class="wt-header">
  <h1>${esc(title)}</h1>
  ${meta.subtitle ? `<p>${inline(meta.subtitle)}</p>` : ''}
  <p class="meta">Built ${built}${meta.commit ? ` from <code>${esc(meta.commit)}</code>` : ''} · ${stepCount} steps in ${chapters.length} chapters · scroll or press ↓ / ↑ · drag to pan, ctrl+wheel or pinch to zoom, o for overview</p>
</header>
<nav class="wt-nav"><ol>${chapters.map((c, i) => `<li data-chapter="${i}"><a href="#ch-${i}">${i + 1}. ${inline(c.title)}</a></li>`).join('')}</ol></nav>
<main class="wt">
  <div class="wt-text">${text}</div>
  <aside class="wt-figure">
    <div class="wt-stage">
      <div class="wt-controls" aria-label="Diagram controls">
        <button type="button" data-act="out" title="Zoom out (-)">−</button>
        <button type="button" data-act="in" title="Zoom in (+)">+</button>
        <button type="button" data-act="fit" title="Back to the step's framing (0 or double-click)">⤢</button>
        <button type="button" data-act="overview" title="Show the whole scene (o)">◎</button>
      </div>
      ${Object.values(scenes).map((s) => s.svg).join('\n')}
    </div>
    <div class="wt-caption"></div>
  </aside>
</main>
<footer class="wt-footer">Generated walkthrough. Diagrams are a model of the code at the commit above, with evidence links on each step; where the diagram and the code disagree, the code wins.</footer>
<script type="application/json" id="wt-data">${json(page)}</script>
<script>${js}</script>
</body>
</html>`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
process.stderr.write(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB${share ? ', shared copy: no local paths' : ''}${ask ? `, code around ${Object.keys(page.excerpts).length} cited files embedded` : ''})\n`);
if (!share && (meta.repo || '').startsWith('/')) process.stderr.write('  this copy links to local paths; build with --share for one that leaves this machine\n');
