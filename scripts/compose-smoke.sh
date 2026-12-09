#!/usr/bin/env bash
set -euo pipefail

BASE_URL="http://127.0.0.1:8081"
ORIGIN="http://localhost:8081"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

fail() { echo "SMOKE TEST FAILED: $*" >&2; exit 1; }

wait_for_url() {
  local url="$1" output="$2"
  for attempt in $(seq 1 60); do
    if curl --fail --silent --show-error --max-time 3 "$url" -o "$output" 2>/dev/null; then return 0; fi
    sleep 1
  done
  docker compose ps >&2 || true
  docker compose logs --no-color frontend backend >&2 || true
  fail "service did not become ready: $url"
}

expect_status() {
  local expected="$1" output="$2"
  shift 2
  local actual
  actual="$(curl --silent --show-error --output "$output" --write-out '%{http_code}' "$@")" || fail "curl request failed: $*"
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected HTTP $expected, got $actual for: $*" >&2
    cat "$output" >&2 || true
    exit 1
  fi
}

post_json() {
  local url="$1" cookie_jar="$2" csrf="$3" body="$4" output="$5"
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H "Origin: $ORIGIN" -H 'Content-Type: application/json' -H "X-CSRF-Token: $csrf" \
    --data-binary "$body" "$url" -o "$output" || { cat "$output" >&2 2>/dev/null || true; fail "POST $url failed"; }
}

put_json() {
  local url="$1" cookie_jar="$2" csrf="$3" body="$4" output="$5"
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -X PUT -H "Origin: $ORIGIN" -H 'Content-Type: application/json' -H "X-CSRF-Token: $csrf" \
    --data-binary "$body" "$url" -o "$output" || { cat "$output" >&2 2>/dev/null || true; fail "PUT $url failed"; }
}

login() {
  local email="$1" password="$2" cookie_jar="$3"
  local payload
  payload="$(jq -cn --arg email "$email" --arg password "$password" '{email:$email,password:$password}')"
  curl --fail --silent --show-error --cookie-jar "$cookie_jar" -H "Origin: $ORIGIN" \
    -H 'Content-Type: application/json' --data-binary "$payload" "$BASE_URL/api/v1/auth/login" >/dev/null \
    || fail "login failed for $email"
  curl --fail --silent --show-error --cookie "$cookie_jar" "$BASE_URL/api/v1/auth/me" | jq -e --arg email "$email" '.data.user.email == $email' >/dev/null \
    || fail "session restoration failed for $email"
  curl --fail --silent --show-error --cookie "$cookie_jar" "$BASE_URL/api/v1/auth/csrf" | jq -er '.data.csrfToken' > "$TMP_DIR/csrf-$(basename "$cookie_jar").txt"
}

create_privileged_user() {
  local role="$1" email="$2" full_name="$3" password="$4"
  CAMPUS_CREATE_USER_ROLE="$role" CAMPUS_CREATE_USER_EMAIL="$email" \
  CAMPUS_CREATE_USER_FULL_NAME="$full_name" CAMPUS_CREATE_USER_PASSWORD="$password" \
    docker compose exec -T -e CAMPUS_CREATE_USER_ROLE -e CAMPUS_CREATE_USER_EMAIL \
      -e CAMPUS_CREATE_USER_FULL_NAME -e CAMPUS_CREATE_USER_PASSWORD backend /app/create-user >/dev/null
}

echo 'Waiting for frontend and same-origin API proxy...'
wait_for_url "$BASE_URL/" "$TMP_DIR/index.html"
grep -q '<title>CAMPUS' "$TMP_DIR/index.html" || fail 'frontend did not serve CAMPUS index.html'
wait_for_url "$BASE_URL/api/v1/events?page=1&pageSize=10" "$TMP_DIR/public-events.json"
jq -e '.data and .pagination' "$TMP_DIR/public-events.json" >/dev/null || fail 'public API response does not match the pagination envelope'

echo 'Creating temporary administrator and organizer accounts...'
ADMIN_EMAIL='campus-admin@example.test'
ORGANIZER_EMAIL='campus-organizer@example.test'
OTHER_ORGANIZER_EMAIL='campus-other-organizer@example.test'
CURATOR_EMAIL='campus-curator@example.test'
ADMIN_PASSWORD="$(openssl rand -hex 24)"
ORGANIZER_PASSWORD="$(openssl rand -hex 24)"
OTHER_ORGANIZER_PASSWORD="$(openssl rand -hex 24)"
CURATOR_PASSWORD="$(openssl rand -hex 24)"
STUDENT_PASSWORD="$(openssl rand -hex 24)"
STUDENT_EMAIL="campus-student-$(date +%s)-${RANDOM}@example.test"
create_privileged_user admin "$ADMIN_EMAIL" 'CAMPUS CI Admin' "$ADMIN_PASSWORD"
create_privileged_user organizer "$ORGANIZER_EMAIL" 'CAMPUS CI Organizer' "$ORGANIZER_PASSWORD"
create_privileged_user organizer "$OTHER_ORGANIZER_EMAIL" 'CAMPUS CI Other Organizer' "$OTHER_ORGANIZER_PASSWORD"
create_privileged_user curator "$CURATOR_EMAIL" 'CAMPUS CI Curator' "$CURATOR_PASSWORD"

