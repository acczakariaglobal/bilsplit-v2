# BilSplit

Daily sales auto-split & monthly bills tracker in Malaysian Ringgit (RM), backed by Supabase and deployed on Vercel.

## Core Features
- **Set Up Monthly Bills**: Add rent, electricity, suppliers, staff salaries, and more with RM targets, due dates, and priority levels (`Urgent`, `High`, `Medium`, `Low`).
- **Log Daily Sales**: Key in end-of-day sales in RM with a live auto-split waterfall preview.
- **Auto-Split Engine**: Automatically splits a configurable percentage of each sale into unpaid bills in priority & due-date order, rolls leftover funds into the next bill when one hits 100%, and keeps the rest (plus any surplus) in your **Net Cash Buffer**.
- **Automatic Reminders**: Immediately after logging a sale and on the home dashboard, highlights bills that are **Overdue**, **100% Funded & Ready to Pay**, **Due Soon**, or **Behind Pace**.
- **Supabase Cloud Sync**: Syncs workspaces, bills, and daily sale logs to Supabase Postgres with automatic local fallback.

## Local Development
```bash
npm install
npm run dev
```

## Testing & Build
```bash
npm test
npm run build
```
