# Progressive Web App installation

Clay Performance Lab is installable as a mobile Progressive Web App. The PWA foundation is intentionally lightweight so it does not interfere with authenticated data, Supabase requests, AI routes, or local scorecard workflows.

## iPhone and iPad

1. Open Clay Performance Lab in Safari.
2. Open the Share menu.
3. Choose **Add to Home Screen**.
4. Keep the app name as **Clay Performance Lab** and confirm.

When launched from the home-screen icon, the app uses standalone display with Apple web app metadata and safe-area spacing for notches and Dynamic Island devices.

## Android

On supported Android browsers, the Settings page can show an **Install app** action after the browser provides the native install prompt. The app does not show aggressive popups and hides install guidance when already running in standalone mode.

## Files

- Manifest: `app/manifest.ts`
- Generated app icon URLs: `/pwa-icons/192`, `/pwa-icons/512`, `/pwa-icons/maskable`, `/pwa-icons/apple`
- Generated icon route: `app/pwa-icons/[icon]/route.tsx`
- Shared icon configuration: `lib/pwa/iconConfig.ts`
- Service worker: `public/sw.js`
- Offline fallback: `public/offline.html`
- Standalone detection hook: `lib/pwa/useStandaloneMode.ts`

## Offline limitations

Open an existing Training or Competition score sheet while online. After the profile check, the app asks the service worker to prepare the page even when you opened it from a list. Preparation runs in the background. It requests the page without credentials and saves the document only after the referenced Next.js scripts and styles are available. New sheets, data API calls, Supabase responses and AI routes are excluded from this preparation.

Keep the tab open. A lost connection before preparation finishes, disabled browser storage or a full cache can prevent reloading. Saving a score on the device and preparing the page are separate operations.

After an approved profile check, the last eligible sheet can reopen offline in the same tab with its matching local draft and the same unexpired session. A different account, refreshed credentials, blocked storage, or a missing shell may require a connection. Treat this as recovery for a previously loaded sheet. Opening the app from scratch offline is outside this guarantee.

Scores stay on the device while access is checked again. Reconnect and verify that the sheet reports a successful sync before leaving. When the browser cannot save locally, keep the sheet open and retry.
