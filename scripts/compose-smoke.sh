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
  local identifier="$1" password="$2" cookie_jar="$3"
  local expected_email="$identifier"
  if [[ "$#" -ge 4 ]]; then expected_email="$4"; fi
  local payload
  payload="$(jq -cn --arg identifier "$identifier" --arg password "$password" '{identifier:$identifier,password:$password}')"
  curl --fail --silent --show-error --cookie-jar "$cookie_jar" -H "Origin: $ORIGIN" \
    -H 'Content-Type: application/json' --data-binary "$payload" "$BASE_URL/api/v1/auth/login" >/dev/null \
    || fail "login failed for $identifier"
  curl --fail --silent --show-error --cookie "$cookie_jar" "$BASE_URL/api/v1/auth/me" | jq -e --arg email "$expected_email" '.data.user.email == $email' >/dev/null \
    || fail "session restoration failed for $identifier"
  curl --fail --silent --show-error --cookie "$cookie_jar" "$BASE_URL/api/v1/auth/csrf" | jq -er '.data.csrfToken' > "$TMP_DIR/csrf-$(basename "$cookie_jar").txt"
}

create_privileged_user() {
  local role="$1" email="$2" full_name="$3" password="$4"
  CAMPUS_CREATE_USER_ROLE="$role" CAMPUS_CREATE_USER_EMAIL="$email" \
  CAMPUS_CREATE_USER_FULL_NAME="$full_name" CAMPUS_CREATE_USER_PASSWORD="$password" \
    docker compose exec -T -e CAMPUS_CREATE_USER_ROLE -e CAMPUS_CREATE_USER_EMAIL \
      -e CAMPUS_CREATE_USER_FULL_NAME -e CAMPUS_CREATE_USER_PASSWORD backend /app/create-user >/dev/null
}

RUN_ID="$(date -u +%Y%m%d%H%M%S)-$RANDOM"
GROUP_ONE="CI-$RUN_ID-01"
GROUP_TWO="CI-$RUN_ID-02"
ORGANIZATION_ONE="CI Organization A $RUN_ID"
ORGANIZATION_TWO="CI Organization B $RUN_ID"

echo 'Waiting for frontend and same-origin API proxy...'
wait_for_url "$BASE_URL/" "$TMP_DIR/index.html"
grep -q '<title>CAMPUS' "$TMP_DIR/index.html" || fail 'frontend did not serve CAMPUS index.html'
wait_for_url "$BASE_URL/api/v1/events?page=1&pageSize=10" "$TMP_DIR/public-events.json"
jq -e '.data and .pagination' "$TMP_DIR/public-events.json" >/dev/null || fail 'public API response does not match the pagination envelope'

echo 'Creating isolated test accounts for all four roles...'
ADMIN_EMAIL="campus-admin-$RUN_ID@example.test"
ORGANIZER_EMAIL="campus-organizer-$RUN_ID@example.test"
OTHER_ORGANIZER_EMAIL="campus-other-organizer-$RUN_ID@example.test"
UNASSIGNED_ORGANIZER_EMAIL="campus-unassigned-organizer-$RUN_ID@example.test"
CURATOR_EMAIL="campus-curator-$RUN_ID@example.test"
OTHER_CURATOR_EMAIL="campus-other-curator-$RUN_ID@example.test"
STUDENT_EMAIL="campus-student-$RUN_ID@example.test"
STUDENT2_EMAIL="campus-student2-$RUN_ID@example.test"
ADMIN_PASSWORD="$(openssl rand -hex 24)"
ORGANIZER_PASSWORD="$(openssl rand -hex 24)"
OTHER_ORGANIZER_PASSWORD="$(openssl rand -hex 24)"
UNASSIGNED_ORGANIZER_PASSWORD="$(openssl rand -hex 24)"
CURATOR_PASSWORD="$(openssl rand -hex 24)"
OTHER_CURATOR_PASSWORD="$(openssl rand -hex 24)"
STUDENT_PASSWORD="$(openssl rand -hex 24)"
STUDENT2_PASSWORD="$(openssl rand -hex 24)"

