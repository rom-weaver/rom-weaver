# Contributing to ROM Weaver

Bug reports, documentation fixes, and focused code contributions are welcome. Participation in this project is governed by the [code of conduct](https://github.com/rom-weaver/rom-weaver?tab=coc-ov-file#readme).

<!-- START doctoc -->
## Table of contents

- [Report a problem](#report-a-problem)
- [Propose a change](#propose-a-change)
- [Contributor License Agreement](#contributor-license-agreement)

<!-- END doctoc -->

## Report a problem

Search the [issue tracker](https://github.com/rom-weaver/rom-weaver/issues) before opening a report. Use the bug-report form and include the ROM Weaver version, webapp or CLI environment, exact reproduction steps, and relevant diagnostics.

Do not upload copyrighted ROMs or disc images, firmware, encryption keys, or personal files. Prefer a small redistributable test file; otherwise provide file sizes and checksums.

Report suspected vulnerabilities privately as described in [SECURITY.md](.github/SECURITY.md), not through a public issue.

## Propose a change

Open an issue with the [proposal form](https://github.com/rom-weaver/rom-weaver/issues/new?template=proposal.yaml) first for substantial behavior or format changes. That lets the scope be agreed before implementation. Keep pull requests focused and update the relevant documentation when behavior changes. When you change an English guide or UI string, also update its [translations](./docs/development/development.md#translations).

The [development guide](./docs/development/development.md) covers cloning and bootstrap, toolchains, builds, tests, generated files, and linked worktrees.

Pull request titles must use Conventional Commits because the squash-merge title becomes the commit on `main` and the input to Release Please. Use `type: summary` or `type(scope): summary`, for example `fix(webapp): handle empty patch archives`. Branch commit messages are not linted. When `PR Title Lint` fails, its workflow log names the exact commitlint rule to fix. The [commit conventions](./docs/development/commits.md) guide covers the allowed types, scopes, breaking changes, and release footers.

Before submitting a pull request, run the smallest relevant checks and, when possible, the complete local gate:

```bash
mise run ci
```

## Contributor License Agreement

ROM Weaver is dual-licensed: everyone receives it under the [GNU Affero General Public License](LICENSE), version 3 or later, and the maintainer also offers first-party code under separate commercial license terms. Keeping that model possible requires a license grant covering every contribution, so all contributions require agreeing to the [Individual Contributor License Agreement version 2.0](CLA.md).

On your first pull request the `CLA Signed` check comments with the signing phrase in a copyable block; reply with that phrase in a new comment to sign. Signing covers all of your past and future contributions to every repository in the [`rom-weaver` organization](https://github.com/rom-weaver) that uses this agreement, under that immutable CLA version, and you will never be asked again. Edit a comment or post another to retry the check. You keep the copyright in your work, and it is always also released under the project's open-source license; see the CLA's open-source assurance section.

Third-party code you did not write is not covered by the CLA: identify it in the pull request together with its license and source.

If an employer or another entity owns rights in your contribution, the maintainer may request separate confirmation or an agreement from that rights holder before accepting it.
