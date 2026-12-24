'use client';

import { useState } from 'react';
import { api } from '../lib/api.js';

export default function LoginForm({ initialError, onLogin }) {
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const { name, password } = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setBusy(true);
    try {
      onLogin(await api('POST', registering ? '/api/register' : '/api/login', { name, password }));
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form id="login-form" className="card" onSubmit={submit}>
        <h1>{registering ? 'Create an account' : 'Log in'}</h1>
        <label htmlFor="name">Name</label>
        <input id="name" name="name" autoComplete="username" maxLength={50} required autoFocus />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" maxLength={200} required
          autoComplete={registering ? 'new-password' : 'current-password'}
          aria-describedby={registering ? 'password-hint' : undefined} />
        {registering && (
          <p id="password-hint" className="hint">
            At least 8 characters. A forgotten password cannot be reset.
          </p>
        )}
        <p id="login-error" className="error" role="alert">{error}</p>
        <button id="login-submit" className="primary" disabled={busy}>
          {registering ? 'Create account' : 'Log in'}
        </button>
        <button id="login-switch" type="button" className="link"
          onClick={() => { setRegistering(!registering); setError(''); }}>
          {registering ? 'Already have an account? Log in' : 'New here? Create an account'}
        </button>
      </form>
    </main>
  );
}
