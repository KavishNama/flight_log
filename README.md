# Flight Hours Ledger

A local-first flight logbook for pilots with an administrator dashboard. The entry form follows the paper logbook fields in the supplied photo: date, aircraft type/number, pilot and co-pilot, mission, total flying hours, single/multi-engine day and night, deck landing day/night, and simulated/actual instrument time.

## Requirements

- Python 3.10+
- Node.js 18+

## Run locally

1. Start the API:

   ```sh
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   python -m app.bootstrap_admin  # only on first run
   uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```

   The one-time admin setup prompts privately for an administrator username and password. Passwords must be at least 12 characters and contain uppercase and lowercase letters, a number, and a special character. Do not rerun this after an administrator already exists. The default SQLite database is `backend/flying_hours.db`; local automatic and manual backups are written to `backend/backups/`. Set `DATABASE_URL` before starting the API to use another local database location.

2. In another terminal, start the React app:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

3. Open the local address printed by Vite (normally `http://127.0.0.1:5173`). Pilots can register from the sign-in page, or the administrator can create accounts in the dashboard.

## Local data and security

The database, user records, flight logs, audit history, and login sessions are stored by the API in SQLite on this computer. Passwords are salted PBKDF2 hashes; raw passwords are never displayed. Sessions expire after 12 hours, five failed sign-ins trigger a 15-minute lockout, and users can enable authenticator-app TOTP MFA in **Account security**. The first admin is created interactively and never has a shipped default credential.

The app remains bound to localhost and is intended for a trusted, single-device local environment. It does not encrypt the SQLite database or backup files itself. Enable full-disk encryption (such as FileVault), restrict access to the computer and backup directory, and store downloaded backups only in approved protected storage. Do not use this prototype as an official or classified operational record system without the organization's security and records approval. Multi-device access requires a separately secured, approved local server deployment; do not expose the development server to a network.

## Notes

- Flight time is entered in decimal hours (for example, `1.5` for one hour and thirty minutes).
- New flight records are drafts. Pilots submit them for admin review; approved records are locked, and edits require a correction reason and another review. Admins can return entries with comments. Existing records are preserved and migrated as approved.
- Pilots see their own records, approved-hour summaries, aircraft/mission breakdowns, and configurable recency indicators. Currency minimums default to disabled until set to unit-approved values.
- Pilots can maintain a profile with a display name and optional service ID, rank, and posting. Unit and qualifications remain admin-managed; profile edits are audited without copying personal values into the audit log. New flight forms use the saved display name by default; existing records keep their recorded pilot name.
- Administrators get a sortable, searchable full-column logbook, pilot/unit/aircraft/status/date filters, a review queue, a pilot profile and revision history, and an audit log. CSV export and browser print-to-PDF are available.
- Admins can control self-registration, configure approval and currency policy, assign units/qualifications, and disable/reactivate pilot accounts without erasing their history.
- Daily and on-demand local backups are supported. Restore validates the SQLite integrity, creates a safety backup, replaces the database, and revokes sessions. Backup retention defaults to keeping all backups; configure a positive retention period only after deciding the unit's retention policy.
