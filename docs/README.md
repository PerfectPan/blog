# Documentation

Placement, writing rules, and plan retirement: [`docs/AGENTS.md`](AGENTS.md).
Contribution workflow and Change Design Gate: [`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Index

- [`architecture/overview.md`](architecture/overview.md) — system architecture (deployment layout, data model, rendering and i18n rules, two-layer auth, security, backups, size limit).
- [`architecture/request-flow.md`](architecture/request-flow.md) — request flow for blog pages, comments, and password unlock.
- [`architecture/motion.md`](architecture/motion.md) — background canvas and page-intro animation rules.
- [`development/preview-deployments.md`](development/preview-deployments.md) — Cloudflare Worker Preview build commands, auth isolation, and maintenance.
- [`plans/`](plans/) — active design/implementation plans; each is retired in its final delivery PR.

## Repository-Specific Surfaces

- Internal architecture docs and plans under `docs/` are written in Chinese (while `docs/AGENTS.md`, `docs/plans/README.md`, and `docs/plans/0000-template.md` stay English verbatim from `project-template`).
- Operational agent skills (manual deploy, preview smoke, Worker log diagnosis) live in [`.agents/skills/`](../.agents/skills/).
