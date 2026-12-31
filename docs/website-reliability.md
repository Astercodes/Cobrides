# Wedding Website reliability

Publication management now retries an initial load failure, rejects stale account/wedding context for every action, removes saved-preview iframes after context or permission failures, and closes nested previews with their parent. Private image preparation is fenced before and after asynchronous work. Retry request identities remain stable after uncertain acknowledgements.

Apply `supabase/website-reliability.sql` after website publication. It locates the installed base validator without replacing palette/countdown wrappers, rejects blank-looking couple/celebration/gift names, and rejects non-existent celebration clock times during spring-forward. Existing published snapshots, historical name reservations and public links are preserved. Replays are tested.

The existing French setting now translates static guest-site navigation, headings, countdown units, fallback copy, gift actions, photo controls and dates. User names, stories, venues and gift content are never translated. Email-only public RSVP contacts now produce a properly escaped mailto action. Missing contact details continue using private household invitations.

Legacy non-existent countdown times show a clear pending state instead of silently choosing another hour. Hero entry motion keeps text fully opaque for contrast. Public gallery dialogs and publication/preview dialogs have accessible names.

Run `npm run test:website` with the existing QA dependencies (`CB_PGLITE_PATH`, `CB_PLAYWRIGHT_PATH`, `PLAYWRIGHT_BROWSERS_PATH`). The integrated test exercises actual SQL, the actual public API handler, the actual management dialog and public renderer under Chromium and WebKit. `CB_WEBSITE_EVIDENCE_DIR` optionally captures synthetic screenshots, RPC names and axe results. Native concurrency and production evidence remain separate artifacts. A local pass does not establish a signed-in production workflow, physical device or human screen-reader result.
