# Post Code Filter V2

Private internal booking tool, development branch. No actual booking files or private emails belong in this repository.

## Features
- CSV and XLSX parsed locally, preserving original columns as displayed text.
- Results open in a new tab, with search, sorting, status/region filters, optional export.
- Exact Great Britain postcode lookup using ONSPD; Northern Ireland uses the original BT area rule (individual existence is not verified); seven default regions; explicit area, district and full-postcode include/exclude rules; unknowns require review.
- Cloudflare Access email login; independent Worker JWT verification and D1 email allowlist; superadmin manages rules and users; audit records contain administrative actions only.

## Deployment checklist (not production-ready until complete)
1. Install dependencies with Node 22+ and npm; run npm test and npm run build. Generate a lockfile and verify dependencies before production.
2. Download November 2026 ONSPD from https://www.data.gov.uk/dataset/acd8f655-875d-4ea0-87da-75a255e9ad8b/ons-postcode-directory-november-2026 . Comply with https://www.ons.gov.uk/methodology/geography/licences/ and attribution. Production runs `python3 scripts/prepare_reference.py --gb-only` to exclude Northern Ireland records, which have separate licensing terms. Do not publish the dataset in GitHub. BT postcodes are matched by area only and clearly labelled as not individually verified. The generated public/reference directory is ignored by Git and must be included in the private deployment only. Reference assets must never be publicly accessible.
3. Create dedicated D1 database postcode-filter and apply migrations/0001.sql. Use cf CLI / Cloudflare dashboard. Set SUPERADMIN_EMAIL, ACCESS_ISSUER and ACCESS_AUD privately; never commit actual values.
4. Configure a dedicated Access self-hosted app on postcode-filter.<account-subdomain>.workers.dev with email OTP and a 7-day session, initially allowing only the administrator. Verify app audience. The D1 allowlist is an independent second check. For initial deployment, additional approved users must also be added to the Access policy until automated policy synchronization is implemented; do not use an Everyone policy to avoid unnecessary seats. Do not apply changes to other apps or account-wide policies.
5. Deploy using cf CLI with the configured secrets and database, verifying asset routing and disabling unprotected previews. Every path, including static assets, must require authorization. Verify direct requests without JWT and with invalid JWT fail closed. If static assets bypass the worker, do not use real data or deploy reference files.
6. End-to-end test using synthetic bookings: login, logout, user revocation, permissions, CSV/XLSX, leading zeros, postcode boundaries, all seven regions, invalid postcode handling, concurrent sessions and popup blocked.
7. Confirm organisational approval before using real booking records. Great Britain reference is used under OGL; do not enable a Northern Ireland reference without separate licence review. No billing upgrades or custom domain required.

Results are only kept in memory; refresh clears the results tab. Revoking access blocks new requests; already exported or viewed data cannot be recalled. The reference is loaded independently of booking contents. No booking rows are sent to the server. The first reference load may take time. The source is currently not deployed or independently security-reviewed.

## Region postcode browser
The information icon beside each region opens a searchable area, district or full-postcode list with effective inclusion counts and paginated results. Regional overrides apply only to that region; global overrides remain supported, with region-specific rules winning at the same specificity. Exclude changes the filter, not the official dataset. Reset removes the regional override. Northern Ireland remains BT-area only and has no official full-postcode list. Save changes to persist edits in D1.

## Address fallback
Recognized postal-code and address columns (including common numbered address lines) are scanned for full postcode tokens. A single valid candidate is classified using the existing reference and override rules. Different valid candidates are sent to Review, including when both would match the same region. Unknown candidates do not override a single valid candidate. Results display the matched postcode and its source; exports retain the original input columns. No booking data is transmitted or stored. Northern Ireland still uses unverified BT-area matching. Review actual booking headers before expanding the allowlist.

Approved users may edit shared postcode settings; the server validates every write, checks the current settings version, and records the verified actor in the audit. Only the superadmin may approve/revoke users or view the administrative audit.
