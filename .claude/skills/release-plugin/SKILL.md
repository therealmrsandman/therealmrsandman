---
name: release-plugin
description: Release a new version of one plugin in this marketplace. Finds what changed since its last tag, bumps plugin.json, updates its README, runs the checks and opens a draft PR. The tag-plugins workflow tags and releases it on merge. Use as /release-plugin <name> [patch|minor|major].
argument-hint: <plugin-name> [patch|minor|major]
disable-model-invocation: true
---

# Release a plugin

Arguments: `$ARGUMENTS`. The first word is the plugin name (a directory under
`plugins/`). The second, optional, is `patch`, `minor` or `major`.

Releases are tagged by CI, not here. When a change to
`plugins/<name>/.claude-plugin/plugin.json` merges to `main`,
`.github/workflows/tag-plugins.yml` creates the tag `<name>--v<version>` and a
GitHub release. The release notes are the subjects of the non-merge commits
that touched `plugins/<name>` since the previous tag. So this skill only
prepares the bump and opens the PR. **Never create or push a tag, and never
merge the PR.** Merging is the user's call.

Run everything from the repository root. Stop and report at the first step
that fails. Don't work around it.

## 1. Check the plugin and its last release

```bash
name=<plugin-name>
current=$(jq -r .version "plugins/$name/.claude-plugin/plugin.json")
tag="$name--v$current"
git fetch -q --depth=200 origin main "$(git branch --show-current)" "+refs/tags/$tag:refs/tags/$tag"
```

- If `plugins/<name>/.claude-plugin/plugin.json` doesn't exist, list the
  plugins under `plugins/` and stop.
- If the fetch can't find `refs/tags/$tag`, then `$current` was bumped but
  never released. It's either waiting in an open PR or the workflow failed.
  Don't bump again. Tell the user, and point them to the tag-plugins workflow
  runs or the open PR.
- Fetch the current branch along with `main`. Fetching only `main` leaves a
  shallow clone's own commits as a cut-off root, and `git log` then shows
  every file as changed.

## 2. List what changed since that tag

```bash
git log --no-merges --format='%h %s' "$tag..HEAD" -- "plugins/$name"
```

- If nothing is listed, there is nothing to release. Stop and say so.
- These subjects become the release notes. Show them to the user.

## 3. Choose the bump

Use the argument if it was given. Otherwise read the diff
(`git diff "$tag..HEAD" -- "plugins/$name"`) and choose a part using the
`plugin-checklist` rules:

- **major**: a command, skill, agent, hook or `userConfig` option was removed
  or renamed, or existing behaviour changed in a way users must act on.
- **minor**: something new was added (a command, skill, hook, config option or
  eval) without breaking anything.
- **patch**: fixes, wording, tests and docs only.

State the part you chose, with a one-line reason, before going on.

## 4. Bump the version

```bash
python3 .claude/skills/release-plugin/scripts/bump.py "$name" <part>
```

The script changes only `"version"` and prints `old -> new`. It refuses any
version that isn't plain `MAJOR.MINOR.PATCH`. `marketplace.json` has no
version field, so nothing else needs bumping.

## 5. Bring the docs in line

- If a command, skill, agent, hook or config option was added or removed,
  update `plugins/<name>/README.md`.
- If the plugin's one-line purpose changed, update it in `plugin.json`,
  `.claude-plugin/marketplace.json` and the root `README.md` table so all three
  match.

## 6. Run the checks

Run the commands in the `plugin-checklist` skill's **Verify before committing**
section for this plugin, starting with `python3 tools/check_plugins.py`. All of
them must pass. Report any command you couldn't run, and why. For example, if
the `claude` CLI isn't installed, say that CI will run it.

## 7. Commit, push and open a draft PR

- If you're on `main`, create `claude/release-<name>-v<new>` first. Otherwise
  stay on the current branch. Cloud sessions can push only their own branch.
- Commit message subject: `<name> <new>: <one-line summary of the changes>`.
  The commit touches `plugins/<name>`, so this subject also becomes a line in
  the release notes.
- Push with `git push -u origin <branch>`.
- If the branch has no open PR, open a draft one with the REST API.
  `gh pr create` uses GraphQL, which is blocked in cloud sessions:

  ```bash
  gh api repos/{owner}/{repo}/pulls -f title='<name> <new>' -f head='<branch>' -f base=main -f body='<the changes from step 2, the bump reason, the checks run>' -F draft=true
  ```

## 8. Report

Give the old and new version, the chosen part and why, the notes the release
will carry, the checks and their results, and the PR link. Say that the tag
`<name>--v<new>` and the release will be created when the PR merges.