create_privileged_user admin "$ADMIN_EMAIL" "CAMPUS CI Admin $RUN_ID" "$ADMIN_PASSWORD"
create_privileged_user organizer "$ORGANIZER_EMAIL" "CAMPUS CI Organizer $RUN_ID" "$ORGANIZER_PASSWORD"
create_privileged_user organizer "$OTHER_ORGANIZER_EMAIL" "CAMPUS CI Other Organizer $RUN_ID" "$OTHER_ORGANIZER_PASSWORD"
create_privileged_user organizer "$UNASSIGNED_ORGANIZER_EMAIL" "CAMPUS CI Unassigned Organizer $RUN_ID" "$UNASSIGNED_ORGANIZER_PASSWORD"
CURATOR_FULL_NAME="CAMPUS CI Curator $RUN_ID"
OTHER_CURATOR_FULL_NAME="CAMPUS CI Other Curator $RUN_ID"
create_privileged_user curator "$CURATOR_EMAIL" "$CURATOR_FULL_NAME" "$CURATOR_PASSWORD"
create_privileged_user curator "$OTHER_CURATOR_EMAIL" "$OTHER_CURATOR_FULL_NAME" "$OTHER_CURATOR_PASSWORD"

ADMIN_COOKIE="$TMP_DIR/admin.cookies"
ORGANIZER_COOKIE="$TMP_DIR/organizer.cookies"
OTHER_ORGANIZER_COOKIE="$TMP_DIR/other-organizer.cookies"
UNASSIGNED_ORGANIZER_COOKIE="$TMP_DIR/unassigned-organizer.cookies"
CURATOR_COOKIE="$TMP_DIR/curator.cookies"
OTHER_CURATOR_COOKIE="$TMP_DIR/other-curator.cookies"
STUDENT_COOKIE="$TMP_DIR/student.cookies"
STUDENT2_COOKIE="$TMP_DIR/student2.cookies"

login "$ADMIN_EMAIL" "$ADMIN_PASSWORD" "$ADMIN_COOKIE"
ADMIN_CSRF="$(cat "$TMP_DIR/csrf-admin.cookies.txt")"

echo 'Creating two organizations and two student groups...'
post_json "$BASE_URL/api/v1/admin/groups" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg name "$GROUP_ONE" '{name:$name}')" "$TMP_DIR/group-one.json"
GROUP_ONE_ID="$(jq -er '.data.id' "$TMP_DIR/group-one.json")"
post_json "$BASE_URL/api/v1/admin/groups" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg name "$GROUP_TWO" '{name:$name}')" "$TMP_DIR/group-two.json"
GROUP_TWO_ID="$(jq -er '.data.id' "$TMP_DIR/group-two.json")"
curl --fail --silent --show-error "$BASE_URL/api/v1/groups" | jq -e --arg group "$GROUP_ONE" --arg other "$GROUP_TWO" '.data | any(.name == $group) and any(.name == $other)' >/dev/null || fail 'public groups API did not return both admin-created groups'

post_json "$BASE_URL/api/v1/admin/organizations" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg name "$ORGANIZATION_ONE" '{name:$name}')" "$TMP_DIR/organization-one.json"
ORGANIZATION_ONE_ID="$(jq -er '.data.id' "$TMP_DIR/organization-one.json")"
post_json "$BASE_URL/api/v1/admin/organizations" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg name "$ORGANIZATION_TWO" '{name:$name}')" "$TMP_DIR/organization-two.json"
ORGANIZATION_TWO_ID="$(jq -er '.data.id' "$TMP_DIR/organization-two.json")"

echo 'Creating and redeeming a one-time invitation bound to organization A...'
INVITE_PAYLOAD="$(jq -cn --arg id "$ORGANIZATION_ONE_ID" '{organizationId:$id,expiresInHours:24}')"
post_json "$BASE_URL/api/v1/admin/organizer-invites" "$ADMIN_COOKIE" "$ADMIN_CSRF" "$INVITE_PAYLOAD" "$TMP_DIR/organizer-invite.json"
INVITE_TOKEN="$(jq -er '.data.token' "$TMP_DIR/organizer-invite.json")"
INVITED_ORGANIZER_EMAIL="campus-invited-$RUN_ID@example.test"
INVITE_INSPECT_PAYLOAD="$(jq -cn --arg token "$INVITE_TOKEN" '{inviteToken:$token}')"
curl --fail --silent --show-error -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_INSPECT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/inspect" > "$TMP_DIR/invite-inspect.json" \
  || { cat "$TMP_DIR/invite-inspect.json" >&2 2>/dev/null || true; fail 'organizer invitation inspection failed'; }
