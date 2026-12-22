# Commit & PR Protocol

## Privacy (Public Repo)

* Git hooks block secrets and personal data in files, names, messages and identities. Never `--no-verify`.
* Private term list: `~/.config/tripcast/private-terms.txt`.
* Before posting a PR or issue body: `node scripts/privacy-check.mjs text <file>`.

## Commits

* Prefix, lowercase type/scope: `feat: `, `fix: `, `docs: `, `chore: `, `refactor: `, `dev: `.
* Subject after the colon: imperative Title Case.
* Body:

```text
Before, <previous state or problem. Focus on the User Experience if applicable>.
Now, <new state or outcome. Focus on the User Experience if applicable>.
```

## Pull Requests

* Title: same style as a commit subject.
* Body:

```text
<Before/After commit body style.>

## Summary
<Up to several technical bullets.>

## Testing
<Commands run, manual checks by you and/or a reviewer, or why testing was not run.>
```

* Last body line: `Closes #N` per issue it finishes (other repo: `Closes owner/repo#N`); `Refs #N` if partial.
* The opening Before/Now covers the whole branch's product outcome, not each commit.
* Keep it user-facing: no helper names, hooks, files, tests, algorithms, or query names unless needed to explain the outcome.
* Mention Traveler/Follower impact only when the roles differ, in one sentence.
* Technical details, commit notes, test commands, and file changes go in Summary or Testing.

## Example

```text
Before, Travelers and Followers opened the app to the Seattle fallback even when the trip had better location context.
Now, the map starts close to the trip without a tap.

## Summary
- Added launch-centering for both map views.

## Testing
- npm run validate
```
