# Order app — Quick Publish Guide (Phone Friendly)

Your Firebase keys (`order-app-7dba7`), 1-tap Google Sign-In, and authorized accounts (`milinbhade1214@gmail.com` and `narayanbhade68@gmail.com`) are already configured inside this folder.

## Publish Firestore Rules (required for customer address + driver links)
1. Open https://console.firebase.google.com/project/order-app-7dba7/firestore/rules
2. Paste the contents of `firestore.rules` from this folder → **Publish**.
3. Without this step, customer `?address=` forms and temp driver `?pass=` links cannot write to Firebase.

## Publish to GitHub Pages (Free HTTPS)
1. Unzip `order-app-ready.zip` on your phone.
2. Open https://github.com/new in Chrome (signed in as `Milinbhade1214`).
3. Repository name: `order-app` → keep it **Public** → tap **Create repository**.
4. Tap **uploading an existing file** → select all files inside the unzipped `order-app` folder (`index.html`, `firebase-config.js`, `manifest.webmanifest`, `icon.svg`, `sw.js`) → tap **Commit changes**.
5. Tap **Settings → Pages** → under **Branch**, choose **main** and **/ (root)** → tap **Save**.
6. Wait 1–2 minutes, then open the live site in Chrome and tap Chrome menu (`⋮`) → **Add to Home screen / Install app**.

## Live site (use this for customer links)
**https://tribhuvan-fruits.pages.dev/**

GitHub Pages (`milinbhade1214.github.io/order-app`) is **not** active — customer track/rate/address links must use the Cloudflare URL above (or whatever origin you have open when you tap Notify / Feedback in the desk).

Redeploy: `npx wrangler pages deploy . --project-name tribhuvan-fruits --commit-dirty=true`
