#!/bin/bash
# Gives each service its own database and login role (ADR 0008).
# The password is the service's name. This is for local development only.
# Postgres runs this once, when its volume is first created.
set -euo pipefail

for service in orders payments catalog; do
  psql --set=ON_ERROR_STOP=1 --username=postgres --set=service="$service" <<'SQL'
CREATE ROLE :"service" LOGIN PASSWORD :'service';
CREATE DATABASE :"service" OWNER :"service";
REVOKE CONNECT ON DATABASE :"service" FROM PUBLIC;
SQL
done

# By default, every role can also connect to these.
psql --set=ON_ERROR_STOP=1 --username=postgres <<'SQL'
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
SQL
