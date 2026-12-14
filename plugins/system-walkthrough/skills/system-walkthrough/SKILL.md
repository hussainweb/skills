---
name: system-walkthrough
description: Build a scroll-driven, single-file HTML onboarding walkthrough of a codebase, C4-shaped, with every claim linked to the file and line that proves it. Use when the user wants to understand, onboard onto, audit, or verify the design of a system they did not fully write (vibe-coded apps especially), or asks for an architecture tour, system walkthrough, C4 diagrams with narrative, or "explain this codebase to me". Produces story.md plus D2 scenes and builds index.html with the bundled runtime. Not for a single diagram or a quick Mermaid sketch.
---

# System walkthrough

A walkthrough is a page the reader scrolls. Text on the left, one pinned diagram on the right that reveals, dims, zooms and animates as the steps go by. The reader never chooses a view; the order is the curriculum. The diagram model is C4 (context, containers, components, deployment) written in D2; the runtime is plain HTML, CSS and JavaScript with no dependencies, so the output opens from disk, under `python -m http.server`, or in any static host.

Read `README.md` in this skill for the story format, directives and scene conventions before writing anything.

## Phases

Run the phases in order and keep the files from each. Do not write prose until the inventory exists.

1. **Inventory.** Run the plugin's `system-inventory` agent (one per repository; on harnesses where plugin agents are not pre-registered, spawn a subagent with `../../agents/system-inventory.md` as its instructions) with the repository path, an output path such as `docs/walkthrough/inventory.md`, any design documents, and layout hints. It writes a ten-section, evidence-backed inventory: purpose and actors, external systems (implemented versus design-only), containers, relationships, components, runtime flows, data, deployment, surprises, reading order. Read the whole file before drawing anything. The surprises section is the most valuable part for a vibe-coded app: adapters that are `export {}`, tables nothing reads, toggles nothing honours, ADRs ahead of code, env vars read but undocumented, claims in the README the code does not keep. Deployment and infrastructure are a section of this inventory, not a separate pass; the agent's checklist covers hosts, infrastructure code, images, CI, routing, secrets, isolation, observability and backups.

2. **Scenes.** Write `scenes/*.d2`, one per view, each laid out once. Typical set: `context`, `containers`, one per flow-heavy container (`pipeline`, `request`, `ask`), `data`, `deploy`. Use the classes from `assets/c4.d2` and mark design-only or dead elements with the `warn` class in addition to their kind. Keep a scene under about twenty shapes; make another scene rather than a bigger one. Labels take `\n`; never put `$` in a label (D2 reads it as a substitution). Avoid D2 keywords as keys (`link`, `label`, `style`, `shape`, `steps`, `layers`, `near`, `icon`, `width`, `height`, `direction`, `constraint`).

3. **Story.** Write `story.md` with this chapter arc, adapting names to the system:
   1. What it is: purpose, the people, the external systems that exist in code, the ones that exist only in design.
   2. The pieces: containers revealed one at a time with why each exists, then datastores, then the one-shots.
   3. The defining flow end to end, as `flow:` steps with the dot.
   4. Inside each container that matters, most important first, on its own scene.
   5. Where state lives: tables grouped by who reads and writes them, bucket layout.
   6. How it runs: deployment, secrets, isolation, observability, backups.
   7. Surprises: one step per disagreement, with the evidence that settles it. Each is a candidate issue.
   8. Where to start reading: the ten files in order.
   Every step gets `evidence:` lines. Write for a peer reading alone: say what the code does and where, not what it is meant to do. Keep each step to one idea and about a paragraph. Claims that something holds everywhere ("every", "nothing", "always", "keeps X inside Y", "first-class") are where stories most often go wrong: cite the line that enforces the claim, or narrow the claim to what the cited lines show. A claim that something is absent is safer, because a search can settle it.

