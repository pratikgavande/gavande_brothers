# Gavande Bros frontend

React application built with Vite, JavaScript, Bootstrap 5, React Router, and
Axios. The current version includes backend login and a responsive application
shell, an API-backed dashboard, and customer management pages for listing,
creating, viewing, and editing customers. Bill, accounting, and user-management
sections remain placeholders.

## Run locally

```powershell
cd D:\gavande_brothers\frontend
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).
The Vite development server proxies `/api` requests to `http://localhost:8080`.
Set `VITE_API_BASE_URL` in `.env.local` when the backend API is hosted elsewhere.

The access token is kept in memory and sent as a Bearer token by the shared
Axios client. Reloading the page clears the session and requires signing in
again. Do not store access tokens in local storage.

## Structure

- `src/components/` — reusable sidebar and top navigation.
- `src/layouts/` — shared application layout.
- `src/pages/` — dashboard, customer pages, login, and module placeholders.
- `src/services/` — shared Axios, authentication, dashboard, and customer APIs.
- `src/context/` — authentication session state.
- `src/assets/` — local assets.
- `public/` — static public assets.

Build for production with `npm run build`.
