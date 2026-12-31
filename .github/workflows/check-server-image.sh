#!/usr/bin/env bash
# Starts the server's image like Fly does, against a throwaway Postgres with an encrypted connection.
# It never contacts Supabase: the server does that only when somebody logs in.
# Usage: POSTGRES_CONTAINER=<id> bash check-server-image.sh <image>
set -euo pipefail

image=$1
password=ci-password
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fail() {
  echo "FAILED: $1" >&2
  exit 1
}

# refuses <text> <docker run arguments...>: it must end with an error that contains the text, and
# show no password.
refuses() {
  local text=$1 output
  shift
  if output=$(timeout 90 docker run --rm --network host "$@" 2>&1); then
    echo "$output"
    fail "it should have refused: $text"
  fi
  echo "$output"
  [[ $output == *"$text"* ]] || fail "it did not say: $text"
  [[ $output != *"$password"* ]] || fail "it showed the password"
}

sql() {
  docker exec -i -u postgres "$POSTGRES_CONTAINER" psql -U postgres -d clash_test -qAt \
    -v ON_ERROR_STOP=1 "$@"
}

echo "== Nothing in the image that does not belong there, and no root"
docker run --rm "$image" sh -c '
  test "$(id -u)" != 0 || { echo "It runs as root"; exit 1; }
  cd /app
  test "$(ls apps)" = server || { echo "Other apps are in it"; exit 1; }
  found=$(find . -name node_modules -prune -o \( -name "*.jsonl" -o -name ".env*" \
    -o -name "*.test.ts" -o -name "dev*.ts" \) -print)
  test -z "$found" || { echo "These are in it: $found"; exit 1; }
' || fail "the contents of the image"

echo "== Without settings"
for name in DATABASE_URL DATABASE_CA_CERT SUPABASE_URL SUPABASE_SECRET_KEY; do
  refuses "$name is missing" "$image" >/dev/null
done

echo "== A Postgres with its own certificate authority, like Supabase's"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=CI authority" \
  -keyout "$work/ca.key" -out "$work/ca.crt" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" \
  -keyout "$work/server.key" -out "$work/server.csr" 2>/dev/null
echo "subjectAltName=DNS:localhost" >"$work/names"
openssl x509 -req -days 2 -in "$work/server.csr" -extfile "$work/names" \
  -CA "$work/ca.crt" -CAkey "$work/ca.key" -CAcreateserial -out "$work/server.crt" 2>/dev/null
for file in server.key server.crt; do
  docker exec -i -u postgres "$POSTGRES_CONTAINER" \
    sh -c "umask 077; cat >\"\$PGDATA/$file\"" <"$work/$file"
done
sql -c "alter system set ssl = on" -c "select pg_reload_conf()" >/dev/null
for _ in {1..20}; do
  [[ $(sql -c "show ssl") == on ]] && break
  sleep 0.5
done
[[ $(sql -c "show ssl") == on ]] || fail "Postgres did not turn on encryption"
sql <packages/db/src/test-supabase.sql

cat >"$work/settings" <<SETTINGS
DATABASE_URL=postgresql://postgres:$password@localhost:5432/clash_test
DATABASE_CA_CERT=$(base64 -w0 "$work/ca.crt")
SUPABASE_URL=https://supabase.invalid
SUPABASE_SECRET_KEY=sb_secret_only_for_ci
SETTINGS
# Later values replace earlier ones.
run=(--env-file "$work/settings")

echo "== Before the migrations"
refuses "The database is not up to date" "${run[@]}" "$image"

# The same command as in a deploy.
release=$(sed -n 's/^release_command = "\(.*\)"$/\1/p' apps/server/fly.toml)
[[ -n $release ]] || fail "fly.toml has no release_command"
read -ra release <<<"$release"

echo "== A release that fails"
refuses "28P01" "${run[@]}" \
  -e "DATABASE_URL=postgresql://postgres:$password-wrong@localhost:5432/clash_test" \
  "$image" "${release[@]}"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Somebody else" \
  -keyout "$work/other.key" -out "$work/other.crt" 2>/dev/null
refuses "VERIFY" "${run[@]}" -e "DATABASE_CA_CERT=$(base64 -w0 "$work/other.crt")" \
  "$image" "${release[@]}"
[[ $(sql -c "select to_regclass('public.profiles') is null") == t ]] ||
  fail "a failed release changed the database"

echo "== The release, twice"
for _ in 1 2; do
  docker run --rm --network host "${run[@]}" "$image" "${release[@]}"
done
expected=$(grep -c '"tag"' packages/db/migrations/meta/_journal.json)
[[ $(sql -c "select count(*) from drizzle.__drizzle_migrations") == "$expected" ]] ||
  fail "not every migration was applied once"

echo "== Start"
docker run -d --name clash-server --network host "${run[@]}" "$image" >/dev/null
health=""
for _ in {1..60}; do
  health=$(curl -fs http://localhost:2567/health || true)
  [[ -n $health ]] && break
  sleep 0.5
done
docker logs clash-server 2>&1
[[ $health == '{"status":"ok"}' ]] || fail "/health answered: $health"

echo "== Stop"
started=$SECONDS
docker stop -t 30 clash-server >/dev/null
seconds=$((SECONDS - started))
output=$(docker logs clash-server 2>&1)
echo "$output"
[[ $output == *"The server has stopped."* ]] || fail "it did not stop cleanly"
[[ $(docker inspect -f '{{.State.ExitCode}}' clash-server) == 0 ]] || fail "it stopped with an error"
[[ $output != *"$password"* ]] || fail "it showed the password"
((seconds < 10)) || fail "it took $seconds seconds to stop without any match"

echo "The image works."
