# Task dashboard

A Next.js app. Log in with a name and password to add, edit, complete and delete
tasks with deadlines.

- Tasks have notes, a priority and an optional repeat (daily, weekdays, weekly,
  every 2 weeks, monthly or yearly). Ticking off a repeating task adds the next one.
- The calendar shows what is due each day, including upcoming repeats.
- Font and text size are saved to your account.

## Run it

Needs Node.js 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:3000. If PowerShell blocks `npm`, type `npm.cmd` instead.

Run the tests with `npm test`.

## Put it on Vercel

Import this repository at https://vercel.com/new and choose Deploy. No settings or
environment variables are needed.

## Where data is saved

There is no database. Accounts and tasks are saved in the browser's local storage, so:

- Each browser, device and web address has its own separate accounts and tasks.
- Clearing the browser's site data deletes them.
- The login keeps accounts apart, but it is not strong security: someone with access
  to the browser can read the saved tasks. Do not store anything sensitive.
