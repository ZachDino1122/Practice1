'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { FONTS } from '../lib/display.js';
import Dashboard from './Dashboard.js';
import LoginForm from './LoginForm.js';

export default function TaskApp() {
  const [account, setAccount] = useState(undefined); // undefined until loaded, null if logged out
  const [error, setError] = useState('');

  useEffect(() => {
    api('GET', '/api/account').then(setAccount, (problem) => {
      if (problem.status !== 401) setError(problem.message);
      setAccount(null);
    });
  }, []);

  const font = account?.font ?? 'segoe';
  const textSize = account?.textSize ?? 16;
  useEffect(() => {
    document.documentElement.style.setProperty('--font', FONTS[font][1]);
    document.documentElement.style.fontSize = `${textSize}px`;
  }, [font, textSize]);

  if (account === undefined) return <p className="empty">Loading…</p>;
  if (account === null) {
    return <LoginForm initialError={error} onLogin={(value) => { setError(''); setAccount(value); }} />;
  }
  return <Dashboard account={account} onChange={setAccount} />;
}