jq -e --arg org "$ORGANIZATION_ONE_ID" '.data.organizationId == $org' "$TMP_DIR/invite-inspect.json" >/dev/null || fail 'invitation preview did not expose its bound organization'
INVITED_PASSWORD="$(openssl rand -hex 24)"
INVITE_ACCEPT_PAYLOAD="$(jq -cn --arg token "$INVITE_TOKEN" --arg name "CAMPUS Invited Organizer $RUN_ID" --arg email "$INVITED_ORGANIZER_EMAIL" --arg password "$INVITED_PASSWORD" '{inviteToken:$token,fullName:$name,email:$email,password:$password}')"
INVITED_COOKIE="$TMP_DIR/invited-organizer.cookies"
curl --fail --silent --show-error --cookie-jar "$INVITED_COOKIE" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_ACCEPT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/accept" > "$TMP_DIR/invite-accept.json" \
  || { cat "$TMP_DIR/invite-accept.json" >&2 2>/dev/null || true; fail 'organizer invitation acceptance failed'; }
jq -e --arg org "$ORGANIZATION_ONE_ID" '.data.user.role == "organizer" and .data.user.organizationId == $org' "$TMP_DIR/invite-accept.json" >/dev/null || fail 'invitation did not create an organizer bound to the selected organization'
expect_status 422 "$TMP_DIR/invite-replay.json" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$INVITE_ACCEPT_PAYLOAD" "$BASE_URL/api/v1/auth/organizer-invites/accept"
jq -e '.error.code == "invalid_invite"' "$TMP_DIR/invite-replay.json" >/dev/null || fail 'used organizer invitation was accepted more than once'

echo 'Assigning coordinators and curators to separate organizations and groups...'
login "$ORGANIZER_EMAIL" "$ORGANIZER_PASSWORD" "$ORGANIZER_COOKIE"
login "$OTHER_ORGANIZER_EMAIL" "$OTHER_ORGANIZER_PASSWORD" "$OTHER_ORGANIZER_COOKIE"
login "$UNASSIGNED_ORGANIZER_EMAIL" "$UNASSIGNED_ORGANIZER_PASSWORD" "$UNASSIGNED_ORGANIZER_COOKIE"
login "$CURATOR_FULL_NAME" "$CURATOR_PASSWORD" "$CURATOR_COOKIE" "$CURATOR_EMAIL"
login "$OTHER_CURATOR_FULL_NAME" "$OTHER_CURATOR_PASSWORD" "$OTHER_CURATOR_COOKIE" "$OTHER_CURATOR_EMAIL"
login "$INVITED_ORGANIZER_EMAIL" "$INVITED_PASSWORD" "$INVITED_COOKIE"
ORGANIZER_CSRF="$(cat "$TMP_DIR/csrf-organizer.cookies.txt")"
OTHER_ORGANIZER_CSRF="$(cat "$TMP_DIR/csrf-other-organizer.cookies.txt")"
UNASSIGNED_ORGANIZER_CSRF="$(cat "$TMP_DIR/csrf-unassigned-organizer.cookies.txt")"
CURATOR_CSRF="$(cat "$TMP_DIR/csrf-curator.cookies.txt")"
ORGANIZER_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/organizers" | jq -er --arg email "$ORGANIZER_EMAIL" '.data[] | select(.email == $email) | .id')"
OTHER_ORGANIZER_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/organizers" | jq -er --arg email "$OTHER_ORGANIZER_EMAIL" '.data[] | select(.email == $email) | .id')"
CURATOR_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/curators" | jq -er --arg email "$CURATOR_EMAIL" '.data[] | select(.email == $email) | .id')"
OTHER_CURATOR_ID="$(curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/curators" | jq -er --arg email "$OTHER_CURATOR_EMAIL" '.data[] | select(.email == $email) | .id')"

put_json "$BASE_URL/api/v1/admin/organizers/$ORGANIZER_ID/organization" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$ORGANIZATION_ONE_ID" '{organizationId:$id}')" "$TMP_DIR/organizer-organization.json"
put_json "$BASE_URL/api/v1/admin/organizers/$OTHER_ORGANIZER_ID/organization" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$ORGANIZATION_TWO_ID" '{organizationId:$id}')" "$TMP_DIR/other-organizer-organization.json"
put_json "$BASE_URL/api/v1/admin/groups/$GROUP_ONE_ID/curator" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$CURATOR_ID" '{curatorId:$id}')" "$TMP_DIR/group-one-curator.json"
put_json "$BASE_URL/api/v1/admin/groups/$GROUP_TWO_ID/curator" "$ADMIN_COOKIE" "$ADMIN_CSRF" \
  "$(jq -cn --arg id "$OTHER_CURATOR_ID" '{curatorId:$id}')" "$TMP_DIR/group-two-curator.json"
jq -e --arg id "$CURATOR_ID" '.data.curator.id == $id' "$TMP_DIR/group-one-curator.json" >/dev/null || fail 'admin curator assignment for group A failed'
jq -e --arg id "$OTHER_CURATOR_ID" '.data.curator.id == $id' "$TMP_DIR/group-two-curator.json" >/dev/null || fail 'admin curator assignment for group B failed'

