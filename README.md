# VYNEX Sales Force Automation

A React and Bootstrap 5 admin workspace backed by FastAPI and Supabase PostgreSQL. The 13 modules manage geography, organization records, access assignments, document series settings, and configuration. The overview reports master data totals and each record's last update. It does not use sales transaction data.

## Preview with demo records

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Without an environment file, the development server uses sample records, and edits persist only in this browser. Use `VITE_DEMO_MODE=true` explicitly to build a standalone demo.

Sign in to the demo with **admin@example.com** and **VynexDemo2026!**.

## Connect a live workspace

1. Rotate the database password and revoke the Supabase secret key shared in chat.
2. Apply the [database migrations](supabase/migrations) once in filename order through your migration workflow or the Supabase SQL editor. They create the private `vynex` schema, its default menus, and master-specific uniqueness rules. Resolve any existing duplicate emails, location names within the same parent, or menu names within Admin Module before applying the constraints.
3. Create an administrator account in Supabase Authentication, then copy its UUID. Copy `.env.example` to `.env` and set `VYNEX_ADMIN_IDS` to that UUID. Multiple IDs can be comma-separated.
4. Set `DATABASE_URL` as a server-side secret. For this project, use the IPv4 session-mode pooler URL from `.env.example` as `DATABASE_URL` on port 5432. A Supabase export can label the session connection `DIRECT_URL`. Use the session URL for FastAPI and any migrations run with a PostgreSQL client. Percent-encode reserved characters in the URI password and configure server certificate verification with `sslmode=verify-full` and the appropriate root certificate. Vite reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for browser sign-in. FastAPI checks sessions using the publishable key and Supabase Auth, so this setup requires no Supabase secret key.
5. Install the Python dependencies and launch the API from the repository root.

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

6. Run `npm run dev` and sign in with the administrator account. Vite forwards `/api` to the local API. Production builds default to live mode. Serve `dist/` and reverse-proxy `/api` to FastAPI on the same origin, or set `VITE_API_URL` at build time and list the frontend origin in `VYNEX_WEB_ORIGINS`.

To let administrators set login passwords in User Master, set `SUPABASE_SECRET_KEY`
in the FastAPI environment. Save the User Master record with its Supabase Auth UUID
and matching email, then reopen it and use **Set login password**. Supabase Auth
manages the password separately from the User Master record.

### Database access

Run the migration as the schema owner. Give the API its own login and grant it only the required access. After creating a login named `vynex_app` and setting its password securely, grant it the following:

```sql
grant usage on schema vynex to vynex_app;
grant select, insert, update, delete on vynex.records, vynex.links to vynex_app;
grant select, insert, update on vynex.daily_totals to vynex_app;
grant usage, select on all sequences in schema vynex to vynex_app;
```

The API validates Supabase Auth sessions. Bootstrap administrators manage all modules. To grant operator access, create their credentials in Supabase Auth, register their UUID in User, create an active role with the appropriate modules, then create an active User Role Association. A selected module grants read and write access to its records across the workspace. Include access to linked master modules when users need to select related records. Menu records store module references. Configuration values are ordinary application settings and should contain no secrets. Document Series stores a prefix and next-number setting.

Record lists use cursor pagination with a 20-record page size. Database indexes cover record codes, status, lookup relationships, and text search. The dashboard reads rollups for status and activity. Updates and deletions maintain those rollups transactionally. Concurrent write throughput depends on the workload, so benchmark with a representative data volume before rollout.

The Admin Module sidebar loads active Menu Master records for modules the signed-in user can access. City State Country Master groups the three geography tables and shows tabs according to the user's module permissions.

For the Site/Location map picker, set `VITE_GOOGLE_MAPS_BROWSER_KEY` to a browser key restricted to your allowed frontend origins. `VITE_GOOGLE_MAPS_MAP_ID` is optional. Coordinates can also be entered directly. User Master links to an existing Supabase Auth account by UUID.

## GitHub

The included GitHub Actions workflow builds the client, runs the migration against a temporary PostgreSQL service, and checks that the API rejects unauthenticated access.

