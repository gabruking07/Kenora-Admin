# KenoraTech Admin

KenoraTech Admin is an independent Apps & Games Control Center. It does not share authentication, database collections, deployment, or routes with `kenoratech.com/admin`. The registry starts with Arrows (`com.arrows.puzzle`); future apps are registered only when an integration exists.

## Layout

```text
client/               React + TypeScript + Vite control center
server/               Express + TypeScript + MongoDB central API
shared/contracts/     Application integration contracts
docs/                 Architecture, security, deployment and operations guides
secret/               Ignored local environment files
```

The separate Arrows project at `D:\Download\Arrow\Testing V2\arrows` contains its own `server/`. Both APIs connect to the same MongoDB deployment and database named `arrows_prod`; configure Admin's `MONGODB_URI` for the same cluster Arrows uses. Admin stores its own `admin_*` collections and sends game operations to Arrows through signed API requests. Keep the code repositories and API service credentials separate.

## Local development

Requirements: Node.js 22+, npm, and a transaction-capable MongoDB replica set for Arrows economy operations.

1. Copy `secret/.env.example` to `secret/admin.env`, set `MONGODB_URI` to the same `arrows_prod` MongoDB deployment as Arrows, and replace sample secrets, including independent `SESSION_SECRET` and `ENCRYPTION_KEY` values.
2. Copy Arrows `server/.env.example` to `server/secret/arrows.env` in the separate Arrows project.
3. Put the same `ARROWS_SERVICE_SECRET` in both services. Leave `ARROWS_API_URL` empty until the Arrows API is running.
4. From this folder run `npm install` and `npm run dev`.
5. In the Arrows folder run `npm install --prefix server`, then `npm run dev --prefix server`.
6. Run `npm run bootstrap:admin` once with bootstrap values in the private central environment. Remove those values afterward and enable MFA.

Central web: `http://localhost:5173` · central API: `http://localhost:4000/health` · Arrows API: `http://localhost:4100/health`.

## Production commands

```sh
npm install
npm run build
npm run start --workspace server
npm run preview --workspace client
```

See [deployment](docs/DEPLOYMENT.md) before configuring hosting or DNS. No service, domain, or DNS was purchased or changed here.

## Current status

Implemented surfaces include administrator sign-in/TOTP MFA, application registry, append-only audit records, signed Arrows requests, pseudonymous guest registration, player moderation, wallet adjustments, cosmetics, redeem codes, remote configuration, verified purchase records, administrator listing, audit logs, security, settings, and search. Super Admins can manage supported Arrows and SMTP settings from Settings; secret values stay masked. Google Play billing credentials are stored encrypted by the Arrows API. Data without a source is shown as unavailable.

Production use still needs configured MongoDB replica sets, HTTPS, secrets, signed Arrows connection, a bootstrapped Super Admin with MFA, and Play credentials. Administrator invitations and password resets issue one-use links for secure manual sharing; SMTP delivery, Firebase messaging, AdMob reporting, full economy migration, and several game modules remain unconnected. See [Arrows integration](docs/ARROWS-INTEGRATION.md).
