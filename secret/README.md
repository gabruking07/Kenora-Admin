# Local secrets

Copy `.env.example` in this folder to `admin.env` for local development. Copy the Arrows server's `server/.env.example` to `server/secret/arrows.env` in the separate Arrows project. Local secret files are ignored by Git. Never store production secrets here; use the hosting provider's encrypted environment settings.
