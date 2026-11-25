#!/bin/sh
# Runs once when the Postgres volume is first initialised (docker-entrypoint-initdb.d).
# Creates the runtime role used by the API and worker: not a superuser and NOBYPASSRLS, so PostgreSQL
# row-level security is enforced. Migrations keep running as the owner role ($POSTGRES_USER).
set -eu
psql -v ON_ERROR_STOP=1 -v app_pw="$APP_DB_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE ROLE petcare_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'app_pw';
GRANT CONNECT ON DATABASE petcare TO petcare_app;
GRANT USAGE ON SCHEMA public TO petcare_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO petcare_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO petcare_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO petcare_app;
EOSQL
