# Activate chat attachment inspection

1. In Vercel, open the Cobridey project → Settings → Environment Variables.
2. Add `SUPABASE_SERVICE_ROLE_KEY` to Production with the project's server-only Supabase secret key (or legacy `service_role` key). Do not use the public/anon key and do not put this key in browser code or chat.
3. Redeploy the Cobridey production deployment.
4. Run all of `C:\Users\ayeni\Downloads\cobridey-chat-file-inspection.sql` in a new Supabase SQL Editor query for the Cobridey project.
5. Verify a normal chat image/PDF and a rejected invalid attachment using a QA conversation.

The database migration is the enforcement switch. Before it is installed, the deployed client retains the existing attachment flow. After installation, every shared file needs a server-recorded inspection; older clients cannot bypass it. If the server key is missing, new inspections fail closed. Text-only messaging remains available.

Existing uninspected chat files are checked on download by an authorized participant. They are not deleted. Inspections are bound to immutable bytes, MIME type and storage object version; replacements invalidate approval. A maximum of 60 uncached inspections per account per hour protects server resources. Already inspected unchanged files reuse their result.

Validation covers supported chat image, PDF, text and audio formats. Images are decoded using a pinned current Sharp parser. PDFs are parsed for active content, embedded files and unsafe links. Audio container integrity, type/filename agreement and SHA-256 content-addressed storage are checked. Unsupported or malformed files are refused. Parsing is isolated in bounded workers without server environment secrets. This is file-format/content validation, not a general antivirus or a guarantee that every possible malware variant can be detected.

No service key or raw attachment bytes are returned to the browser. The database only accepts inspection attestations from the server role. Existing messages and files are preserved.
