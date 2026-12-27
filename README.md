# Closet Mate

> Your wardrobe. Your data.

Closet Mate is a privacy-first digital wardrobe for organizing clothes, creating outfits, and planning what to wear. Your wardrobe can run entirely on your own server or device with no account, ads, or tracking required.

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)

Created by **Sagar Katwal**.

---

## Download apps

Get the latest builds from [GitHub Releases](https://github.com/sagarxettri000/closet-mate/releases/latest):

- **Windows installer:** [`Closet-Mate-Setup-0.6.5.exe`](https://github.com/sagarxettri000/closet-mate/releases/download/v0.6.5/Closet-Mate-Setup-0.6.5.exe)
- **Windows portable:** [`Closet-Mate-Portable-0.6.5.exe`](https://github.com/sagarxettri000/closet-mate/releases/download/v0.6.5/Closet-Mate-Portable-0.6.5.exe) (no install needed)
- **Android APK:** [`Closet-Mate-Android-0.6.5.apk`](https://github.com/sagarxettri000/closet-mate/releases/download/v0.6.5/Closet-Mate-Android-0.6.5.apk)

**Windows app:** Runs the full Closet Mate server on your PC and opens it in its own window. Data is stored in `%APPDATA%/Closet Mate/data`. The local server listens on port `3737` (or the next free port if that one is busy). Windows SmartScreen may warn because the build is not code-signed. Choose "More info" then "Run anyway".

**Android app (offline, standalone):** Works on its own on your phone. No PC, server, account, or internet connection is needed. Save clothes with photos (choose from the gallery or take a photo with the camera button), create outfits, mark outfits as worn, and add your own categories. Photos get their background removed automatically by on-device AI, and you can turn that off in Profile > Photos. All data stays on your phone. The APK is debug-signed for direct install; allow installation from unknown sources on your phone. Uninstall any older Android version first because each build has a new signing key.

---

## Significant News

**`v0.6.0` Weather Forcasting - October 5, 2026**

You can see an overview of the weather forecast for your area when you're scheduling out your outfits. Want to know more about a specific important date? Tap on the weather preview label on the calendar day card and you'll see more detail about the weather forecast for that day!

**`v0.4.0` Wardrobe Sharing - June 13, 2026**

You can now share your Closet Mate wardrobe with your friends, or for the stylists out there, you may now use this tool to manage your client's wardrobes!

To share your wardrobe, navigate to your profile (either through the hamburger menu on mobile, or the navbar on desktop), click on "Wardrobe Sharing", then click "Create Invite Link", copy the link and send it to your friend. Have them do the same if you would like to share both ways.

Or from the same wardrobe sharing page, if you would like grant someone else permissions to manage your wardrobe then select the permission drop down and choose "Can edit", copy the invite link, and send it to your stylist friends.

#### Release

- `v0.6.5 - December 27, 2026`: Camera button in the Android app: take a clothing photo with the phone camera right from the Add item form, next to the gallery button; new photos still get automatic on-device background removal
- `v0.6.4 - December 27, 2026`: Automatic on-device background removal is back in the offline Android app (works without internet), with a toggle in Profile > Photos; larger APK because the AI model is inside the app
- `v0.6.3 - December 26, 2026`: Android reliability fixes: filter and search reset after adding an item, photo processing save/cancel race fixed, double-tap protection, better keyboard and landscape layout, visible navigation bar buttons
- `v0.6.2 - December 26, 2026`: Offline standalone Android app with wardrobe data stored on the phone, plus updated Windows desktop builds
- `v0.6.1 - December 20, 2026`: Fixed untranslated garment colors, expanded Danish translations, and CI runner pin
- `v0.6.0 - October 5, 2026`: Weather forecast info for outfit scheduling, Danish language support, and bug fixes
- `v0.5.1 - September 10, 2026`: Save confirmations, Camera option for garment photo upload, and outfit builder fix
- `v0.5.0 - June 26, 2026`: Added garment color combination support, washing details, acquisition date, archival, and cloning
- `v0.4.1 - June 15, 2026`: Fixed disable register functionality
- `v0.4.0 - June 13, 2026`: Added wardrobe sharing from one user to another with either view only or edit permissions

For full details refer to the [CHANGELOG](CHANGELOG.md).

---

## Quick start

```bash
docker run -d \
  -p 3000:3000 \
  -v closet-mate-data:/app/data \
  closet-mate:latest
```

Open [http://localhost:3000](http://localhost:3000). No account is required by default.

---

## Screenshots

Fresh Closet Mate interface previews:

| Wardrobe (Desktop) | Outfit Studio (Desktop) |
| --- | --- |
| ![Closet Mate wardrobe](public/assets/screenshots/closet-mate-desktop.png) | ![Closet Mate outfit studio](public/assets/screenshots/closet-mate-outfits.png) |

| Profile (Desktop) | Wardrobe (Mobile) |
| --- | --- |
| ![Closet Mate profile](public/assets/screenshots/closet-mate-profile.png) | ![Closet Mate mobile wardrobe](public/assets/screenshots/closet-mate-mobile.png) |

---

## Features

- **Garment catalog** - name, category, brand, size, colors, notes, photo
- **Customizable categories** - custom category support with filtering and input suggestion as you type
- **Outfit builder** - combine garments into saved looks with the Clueless inspired outfit builder
- **Outfit Scheduling** - schedule out multiple outfits for given days through the week and get a view of what you've worn
- **Weather Forecasting** - see weather forecasts while scheduling outfits for your important upcoming days
- **Image Background Removal** - Images automatically have their backgrounds removed and optimized WebP upon upload
- **Offline-ready PWA** - install to home screen, works without internet
- **Optional auth** - run open for personal use or enable JWT accounts for multi-user
- **S3 or local storage** - local disk by default, swap to any S3-compatible provider
- **SQLite or PostgreSQL** - SQLite by default, PostgreSQL for scale
- **Multi-language** - UI available in English, Italian, French, Russian, German, Spanish, and Danish

#### Performance

Closet Mate is now more performant, making more efficient use of your existing hardware!

We've [refactored the server](https://github.com/Sagar Katwal/closet-mate/pull/79) resulting in nearly a 2x throughput increase, almost half the latency, and the lighthouse speed score has gone from [68/100](https://storage.googleapis.com/lighthouse-infrastructure.appspot.com/reports/1779424001828-3096.report.html) to [99/100](https://storage.googleapis.com/lighthouse-infrastructure.appspot.com/reports/1779843850519-27579.report.html).

| Metric       | Before       | After        | Change      |
| ------------ | ------------ | ------------ | ----------- |
| Requests/sec | 1,188.10     | 2,091.64     | **+76.05%** |
| Latency avg  | 7.90 ms      | 4.24 ms      | **–46.33%** |
| Latency p50  | 7.00 ms      | 4.00 ms      | **–42.86%** |
| Latency p99  | 18.00 ms     | 11.00 ms     | **–38.89%** |
| Throughput   | 26.39 MB/sec | 44.30 MB/sec | **+67.87%** |

---

## Self-hosting

Closet Mate requires just one, easy to deploy and host docker container! It defaults to sqlite, and local filestorage so you don't need to worry about the headache of hosting and maintaining a postgres db and redis instance.

### Docker (recommended)

```bash
# SQLite + local storage (simplest)
docker run -d \
  -p 3000:3000 \
  -v librecloset_data:/app/data \
  ghcr.io/lazztech/closet-mate
```

### docker-compose

```yaml
services:
  closet-mate:
    image: ghcr.io/lazztech/closet-mate
    ports:
      - '3000:3000'
    volumes:
      - librecloset_data:/app/data
    environment:
      AUTH_ENABLED: 'false'
      PWA_ENABLED: 'true'
      DATA_PATH: /app/data
    restart: unless-stopped

volumes:
  librecloset_data:
```

### Build from source

```bash
git clone https://github.com/sagarxettri000/closet-mate
cd closet-mate
npm install
npm run start:prod
```

---

## Configuration

The app uses safe built-in defaults. Store local overrides in `.env.local` (ignored by Git), or pass environment variables to Docker. Configure a unique `ACCESS_TOKEN_SECRET` of at least 32 characters whenever `AUTH_ENABLED=true`. Web push stays disabled until both VAPID keys are configured.

| Variable                           | Description                                    | Default        | Example                                                                                   |
| ---------------------------------- | ---------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| `APP_NAME`                         | Display name shown in the UI and navbar        | `Closet Mate`  | `My awesome Closet manager`                                                               |
| `DATA_PATH`                        | Directory for SQLite DB and uploaded files     | `./data`       | `./closet-mate-data`                                                                     |
| `AUTH_ENABLED`                     | Enable JWT user accounts and login             | `false`        | `true`                                                                                    |
| `DISABLE_REGISTRATION`             | Disallows user sign ups when true              | `false`        | `true`                                                                                    |
| `PWA_ENABLED`                      | Enable service worker and PWA install prompt   | `false`        | `true`                                                                                    |
| `WEATHER_CACHE_TTL_MS`             | How long Open-Meteo forecasts are cached (ms)  | `1800000`      | `3600000`                                                                                 |
| `ACCESS_TOKEN_SECRET`              | Required JWT signing secret when auth is enabled | -            | Generate with `openssl rand -base64 60`                                                   |
| `DATABASE_TYPE`                    | `sqlite` or `postgres`                         | `sqlite`       | `postgres`                                                                                |
| `DATABASE_HOST`                    | Postgres host                                  | -              | `192.168.10.5`                                                                            |
| `DATABASE_PORT`                    | Postgres port                                  | `5432`         | `9867`                                                                                    |
| `DATABASE_USER`                    | Postgres user                                  | -              | `postgres`                                                                                |
| `DATABASE_PASS`                    | Postgres password                              | -              | `7yfhcn2349cr32f`                                                                         |
| `DATABASE_SCHEMA`                  | Postgres schema                                | `postgres`     | `closet-mate-schema`                                                                     |
| `DATABASE_SSL`                     | Use SSL for Postgres                           | `false`        | `true`                                                                                    |
| `FILE_STORAGE_TYPE`                | `local` or `object` (S3)                       | `local`        | `object`                                                                                  |
| `OBJECT_STORAGE_ACCESS_KEY_ID`     | S3 access key                                  | -              | `AKIAIOSFODNN7EXAMPLE`                                                                    |
| `OBJECT_STORAGE_SECRET_ACCESS_KEY` | S3 secret key                                  | -              | `wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`                                                |
| `OBJECT_STORAGE_ENDPOINT`          | S3-compatible endpoint URL                     | -              | `https://s3.example.com:8443`                                                             |
| `OBJECT_STORAGE_REGION`            | S3 region                                      | `us-east-1`    | `us-west-1`                                                                               |
| `OBJECT_STORAGE_BUCKET_NAME`       | S3 bucket name                                 | `closet-mate` | `my-awesome-closet-manager-bucket`                                                        |
| `EMAIL_FROM_ADDRESS`               | From address for password reset emails         | -              | `ClosetMate@example.com`                                                                 |
| `EMAIL_TRANSPORT`                  | `gmail` or `mailgun`                           | `gmail`        | `mailgun`                                                                                 |
| `EMAIL_API_KEY`                    | Mailgun API key                                | -              | `fyhn2437cryb248cbrdc32`                                                                  |
| `PUBLIC_VAPID_KEY`                 | Optional web push public key                   | -              | Generated by `npx web-push generate-vapid-keys`                                           |
| `PRIVATE_VAPID_KEY`                | Optional web push private key                  | -              | Generated by `npx web-push generate-vapid-keys`                                           |

Generate JWT secret:

```bash
openssl rand -base64 60
```

Generate VAPID keys:

```bash
npx web-push generate-vapid-keys
```

---

## Development

### Prerequisites

- Node (see `.nvmrc`) - install via [nvm](https://github.com/nvm-sh/nvm)
- Docker (optional, for Postgres testing)

```bash
nvm install && nvm use
npm install
npm run start:dev
```

### Scripts

```bash
npm run start:dev       # watch mode
npm run start:prod      # production
npm run test            # unit tests
npm run test:e2e        # Playwright end-to-end
npm run test:cov        # coverage
npm run precommit       # lint + test + lighthouse (run before committing)
```

### Migrations

```bash
# SQLite (build first due to config differences)
npm run build
npx mikro-orm migration:create --config mikro-orm.sqlite.cli-config.ts

# PostgreSQL
npx mikro-orm migration:create --config mikro-orm.postgres.cli-config.ts
```

### Docker build

```bash
# Build image
docker build --no-cache -f docker/Dockerfile . -t closet-mate:latest

# Cross-compile for linux/amd64 (e.g. building on Apple Silicon for a VPS)
docker buildx build --platform linux/amd64 --no-cache -f docker/Dockerfile . -t closet-mate:latest
```

---

## Deployment recommendations

For most self-hosters: deploy to a VPS via [Coolify](https://coolify.io/) or Portainer using the docker-compose above with SQLite + local storage. SQLite handles thousands of users without issue - see [DjangoCon 2023: Use SQLite in Production](https://youtu.be/yTicYJDT1zE).

If you need horizontal scaling later, switch to S3-compatible storage and add [Litestream](https://litestream.io/) for streaming SQLite backups before considering a PostgreSQL migration.

---

## Contributing

PRs and issues are welcome. This project is licensed under AGPL-3.0 - contributions must be compatible with that license.

---

## License

[GNU AGPL-3.0](LICENSE)

---

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=Sagar Katwal/closet-mate&type=date&legend=top-left)](https://www.star-history.com/?repos=Sagar Katwal%2Fcloset-mate&type=date&legend=top-left)