4. **Build and verify.** `node <skill>/scripts/build.mjs <dir> --share` (add `--fetch-d2` the first time on a machine without D2). `--share` links evidence to the remote and writes no local path, which is what a page that will be committed, hosted or sent to anyone needs, and `docs/walkthrough/index.html` usually is one. Leave it out only for a copy that stays on this machine, where evidence then opens in the local editor. The build fails on any id that matches nothing and any evidence file that does not exist; fix the story, not the validator. Then run the plugin's `walkthrough-verify` agent (or a subagent briefed from `../../agents/walkthrough-verify.md`) with the story path, the repository path and an output path such as `docs/walkthrough/verify.md`; for stories past roughly three chapters, fan verification out one chapter per worker in parallel — via `run_workflow` (`parallel()` with `type_name="walkthrough-verify"` and `model="flash"`) when available, or parallel subagents otherwise — so each worker checks every `evidence:` line in full rather than skimming, and combine their reports into `verify.md`. Apply its replacement sentences for contradicted, unverified and imprecise claims. If the user described the design they expected, pass that sketch too and surface the diff in the surprises chapter. Finally open the result headless, screenshot a sample of steps by hash (`#s-12`), and look at them: check that the camera frames what the text talks about, that highlighted elements are the ones named, and that no scene is unreadably dense. Fix scenes or `camera:` directives and rebuild.

5. **Publish, only if the owner wants a hosted page.** Phase 4 always leaves `index.html` on disk, and that is the whole delivery when the front matter says `publish: local`, when the user asked for a local walkthrough ("local", "don't publish", "keep it on disk"), or when the harness has no tool that publishes a hosted page. A harness that has one (Claude artifacts in Claude Code, for example) does not change that: the user's word and the front matter decide. If neither says, ask once, telling the user what a published page carries, and write the answer into the front matter as `publish: local` or `publish: artifact` so later runs do not ask.

   To publish, build a second copy and leave the local one as it is:

       node <skill>/scripts/build.mjs <dir> --share --ask --out <dir>/share/index.html

   `--share` drops editor links and every local path. `--ask` embeds the code around each cited line, with secret-looking values masked, so the page can answer questions about a step; add `--source` only when the owner wants every cited file readable in full (it writes `source.json` beside the page), and drop `--ask` when they want no code in the page at all. Publish `share/index.html` as the page (with `source.json` if it was written) as a private page titled "<Title> walkthrough". On Claude artifacts, declare the `sample` capability after the first publish so the Ask buttons appear, and keep it on every republish. Write the page's id into the front matter as `artifact:` and republish to that page on later runs instead of creating another.

6. **Hand over.** Report the output path, how to open it, the link if a page was published and what code it carries, what the surprises chapter found, and which of those the owner should turn into issues. Do not commit unless asked.

## Framework profiles

When the system is, or contains, an application built on a framework whose structure is declared in configuration rather than code, run that framework's profile before the inventory and add its chapters after the containers chapter. Profiles live in `references/`:

- `references/drupal-profile.md`: extract content types, fields, roles, views, blocks and custom-module surfaces from the config export with `scripts/extract-drupal.mjs`, then add chapters for the content model, who can do what, the request path, cron and queues, and listings.

A profile never changes the page format. The framework application stays one box in the containers scene and gets its own scenes below it. Roles-by-permissions and similar matrices go in the step text as Markdown tables, not in a diagram.

## Output location

Default to `docs/walkthrough/` inside the target repository (`story.md`, `scenes/`, `index.html`). The HTML is self-contained; the story and scenes are the source to re-run after the code changes, with a new `commit:` in the front matter.

To refresh an existing walkthrough, start with `git diff --stat <old commit>..HEAD` to see what moved, then run the inventory again. If the containers or the scene set changed, rewrite the story and scenes from the new inventory; patching the old ones keeps boxes and steps that no longer exist. Otherwise edit them in place. Either way, verify every step again, not only the ones you touched, because a claim goes out of date when the code changes and nothing about the claim shows it.

## Requirements

- D2 0.9 for layout and rendering at build time. The build takes `$D2_BIN`, then `d2` on PATH, then a skill-local copy that `--fetch-d2` downloads into `<skill>/.bin/`. Never install it globally on the user's behalf; if none is found, run the build with `--fetch-d2` or ask.
- Node 20 or newer for the build script. No npm packages.
- For screenshots, a headless Chromium through playwright-core or a similar harness.
