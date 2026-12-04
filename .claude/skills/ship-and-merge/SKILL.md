---
name: ship-and-merge
description: Commit the current changes, open a pull request, merge it, and return to an up-to-date main branch. Use only when the user explicitly asks to commit, PR and merge (e.g. "/ship-and-merge", "commit, PR, merge and go back to main").
---

# Ship and merge

Runs the whole sequence: commit → pull request → merge → back on `main`. The user invoking this skill is explicit authorization to commit, push, open the PR and merge it.

## Steps

1. **Inspect** — `git status`, `git diff --stat`, `git branch --show-current`, `git log --oneline -5`. If there is nothing to commit and no unpushed commits, say so and stop.
2. **Pre-flight (this repo)**
   - If `data/data.json`, `views/**`, `public/dashboard-styles.css`, `public/app-menu.js`, `public/excel-io.js`, `build.js` or `computeStats()` changed, run `npm run build` so `staticsite/` is regenerated and included (see CLAUDE.md). Never hand-edit `staticsite/`.
   - Run `npx jest`. If tests fail, stop and report — do not commit.
   - Never stage secrets (`.env`, credentials, `.claude/settings.local.json`).
3. **Branch** — if on `main`, create a branch named from the change (`feature/<short-kebab-summary>`, or `fix/…`). If already on a feature branch, stay on it.
4. **Commit** — stage the relevant files by name (not blindly `git add -A`), write a concise message (subject + short body explaining the why), and end it with the attribution line from the session's system reminder. Prefer a new commit over amending.
5. **Push** — `git push -u origin <branch>`.
6. **Pull request** — `gh pr create --base main` with a title, a short summary and a test-plan checklist; end the body with the attribution line from the system reminder. If a PR for the branch already exists, reuse it.
7. **Merge** — `gh pr merge <pr> --merge --delete-branch` (the repo's history uses merge commits). If checks are required and still running, wait for them; if the merge is blocked (failing checks, conflicts, required review), stop and report the reason — do not bypass with `--admin`.
8. **Return to main** — `git checkout main && git pull --ff-only`, then confirm with `git status` and `git log --oneline -3`. Delete the local feature branch if it still exists (`git branch -d`).
9. **Report** — the PR URL, the merge commit, and anything skipped or surprising (e.g. line-ending noise, files deliberately left out).

## Rules

- Only run when the user asked for it; this skill publishes work to a remote.
- Never force-push, never skip hooks, never merge with failing tests.
- If anything unexpected appears (unrelated modified files, a diff that doesn't match the described work), ask before including it.