echo 'Creating two students in different groups and authenticating their sessions...'
STUDENT_FULL_NAME='=HYPERLINK("https://example.test","open")'
STUDENT_PAYLOAD="$(jq -cn --arg fullName "$STUDENT_FULL_NAME" --arg group "$GROUP_ONE" --arg email "$STUDENT_EMAIL" --arg password "$STUDENT_PASSWORD" '{fullName:$fullName,group:$group,email:$email,password:$password}')"
curl --fail --silent --show-error --cookie-jar "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$STUDENT_PAYLOAD" "$BASE_URL/api/v1/auth/register" > "$TMP_DIR/student-register.json" \
  || { cat "$TMP_DIR/student-register.json" >&2 2>/dev/null || true; fail 'student A registration failed'; }
jq -e '.data.user.role == "student"' "$TMP_DIR/student-register.json" >/dev/null || fail 'public registration did not create student A'
STUDENT2_FULL_NAME="CAMPUS CI Second Student $RUN_ID"
STUDENT2_PAYLOAD="$(jq -cn --arg fullName "$STUDENT2_FULL_NAME" --arg group "$GROUP_TWO" --arg email "$STUDENT2_EMAIL" --arg password "$STUDENT2_PASSWORD" '{fullName:$fullName,group:$group,email:$email,password:$password}')"
curl --fail --silent --show-error --cookie-jar "$STUDENT2_COOKIE" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' \
  --data-binary "$STUDENT2_PAYLOAD" "$BASE_URL/api/v1/auth/register" > "$TMP_DIR/student2-register.json" \
  || { cat "$TMP_DIR/student2-register.json" >&2 2>/dev/null || true; fail 'student B registration failed'; }
jq -e '.data.user.role == "student"' "$TMP_DIR/student2-register.json" >/dev/null || fail 'public registration did not create student B'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/auth/me" | jq -e --arg email "$STUDENT_EMAIL" '.data.user.role == "student" and .data.user.email == $email' >/dev/null || fail 'student A session was not restored'
curl --fail --silent --show-error --cookie "$STUDENT2_COOKIE" "$BASE_URL/api/v1/auth/me" | jq -e --arg email "$STUDENT2_EMAIL" '.data.user.role == "student" and .data.user.email == $email' >/dev/null || fail 'student B session was not restored'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/auth/csrf" | jq -er '.data.csrfToken' > "$TMP_DIR/student-csrf.txt"
curl --fail --silent --show-error --cookie "$STUDENT2_COOKIE" "$BASE_URL/api/v1/auth/csrf" | jq -er '.data.csrfToken' > "$TMP_DIR/student2-csrf.txt"
STUDENT_CSRF="$(cat "$TMP_DIR/student-csrf.txt")"
STUDENT2_CSRF="$(cat "$TMP_DIR/student2-csrf.txt")"

echo 'Checking curator dashboards are scoped to assigned groups and students...'
curl --fail --silent --show-error --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/curator/dashboard" > "$TMP_DIR/curator-one-dashboard.json" || fail 'curator A dashboard failed'
jq -e --arg own "$GROUP_ONE" --arg other "$GROUP_TWO" --arg student "$STUDENT_FULL_NAME" \
  '.data.groups | length == 1 and .[0].name == $own and all(.[]; .name != $other) and (.[0].students | any(.fullName == $student))' \
  "$TMP_DIR/curator-one-dashboard.json" >/dev/null || fail 'curator A received another group/student or missed own student'
curl --fail --silent --show-error --cookie "$OTHER_CURATOR_COOKIE" "$BASE_URL/api/v1/curator/dashboard" > "$TMP_DIR/curator-two-dashboard.json" || fail 'curator B dashboard failed'
jq -e --arg own "$GROUP_TWO" --arg other "$GROUP_ONE" --arg student "$STUDENT2_FULL_NAME" \
  '.data.groups | length == 1 and .[0].name == $own and all(.[]; .name != $other) and (.[0].students | any(.fullName == $student))' \
  "$TMP_DIR/curator-two-dashboard.json" >/dev/null || fail 'curator B received another group/student or missed own student'
curl --fail --silent --show-error --cookie "$CURATOR_COOKIE" \
  "$BASE_URL/api/v1/curator/dashboard?groupId=$GROUP_TWO_ID&curatorId=$OTHER_CURATOR_ID" > "$TMP_DIR/curator-tampered-query.json" \
  || fail 'curator dashboard with attacker-supplied IDs failed'
