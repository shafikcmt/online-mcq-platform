# Project history and handoff — Live Model Test

> **For any Claude Code session (any account) that continues this project: read this file first, then
> `CLAUDE.md`, `docs/START_HERE.md` and the feature doc for the area you are touching.**
> It is a curated summary of the work done so far, written so a new session can continue without the old chat.
> The raw chat transcript is not stored in git (it lives in the old account and may contain private data).
> Nothing here contains secrets. Never add passwords, keys, tokens or server access details to this repo.

Last updated: 2026-12-22 (state: `main` = `e683be9`, `develop` = `cd4332d` or later).

## 1. What the project is

**Live Model Test** (`livemodeltest.com`) — an online MCQ examination platform for Bangladeshi exam preparation
(BCS, bank, job, SSC, medical, engineering …). Bangla + English everywhere.

| Part | Folder | Stack | Where it runs |
| --- | --- | --- | --- |
| Backend/API | `backend/` | Django, DRF, PostgreSQL, Redis, Celery | `https://admin.livemodeltest.com/api/v1` |
| Admin panel | `admin/` | Next.js, TypeScript, Tailwind v4, Radix | `https://admin.livemodeltest.com` |
| Public website | `web/` | Next.js, TypeScript, Tailwind | `https://livemodeltest.com` |
| Android app | `mobile/` | Expo / React Native, TypeScript | Google Play (package published) |

Modular monolith; one backend and one database serve all three clients. Business rules (scoring, timer,
payment verification, access checks) run on the server. Correct answers are never sent to the app before submission.
Backend apps: `accounts, attempts, audit, catalog, cms, core, dashboard, exams, materials, notifications, payments,
questions, results, simulation, subscriptions, verification`. Design docs: `docs/ARCHITECTURE.md`, `MODULES.md`,
`DATABASE_DESIGN.md`, `API_PLAN.md`, `SECURITY_PLAN.md`, `LOCALIZATION.md`, `UI_UX_GUIDELINES.md`. The approved scope is
`docs/requirements/PHASE_1_REQUIREMENTS.md` (**never edit it** unless the owner asks).

## 2. Working agreement with the owner (important)

- The owner writes Bangla / Banglish. **Reply in Bangla/Banglish**; keep code, commits and docs in English.
- The owner is learning: for important changes explain why, how, key files, DB changes, API flow, security, manual test.
- Be honest about what was **not** verified (real Android phone, production sites, real SMS/payment providers).
- **Git rules:** never develop on `main`; `develop` is the integration branch; one feature branch per feature
  (`feature/...`), PR into `develop`. Do not commit/push/deploy unless the owner asks. **Every merge to `main`
  needs the owner's explicit approval each time.**
- Release method used so far: build a `release/*` branch from `origin/main`, cherry-pick **only the approved
  commits**, check `git diff --name-only origin/main..HEAD`, merge `--no-ff` into `main`, push, then watch GitHub
  Actions (CI → image builds → "Deploy production").
- `develop` contains a **14 MB explainer video commit (`0239d23`) that must never reach `main`**. Do not merge
  `develop` into `main` directly.
- Commit trailers: end commits with the attribution lines the current session gives you
  (`Co-Authored-By: …` and `Claude-Session: …`). PR bodies end with the "Generated with Claude Code" footer.
- GitHub access in the cloud sessions: the GitHub MCP is retired; use `gh api` REST (GraphQL/`gh pr` fails).
- Security rules in `CLAUDE.md` apply: no secrets in git, `.env.example` only, payments stay in `unavailable` mode
  in production, no fake payment success, don't bypass login throttling, don't touch the production server or DNS.

## 3. Timeline (from `git log --first-parent main`)

