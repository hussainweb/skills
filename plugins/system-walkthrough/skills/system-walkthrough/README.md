# system-walkthrough

Builds a single-file, scroll-driven onboarding walkthrough of a codebase: a
narrative column on the left, one pinned diagram on the right that grows,
zooms and animates as the reader scrolls. Diagrams are C4-shaped scenes
written in D2; the page is plain HTML, CSS and JavaScript with no runtime
dependencies, so it opens from disk, from `python -m http.server`, or inside
any static host.

## Layout of a walkthrough directory

    walkthrough/
      story.md          the narrative and the per-step diagram state
      scenes/*.d2       one D2 file per scene (fixed layout each)
      index.html        the build output (single file)

Build: `node <skill>/scripts/build.mjs walkthrough/ [--out file.html] [--layout tala|elk|dagre] [--lenient] [--fetch-d2] [--share] [--ask] [--source] [--excerpt-lines N]`.

## What D2 does here

D2 is the parser, the layout engine (TALA, ELK, dagre) and the SVG renderer.
It runs only at build time; the page has no dependency on it. The build finds
it in this order and never touches global configuration:

1. `$D2_BIN`, an explicit path.
2. `d2` on PATH, for example from a project's own `mise.toml`.
3. `<skill>/.bin/d2-v0.9.0/d2`, which `--fetch-d2` downloads from the GitHub
   release for this OS and CPU. `.bin/` is gitignored.

The `@terrastruct/d2` npm package was checked and rejected for now: it is a
pre-0.9 WebAssembly build with only dagre and ELK (no TALA), and ELK under
WebAssembly is very slow.

## Scenes

Each `scenes/<name>.d2` is an ordinary D2 diagram. `assets/c4.d2` is prepended
automatically, so shapes only pick a class:

    reader: Reader { class: person }
    stele: Stele { class: boundary
      portal: Portal { class: container }
      db: Postgres { class: datastore }
      portal -> db: reads { class: edge }
    }
    reader -> stele.portal: HTTPS { class: edge }

Classes: `person`, `system`, `external`, `container`, `component`, `datastore`,
`bucket`, `queue`, `boundary`, `node`, `edge`, `warn`. A scene is laid out once;
the runtime never moves shapes, it only shows, hides, dims, highlights and
re-frames them. Keep a scene under about twenty shapes; make another scene
instead of a bigger one.

Element ids are the D2 keys (`stele.portal`). Edge ids are `from->to`
(`reader->stele.portal`), with `#n` appended for a second parallel edge.
Globs: `stele.*` matches a container and everything inside it; `*` matches all;
`stele.*->*` matches edges by endpoint.

## story.md

    ---
    title: Stele
    subtitle: Self-hosted publishing for rendered artifacts
    repo: /home/hw/work/stele          absolute path, used for editor links
    remote: https://github.com/org/repo used with commit for permalinks
    commit: 32e60ef
    editor: vscode                     vscode | cursor | zed | idea
    publish: local                     local | artifact; unset means ask once
    artifact: 0b6c...                  id of the published page, to republish to
    ---

    # Chapter title
    Optional chapter intro paragraphs.

    ## Step title
    scene: containers
    reveal: reader, stele.*
    highlight: stele.worker
    camera: stele
    flow: github->stele.worker, stele.worker->stele.s3
    caption: Shown under the diagram while this step is active
    evidence: apps/worker/src/sync.ts:42, docker-compose.yml:12

    Prose in a Markdown subset: paragraphs, `- ` lists, **bold**, *em*,
    `code`, [links](url).

Directives (all optional except that the first step needs a `scene`):

- `scene:` which scene to show; inherited from the previous step if omitted.
- `reveal:` ids to add to the visible set. Visibility accumulates across
  consecutive steps on the same scene; switching scenes starts empty.
  Edges appear on their own once both endpoints are visible.
- `only:` set the visible set exactly. `all: true` reveals everything.
  `reset: true` forgets the previous step's set before applying `reveal`.
- `hide:` ids or edges to remove.
- `highlight:` ids or edges to emphasise; everything else visible is dimmed.
- `camera:` `fit` (default: frame the visible set), `all` (the whole scene),
  or a list of ids to frame.
- `flow:` ordered edges; a dot travels along them in sequence while the step
  is active, and the edges are drawn in the flow colour.
- `evidence:` comma-separated `path:line` references, repeatable. Rendered as
  editor links (and remote permalinks when `remote` and `commit` are set).
  The build fails on a path that does not exist under `repo`.

The build fails on any id that matches nothing in its scene, so typos in the
story surface immediately. Use `--lenient` to build anyway.

## Reading controls

Scroll, or press ↓ / ↑ (also j / k). The URL hash tracks the current step, so
a link to `#s-12` opens the walkthrough at that step.

The diagram can be explored without leaving the step:

- drag to pan; ctrl+wheel (or pinch) to zoom; `+` / `-` keys or buttons
- `0`, the ⤢ button, or double-click returns to the step's own framing
- `o` or the ◎ button toggles **overview**: the whole scene with every element
  shown, the ones not yet introduced drawn faintly, the current highlights kept

A manual pan or zoom is kept until the next step, which resumes the story's
camera. Overview also ends on the next step. Dimmed elements stay readable on
purpose: they are context, not noise.

## Asking about a step

Every step has a **Copy prompt** button. It puts a prompt on the clipboard
that names the step, quotes what the walkthrough says, lists the evidence
references and asks a coding agent to read the cited code and say whether it
still supports the claim. It works wherever the page is opened, with any
agent that has the repository.

A page built with `--ask` and published where pages may call a model (a
Claude artifact with the `sample` capability) also shows an **Ask** button on
each step: three preset questions and a free one, answered in place. The
model gets the step, what the diagram highlights, and the code around the
cited lines. Everywhere else the Ask button stays hidden.

## Copies that leave the machine

The default build is for the person who ran it: evidence links open the file
in a local editor, so the page holds the absolute path of the checkout. Use
`--share` for any page that will be committed, hosted or sent to someone,
which includes the usual `docs/walkthrough/index.html`.

- `--share` writes no local path. Evidence links go to the remote permalink
  when `remote` and `commit` are set and are plain text otherwise; a document
  cited from outside the repository shows only its file name.
- `--ask` embeds the lines around each cited line (12 either side;
  `--excerpt-lines N` changes it), read from the checkout. Values that look
  like secrets are masked, and `.env` files keep only their keys.
- `--source` implies `--ask` and writes `source.json` beside the page: every
  cited file in full (files over 100 KB and anything past 3 MB in total are
  left as excerpts). The page offers it to the model as a `read_file` tool.
  Publish it with the page.

Anyone who can open a page can read the code it carries. Publishing is never
required: `publish: local`, or asking for a local walkthrough, keeps
everything on disk whatever the harness offers.

## Framework profiles

`references/drupal-profile.md` describes how a Drupal site gets its own
chapters. `scripts/extract-drupal.mjs <repo> <outdir>` reads the config
export and the custom code without a running site and writes
`drupal-facts.md`, `drupal-facts.json` and a ready `drupal-content-model.d2`
scene (trim it; a site with many bundles needs several scenes). The
roles-by-bundle operations matrix in the facts file is meant to be pasted
into a step as a table. A Laravel profile is the next one to write; the
extraction there is `artisan route:list --json`, `model:show` and the
migrations.

## Known gaps

- Visual polish: the page is functional, not yet appealing; typography,
  colour and spacing of the page chrome deserve a design pass.
- Dark mode keeps the diagram on a light card, because D2's explicit fills
  override its dark theme.
- The mobile layout exists but has not been tested on a device.
- TALA sometimes ignores `direction` and stacks long chains vertically; the
  `camera:` directive is the workaround, splitting the scene is the fix.
- Dense scenes (around twenty shapes) are legible only with zoom; the Stele
  containers scene is the example to split.
- `--fetch-d2` does not verify a checksum of the downloaded release.
- No evals yet.
- Secret masking in `--ask` and `--source` output is pattern-based and best
  effort. Read a page before sharing it outside the team.
- Excerpts come from the checkout, not from `commit:`. The build prints a
  note when the two differ, but does not say which steps are affected.
- In-page Ask has been tested against a stand-in for the `sample` capability,
  and the model sees only cited code, so it cannot answer about files no step
  cites.
- A built page embeds the runtime, stylesheet and C4 classes of the moment,
  so a plugin change does not reach existing walkthroughs until each is
  rebuilt, and nothing records which plugin version built a page.
- The Drupal extractor reads the config export, not a database: content, menu links, users and disabled config splits are invisible. Permissions are grouped by text patterns.
- Only the Drupal profile exists; Laravel is next.