ADMIN_COOKIE="$TMP_DIR/admin.cookies"
ORGANIZER_COOKIE="$TMP_DIR/organizer.cookies"
OTHER_ORGANIZER_COOKIE="$TMP_DIR/other-organizer.cookies"
login "$ADMIN_EMAIL" "$ADMIN_PASSWORD" "$ADMIN_COOKIE"
ADMIN_CSRF="$(cat "$TMP_DIR/csrf-admin.cookies.txt")"

echo 'Creating a group, organization and role assignments...'
GROUP_PAYLOAD='{"name":"CI-01"}'
post_json "$BASE_URL/api/v1/admin/groups" "$ADMIN_COOKIE" "$ADMIN_CSRF" "$GROUP_PAYLOAD" "$TMP_DIR/group-create.json"
GROUP_ID="$(jq -er '.data.id' "$TMP_DIR/group-create.json")"
curl --fail --silent --show-error "$BASE_URL/api/v1/groups" | jq -e --arg group 'CI-01' '.data | any(.name == $group)' >/dev/null || fail 'public group list does not contain the admin-created group'
ORGANIZATION_PAYLOAD='{"name":"CI Organization"}'
post_json "$BASE_URL/api/v1/admin/organizations" "$ADMIN_COOKIE" "$ADMIN_CSRF" "$ORGANIZATION_PAYLOAD" "$TMP_DIR/organization-create.json"
ORGANIZATION_ID="$(jq -er '.data.id' "$TMP_DIR/organization-create.json")"

echo 'Creating and redeeming a one-time organizer invitation...'
INVITE_PAYLOAD="$(jq -cn --arg id "$ORGANIZATION_ID" '{organizationId:$id,expiresInHours:24}')"
post_json "$BASE_URL/api/v1/admin/organizer-invites" "$ADMIN_COOKIE" "$ADMIN_CSRF" "$INVITE_PAYLOAD" "$TMP_DIR/organizer-invite.json"
INVITE_TOKEN="$(jq -er '.data.token' "$TMP_DIR/organizer-invite.json")"
INVITED_ORGANIZER_EMAIL="campus-invited-$(date +%s)-${RANDOM}@example.test"
INVITE_INSPECT_PAYLOAD="$(jq -cn --arg token "$INVITE_TOKEN" '{inviteToken:$token}')"
curl --fail --silent --show-error -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_INSPECT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/inspect" > "$TMP_DIR/invite-inspect.json" \
  || { cat "$TMP_DIR/invite-inspect.json" >&2 2>/dev/null || true; fail 'organizer invitation inspection failed'; }
jq -e --arg org "$ORGANIZATION_ID" '.data.organizationId == $org' "$TMP_DIR/invite-inspect.json" >/dev/null || fail 'invitation preview did not expose its bound organization'
INVITED_PASSWORD="$(openssl rand -hex 24)"
INVITE_ACCEPT_PAYLOAD="$(jq -cn --arg token "$INVITE_TOKEN" --arg name 'CAMPUS Invited Organizer' --arg email "$INVITED_ORGANIZER_EMAIL" --arg password "$INVITED_PASSWORD" '{inviteToken:$token,fullName:$name,email:$email,password:$password}')"
INVITED_COOKIE="$TMP_DIR/invited-organizer.cookies"
curl --fail --silent --show-error --cookie-jar "$INVITED_COOKIE" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_ACCEPT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/accept" > "$TMP_DIR/invite-accept.json" \
  || { cat "$TMP_DIR/invite-accept.json" >&2 2>/dev/null || true; fail 'organizer invitation acceptance failed'; }
jq -e --arg org "$ORGANIZATION_ID" '.data.user.role == "organizer" and .data.user.organizationId == $org' "$TMP_DIR/invite-accept.json" >/dev/null || fail 'invitation did not create an organizer bound to the selected organization'
curl --fail --silent --show-error --cookie "$INVITED_COOKIE" "$BASE_URL/api/v1/auth/me" | jq -e '.data.user.role == "organizer"' >/dev/null || fail 'invited organizer session was not restored'
expect_status 422 "$TMP_DIR/invite-replay.json" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_ACCEPT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/accept"
jq -e '.error.code == "invalid_invite"' "$TMP_DIR/invite-replay.json" >/dev/null || fail 'used organizer invitation was accepted more than once'

