# Resume Studio: Enterprise plan (design first, then build)

Status: draft for approval. Nothing here is implemented.

## 1. Who it is for

| Customer | Example | What they need that today's app lacks |
|---|---|---|
| Career coaches and bootcamps | 1 coach, 200 learners | Manage many people, review and approve, bulk export |
| Recruiters and staffing agencies | 20 recruiters, 5,000 candidates | Branded, locked templates; shared pool; client-ready formats |
| Universities and placement cells | 1 admin, 3,000 students | SSO, roles, usage reports, data control |
| Companies (internal mobility) | HR team | Audit, retention, SSO, SCIM |

Today's app already has: multiple people and resumes per workspace, 12 templates, ATS scoring, JD match,
LinkedIn import, cover letters, PDF/DOCX export, Supabase auth + RLS. Enterprise work builds on that, not a rewrite.

## 2. Enterprise features (grouped, with a priority)

**P0: required to call it enterprise**
1. Organizations and workspaces: org > workspaces (teams) > people > resumes.
2. Roles and permissions (RBAC): Owner, Admin, Editor, Reviewer, Viewer, plus per-workspace overrides.
3. Invites and member management: email invite, bulk CSV invite, deactivate, transfer ownership.
4. Version history: every save is a snapshot; compare two versions; restore.
5. Review workflow: Draft > In review > Approved > Sent. Reviewers comment inline and approve.
6. Audit log: who did what and when (view, edit, export, share, role change). Filter and export CSV.
7. Secure sharing: expiring links, password, view-only, revoke, view tracking.
8. Brand templates: org-owned templates with locked fonts, colours and logo; editors can't break the brand.

**P1: expected by buyers**
9. SSO (Google/Microsoft OIDC first, SAML later) and enforce-SSO per org.
10. Bulk actions: multi-select, bulk export (ZIP of PDFs), bulk template switch, bulk tag.
11. Tags, folders, saved views and global search (name, skill, company, text).
12. Analytics: resumes created, average ATS score, keyword gaps, export counts, per coach/team.
13. Candidate/client pipeline: tag a resume to a job or client; track status.
14. Data controls: retention rules, export my data, delete person (GDPR), region note.

**P2: later**
15. API keys and webhooks; SCIM provisioning; custom domain/white-label; usage-based billing and seats; SSO-gated AI controls (disable AI per org, bring-your-own key already exists).

## 3. Information architecture

```
Org switcher (top-left)
├─ Home            recent, review queue, my tasks
├─ Resumes         table + folders + saved views (filter by person, status, template, score)
├─ People          candidates/learners; each has resumes, cover letters, history
├─ Templates       org templates (locked), gallery, create from design
├─ Reviews         inbox of items awaiting approval
├─ Insights        analytics
└─ Admin           Members, Roles, Sharing, Audit log, Security/SSO, Data, Billing, Integrations
Editor (full screen): Content | Design | Job match | Comments | History
```

## 4. Key screens to design (this is the design list)

1. Home / review queue
2. Resumes table (bulk select bar, saved views, filters)
3. People list and person profile
4. Editor: content, design, job match
5. Editor side panels: comments thread, version history with diff
6. Share dialog (link settings, access list, expiry, view log)
7. Review request and approve/reject flow
8. Templates: gallery, org template editor (lock rules)
9. Insights dashboard
10. Admin: members and roles matrix, audit log, SSO setup, data and retention
11. Empty, loading, error and permission-denied states for every list
12. Mobile: view, comment, approve (editing stays desktop-first)

## 5. Design system (decisions to confirm)

- Feel: calm professional tool, not a marketing page. Neutral surfaces, one brand colour, colour only for status.
- Type: one sans family (Inter or Geist), 13/14px UI, clear 5-step scale.
- Density: comfortable by default, compact toggle for table-heavy users.
- Components first: table, filter bar, side panel, dialog, command bar, toast, avatar stack, status tag, empty state, permission lock.
- Accessibility: WCAG 2.2 AA, full keyboard use, visible focus, reduced motion, no colour-only status.
- Per-org theming limited to logo + accent so templates and exports stay consistent.

## 6. Data and security design (implementation notes)

- Supabase tables: `organizations`, `memberships(role)`, `workspaces`, `people`, `resumes`,
  `resume_versions`, `comments`, `reviews`, `share_links`, `audit_events`, `org_templates`, `tags`.
- Row-level security keyed on org membership and role; no service key in the browser.
- Audit events written server-side only; append-only.
- Exports and share views logged. Share tokens hashed, expiring, revocable.
- Server holds PDF/DOCX generation (already exists); add per-org rate limits.
- AI calls: org setting to disable; keys never stored (already true).

## 7. Build order

| Phase | Scope | Result |
|---|---|---|
| 0 | Design: screens above in the agreed style; clickable prototype | You approve before code |
| 1 | Design system + app shell + new Resumes/People screens (existing data) | New look, same features |
| 2 | Orgs, memberships, roles, invites, RLS migration | Multi-user teams |
| 3 | Version history, comments, review workflow | Collaboration |
| 4 | Sharing links, audit log, brand templates | Control and compliance |
| 5 | Bulk actions, tags, search, saved views, insights | Scale |
| 6 | SSO, data controls, API/webhooks | Enterprise sales |

Each phase is deployable on its own. Database migrations are reviewed with you before they run on production.

## 8. Open decisions

1. Primary customer: coaches/bootcamps, recruiters/agencies, or universities? (Changes what ships first.)
2. Is multi-user collaboration needed now, or is single-owner with many people enough for v1?
3. Visual direction: reference an app you like and I will match its feel. None of the earlier mockups were approved.
4. Billing: free, seat-based, or not needed yet?
5. Hosting limits: keep Vercel + Supabase, or add a separate server for exports?
