# StressCare Product Admin

Next.js App Router admin for the same Supabase project as the mobile app.

## Setup

```bash
cd stress-care-admin
cp .env.example .env.local
# set NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Sign in with `superadmin@stresscare.app` (or any `profiles.is_super_admin` user).

## P0 routes

| Route | Purpose |
|-------|---------|
| `/login` | Super-admin only |
| `/` | KPI dashboard |
| `/firmware` | Upload `.bin`, publish active release |
| `/users`, `/users/[id]` | Profiles + feature windows |
| `/features` | Global ML windows browser |

ML model releases / PSS-10 / feedback are schema-stubbed (migrations) and shown as Coming soon in the nav.