login "$ORGANIZER_EMAIL" "$ORGANIZER_PASSWORD" "$ORGANIZER_COOKIE"
login "$OTHER_ORGANIZER_EMAIL" "$OTHER_ORGANIZER_PASSWORD" "$OTHER_ORGANIZER_COOKIE"
ORGANIZER_CSRF="$(cat "$TMP_DIR/csrf-organizer.cookies.txt")"
ORGANIZER_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/organizers" | jq -er --arg email "$ORGANIZER_EMAIL" '.data[] | select(.email == $email) | .id')"
CURATOR_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/curators" | jq -er --arg email "$CURATOR_EMAIL" '.data[] | select(.email == $email) | .id')"
put_json "$BASE_URL/api/v1/admin/organizers/$ORGANIZER_ID/organization" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$ORGANIZATION_ID" '{organizationId:$id}')" "$TMP_DIR/organizer-organization.json"
put_json "$BASE_URL/api/v1/admin/groups/$GROUP_ID/curator" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$CURATOR_ID" '{curatorId:$id}')" "$TMP_DIR/group-curator.json"
jq -e --arg id "$CURATOR_ID" '.data.curator.id == $id' "$TMP_DIR/group-curator.json" >/dev/null || fail 'admin curator assignment failed'

echo 'Registering a student and authenticating all roles...'
STUDENT_COOKIE="$TMP_DIR/student.cookies"
STUDENT_PAYLOAD="$(jq -cn --arg fullName '=HYPERLINK("https://example.test","open")' --arg group 'CI-01' --arg email "$STUDENT_EMAIL" --arg password "$STUDENT_PASSWORD" '{fullName:$fullName,group:$group,email:$email,password:$password}')"
curl --fail --silent --show-error --cookie-jar "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$STUDENT_PAYLOAD" "$BASE_URL/api/v1/auth/register" > "$TMP_DIR/student-register.json" \
  || { cat "$TMP_DIR/student-register.json" >&2 2>/dev/null || true; fail 'student registration failed'; }
jq -e '.data.user.role == "student"' "$TMP_DIR/student-register.json" >/dev/null || fail 'public registration did not create a student'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/auth/me" | jq -e '.data.user.role == "student"' >/dev/null || fail 'student session was not restored'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/auth/csrf" | jq -er '.data.csrfToken' > "$TMP_DIR/student-csrf.txt"
STUDENT_CSRF="$(cat "$TMP_DIR/student-csrf.txt")"

ORGANIZER_CSRF="$(cat "$TMP_DIR/csrf-organizer.cookies.txt")"

echo 'Creating a draft event, submitting it and approving it...'
STARTS_AT="$(date -u -d '+15 minutes' '+%Y-%m-%dT%H:%M:%S+00:00')"
ENDS_AT="$(date -u -d '+45 minutes' '+%Y-%m-%dT%H:%M:%S+00:00')"
EVENT_PAYLOAD="$(jq -cn --arg startsAt "$STARTS_AT" --arg endsAt "$ENDS_AT" '{title:"CAMPUS Docker Integration Event",description:"End-to-end integration test event.",category:"educational",location:"CI test venue",startsAt:$startsAt,endsAt:$endsAt,capacity:1}')"
post_json "$BASE_URL/api/v1/organizer/events" "$ORGANIZER_COOKIE" "$ORGANIZER_CSRF" "$EVENT_PAYLOAD" "$TMP_DIR/event-create.json"
EVENT_ID="$(jq -er '.data.id' "$TMP_DIR/event-create.json")"
[[ "$(jq -r '.data.status' "$TMP_DIR/event-create.json")" == 'draft' ]] || fail 'new event is not a draft'
expect_status 403 "$TMP_DIR/bad-origin.json" --cookie "$ORGANIZER_COOKIE" -H 'Origin: https://attacker.example' \
  -H 'Content-Type: application/json' --data-binary "$EVENT_PAYLOAD" "$BASE_URL/api/v1/organizer/events"
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ORGANIZER_CSRF" \
  -X POST "$BASE_URL/api/v1/organizer/events/$EVENT_ID/submit" > "$TMP_DIR/event-submit.json" || fail 'event submission failed'
[[ "$(jq -r '.data.status' "$TMP_DIR/event-submit.json")" == 'pending' ]] || fail 'event did not enter moderation queue'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ADMIN_CSRF" \
  -X POST "$BASE_URL/api/v1/admin/events/$EVENT_ID/approve" > "$TMP_DIR/event-approve.json" || fail 'admin approval failed'