jq -e --arg own "$GROUP_ONE" --arg other "$GROUP_TWO" '.data.groups | length == 1 and .[0].name == $own and all(.[]; .name != $other)' \
  "$TMP_DIR/curator-tampered-query.json" >/dev/null || fail 'curator dashboard accepted a client-selected group or curator ID'

echo 'Checking that only administrator sessions can access administration APIs...'
for cookie in "$STUDENT_COOKIE" "$ORGANIZER_COOKIE" "$OTHER_ORGANIZER_COOKIE" "$CURATOR_COOKIE" "$OTHER_CURATOR_COOKIE"; do
  expect_status 403 "$TMP_DIR/admin-denied-$(basename "$cookie").json" --cookie "$cookie" "$BASE_URL/api/v1/admin/organizations"
  expect_status 403 "$TMP_DIR/admin-groups-denied-$(basename "$cookie").json" --cookie "$cookie" "$BASE_URL/api/v1/admin/groups"
done
for endpoint in organizations groups curators organizers organizer-invites; do
  curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/$endpoint" >/dev/null || fail "administrator cannot access /admin/$endpoint"
done
expect_status 403 "$TMP_DIR/organizer-cannot-moderate.json" --cookie "$ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ORGANIZER_CSRF" -X POST "$BASE_URL/api/v1/admin/events/00000000-0000-4000-8000-000000000001/approve"
expect_status 403 "$TMP_DIR/curator-cannot-moderate.json" --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/admin/events"
expect_status 403 "$TMP_DIR/student-cannot-curate.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/curator/dashboard"
expect_status 403 "$TMP_DIR/student-cannot-organize.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/organizer/events"
expect_status 403 "$TMP_DIR/curator-cannot-organize.json" --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/organizer/events"
expect_status 403 "$TMP_DIR/admin-cannot-be-student.json" --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/me/registrations"
expect_status 403 "$TMP_DIR/organizer-cannot-be-student.json" --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/me/registrations"
expect_status 403 "$TMP_DIR/curator-cannot-be-student.json" --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/me/registrations"

echo 'Verifying assigned and unassigned coordinator API permissions...'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events" > "$TMP_DIR/organizer-empty-list.json" || fail 'assigned coordinator could not access event workspace'
curl --fail --silent --show-error --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events" > "$TMP_DIR/other-organizer-empty-list.json" || fail 'second assigned coordinator could not access event workspace'
curl --fail --silent --show-error --cookie "$INVITED_COOKIE" "$BASE_URL/api/v1/organizer/events" > "$TMP_DIR/invited-organizer-empty-list.json" || fail 'invited coordinator organization assignment was not accepted by backend'
expect_status 403 "$TMP_DIR/unassigned-organizer-list.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events"
jq -e '.error.code == "organization_required"' "$TMP_DIR/unassigned-organizer-list.json" >/dev/null || fail 'unassigned coordinator was not rejected by organization guard'

echo 'Creating, submitting and moderating events owned by two separate coordinators...'
STARTS_AT="$(date -u -d '+15 minutes' '+%Y-%m-%dT%H:%M:%S+00:00')"
ENDS_AT="$(date -u -d '+45 minutes' '+%Y-%m-%dT%H:%M:%S+00:00')"
EVENT_TITLE="CAMPUS Docker Event A $RUN_ID"
OTHER_EVENT_TITLE="CAMPUS Docker Event B $RUN_ID"
EVENT_PAYLOAD="$(jq -cn --arg title "$EVENT_TITLE" --arg startsAt "$STARTS_AT" --arg endsAt "$ENDS_AT" '{title:$title,description:"End-to-end integration test event A.",category:"educational",location:"CI test venue A",startsAt:$startsAt,endsAt:$endsAt,capacity:1}')"
OTHER_EVENT_PAYLOAD="$(jq -cn --arg title "$OTHER_EVENT_TITLE" --arg startsAt "$STARTS_AT" --arg endsAt "$ENDS_AT" '{title:$title,description:"End-to-end integration test event B.",category:"educational",location:"CI test venue B",startsAt:$startsAt,endsAt:$endsAt,capacity:1}')"
post_json "$BASE_URL/api/v1/organizer/events" "$ORGANIZER_COOKIE" "$ORGANIZER_CSRF" "$EVENT_PAYLOAD" "$TMP_DIR/event-create.json"
EVENT_ID="$(jq -er '.data.id' "$TMP_DIR/event-create.json")"
[[ "$(jq -r '.data.status' "$TMP_DIR/event-create.json")" == 'draft' ]] || fail 'new event A is not a draft'
post_json "$BASE_URL/api/v1/organizer/events" "$OTHER_ORGANIZER_COOKIE" "$OTHER_ORGANIZER_CSRF" "$OTHER_EVENT_PAYLOAD" "$TMP_DIR/other-event-create.json"
OTHER_EVENT_ID="$(jq -er '.data.id' "$TMP_DIR/other-event-create.json")"
[[ "$(jq -r '.data.status' "$TMP_DIR/other-event-create.json")" == 'draft' ]] || fail 'new event B is not a draft'
expect_status 403 "$TMP_DIR/bad-origin.json" --cookie "$ORGANIZER_COOKIE" -H 'Origin: https://attacker.example' \
  -H 'Content-Type: application/json' --data-binary "$EVENT_PAYLOAD" "$BASE_URL/api/v1/organizer/events"
