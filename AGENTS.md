# base-ci

Reusable GitHub Actions workflows and composite actions for quality gates, security scans, and verified Worker/Docker/Pages releases.
Docs: [README](README.md) · [Workflows](docs/workflows.md) · [Slots](docs/slots.md) · [SSH Deploy](.github/actions/ssh-deploy/README.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- No root install/bundler; local checks need Node, Python 3, and `actionlint` (`actionlint -shellcheck= -pyflakes=`).
- JS tests: `node --test` on `.github/actions/{docker-manifest,release-source}/*.test.mjs` and `.github/slots/*.test.mjs`.
- Python tests: `python3 -m unittest discover -p 'test_*.py'` in `.github/actions/{setup-js,configure-env,resolve-locked-wrangler}` and `.github/slots`.
- PM (`self-test.yml`) and SSH (`self-test-ssh-deploy.yml`) smoke suites target disposable GitHub runners; never run locally.

## Invariants

- Pin consumer/internal action refs to full SHAs (`.github/internal-provider-pin.txt`; sync via `node .github/scripts/sync-provider-pin.mjs`).
- Enabled quality jobs must pass on the same checkout SHA before emitting `tested-sha`; missing requested artifacts fail.
- `slot-status`: `impl` needs enabled + passing + same SHA; `na`/`todo` need off + reason; empty keeps legacy mode.
- Pin exact runtimes and frozen installs; keep `extra-install-dirs` repo-relative (no traversal/symlinks); build fixture locks with real PMs.
- SSH self-tests: on `Connection closed by 127.0.0.1 port 22`, neutralize OpenSSH `PerSourcePenalties`/`MaxStartups` and re-probe.
- Map only named test credentials in CI; keep prod secrets in deploy jobs and exact environments—never map `toJSON(secrets)`.
- `pipeline.yml` gates `deploy-{worker,docker,pages}.yml` on `needs: [quality]` + `refs/heads/main`; PRs never deploy.
- Prod concurrency never cancels active deploys; Worker reuses `B1` artifacts, Docker uses same-SHA digests, all run `D5` verify.
- Publish immutable `v2026.N` tags only after self-tests and consumer validation; separate runtime upgrades from workflow-ref updates.
- New callers use `quality.yml` (`bun-quality.yml` is legacy-only); require a second concrete consumer before abstracting adapters.

## Quality Exceptions

Implements `system1-quality` ([docs/slots.md](docs/slots.md)); self-tested via `.github/workflows/self-test*.yml`.

- Helper lint/types, `>=95%` coverage, local hooks, and runner isolation are `planned`; `L2`/`L3`/`P1` are `N/A`; docs parity is `manual`.
