'use client';

import React, { useEffect } from 'react';

const STORAGE_KEY = 'color-scheme';

function getSystemScheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme(): 'light' | 'dark' | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(value: 'light' | 'dark' | 'light dark') {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = value;
}

/**
 * Two-state color-scheme comfort toggle following modern-web-guidance (dark-mode-toggle):
 * - Defaults to system preference (no stored value, meta="light dark").
 * - Toggling switches to the opposite of the currently rendered scheme.
 * - Reverts to system default (removes stored value) when toggling back to match OS.
 * - Syncs across tabs via window storage events without retroactively clearing on OS change.
 */
export function ThemeToggle() {
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
      applyMetaScheme(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function handleToggle() {
    const system = getSystemScheme();
    const stored = getStoredScheme();
    const rendered = stored ?? system;
    const target: 'light' | 'dark' = rendered === 'dark' ? 'light' : 'dark';

    if (target === system) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage unavailable; still apply scheme to current document
      }
      applyMetaScheme('light dark');
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, target);
      } catch {
        // Storage unavailable; still apply scheme to current document
      }
      applyMetaScheme(target);
    }
  }

  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm btn-icon"
      onClick={handleToggle}
      title="Chuyển giao diện Sáng / Tối"
    >
      <span className="theme-opt-dark">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
        </svg>
        <span className="visually-hidden">Chuyển sang giao diện tối</span>
        <span aria-hidden="true">Tối</span>
      </span>
      <span className="theme-opt-light">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
        <span className="visually-hidden">Chuyển sang giao diện sáng</span>
        <span aria-hidden="true">Sáng</span>
      </span>
    </button>
  );
}
