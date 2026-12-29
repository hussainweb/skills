# Agent rules for this repository

## Versions

A skill's version is `metadata.version` in its `SKILL.md`. A plugin's version is `version` in
each of its manifests (`plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`,
and the `package.json` Opencode reads where a plugin has one); keep those equal.

- **At most one bump per push.** Between two pushes to `origin`, a skill or plugin goes up
  by one version at most, however many commits or conversations the change took. A push
  may also carry no bump at all: when pushes are close together, a new number tells no one
  anything.
- **Don't bump while working.** Changing a skill or plugin is not a reason to change its
  version. Leave the version alone in each commit of the work.
- **Offer, don't decide.** Offer a bump when the user asks to push, or when a set of changes
  is clearly finished. Name each skill and plugin that changed since the last push and the
  version you'd give it, and let the user say yes, pick a different number, or skip.
- **Check before offering.** Work often spans several conversations, so the unpushed commits
  may already raise a version. Compare with what is pushed
  (`git diff origin/main -- '*/SKILL.md' '*plugin.json'`) and don't offer a second bump for
  anything already raised since the last push.
- **Size the bump by the whole set of changes since the last push**, not by the last commit.
- **No bump for changes nobody would notice**, such as the wording of a message. Push them
  anyway: they ride along with the next real release.
