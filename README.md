# Tela

A private, zero-server **Progressive Web App (PWA)** that turns everyday photos of your clothes into clean boutique-style catalog images, builds a personal 12-season color palette, generates balanced 3-layer outfits across all four seasons, and identifies high-impact wardrobe gaps.

## Privacy & Storage

- **No backend server, no accounts, no cloud database.**
- Every photo, garment tag, color palette, and saved outfit lives strictly inside your browser's `IndexedDB`.
- Selfies uploaded for color palette analysis are processed **in memory only** and discarded immediately after analysis.
- API keys (optional, **Bring Your Own Key** for Google Gemini, OpenAI, Anthropic Claude, or Mistral AI) are stored only in your browser's `localStorage`.
- Use **Settings & Backup → Export Backup (.zip)** to back up or transfer your closet between devices.

## Running Locally

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5173` URL in your browser.

### Scripts

- `npm run dev` — Start local development server
- `npm test` — Run Vitest unit test suite
- `npm run build` — Type-check and build the static production PWA into `dist/`
- `npm run preview` — Preview the production build locally

## Sharing With Friends & Family (Free Hosting)

Because Tela is a 100% static local-first app, everyone who opens the link gets their own completely private closet stored on their own device — zero server costs.

1. Push this repository to GitHub (your personal `Images/` folder is already listed in `.gitignore`).
2. Open **Repository → Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The included `.github/workflows/deploy-pages.yml` automatically builds and publishes the app.

Friends and family can open the link on desktop or phone and choose **Add to Home Screen** to install it like a native app.

## Cross-Device Sync (Bring Your Own Cloud)

Tela supports optional **$0-server cross-device sync** using your own cloud account so you can snap photos on your phone PWA and see the exact same closet on your laptop.

- **Incremental delta sync:** Only new or modified garments, WebP images, outfits, calendar plans, color palettes, and personal style weights are transferred.
- **Offline-first:** Local `IndexedDB` stays the fast cache. Offline edits are queued and automatically synced when you reconnect (last-write-wins with deletion tombstones).
- **Zero shared secrets:** Runs completely in the browser using Google Identity Services (Drive) and OAuth 2.0 + PKCE (OneDrive, Dropbox). **Never** add a client secret.
- **API keys stay local:** Your AI provider API keys (`AISettings`) are intentionally excluded from cloud sync and never leave the device where you entered them.
- **No Apple iCloud:** Apple does not expose a web API for third-party PWAs.

### 1. Create Free OAuth Client IDs (pick one or more)

Replace `https://<your-username>.github.io/<repo-name>/` with your actual GitHub Pages URL (or custom domain). Keep the trailing slash for redirect URIs.

#### Google Drive (`VITE_GOOGLE_CLIENT_ID`)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (free tier).
2. Under **APIs & Services → Library**, enable **Google Drive API**.
3. Under **OAuth consent screen**, select **External**, fill in app name/email, and add the scope `https://www.googleapis.com/auth/drive.appdata`. While in Testing mode, add your own Google account (and friends/family) under **Test users**.
4. Under **APIs & Services → Credentials → Create Credentials → OAuth client ID**, choose **Web application**.
5. Under **Authorized JavaScript origins**, add:
   - `http://localhost:5173`
   - `https://<your-username>.github.io`
6. Copy the generated **Client ID** (ends with `.apps.googleusercontent.com`). Do **not** copy the client secret.

#### Microsoft OneDrive (`VITE_ONEDRIVE_CLIENT_ID`)
> **Note for personal Microsoft accounts:** Microsoft deprecated registering apps outside of a directory. If you see a message saying *"The ability to create applications outside of a directory has been deprecated"*, sign up for a free Azure account (creates a free Entra ID directory) or use Dropbox / Google Drive instead.

1. Go to [Microsoft Entra ID / Azure App Registrations](https://entra.microsoft.com/) and click **New registration**.
2. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.
3. Under **Redirect URI**, select **Single-page application (SPA)** and add:
   - `http://localhost:5173/`
   - `http://localhost:4173/` (for `npm run preview`)
   - `https://<your-username>.github.io/<repo-name>/`
4. Under **API permissions → Add a permission → Microsoft Graph → Delegated permissions**, add `Files.ReadWrite.AppFolder`, `offline_access`, and `User.Read`.
5. Copy the **Application (client) ID** from the Overview page.

#### Dropbox (`VITE_DROPBOX_CLIENT_ID`)
1. Go to the [Dropbox App Console](https://www.dropbox.com/developers/apps) and click **Create app**.
2. Choose **Scoped access** → **App folder** (isolates data to `Apps/Wardrobe Studio`).
3. Under the **Permissions** tab, enable `files.content.read`, `files.content.write`, and `account_info.read`, then click **Submit**.
4. Under the **Settings** tab, add **Redirect URIs**:
   - `http://localhost:5173/`
   - `https://<your-username>.github.io/<repo-name>/`
5. Copy the **App key** (this is your public Client ID — never use the App secret).

### 2. Configure Locally

Copy `.env.example` to `.env.local` (already gitignored by `*.local`) and paste whichever Client IDs you want to enable:

```bash
cp .env.example .env.local
```

```env
VITE_GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
VITE_ONEDRIVE_CLIENT_ID=your-azure-application-client-id
VITE_DROPBOX_CLIENT_ID=your-dropbox-app-key
```

Restart `npm run dev` so Vite picks up the new variables, then open **Settings → Cloud Sync** in the app.

### 3. Configure for GitHub Pages

1. Open your GitHub repository → **Settings → Secrets and variables → Actions**.
2. Add repository secrets matching the variable names you use:
   - `VITE_GOOGLE_CLIENT_ID`
   - `VITE_ONEDRIVE_CLIENT_ID`
   - `VITE_DROPBOX_CLIENT_ID`
3. Re-run or push to `main`. `.github/workflows/deploy-pages.yml` automatically injects them during `npm run build`.

## Features

- **Hybrid Photo-to-Catalog Pipeline:** Fast offline Canvas 2D studio framing, uniform `#F2ECE3` flood-fill background normalizer/cutout (`studioCanvas.ts` & `transparentCutout.ts`), and dominant color extraction, **Instant Import** mode for 100+ items, **Rotate 90°**, **Copy Flat-Lay Prompt**, and **Upload Flat-Lay** (plus optional Gemini/OpenAI AI Flat-Lay for messy backgrounds).
- **3-Layer Wardrobe Taxonomy:** L1 *T-Shirts & Tops*, L1 *Shirts & Blouses*, L2 *Sweaters, Blazers & Vests*, L3 *Jackets & Coats*, plus *Pants*, *Shorts & Skirts*, *Dresses*, *Shoes*, *Bags*, and *Accessories* (no sizes, visual-only condition).
- **12-Season Personal Color Palette Studio:** Expanded 16 best colors + 9 core neutrals (including denim/indigo tones) + 5 avoid colors, live CIEDE2000 harmony badges, and 3–5 photo AI analysis.
- **Outfits & Styling Studio:** 4-season suggestions, Editorial Lookbook Outfit Board (separate L3/L2/L1/Bottom/Shoes/Bag/Accessory slots), proportion/texture/color scoring, baggy-on-baggy guard, PNG lookbook export, and optional AI Stylist coaching.
- **Wardrobe Gap Analysis:** All-Year & seasonal Top 8 missing pieces prioritizing missing Core Neutrals first, showing `+X new outfits unlocked`, compatible closet thumbnails, wishlist tracking, and optional AI shopping briefs.
