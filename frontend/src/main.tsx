import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { registerSW } from 'virtual:pwa-register';
import { router } from './app/router';
import { loadChunk } from './app/lazy';
import { queryClient } from './app/query-client';
import { Language } from './i18n/Language';
import { loadMessages, resolveLanguage } from './i18n';
import { ME_KEY } from './hooks/useMe';
import type { Me } from './lib/types';
import { FeedbackProvider } from './components/Feedback';
import { persistCache, restoreCache } from './lib/offline-cache';
import { startAppearance } from './lib/appearance';
import { followTouch } from './lib/touch';
import './index.css';

// Light or dark as chosen in the profile for this device (lib/appearance.ts)
startAppearance();
followTouch();

// New versions are installed in the background; the app offers a reload instead of switching mid-entry
const updateServiceWorker = registerSW({
  onNeedRefresh: () => window.dispatchEvent(new Event('app:update-available')),
});
window.addEventListener('app:apply-update', () => void updateServiceWorker(true));

// Offline: start with the last known account and household (see lib/offline-cache.ts)
restoreCache(queryClient);
persistCache(queryClient);

function render() {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <Language>
          <FeedbackProvider>
            <RouterProvider router={router} />
          </FeedbackProvider>
        </Language>
      </QueryClientProvider>
    </React.StrictMode>,
  );
}

// The texts of the language the app starts in (the profile's, as far as the offline copy knows it)
const language = resolveLanguage(queryClient.getQueryData<Me>(ME_KEY)?.locale);
// The shortcuts at the icon are part of the manifest, and that has one language (vite.config.ts)
if (language === 'de') document.querySelector('link[rel="manifest"]')?.setAttribute('href', '/manifest.de.webmanifest');
// (after an update the old chunk may be gone: loadChunk reloads once to get the new one)
void loadChunk(() => loadMessages(language)).then(render);