expect_status 403 "$TMP_DIR/unassigned-create.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $UNASSIGNED_ORGANIZER_CSRF" -H 'Content-Type: application/json' \
  --data-binary "$EVENT_PAYLOAD" "$BASE_URL/api/v1/organizer/events"
jq -e '.error.code == "organization_required"' "$TMP_DIR/unassigned-create.json" >/dev/null || fail 'unassigned coordinator could create an event'
expect_status 403 "$TMP_DIR/unassigned-event-read.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID"
expect_status 403 "$TMP_DIR/unassigned-participants.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/unassigned-csv.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations/export.csv"
expect_status 403 "$TMP_DIR/unassigned-patch.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $UNASSIGNED_ORGANIZER_CSRF" -H 'Content-Type: application/json' \
  -X PATCH --data-binary '{"title":"Must not update"}' "$BASE_URL/api/v1/organizer/events/$EVENT_ID"
expect_status 403 "$TMP_DIR/unassigned-submit.json" --cookie "$UNASSIGNED_ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $UNASSIGNED_ORGANIZER_CSRF" -X POST "$BASE_URL/api/v1/organizer/events/$EVENT_ID/submit"
jq -e '.error.code == "organization_required"' "$TMP_DIR/unassigned-submit.json" >/dev/null || fail 'unassigned coordinator could submit an event'

for event in "$EVENT_ID" "$OTHER_EVENT_ID"; do
  cookie="$ORGANIZER_COOKIE"
  csrf="$ORGANIZER_CSRF"
  if [[ "$event" == "$OTHER_EVENT_ID" ]]; then
    cookie="$OTHER_ORGANIZER_COOKIE"
    csrf="$OTHER_ORGANIZER_CSRF"
  fi
  curl --fail --silent --show-error --cookie "$cookie" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $csrf" \
    -X POST "$BASE_URL/api/v1/organizer/events/$event/submit" > "$TMP_DIR/submit-$event.json" || fail "event submission failed for $event"
  [[ "$(jq -r '.data.status' "$TMP_DIR/submit-$event.json")" == 'pending' ]] || fail "event $event did not enter moderation queue"
done
expect_status 403 "$TMP_DIR/coordinator-cannot-approve.json" --cookie "$ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ORGANIZER_CSRF" -X POST "$BASE_URL/api/v1/admin/events/$EVENT_ID/approve"
for event in "$EVENT_ID" "$OTHER_EVENT_ID"; do
  curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ADMIN_CSRF" \
    -X POST "$BASE_URL/api/v1/admin/events/$event/approve" > "$TMP_DIR/approve-$event.json" || fail "admin approval failed for $event"
  [[ "$(jq -r '.data.status' "$TMP_DIR/approve-$event.json")" == 'approved' ]] || fail "admin did not approve event $event"
done
curl --fail --silent --show-error "$BASE_URL/api/v1/events/$EVENT_ID" | jq -e '.data.status == "approved"' >/dev/null || fail 'approved event A is not public'
curl --fail --silent --show-error "$BASE_URL/api/v1/events/$OTHER_EVENT_ID" | jq -e '.data.status == "approved"' >/dev/null || fail 'approved event B is not public'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events" \
  | jq -e --arg own "$EVENT_ID" --arg foreign "$OTHER_EVENT_ID" '.data | any(.id == $own) and all(.[]; .id != $foreign)' >/dev/null \
  || fail 'coordinator A event list contains foreign event or misses own event'
curl --fail --silent --show-error --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events" \
  | jq -e --arg own "$OTHER_EVENT_ID" --arg foreign "$EVENT_ID" '.data | any(.id == $own) and all(.[]; .id != $foreign)' >/dev/null \
  || fail 'coordinator B event list contains foreign event or misses own event'

