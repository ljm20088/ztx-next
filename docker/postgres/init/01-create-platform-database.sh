#!/bin/sh
set -eu

PLATFORM_DATABASE="${ZTX_PLATFORM_POSTGRES_DB:-ztx_platform}"

if [ "$PLATFORM_DATABASE" = "$POSTGRES_DB" ]; then
  echo "平台控制面数据库不能与业务数据库同名" >&2
  exit 1
fi

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=ON_ERROR_STOP=1 \
  --set=platform_database="$PLATFORM_DATABASE" <<'SQL'
SELECT format('CREATE DATABASE %I OWNER %I', :'platform_database', current_user)
WHERE NOT EXISTS (
    SELECT 1 FROM pg_database WHERE datname = :'platform_database'
)\gexec
SQL
