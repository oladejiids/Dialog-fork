# Backend (Gin + GORM)

- Default DB: SQLite at ./data/app.db (override with DATABASE_URL)
- Start server: go run ./cmd or go run .
- Env:
  - DATABASE_URL: postgres://... or sqlite://data/app.db
  - PORT: 8080

This is a scaffold matching docs/openapi.yaml with stub handlers returning 501 Not Implemented where logic is pending.