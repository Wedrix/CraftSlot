# CraftSlot

CraftSlot is a mobile-first appointment-request application for independent artisans. Customers can choose a service time, send a pending request, and track its status; artisans can confirm or decline requests.

## Local development

Requirements: Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

Without Supabase variables, the application runs in browser-local demo mode.

## Tests and build

```bash
npm test
npm run test:runtime
```

`npm test` runs the domain/database-contract checks, production build, and hosting checks. The Playwright command exercises the mobile runtime flow.

## Supabase

1. Apply `supabase/migrations/20260815000000_initial_craftslot.sql`.
2. Create the artisan Auth user, then run `supabase/seed.sql`.
3. Copy `.env.example` to `.env.local` and supply the project URL, publishable key, and seeded service ID.

Never expose a Supabase service-role key in a `VITE_` variable.

## Vercel

Import the GitHub repository into Vercel. The included `vercel.json` runs the Vite build and publishes `dist/client`.