echo 'Registering each student only for their own test event...'
for student_cookie in "$STUDENT_COOKIE" "$STUDENT2_COOKIE"; do
  student_csrf="$STUDENT_CSRF"
  event="$EVENT_ID"
  if [[ "$student_cookie" == "$STUDENT2_COOKIE" ]]; then
    student_csrf="$STUDENT2_CSRF"
    event="$OTHER_EVENT_ID"
  fi
  expect_status 403 "$TMP_DIR/bad-csrf-$(basename "$student_cookie").json" --cookie "$student_cookie" \
    -H "Origin: $ORIGIN" -H 'X-CSRF-Token: invalid-csrf-token' -X POST "$BASE_URL/api/v1/events/$event/registrations"
  curl --fail --silent --show-error --cookie "$student_cookie" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $student_csrf" \
    -X POST "$BASE_URL/api/v1/events/$event/registrations" > "$TMP_DIR/registration-$event.json" || fail "student registration failed for $event"
  [[ "$(jq -r '.data.status' "$TMP_DIR/registration-$event.json")" == 'active' ]] || fail "registration for $event is not active"
done
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/me/registrations?status=active" \
  | jq -e --arg own "$EVENT_ID" --arg foreign "$OTHER_EVENT_ID" '.data | length == 1 and .[0].eventId == $own and all(.[]; .eventId != $foreign)' >/dev/null \
  || fail 'student A can see another student registrations or misses own'
curl --fail --silent --show-error --cookie "$STUDENT2_COOKIE" "$BASE_URL/api/v1/me/registrations?status=active" \
  | jq -e --arg own "$OTHER_EVENT_ID" --arg foreign "$EVENT_ID" '.data | length == 1 and .[0].eventId == $own and all(.[]; .eventId != $foreign)' >/dev/null \
  || fail 'student B can see another student registrations or misses own'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/events/$OTHER_EVENT_ID/registrations/me" \
  | jq -e '.data == null' >/dev/null || fail 'student A can see student B registration status'
expect_status 404 "$TMP_DIR/student-cannot-cancel-foreign-registration.json" --cookie "$STUDENT_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $STUDENT_CSRF" -X DELETE "$BASE_URL/api/v1/events/$OTHER_EVENT_ID/registrations/me"
curl --fail --silent --show-error --cookie "$STUDENT2_COOKIE" "$BASE_URL/api/v1/events/$OTHER_EVENT_ID/registrations/me" \
  | jq -e '.data.status == "active"' >/dev/null || fail 'student A cancellation changed student B registration'
STUDENT2_ID="$(jq -er '.data.user.id' "$TMP_DIR/student2-register.json")"
expect_status 400 "$TMP_DIR/student-id-tampering.json" --cookie "$STUDENT_COOKIE" \
  "$BASE_URL/api/v1/me/registrations?studentId=$STUDENT2_ID"

echo 'Checking participant lists and CSV remain isolated by coordinator ownership...'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations" \
  | jq -e --arg email "$STUDENT_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'coordinator A cannot see own event participant'
curl --fail --silent --show-error --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$OTHER_EVENT_ID/registrations" \
  | jq -e --arg email "$STUDENT2_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'coordinator B cannot see own event participant'
expect_status 404 "$TMP_DIR/foreign-event-a.json" --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID"
expect_status 404 "$TMP_DIR/foreign-participants-a.json" --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations"
expect_status 404 "$TMP_DIR/foreign-csv-a.json" --cookie "$OTHER_ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations/export.csv"
expect_status 404 "$TMP_DIR/foreign-event-b.json" --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$OTHER_EVENT_ID"
expect_status 404 "$TMP_DIR/foreign-participants-b.json" --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$OTHER_EVENT_ID/registrations"
expect_status 404 "$TMP_DIR/foreign-csv-b.json" --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/organizer/events/$OTHER_EVENT_ID/registrations/export.csv"
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations" \
  | jq -e --arg email "$STUDENT_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'admin cannot inspect participant A'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" "$BASE_URL/api/v1/admin/events/$OTHER_EVENT_ID/registrations" \
  | jq -e --arg email "$STUDENT2_EMAIL" '.data | any(.student.email == $email)' >/dev/null || fail 'admin cannot inspect participant B'

