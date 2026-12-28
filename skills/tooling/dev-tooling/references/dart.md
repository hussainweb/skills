# Dart and Flutter layer

Applies when the project has a `pubspec.yaml`. Covers both pure Dart packages and Flutter applications (detected by `sdk: flutter` in `pubspec.yaml`).

The direction for this layer is the Dart SDK toolchain tightened with `very_good_analysis` and strict type checking: `dart format` for formatting, `dart analyze` with `very_good_analysis` and native analyzer plugins (Dart 3.10+) for linting, `flutter test` / `dart test` for tests, `jscpd` for duplication, and the built-in `dart mcp-server` alongside Serena for the agent.

## SDK version

- **Tier:** always
- **Scope:** project config.
- **Present when:** `pubspec.yaml` declares `environment.sdk` (and `environment.flutter` in Flutter apps). The detect script prints both per package.
- **Rules:** `pubspec.yaml` is the single source of the SDK constraint. CI (`subosito/flutter-action` or `dart-lang/setup-dart`) and any version manager (`.fvmrc` or `mise.toml`) track that constraint so laptop and CI never drift.

## Analyzer and lints (`dart analyze` + `very_good_analysis`)

- **Tier:** always
- **Scope:** project dev dependency plus `analysis_options.yaml`.
- **Present when:** `very_good_analysis` is in `dev_dependencies` and `analysis_options.yaml` includes it.
- **Install:** `flutter pub add --dev very_good_analysis` (or `dart pub add --dev very_good_analysis` in a pure Dart package).
- **Config:** `analysis_options.yaml` at the package root:

```yaml
include: package:very_good_analysis/analysis_options.yaml
```

  Why `very_good_analysis`: it is strict, actively maintained, and already turns on Dart's three strict type-checking modes (`strict-casts`, `strict-inference`, `strict-raw-types`) in its included config.

  When the project uses `build_runner`, add `analyzer.exclude` for generated files (`**/*.g.dart`, `**/*.freezed.dart`) so lints focus on authored code.

  When the project keeps `flutter_lints` or `lints` instead of switching to `very_good_analysis`, those presets do not enable strict language modes. If any of the three flags is missing, mark the row `partial` and offer adding:

```yaml
analyzer:
  language:
    strict-casts: true
    strict-inference: true
    strict-raw-types: true
```

- **Conflicts:** `flutter_lints`, `lints`, or another lint package already included in `analysis_options.yaml`. Keep the project's choice and offer `very_good_analysis` as an ask; do not replace it on your own.
- **Wire-up:** `dart analyze` in the single check command and CI (`dart analyze` and `flutter analyze` invoke the same analyzer; `dart analyze` works consistently across pure Dart and Flutter packages).
- **Verify:** `dart analyze` exits 0 with zero errors or warnings, or report the counts by severity. Do not add `// ignore:` comments to make it pass.

## Formatter (`dart format`)

- **Tier:** always
- **Scope:** project config (the check), since `dart format` ships with the Dart SDK.
- **Present when:** something fails on unformatted files — a check task, a pre-commit hook, or a CI step running `dart format --output=none --set-exit-if-changed .`. Formatting on save in an editor does not count; nothing enforces it.
- **Wire-up:** `dart format --output=none --set-exit-if-changed .` in the check command, CI, and a pre-commit hook.
- **Verify:** `dart format --output=none --set-exit-if-changed .` exits 0, or report how many files would change. Do not reformat them as part of the pass.

## Tests (`flutter test` / `dart test`)

- **Tier:** always
- **Present when:** CI or the check command runs `flutter test` (for Flutter packages) or `dart test` (for pure Dart packages).
- **Wire-up:** `flutter test` runs headless unit, widget, and golden tests without a simulator or emulator. Wire `flutter test` (or `dart test` for pure Dart) into the single check command and CI.
- **Verify:** `flutter test` (or `dart test`) runs. Report pass and fail counts.

## Generated code drift (`build_runner`)

- **Tier:** usually, when `build_runner` is in `dev_dependencies` and generated files (`.g.dart`, `.freezed.dart`, etc.) are committed.
- **Present when:** CI regenerates and checks for a diff (or generated files are gitignored and generated in CI before `dart analyze` and tests).
- **Wire-up:** a CI step that regenerates and fails on a diff:

