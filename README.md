# Task dashboard

A Next.js app that saves to a Neon Postgres database. Log in with a name and password
to add, edit, complete and delete tasks with deadlines.

- Tasks have notes, a priority and an optional repeat (daily, weekdays, weekly,
  every 2 weeks, monthly or yearly). Ticking off a repeating task adds the next one.
- The calendar shows what is due each day, including upcoming repeats.
- Font and text size are saved to your account.

## Run it

Needs Node.js 22 or newer. If PowerShell blocks `npm`, type `npm.cmd` instead.

```
npm install
neon checkout test --create
npm run db:migrate
npm run dev
```

Then open http://localhost:3000. `neon checkout` puts the database login details for that
branch in `.env.local`. Never commit that file.

`npm test` runs the tests. The ones that need a database use the branch in `.env.local`,
and are skipped if it is `production`.

## Database changes

Add a numbered `.sql` file to `db/migrations`, then run `npm run db:migrate`. Try it on a
test branch before production.

To create an account from the terminal, set `USER_PASSWORD` and run
`npm run db:create-user -- <name>`.

## Vercel

The project needs a `DATABASE_URL` environment variable holding the pooled Neon connection
string. Run the migrations on that database before deploying code that needs them.
