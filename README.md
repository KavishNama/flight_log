# Flight Hours Ledger

A local-first flight logbook with a React 18 frontend and FastAPI backend. Pilots record flights and review their own approved-hour summaries; administrators manage pilot accounts, review submissions, and maintain local backups.

The form records date, aircraft, crew, mission, total flight time, engine/day/night categories, deck-landing time, instrument time, landings, and instrument approaches.

## Screenshots

These screenshots use fictional demo accounts and flight records.

### Sign in

![Flight Hours Ledger sign-in page](docs/screenshots/sign-in.png)

### Pilot flight log

![Pilot flight log dashboard](docs/screenshots/pilot-dashboard.png)

### Pilot profile

![Pilot profile page](docs/screenshots/pilot-profile.png)

### Administrator dashboard

![Administrator dashboard](docs/screenshots/admin-dashboard.png)

## Requirements

- Python 3.10 or later
- Node.js 18 or later and npm
- Git, if cloning the source repository

## First-time setup

The application runs as two local processes: the API and the frontend. Keep both terminals open while using the app.

### 1. Get the source

```sh
git clone https://github.com/KavishNama/flight_log.git
cd flight_log
```

Each installation has its own local database. Cloning the repository does not download another user's database or flight records.

### 2. Create the first administrator and start the API

On macOS or Linux:

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m app.bootstrap_admin
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On Windows PowerShell, run the equivalent commands:

```powershell
cd backend
py -3 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m app.bootstrap_admin
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The bootstrap command prompts for the administrator username and password without displaying the password. Choose a username with 3-40 letters, numbers, periods, underscores, or hyphens. The password must have at least 12 characters and include uppercase and lowercase letters, a number, and a special character.

**Run the bootstrap command only for a new database with no administrator.** It creates the initial administrator and refuses to run if an administrator already exists; it does not reset or replace an existing admin password. Keep the API terminal open.

### 3. Start the frontend

Open a second terminal from the project root:

```sh
cd frontend
npm ci
npm run dev
```

Open the local address printed by Vite (normally <http://127.0.0.1:5173>). The API's interactive development documentation is available at <http://127.0.0.1:8000/docs>.

### Subsequent starts

After first-time setup, do not run the bootstrap command again. Start the API using the activated virtual environment and start the frontend in a second terminal:

Terminal 1, from the project root:

```sh
cd backend
source .venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Terminal 2, from the project root:

```sh
cd frontend
npm run dev
```

For Windows PowerShell, activate with `.venv\Scripts\Activate.ps1` and start the API with `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`.

## Local database and files

- By default, the SQLite database is `backend/flying_hours.db`.
- Automatic and manual SQLite backups are stored in `backend/backups/`.
- The database and backups are intentionally excluded from Git. Each computer creates and maintains its own database; records do not synchronize between computers.
- The database is created automatically during first-time setup. On API startup, the app creates missing tables and applies supported additive migrations to existing databases.
- To use a different local SQLite file, set `DATABASE_URL` to its SQLite URL **before** running the bootstrap command and each time you start the API. For example, on macOS/Linux:

  ```sh
  export DATABASE_URL="sqlite:////absolute/path/to/flight_hours.db"
  ```

  Use the same `DATABASE_URL` for bootstrap and API startup. Changing it points the app at a different database; it does not move or merge existing data.

## Pilot guide

1. **Get an account.** If the administrator allows self-registration, choose **Create an account** on the sign-in page. Otherwise, ask the administrator to create your pilot account and provide the initial password securely.
2. **Sign in and complete your profile.** In **My profile**, you can set a display name and optionally add service/personnel ID, rank, and posting/station. The saved display name is prefilled on new flight forms. Your assigned unit and qualifications are maintained by an administrator. A service ID is visible to administrators with roster access.
3. **Record a flight.** Choose **Log a flight**, enter the flight and crew details, and enter duration as decimal hours (for example, `1.5` means one hour and thirty minutes). Category fields are optional; record them according to your unit's instructions.
4. **Save or submit.** **Save draft** keeps the entry editable and outside approved totals. **Save & submit for review** sends it to the administrator. New records are drafts; with the default approval policy enabled, they count as approved hours only after approval.
5. **Respond to returned entries.** If an administrator returns a record, read the comment, edit the draft, and submit it again. Approved records are locked. To correct one, provide a reason and submit a correction request for review.
6. **Review your records.** Your flight log shows your own records, approved-hour totals, aircraft/mission summaries, and recent-currency indicators. Currency thresholds are advisory and depend on the administrator's configuration.
7. **Export when needed.** Use **Export CSV** for a spreadsheet or **Print / PDF** to print the logbook or save it as a PDF from the browser.
8. **Protect sign-in.** Use a strong, unique password. You may enable authenticator-app MFA under **Account security**. MFA recovery codes and a lost-device recovery flow are not currently provided; keep access to your authenticator.