| Date | What | Main commit |
| --- | --- | --- |
| 2026-10-05 | Project start: instructions, Phase-1 requirements, UI guidance | `2f15072`… |
| Oct–Nov 2 | Milestones 1–9: foundation, accounts + OTP, catalog, question bank, exams, exam engine, results, merit lists, payments (mock + SSLCommerz), CMS, notifications, admin panel, website, app | PR #53…#61 |
| 2026-11-02 | **First production release** (`release/first-production`), self-hosted deploy via GitHub Actions | `8b6dc35` |
| Nov 3–4 | BulkSMSBD adapter; admin-controlled SMS gateway | `4a15305`, `7274b38` |
| Nov 5–8 | Mobile EAS config; dynamic payment gateways, website purchase portal, APK link, update notice; gateway security hardening; gateway docs; `PAYMENT_PROVIDER=database` | `6070c58`…`e7a23f0` |
| Nov 11 | Bulk question import (CSV/Excel), syllabus, routine + PDF, notice PDF, study materials, package display, sample participants, push notifications, app-size profile | `1015799`…`3c80047` |
| Nov 12 | Encryption-key rotation tool, visual walkthrough fixes | `801ea10`, `577fe82` |
| Nov 16–17 | App/website exam sections, category screen, routine redesign, exam notices, question archive, marks-based position | `3ff5569`…`ac1294a` |
| Nov 18–19 | App 0.2.0 / 0.2.1, Play Store readiness + assets | `e27ee2f`…`4f99474` |
| Nov 26 | Exam groups, exam cards, app 0.2.2 | `f2d78b1`…`f0bfdaa` |
| Nov 29 | Client requirement: Group/Subgroup selects, empty groups "Coming soon" | `0c09b28` |
| Dec 7 | Play **Production** release published (after closed test) | (Play submission #6) |
| Dec 13 | Admin + website UI/UX motion layer, sign-in redesign | `35bad58` |
| Dec 19 | Website alignment fix; PDF buttons without file size; **mobile 0.2.4** UI polish; **SMS usage & cost tracking** | `0e4bb08`, `b6c9898`, `418dee3`, `e683be9` |
| Dec 21 | Mobile 0.2.4 (versionCode 7) built with EAS and sent to Play Production review (submission #7, with a store-listing text change) | — |

Also in this period (not on `main`): a client explainer video (`docs/video`, `develop` only); a "production-preview"
demo-data seed command; new logo ("Rank Signal"); app/website home redesign (PR #60/#61 merged earlier).

## 4. Current state (2026-12-22)

- **Production** runs `main` (`e683be9`): backend, admin, website. Deploy succeeded. Payments are in
  `unavailable` mode (no live payments until the real SSLCommerz sandbox is verified). OTP SMS uses BulkSMSBD via the
  admin SMS gateway page.
- **Mobile app** `mobile/app.json` version **0.2.4**. Play: Production 0.2.4 is **in review** (submission #7).
  It was **not tested on a real Android phone by Claude** (only the web export and unit tests).
  After Google approves: Admin → Site settings → set **Latest version = 0.2.4** and check the **App download link**.
- Play listing: new phone screenshots (1080×1920, Bangla, from the 0.2.4 UI) were generated and given to the owner to
  upload in Play Console → Main store listing. They are not stored in git.
- The Play Console account is a personal account that already passed the closed-test requirement. A **new** app on the
  same account would need a new closed test (12+ testers, 14 days) — check the Console checklist, rules change.
- `develop` has everything on `main` plus the video commit.

## 5. Features delivered (where to read more)

- Auth: mobile number + password, OTP registration, JWT; password reset — `verification`, `accounts` apps.
- Catalog, question bank (images, bulk CSV/Excel import — `docs/QUESTION_BULK_IMPORT.md`, archive — `QUESTION_ARCHIVE.md`).
- Exams, exam groups/subgroups (`EXAM_GROUPS.md`), routine (`EXAM_ROUTINE.md`), syllabus (`EXAM_SYLLABUS.md`), notice PDF
  (`NOTICE_PDF.md`), study materials (`STUDY_MATERIALS.md`).
- Exam engine: start/resume, autosave, server timer, scoring, review, merit lists, sample participants
  (`SAMPLE_PARTICIPANTS.md`).
- Packages and subscriptions, display by category (`PACKAGE_DISPLAY.md`), payments and gateways
  (`PAYMENT_GATEWAY_*.md`, `PAYMENT_METHODS.md`).
- Push notifications (`PUSH_NOTIFICATIONS.md`), announcements, dashboard.
- **SMS usage & cost** (`SMS_USAGE_COST.md`): every SMS logged (masked phone, purpose, parts, cost, response; no OTP/body),
  BulkSMSBD part counting, rate per part (0.35), recharge ledger, summary, log list + CSV. The live-balance URL must be
  entered by the admin; **the BulkSMSBD balance API was never verified**.
- Deployment and ops: `PRODUCTION_DEPLOYMENT.md`, `DEPLOYMENT.md`, `SECRET_KEY_ROTATION.md`,
  `PRODUCTION_SETTINGS_AUDIT.md`; Play: `PLAY_STORE_READINESS.md` (has "Updating the live app on Production").

## 6. Developing and testing

- Backend: Python venv, PostgreSQL + Redis running. Run tests with `config.settings.test` (set by `pyproject`);
  do **not** export `DJANGO_SETTINGS_MODULE=config.settings.dev` before pytest. Needs `gettext` and
  `python manage.py compilemessages`. Checks: `ruff format --check .`, `ruff check .`,
  `python manage.py makemigrations --check`, `python manage.py spectacular --validate --fail-on-warn`, `pytest`
  (about 2,774 tests).
- Admin / web: `npm ci`, `npx tsc --noEmit`, `npx eslint --max-warnings 0`, `npx vitest run`, `npx next build`.
  Admin shows Western digits; EN and BN message keys in `admin/src/lib/i18n/` must match.
- Mobile: `cd mobile && npm ci`; `npm run typecheck`, `npm run lint`, `npm test`. Build:
  `npx eas-cli@latest build --platform android --profile production` (the owner logs in to Expo themselves; the
  Android versionCode is auto-incremented by EAS; the keystore is held by Expo).
- Local app preview without a phone: `npx expo export --platform web` with `EXPO_PUBLIC_API_URL` pointing at a local
  backend, then drive it with Playwright (CORS is not enabled in dev; proxy/route the API calls).
- The login endpoint is throttled on purpose. If you get "Request was throttled", wait; never bypass it.
- CI: `.github/workflows` — admin/backend/web/mobile CI, `deploy-production.yml` (runs on `main`), `rollback-production.yml`.
  Deploy uses a self-hosted runner on the production server.
- Never run destructive commands on real data. Demo/seed commands are guarded by `DEMO_SEED_ALLOWED`.

## 7. Open items for the owner / next work

1. Wait for Play review of 0.2.4; then set **Latest version** in Admin → Site settings.
2. Install 0.2.4 on a real phone and check Home, Exams, Packages, Results, Profile and one exam.
3. Upload the new phone screenshots in Play Console (Main store listing).
4. Get the exact BulkSMSBD balance URL from the provider and enter it on Admin → SMS gateway (optional).
5. Real payments: only after SSLCommerz sandbox verification (`docs/PAYMENT_GATEWAY_TESTING.md`).
6. Optional clean-ups: demo attempt id 19 in the demo DB needs owner approval; the video lives only on `develop`.
7. Any future change: branch from `develop`, PR to `develop`, ask before merging to `main`.

## 8. How to resume in a new account

1. Open the GitHub repo `shafikcmt/online-mcq-platform` in Claude Code (web or CLI) and connect GitHub.
2. Tell Claude: *"Read `docs/PROJECT_HISTORY.md` and `CLAUDE.md`, then continue."*
3. Environment needs: Python 3.11+, Node 20+, PostgreSQL, Redis; the network allowlist must permit your package
   registries and `github.com`. Secrets (SMS key, payment keys, Django `SECRET_KEY`) are **not** in git; they live in
   the production server's environment file and in Expo/Play Console under the owner's logins.
