# Vendor deliverable inspection

Vendor submission, review and shared download now require a server-issued inspection record for the current stored object. New uploads remain private until the normal submission RPC commits.

## Activation

1. Deploy the application change, including the worker files and pinned dependencies.
2. Run `supabase/vendor-file-inspection.sql` in Supabase SQL Editor after the existing vendor deliverables and coordination reliability migrations. The standalone user copy is `C:/Users/ayeni/Downloads/cobridey-vendor-file-inspection.sql`.
3. The existing server-only `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` configuration is reused. No credential is sent to the browser or inspection worker.

The migration is rerunnable. It retains existing submissions, versions, review decisions and original files. A legacy submission is checked on its next review or shared download. An invalid legacy file is not silently deleted or approved; upload a corrected version instead.

## Enforcement

- `/api/account-context?action=inspect-vendor-file` authenticates the account, resolves the work/file through a permission-checked RPC and reads the stored bytes server-side.
- The inspector validates filename/type agreement, the content-addressed SHA-256 path and the 1–20 MB size limit. Work is isolated in a worker with a timeout and memory limits.
- PDF/image/text parsing reuses the established chat inspectors. CSV validation rejects malformed quoting, inconsistent columns and executable spreadsheet formula prefixes. Word/Excel inspection checks ZIP integrity, bounded expansion, XML well-formedness, manifests and internal relationships, rejecting macros, embedded objects, DTDs and unsafe external fields or connections.
- MP4/WebM checks validate container structure, supported video tracks and bounded dimensions; MP4 external data references are refused. Videos are not transcoded or fully codec-decoded. These format checks are not an antivirus service or a guarantee against every possible malicious or corrupted file.
- Only the server role can attest the inspected hash, MIME, size and object-version stamp. A database trigger prevents direct RPC calls from submitting or reviewing an uninspected file. Replaced objects and cleanup reservations invalidate existing inspection records.
- Shared downloads resolve the current submission again and require both inspection and current work access before requesting a new 60-second signed URL. The separate uploader ownership policy remains unchanged.
- Cached inspections do not bypass permission checks. Fresh expensive checks are limited to 60 per account per hour; unchanged inspected objects reuse their inspection record.

## Verification

`pnpm test:vendor-inspection` runs parser/API tests and the SQL/browser suites when `CB_PGLITE_PATH`, `CB_PLAYWRIGHT_PATH` and `PLAYWRIGHT_BROWSERS_PATH` point to installed test dependencies. Do not treat skipped database or browser suites as passes.

Tests use synthetic identities, real SQL migrations/RLS, actual inspection workers, and headless Chrome/WebKit. Ten supported formats are uploaded, inspected, submitted and downloaded with byte hashes compared. They also cover forged attestations, changed objects, current permissions, uncertain writes, stale instructions, legacy records, publication privacy and expiry/retry behavior.

The controlled local object transport is not production Supabase Storage. Actual production download delivery and Supabase-generated signed-link expiry remain separate verification items in Feature 16's detailed CSV. Physical phones and human screen-reader speech are not claimed by the automated runs.
