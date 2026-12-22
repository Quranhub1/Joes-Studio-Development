# Joes Studio

Joes Studio is a browser-based design and document-production application for editable cards, certificates, official documents and print layouts. It supports variable data from Excel/CSV, image and logo placement, QR/barcodes, batch generation, PDF export and direct printing.

## Main capabilities

- Visual drag-and-drop editor with editable text, images, shapes, tables, QR codes and barcodes.
- HTML, JSON and PAPER template workflows.
- Student-card and certificate batch generation from Excel/CSV data.
- Shared template and logo library with source attribution.
- Browser-based photo enhancement, background replacement and portrait adjustments.
- Local-first project handling and offline/PWA support.
- Account plans, usage controls, institutional team workspace and administrator payment review.

## Student-card batch workflow

1. Select an existing gallery template or upload an HTML/PAPER template.
2. Import an XLSX, XLS or CSV student list.
3. Review the detected template fields and confirm Excel-column mapping.
4. Add optional student photos and an approved institution badge/logo.
5. Configure card size, sheet size, margins, gaps and copies.
6. Generate a print-ready PDF or use the browser print workflow.

The workflow reads only files selected by the user. Browser file access is permission-based; the application does not have unrestricted access to a user's device.

## Plans and usage

Current plan values are defined in api/_lib.js; update this documentation whenever the plan catalogue changes.

| Allowance / feature | Free | Pro | Business | Institution |
|---|---:|---:|---:|---:|
| Price | Free | UGX 29,000 / 30 days | UGX 79,000 / 30 days | UGX 300,000 / year |
| Batch actions/month | 2 | 300 | 1,500 | 10,000 |
| Card-PDF downloads/month | 2 | Unlimited while active | Unlimited while active | Unlimited while active |
| Images processed/month | 20 | 500 | 3,000 | 10,000 |
| White-background enhancement | — | Included | Included | Included |
| Custom background tools | — | Included | Included | Included |
| Premium templates | — | Included | Included | Included |
| Custom watermark controls | — | Included | Included | Included |
| Bulk workflows | — | — | Included | Included |
| Team seats (including owner) | 1 | 1 | Up to 5 | Up to 25 |

Card-PDF downloads, batch actions and image processing are tracked independently. Image allowances count completed full-resolution photo enhancements; preview renders and cached results do not consume quota. Allowances reset on the UTC calendar month. Active paid subscriptions have unlimited card-PDF downloads. Institution team members share the owner's image and batch allowances.

Apply `supabase/image-processing-quota.sql` in the Supabase SQL Editor before enabling this release. The API reserves quota before processing and commits usage only after a successful full-resolution enhancement; failed processing releases its reservation.

The Free-plan Joes Studio watermark is mandatory. Institution team members inherit their institution owner's subscription and shared batch allowance; roles determine who can generate or manage the workspace.

Batch credit packs are configured at UGX 10,000 for 100 additional batch actions by default. Mobile Money payment requests and credit packs remain pending until an administrator verifies the transaction reference and approves them. Do not treat a submitted reference as proof of payment.

## Institutional workspace

The Institution plan includes a 25-seat workspace with invitations, member accounts, role permissions, shared usage and owner controls. Seat accounting includes the owner and pending invitations. Team access is subject to an active Institution subscription.

## Templates and asset licensing

The Start from Template gallery includes Start Here, Certificates, Student IDs & Badges, Official Documents, and Logos & Branding. Local Joes Studio templates are editable. Third-party artwork and logo assets retain their source attribution and licensing conditions. Review [template-library sources and usage](docs/template-library-sources.md) before redistributing assets or using protected institutional marks.

Users can upload their own logos and templates where their account entitlements permit. Shared uploads are stored centrally and surfaced in the template library.

## Photo processing and performance

The Student Batch workflow uses lower-resolution processing for previews and print-resolution processing for exports. It includes automatic portrait enhancement, background replacement, manual image adjustments and bounded image caching. Original uploaded photos are preserved when edits are applied as overrides.

Some remote images require an internet connection and may be processed through an image proxy. Local and bundled assets are preferred for offline operation. AI/segmentation models may require an initial model download, depending on the browser cache.

Before releases, follow [the performance regression checklist](tests/performance-regression-checklist.md). Compare preview responsiveness with export quality and inspect real portrait edges, fine hair, glasses and clothing.

## Development, tests and deployment

The app is served as a static frontend plus serverless API routes under api/. Full account, team and billing functionality requires a compatible serverless host such as Vercel and correctly configured Supabase environment variables. Opening index.html directly or deploying only to GitHub Pages does not provide the server-side API.

Required server-side variables include:

- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY

Keep the Supabase service-role key exclusively in server-side environment variables. Never expose it in browser code, public repository files or client-side configuration.

Database schema changes are maintained as ordered migrations under supabase/migrations/. Review migration contents and target project before applying them. Do not blindly re-run legacy SQL setup scripts against a live database.

The GitHub Actions regression workflow runs npm test for pull requests targeting main and pushes to main. The browser end-to-end workflow installs Playwright and Chromium and runs tests/e2e/browser-e2e.spec.js. Run the regression suite locally with:

```bash
npm test
```

Run the browser suite after installing Playwright and Chromium:

```bash
npm install --no-save playwright@1.57.0
npx playwright install chromium
node --test tests/e2e/browser-e2e.spec.js
```

The Vercel project is connected to this repository's main branch for production deployments. Verify that the intended commit reaches a READY production deployment before describing a change as live. GitHub commits, successful tests and a production deployment are separate release checks.


## Student Batch export presets

Student Batch includes a standard A4 landscape profile with four cards per page, plus paid profiles for higher-density sheets, 600 DPI output, US Letter and portrait layouts. Pro, Business and Institution users can save up to eight named custom presets in the current browser. Custom presets remain local to the device and do not sync. The API rechecks plan status and institutional role for every premium apply/save action; browser-side visibility is not the authorization boundary.