expect_status 403 "$TMP_DIR/student-admin-events.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/admin/events"
expect_status 403 "$TMP_DIR/student-admin-groups.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/admin/groups"
expect_status 403 "$TMP_DIR/curator-admin-organizations.json" --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/admin/organizations"
expect_status 403 "$TMP_DIR/organizer-admin-organizations.json" --cookie "$ORGANIZER_COOKIE" "$BASE_URL/api/v1/admin/organizations"
expect_status 403 "$TMP_DIR/curator-participants.json" --cookie "$CURATOR_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/student-participants.json" --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/organizer-student-registration.json" --cookie "$ORGANIZER_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ORGANIZER_CSRF" -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/curator-student-registration.json" --cookie "$CURATOR_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $CURATOR_CSRF" -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrations"
expect_status 403 "$TMP_DIR/admin-student-registration.json" --cookie "$ADMIN_COOKIE" \
  -H "Origin: $ORIGIN" -H "X-CSRF-Token: $ADMIN_CSRF" -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrations"

for protected_path in "/api/v1/admin/organizations" "/api/v1/organizer/events" "/api/v1/curator/dashboard" "/api/v1/me/registrations"; do
  expect_status 401 "$TMP_DIR/unauthenticated-$(basename "$protected_path").json" "$BASE_URL$protected_path"
done

echo 'Verifying CSV downloads and Formula Injection protection...'
curl --fail --silent --show-error --cookie "$ORGANIZER_COOKIE" -D "$TMP_DIR/organizer-csv.headers" \
  "$BASE_URL/api/v1/organizer/events/$EVENT_ID/registrations/export.csv?status=active" -o "$TMP_DIR/organizer.csv" || fail 'coordinator A CSV export failed'
curl --fail --silent --show-error --cookie "$OTHER_ORGANIZER_COOKIE" -D "$TMP_DIR/other-organizer-csv.headers" \
  "$BASE_URL/api/v1/organizer/events/$OTHER_EVENT_ID/registrations/export.csv?status=active" -o "$TMP_DIR/other-organizer.csv" || fail 'coordinator B CSV export failed'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -D "$TMP_DIR/admin-csv.headers" \
  "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations/export.csv?status=active" -o "$TMP_DIR/admin.csv" || fail 'admin CSV export failed'
grep -qi '^content-type: text/csv' "$TMP_DIR/organizer-csv.headers" || fail 'CSV content type is missing'
grep -qi '^content-disposition: attachment;' "$TMP_DIR/organizer-csv.headers" || fail 'CSV attachment disposition is missing'
grep -qi '^cache-control: no-store' "$TMP_DIR/organizer-csv.headers" || fail 'CSV no-store cache policy is missing'
grep -q 'sep=;' "$TMP_DIR/organizer.csv" || fail 'Excel-compatible CSV separator marker is missing'
grep -Eqi '<!doctype html|<html' "$TMP_DIR/organizer.csv" && fail 'Nginx returned HTML instead of a CSV file'
grep -q "'=HYPERLINK" "$TMP_DIR/organizer.csv" || fail 'CSV formula injection prefix was not escaped'
grep -q "'=HYPERLINK" "$TMP_DIR/admin.csv" || fail 'admin CSV formula injection prefix was not escaped'
grep -q "$STUDENT2_EMAIL" "$TMP_DIR/other-organizer.csv" || fail 'CSV for coordinator B omitted its participant'

echo 'Cancelling student A registration and checking student cabinet and history...'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" -H "Origin: $ORIGIN" -H "X-CSRF-Token: $STUDENT_CSRF" \
  -X DELETE "$BASE_URL/api/v1/events/$EVENT_ID/registrations/me" > "$TMP_DIR/registration-cancel.json" || fail 'student A cancellation failed'
[[ "$(jq -r '.data.status' "$TMP_DIR/registration-cancel.json")" == 'cancelled' ]] || fail 'student A registration did not become cancelled'
curl --fail --silent --show-error --cookie "$STUDENT_COOKIE" "$BASE_URL/api/v1/me/registrations?status=cancelled" \
  | jq -e --arg event "$EVENT_ID" '.data | any(.eventId == $event and .status == "cancelled")' >/dev/null || fail 'cancelled registration is missing from student A history'
curl --fail --silent --show-error --cookie "$ADMIN_COOKIE" -D "$TMP_DIR/cancelled-csv.headers" \
  "$BASE_URL/api/v1/admin/events/$EVENT_ID/registrations/export.csv?status=cancelled" -o "$TMP_DIR/cancelled.csv" || fail 'admin CSV export of cancelled registrations failed'
grep -qi '^content-type: text/csv' "$TMP_DIR/cancelled-csv.headers" || fail 'cancelled CSV content type is missing'
grep -q 'sep=;' "$TMP_DIR/cancelled.csv" || fail 'cancelled CSV export is malformed'
grep -q ';cancelled;' "$TMP_DIR/cancelled.csv" || fail 'cancelled CSV status filter returned no cancelled row'

echo 'CAMPUS Docker Compose cross-role and data-isolation smoke tests passed.'