[[ "$(jq -r '.data.status' "$TMP_DIR/event-approve.json")" == 'approved' ]] || fail 'admin did not approve event'
curl --fail --silent --show-error "$BASE_URL/api/v1/events/$EVENT_ID" | jq -e '.data.status == "approved"' >/dev/null || fail 'approved event is not public'
curl --fail --silent --show-error "$BASE_URL/api/v1/events?q=CAMPUS%20Docker%20Integration%20Event&category=educational&page=1&pageSize=1&sort=startsAt&order=asc" \
  | jq -e --arg event "$EVENT_ID" '.data | any(.id == $event)' >/dev/null || fail 'public search/filter/pagination did not return the approved event'

echo 'Registering the student and checking participant scopes...'
expect_status 403 "$TMP_DIR/bad-csrf.json" --cookie "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: invalid-csrf-token" \
  -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrations"
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $STUDENT_CSRF" \
  -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrations" > "$TMP_DIR/registration.json" || fail 'student event registration failed'
[[ "$(jq -r '.data.status' "$TMP_DIR/registration.json")" == 'active' ]] || fail 'new registration is not active'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/me/registrations?status=active" | jq -e --arg event "$EVENT_ID" '.data | any(.eventId == $event)' >/dev/null || fail 'student cabinet does not show the active registration'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations" | jq -e --arg email "$STUDENT_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'organizer cannot see own event participant'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations" | jq -e --arg email "$STUDENT_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'admin cannot see event participant'

echo 'Checking owner isolation and role enforcement...'
expect_status 404 "$TMP_DIR/foreign-event.json" --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID"
expect_status 404 "$TMP_DIR/foreign-participants.json" --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/student-admin.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/admin/events"
expect_status 403 "$TMP_DIR/student-admin-groups.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/admin/groups"
expect_status 403 "$TMP_DIR/student-organizer.json" --cookie "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $STUDENT_CSRF" \
  -H 'Content-Type: application/json' --data '{}' "$BASE_URL/api/v1/organizer/events"
expect_status 401 "$TMP_DIR/unauthenticated.json" "$BASE_URL/api/v1/me/registrations"

echo 'Verifying CSV downloads and Formula Injection protection...'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" -D "$TMP_DIR/organizer-csv.headers" \
  "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations/export.csv?status=active" -o "$TMP_DIR/organizer.csv" || fail 'organizer CSV export failed'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -D "$TMP_DIR/admin-csv.headers" \
  "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations/export.csv?status=active" -o "$TMP_DIR/admin.csv" || fail 'admin CSV export failed'
grep -qi '^content-type: text/csv' "$TMP_DIR/organizer-csv.headers" || fail 'CSV content type is missing'
grep -qi '^content-disposition: attachment;' "$TMP_DIR/organizer-csv.headers" || fail 'CSV attachment disposition is missing'
grep -qi '^cache-control: no-store' "$TMP_DIR/organizer-csv.headers" || fail 'CSV no-store cache policy is missing'
grep -q 'sep=;' "$TMP_DIR/organizer.csv" || fail 'Excel-compatible CSV separator marker is missing'
grep -Eqi '<!doctype html|<html' "$TMP_DIR/organizer.csv" && fail 'Nginx returned HTML instead of a CSV file'
grep -q "'=HYPERLINK" "$TMP_DIR/organizer.csv" || fail 'CSV formula injection prefix was not escaped'
grep -q "'=HYPERLINK" "$TMP_DIR/admin.csv" || fail 'admin CSV formula injection prefix was not escaped'

echo 'Cancelling registration and checking student history...'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $STUDENT_CSRF" \
  -X DELETE "$BASE_URL/api/v1/events/$EVENT_ID/registrations/me" > "$TMP_DIR/registration-cancel.json" || fail 'student cancellation failed'
[[ "$(jq -r '.data.status' "$TMP_DIR/registration-cancel.json")" == 'cancelled' ]] || fail 'registration did not become cancelled'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/me/registrations?status=cancelled" | jq -e --arg event "$EVENT_ID" '.data | any(.eventId == $event and .status == "cancelled")' >/dev/null || fail 'cancelled registration is missing from student history'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -D "$TMP_DIR/cancelled-csv.headers" \
  "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations/export.csv?status=cancelled" -o "$TMP_DIR/cancelled.csv" || fail 'CSV export of cancelled registrations failed'
grep -qi '^content-type: text/csv' "$TMP_DIR/cancelled-csv.headers" || fail 'cancelled CSV content type is missing'
grep -q 'sep=;' "$TMP_DIR/cancelled.csv" || fail 'cancelled CSV export is malformed'
grep -q ';cancelled;' "$TMP_DIR/cancelled.csv" || fail 'cancelled CSV status filter returned no cancelled row'

echo 'CAMPUS Docker Compose end-to-end smoke tests passed.'
