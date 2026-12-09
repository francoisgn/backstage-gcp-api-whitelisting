# Security

## Supported versions

The project is **pre-alpha**: no version is released yet. Once releases exist, the latest tagged version and the
`master` branch are supported; earlier versions get no fix and the answer is to move to the latest.

## Reporting a vulnerability

**In private, never in an issue, a PR or a public discussion.**

- [Open a private report](https://github.com/gcp-backstage-plugins/backstage-gcp-api-allowlist/security/advisories/new) (the
  repository's Security tab, "Report a vulnerability";
  [GitHub docs](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
- Include: the version or the commit, the file concerned, the steps to reproduce, the effect (what an attacker
  gets), and a fix if you have one. No real secret, project id or hostname of your company in the report.

## What to expect

- Acknowledgement within **7 days**.
- Then: confirmation or a reasoned refusal, a fix in a new version and a published advisory, with your name if you
  wish. The project is maintained in spare time: no guaranteed delay for the fix.
- Please disclose nothing before the fix is published.

## Vulnerabilities in dependencies

- `@backstage/*` packages move with `yarn backstage-cli versions:bump` (the Backstage release is pinned in
  `backstage.json`); other npm packages and GitHub Actions through Dependabot; actions stay pinned by SHA.
- The weekly Trivy scan of `harness.yml` › `security` is the regular CVE check; before a release,
  `bash scripts/local-check.sh` in full mode runs `yarn npm audit` (development dependencies included, LOW and above: suite
  rule G5 as amended on 2026-12-09) as a second opinion, minus the dated exceptions of `scripts/yarn-audit.sh`.
- A finding is tracked in a `type: security` issue that gives the advisory id and the package only.

## Scope

| In scope | Examples |
|---|---|
| Backend plugin | Any write to Google Cloud (the plugin is read-only there, ADR 0002); a merge request opened without the permission check or outside the user's projects; a credential logged or returned to the browser; missing authorization on a route |
| GitOps patchers | A catalog or request value that injects content into the adopter's IaC file beyond the list being changed |
| Frontend plugin | Cross-site scripting through catalog text (`description`, `approvalGuidance`, `docsUrl`) |
| Schemas and templates | A template that grants more than least privilege, uses a long-lived key where federation is possible, or an unpinned action |
| Playbook | A step of `HOW_TO_INTEGRATE.md` that makes an adopter or an agent leak a secret or widen access |
| Workflows of this repository | Injection through a title, a body or a comment; a token too broad |
