# Shopping & Commerce reliability

Shared shopping now offers an initial-load retry, removes stale private cards/forms when access or account context changes, and retains existing content on ordinary transient refresh errors. Late successful and failed requests cannot expose the old account content through recovery. Dialogs have accessible names.

Personal shopping captures the workspace object, wedding, account and editor before asynchronous attachments; a late completion cannot mutate a different workspace or dismiss a newer editor. Shopping names must contain meaningful text; selected lists and celebrations must belong to the current wedding.

Run `supabase/shopping-reliability.sql` after shared shopping. It replaces only the installed name/progress validation expressions, keeps existing function permissions, refuses unknown missing function bodies, and preserves all records and write history. It is safe to replay.

Run `npm run test:shopping` with `CB_PGLITE_PATH`, `CB_PLAYWRIGHT_PATH`, and `PLAYWRIGHT_BROWSERS_PATH` set to the existing QA dependencies. The integrated browser suite uses actual SQL RPCs under synthetic restricted roles in Chromium and WebKit. `CB_SHOPPING_EVIDENCE_DIR` optionally saves screenshots, RPC names and accessibility evidence without credentials. Native PostgreSQL overlap checks are maintained in the Feature-17 QA artifacts.

Local automated checks and production deployment verification are reported separately. These checks do not establish physical-device behavior, human screen-reader usability, ordinary-account production saves, real carrier integration, universal retailer scraping reliability, or actual payment/email delivery. Purchase, delivery, return and refund statuses record user updates; they do not execute transactions.
