# Task dashboard

Log in with a name and password to add, complete and delete tasks with deadlines.
Each account sees only its own tasks.

## Run it

Needs Node.js 24 or newer. There is nothing to install.

```
node server.js
```

Then open http://localhost:3000. Press Ctrl+C in the terminal to stop.

## Test it

```
node --test
```

## Good to know

- Accounts and tasks are saved in `data/tasks.db`, which is not uploaded to GitHub.
- Passwords are stored hashed. There is no password reset.
- The app only accepts connections from this computer. Before putting it online,
  add HTTPS and the `Secure` cookie flag, and decide who may create accounts.