```sh
dart run build_runner build --delete-conflicting-outputs
git diff --exit-code
```

- **Verify:** run both lines locally. A diff means committed generated code is stale; report it without committing the regenerated files as part of the pass.

## Analyzer plugins (`riverpod_lint`)

Dart 3.10 (Flutter 3.38) introduced native analyzer plugins configured under top-level `plugins:` in `analysis_options.yaml`, running directly inside `dart analyze` with no separate runner.

- **Tier:** ask, when `flutter_riverpod`, `riverpod`, or `hooks_riverpod` is in `dependencies`.
- **Scope:** project dev dependency plus `analysis_options.yaml`.
- **Minimum version:** Dart 3.10 (Flutter 3.38).
- **Present when:** `riverpod_lint` is in `dev_dependencies` and enabled under `plugins:` in `analysis_options.yaml`.
- **Install:** `flutter pub add --dev riverpod_lint` (or `dart pub add --dev riverpod_lint`).
- **Config:** add under top-level `plugins:` in `analysis_options.yaml`:

```yaml
plugins:
  - riverpod_lint
```

  Legacy Riverpod 2.x / pre-3.10 projects used `custom_lint` under `analyzer: plugins:` instead; keep that setup if already present rather than migrating unasked.
- **Verify:** `dart analyze` runs cleanly with the plugin active. Report any diagnostics it adds.

## Architecture and file-size guards

Dart has no direct equivalent of Fallow for structural health, so Flutter codebases can accumulate monolithic widget files and cross-layer imports unless an automated check fails on them.

- **Tier:** ask.
- **Scope:** project config (and check command).
- **Layer boundaries (`import_rules`):** when the app uses layered or feature folders (such as `lib/domain/`, `lib/data/`, `lib/features/`), propose the `import_rules` native analyzer plugin (Dart 3.10+). It is configured under `plugins:` in `analysis_options.yaml` with no `pubspec.yaml` dependency, runs inside `dart analyze`, and blocks forbidden cross-layer imports via glob rules (for example, keeping `lib/domain/**` free of `package:flutter/**` and `lib/data/**`).
- **File-length guard:** Dart's analyzer has no built-in max-lines rule. Propose a small check in the single check command that fails on non-generated `lib/**/*.dart` files (`*.g.dart` and `*.freezed.dart` excluded) exceeding a line threshold chosen by the user.
- **Conflicts:** DCM (Dart Code Metrics) covers both rules and more. If DCM is already configured, skip this row.

## Duplication

jscpd from `universal.md` covers Dart out of the box. Add ignores to `.jscpd.json` for committed generated files when they apply: `**/*.g.dart`, `**/*.freezed.dart`, and any other committed generated Dart files (such as `**/*.gr.dart` or generated localization output). `**/build/**` is already in `universal.md`'s default ignores, and `.dart_tool/` is normally gitignored (jscpd respects `.gitignore`); only add `**/.dart_tool/**` if the detect script reports it is not gitignored.

A Dart or Flutter repository usually has no root `package.json`; run jscpd as `npx jscpd@5`, or pin `"npm:jscpd" = "latest"` in `mise` when the project uses mise.

## One check command

A Dart or Flutter project has no `package.json` or Composer scripts to hold it. Use the project's existing task runner: a `mise` `check` task when `mise.toml` or `.mise.toml` is present, else a `Makefile` target if one exists. The task runs `dart format --output=none --set-exit-if-changed .`, `dart analyze`, `jscpd`, and `flutter test` (or `dart test`), plus any enabled file-length check. Do not add mise or a Makefile only for this; with neither, propose `scripts/check.sh` (or a CI job and pre-commit hook).

## SDK version management (`mise` / FVM)

- **Tier:** usually, when `mise.toml` or `.mise.toml` already exists; otherwise ask.
- **Scope:** project config; the `mise` binary is per machine.
- **Conflicts:** if the project already uses FVM (`.fvmrc` or `.fvm/`), respect it and do not pin `flutter` or `dart` in `mise` alongside it.

## Language server

Built into the Dart SDK (`dart language-server --protocol=lsp`), used by Serena's `dart` server and any agent-native LSP setup in `agent.md`. Nothing extra to install when `dart` is on `PATH`.
