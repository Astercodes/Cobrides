# Wardrobe & Styling reliability

Shared wardrobe now offers a retry for an initial load failure and removes cards/forms after a permission or account-context failure. Ordinary transient refresh failures retain valid content. A late background read does not overwrite a newer editor draft. Dialogs are named for assistive technology and outfit names align with the server160-character limit.

Personal wardrobe rejects whitespace-only outfit titles and foreign wedding pieces/events. Measurements require a current wearer, explicit cm/in unit, finite values in the existing zero-to500 range, and an actual date. Existing attachment context guards also protect late measurement saves. Measurements remain private when an outfit plan is shared.

Apply `supabase/wardrobe-reliability.sql` after shared wardrobe. It upgrades only required-text and local-time validation, preserves function grants and existing rows, and is safe to replay. Spring-forward local times that do not exist in the selected IANA zone are rejected by a UTC/local round-trip check. Ambiguous fall-back times retain PostgreSQL’s deterministic stored instant; the original local time and zone remain recorded.

Run `npm run test:wardrobe` with the existing QA `CB_PGLITE_PATH`, `CB_PLAYWRIGHT_PATH` and `PLAYWRIGHT_BROWSERS_PATH`. `CB_WARDROBE_EVIDENCE_DIR` optionally saves synthetic Chrome/WebKit screenshots, RPC names and axe results. The integrated suite routes actual rendered application requests into actual restricted-role SQL execution. Local runs are separate from authenticated production verification; physical-device and human screen-reader coverage must not be inferred from browser emulation and axe.
