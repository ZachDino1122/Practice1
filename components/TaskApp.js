'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { currentAccount, getSnapshot, parse, subscribe } from '../lib/store.js';
import { FONTS } from '../lib/display.js';
import Dashboard from './Dashboard.js';
import LoginForm from './LoginForm.js';

export default function TaskApp() {
  // Undefined while the page is prepared on the server, where there is no local storage.
  const saved = useSyncExternalStore(subscribe, getSnapshot, () => undefined);
  const account = useMemo(() => (saved ? currentAccount(parse(saved)) : null), [saved]);

  const font = account?.font ?? 'segoe';
  const textSize = account?.textSize ?? 16;
  useEffect(() => {
    document.documentElement.style.setProperty('--font', FONTS[font][1]);
    document.documentElement.style.fontSize = `${textSize}px`;
  }, [font, textSize]);

  if (saved === undefined) return null;
  return account ? <Dashboard key={account.id} account={account} /> : <LoginForm />;
}
