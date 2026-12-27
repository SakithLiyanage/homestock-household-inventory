# Deployment

## 1. MongoDB Atlas

1. Create a database user that can only read and write the `homestock` database.
2. In **Network Access**, allow only your server's outgoing addresses.
3. Put the connection string in the server's environment as `MONGODB_URI`, with `/homestock` as the database name. It never goes into the mobile app.

Collections and indexes are created when the server starts.

If the server says that the database refused the connection, its internet address is not in the list. Home internet addresses change, often after
a restart of the router, so a server running at home may need its address added again. A hosted server with a fixed address does not have this problem.

## 2. API server

Any host that runs Node 22 or newer and keeps the process alive works (Render, Railway, Fly.io, a VPS). Run these from the repository root, because the
server also uses `shared/`:

| | |
|---|---|
| Build | `npm --prefix server ci --include=dev && npm --prefix server run build` |
| Start | `npm --prefix server start` |
| Health check | `GET /health` |

### On Vercel (free plan, no server to keep running)

`server/vercel.json` holds the settings; the server runs in Mumbai (`bom1`).

1. Import the repository in Vercel and set **Root Directory** to `server`. Leave "Include files outside the root directory" on: the server uses `shared/`.
2. Add these variables for Production: `NODE_ENV=production`, `TRUST_PROXY=1`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `CRON_SECRET`.
3. In Atlas, Network Access must allow `0.0.0.0/0`, because the free plan has no fixed address. The database password is then the only lock: use a long random one that is not used anywhere else.

What is different from a normal server:

- Several copies may run at once and pause between requests. Live events (`liveEvents`) and login limits (`rateLimits`) therefore go through the database, and work after a response is registered with `waitUntil`.
- The expiry digest runs once a day, between 07:30 and 08:30 in Sri Lanka. Opening the notifications also catches up.
- Live connections end after 5 minutes at most; the app reconnects and syncs by itself.
- Uploads are limited to 4.5 MB. The app shrinks photos well below that.
- An open app keeps a copy running, which counts towards the free monthly allowance. Vercel pauses the server when that is used up. The free plan is for personal use only.

### Server environment

| Variable | Needed | Meaning |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `MONGODB_URI` | yes | Atlas connection string |
| `JWT_ACCESS_SECRET` | yes | 32 or more random characters. `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `PORT` | host sets it | default 4000 |
| `TRUST_PROXY` | yes on most hosts | the number of proxies in front of the server, otherwise rate limits treat everyone as one visitor. The request log shows it as `hops` |
| `SMTP_URL`, `MAIL_FROM` | for password reset | without them, reset emails cannot be sent |
| `CLOUDINARY_URL` | no | keeps photos in Cloudinary. Without it they are kept in the database: about 3,000 photos fill a free Atlas cluster |
| `CRON_SECRET` | only on Vercel | at least 16 letters and numbers; protects `GET /internal/digest` |
| `UPLOAD_DIR` | no | a folder for photos instead. Only for a server with a disk of its own; many hosts erase files on every restart |
| `EXPO_ACCESS_TOKEN` | no | only if enhanced push security is on in Expo |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS` | no | 15 and 60 |
| `CORS_ORIGINS` | no | only for browsers; the mobile app does not need it |

Run one instance. For several, Socket.IO needs a shared adapter such as Redis; without it, phones connected to another instance update only on their next check.

## 3. Mobile app

The app has one setting, read while building: `EXPO_PUBLIC_API_URL`, the https address of the API. It is visible inside the app, so never put a secret in a
variable that starts with `EXPO_PUBLIC_`.

### With EAS (needed for the Play Store and for iOS)

```
npm install -g eas-cli
eas login
eas init                                   # adds the project id, which push messages also need
eas env:create --name EXPO_PUBLIC_API_URL --value https://api.your-domain.com --environment production --visibility plaintext
eas build -p android --profile production  # or: -p ios
```

EAS creates and keeps the signing key. For `--profile preview` (an APK to try on a phone), create the same variable in the `preview` environment.

### On this Windows computer

```
$env:EXPO_PUBLIC_API_URL = "https://api.your-domain.com"
npm run build:android -- -Release
```

This APK is signed with the public debug key. Use it for testing only.

To try the app on a phone before the server is online, use `npm run build:android -- -Lan`. That APK uses the server on this computer, so the phone must
be on the same Wi-Fi and `npm run server` must be running. Build it again if this computer's network address changes.

## 4. Push messages (optional)

Expiry reminders work without this. For low-stock, budget and family messages while the app is closed: run `eas init`, create a Firebase project, add
`google-services.json` as `android.googleServicesFile` in `app.json`, and upload the FCM V1 key with `eas credentials`.

## Before the first real users

- [ ] Change any password that was ever shared in a chat, email or screenshot.
- [ ] Atlas network access is limited and backups are on.
- [ ] A password-reset email really arrives.
- [ ] A photo is still there after a new deploy.
- [ ] Sinhala and Tamil texts are checked by native speakers (`src/i18n/strings.ts`).
- [ ] A privacy policy is published; the Play Store requires one because of the camera and accounts.