## Administrator guide

### Pilot accounts and profiles

- The **Admin dashboard** shows pilot accounts, flight counts, and approved hours. Open a pilot's details to see their logbook, profile information, summaries, and record revision history.
- Create pilot accounts from the dashboard when self-registration is disabled or managed enrollment is preferred. Share initial credentials securely and have pilots use their own accounts.
- Assign or update a pilot's unit and qualifications from the pilot detail page. Pilots can update their own display name and optional personal service details.
- Disable an account to revoke its sessions while preserving its flight history. Reactivate it when appropriate.
- The bootstrap command creates only the first administrator. It will not create a second admin or change a password if an admin already exists.

### Review and logbook management

- Review submissions in **Review queue**. Approve a record to lock it, or return it with a clear correction comment.
- Approved records contribute to pilot summaries and currency calculations. Corrections require a reason and another review.
- The **Full logbook** provides searchable, sortable columns and pilot, unit, aircraft, status, and date filters. Admins can export filtered results, print/PDF, edit records, and archive individual records. Archiving removes a record from active views but preserves its audit/revision history.
- The **Audit history** records administrative actions, sign-ins, configuration changes, and flight workflow events. Personal profile values are not copied into profile-change audit details.

### Policies and currency

In **Policies & currency**, an administrator can enable/disable pilot self-registration, require admin approval, set a currency window, and configure minimum recent hours, night/instrument hours, and landings. Zero disables a minimum. Defaults are 90 days with all minimums disabled.

These indicators are advisory, not a regulatory or operational compliance determination. Confirm unit-approved criteria before configuring or relying on them. Do not treat the default settings as flight authorization.

### Backups and restore

- The app creates a local backup at startup and on its daily schedule while the API is running. An administrator can create a manual backup, download a backup, or restore a previously downloaded SQLite backup from **Backups & restore**.
- Backups are retained indefinitely by default. A positive retention period enables automatic pruning; set one only after confirming the applicable records-retention policy.
- Restore validates the uploaded database, creates a safety backup of the current database, replaces the active database, and revokes existing sessions. All users must sign in again after restore.
- Keep backups on protected storage. They contain account and flight data and are not encrypted by the app.

### Routine maintenance

- Keep the API and frontend dependencies reasonably current. From a working copy, update source with `git pull`; apply dependency updates deliberately, and review the release/change before starting the API.
- Back up the database before maintenance or upgrades. The app preserves existing records and uses additive migrations, but a separate backup is still recommended.
- Confirm that a recent backup exists and can be restored. Do not rely on a backup stored only on the same device as the database.
- Review access and account status periodically. Disable accounts that no longer need access; disabling does not erase their records.
- There is no self-service password reset or administrator password reset in the current app. The bootstrap command deliberately refuses to overwrite an existing admin. Do not delete or edit database rows as an improvised recovery method; preserve a backup and follow an approved recovery procedure.

## Security and operational limitations

- All application data is stored locally in SQLite. The app does not encrypt the database, profile fields, authenticator secrets, or backup files at rest. Enable full-disk encryption (such as FileVault or BitLocker), restrict access to the computer and backup directory, and protect downloaded backups.
- Passwords are stored as salted PBKDF2 hashes, not plaintext. Sessions expire after 12 hours; five failed sign-ins trigger a 15-minute lockout.
- The services bind to `127.0.0.1` and are intended for a trusted, single-device local environment. Do not expose the development servers to a LAN or the internet. Multi-device access requires a separately secured and approved deployment.
- Avoid entering classified, medical, or otherwise restricted information. The optional service/personnel ID is visible to administrators and stored in the local database.
- This project is a prototype, not an authorized flight-record, personnel, or classified operational system. Obtain organizational security, privacy, retention, and records-management approval before operational use.

## Troubleshooting

- **“Failed to fetch”**: make sure the API is running on `127.0.0.1:8000` and the Vite frontend is running on `127.0.0.1:5173`. The Vite development server proxies `/api` requests to the local API.
- **Incorrect username or password**: pilot registration does not create an administrator. On a new database, create the first admin with the bootstrap command. On an existing database, do not rerun it expecting a password reset.
- **Unexpected empty logbook**: check that the backend is using the expected `DATABASE_URL`. A different URL creates/selects a different local database.
- **Port already in use**: another instance may already be running. Stop that instance or configure a different port and update the frontend proxy before starting.
- **Login asks for an authenticator code**: the account has MFA enabled. Enter the current six-digit code from its authenticator app.
