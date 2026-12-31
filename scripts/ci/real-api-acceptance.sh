#!/usr/bin/env bash

# CI 真实 API、演示数据和服务清理验收入口。
set -e -o pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

start_api_and_initialize_tenant() {
docker compose up -d --wait postgres
# 本次 CI 临时增加一个从未写入 Flyway 的普通 DocType，仅通过 JSON Metadata 定义。
mkdir -p apps/custom
cat > apps/custom/ci_metadata_probe.json <<'EOF'
{
  "doctype": "CI Metadata Probe",
  "version": 1,
  "module": "custom",
  "table": "ci.ci_metadata_probe",
  "label": "CI 元数据探针",
  "fields": [
    {"name":"subject","label":"主题","type":"Text"},
    {"name":"description","label":"描述","type":"Text"},
    {"name":"public_note","label":"公开备注","type":"Text"}
  ],
  "permissions": {
    "rules": [
      {"role":"TENANT_USER","resource":"DOCUMENT","operation":"CREATE","effect":"ALLOW"},
      {"role":"TENANT_USER","resource":"DOCUMENT","operation":"UPDATE","effect":"ALLOW"},
      {"role":"TENANT_USER","resource":"FIELD","name":"description","operation":"READ_FIELD","effect":"DENY"},
      {"role":"TENANT_USER","resource":"FIELD","name":"subject","operation":"WRITE_FIELD","effect":"DENY"}
    ]
  },
  "views": {
    "list": {"fields":["subject","description","public_note"],"search":{"fields":["subject","description","public_note"],"defaultField":"description"}},
    "form": {"sections":[{"label":"基本信息","fields":["subject","description","public_note"]}]}
  }
}
EOF
# 服务启动入口会自动创建并迁移平台控制面；租户业务库仍在租户开通时初始化。
./gradlew run > /tmp/ztx-server.log 2>&1 &
echo $! > /tmp/ztx-server.pid
: > /tmp/ztx-curl-trace.log
curl() {
  local request_url=""
  local request_method="GET"
  local previous=""
  for argument in "$@"; do
    if [[ "$previous" == "-X" ]]; then request_method="$argument"; fi
    if [[ "$argument" == http://* || "$argument" == https://* ]]; then request_url="$argument"; fi
    previous="$argument"
  done
  printf '%s %s\n' "$request_method" "$request_url" >> /tmp/ztx-curl-trace.log
  if command curl "$@"; then
    return 0
  else
    local curl_status=$?
    echo "HTTP 请求失败（curl exit=$curl_status）：$request_method $request_url"
    tail -n 40 /tmp/ztx-curl-trace.log || true
    tail -n 200 /tmp/ztx-server.log || true
    return "$curl_status"
  fi
}
for attempt in $(seq 1 60); do
  if curl --silent --fail --max-time 2 http://127.0.0.1:8080/health/live >/dev/null; then
    break
  fi
  sleep 1
done
if ! curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/health/ready; then
  cat /tmp/ztx-server.log || true
  docker compose logs postgres || true
  exit 1
fi
# 平台控制面认证必须实际落在独立控制面数据库，并验证初始化、登录、会话和退出。
platform_status=$(curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/api/v1/platform/auth/status)
printf '%s' "$platform_status" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["initialized"] is False; assert d["canInitialize"] is True; assert d["mfaEnabled"] is False'
# 认证请求体必须在 BodyHandler 读取阶段限流；超限请求不得进入登录尝试登记。
platform_attempts_before=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM iam.platform_login_attempt;")
oversized_platform_body=$(python -c 'import json; print(json.dumps({"username":"oversized.ci","password":"A"*20000}))')
oversized_platform_login_status=$(curl --silent --show-error --max-time 10 --http1.1 -o /tmp/ztx-platform-oversized-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/auth/login -H 'content-type: application/json' -H 'Transfer-Encoding: chunked' --data-binary "$oversized_platform_body")
test "$oversized_platform_login_status" = "413"
grep -q 'REQUEST_BODY_TOO_LARGE' /tmp/ztx-platform-oversized-login.json
platform_attempts_after=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM iam.platform_login_attempt;")
test "$platform_attempts_before" = "$platform_attempts_after"
forwarded_init_status=$(curl --silent --output /tmp/ztx-platform-forwarded-init.json --write-out '%{http_code}' --max-time 10 -X POST http://127.0.0.1:8080/api/v1/platform/auth/initialize -H 'content-type: application/json' -H 'X-Forwarded-For: 127.0.0.1' -d '{"username":"spoofed-admin","password":"ZtxPlatformCi123"}')
test "$forwarded_init_status" = "403"
init_status=$(curl --silent --show-error --max-time 10 -D /tmp/ztx-platform-init-headers.txt -c /tmp/ztx-platform-cookie.txt -o /tmp/ztx-platform-init.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/auth/initialize -H 'content-type: application/json' -d '{"username":"ci.platform","password":"ZtxPlatformCi123"}')
test "$init_status" = "201"
grep -Eiq '^set-cookie: ztx_platform_session=.*Path=/api/v1/platform;.*HttpOnly; SameSite=Strict' /tmp/ztx-platform-init-headers.txt
python -c 'import json; d=json.load(open("/tmp/ztx-platform-init.json")); assert d["username"] == "ci.platform"; assert d["mfaEnabled"] is False'
platform_cookie_value=$(awk '$6 == "ztx_platform_session" { print $7; exit }' /tmp/ztx-platform-cookie.txt)
test -n "$platform_cookie_value"
echo "ZTX_PLATFORM_AUTH_COOKIE=ztx_platform_session=$platform_cookie_value" >> "$GITHUB_ENV"
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-platform-cookie.txt http://127.0.0.1:8080/api/v1/platform/auth/me | python -c 'import json,sys; d=json.load(sys.stdin); assert d["username"] == "ci.platform"'
# 平台租户状态字典必须由平台迁移真实初始化，包含完整且启用的生命周期状态。
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.option_dictionary_item item JOIN platform.option_dictionary dictionary ON dictionary.id=item.option_dictionary_id WHERE dictionary.dictionary_code='platform_tenant_status' AND item.status='Active' AND (item.value,item.label) IN (('PENDING','待开通'),('PROVISIONING','开通中'),('ACTIVE','已启用'),('INACTIVE','已停用'),('FAILED','开通失败'));" | python -c 'import sys; assert int(sys.stdin.read()) == 5'
# 平台字典子表必须提供 Runtime 读取和保留的创建时间，并为既有行回填默认值。
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema='platform' AND table_name='option_dictionary_item' AND column_name='created_at';" | grep -qx 1
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.option_dictionary_item item JOIN platform.option_dictionary dictionary ON dictionary.id=item.option_dictionary_id WHERE dictionary.dictionary_code='platform_tenant_status' AND item.created_at IS NOT NULL;" | python -c 'import sys; assert int(sys.stdin.read()) == 5'
platform_dictionary_create_status=$(curl --silent --show-error --max-time 10 -b /tmp/ztx-platform-cookie.txt -o /tmp/ztx-platform-dictionary-create.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/documents/Option%20Dictionary -H 'content-type: application/json' -d '{"dictionary_code":"ci_platform_dictionary","dictionary_name":"CI 平台字典","description":"平台 Runtime CRUD 验收","items":[{"value":"ON","label":"开启","status":"Active"}]}')
case "$platform_dictionary_create_status" in 2*) ;; *) echo "平台字典创建失败：HTTP $platform_dictionary_create_status"; cat /tmp/ztx-platform-dictionary-create.json; exit 1 ;; esac
platform_dictionary_id=$(python -c 'import json; print(json.load(open("/tmp/ztx-platform-dictionary-create.json"))["id"])')
platform_dictionary_version=$(python -c 'import json; print(json.load(open("/tmp/ztx-platform-dictionary-create.json"))["version"])')
platform_dictionary_item_id=$(python -c 'import json; print(json.load(open("/tmp/ztx-platform-dictionary-create.json"))["items"][0]["id"])')
# 故意制造明细写入约束冲突，确认主表更新与明细更新在同一事务回滚。
docker compose exec -T postgres psql -U ztx -d ztx_platform -v ON_ERROR_STOP=1 -c "ALTER TABLE platform.option_dictionary_item ADD CONSTRAINT ci_force_dictionary_item_failure CHECK (label <> 'CI_TXN_FAIL');"
platform_dictionary_rollback_status=$(curl --silent --show-error --max-time 10 -b /tmp/ztx-platform-cookie.txt -o /tmp/ztx-platform-dictionary-rollback.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/platform/documents/Option%20Dictionary/$platform_dictionary_id" -H 'content-type: application/json' -d "{\"version\":$platform_dictionary_version,\"dictionary_code\":\"ci_platform_dictionary\",\"dictionary_name\":\"CI 平台字典\",\"description\":\"不应提交的主表修改\",\"items\":[{\"id\":\"$platform_dictionary_item_id\",\"value\":\"ON\",\"label\":\"CI_TXN_FAIL\",\"status\":\"Active\"}]}")
test "$platform_dictionary_rollback_status" = "500"
docker compose exec -T postgres psql -U ztx -d ztx_platform -v ON_ERROR_STOP=1 -c "ALTER TABLE platform.option_dictionary_item DROP CONSTRAINT ci_force_dictionary_item_failure;"
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.option_dictionary WHERE id='$platform_dictionary_id' AND description='平台 Runtime CRUD 验收' AND version=1;" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.option_dictionary_item WHERE option_dictionary_id='$platform_dictionary_id' AND id='$platform_dictionary_item_id' AND label='开启';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema='platform' AND table_name='option_dictionary' AND column_name='tenant_id';" | python -c 'import sys; assert int(sys.stdin.read()) == 0'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT to_regclass('md.option_dictionary') IS NULL;" | python -c 'import sys; assert sys.stdin.read().strip() == "t"'
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-platform-cookie.txt http://127.0.0.1:8080/api/v1/platform/operations/status | python -c 'import json,sys; assert json.load(sys.stdin)["workers"] == []'
bad_platform_login_status=$(curl --silent --output /tmp/ztx-platform-bad-login.json --write-out '%{http_code}' --max-time 10 -X POST http://127.0.0.1:8080/api/v1/platform/auth/login -H 'content-type: application/json' -d '{"username":"ci.platform","password":"WrongPassword123"}')
test "$bad_platform_login_status" = "401"
login_status=$(curl --silent --show-error --max-time 10 -D /tmp/ztx-platform-login-headers.txt -c /tmp/ztx-platform-login-cookie.txt -o /tmp/ztx-platform-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/auth/login -H 'content-type: application/json' -d '{"username":"ci.platform","password":"ZtxPlatformCi123"}')
test "$login_status" = "200"
grep -Eiq '^set-cookie: ztx_platform_session=.*Path=/api/v1/platform;.*HttpOnly; SameSite=Strict' /tmp/ztx-platform-login-headers.txt
audit_events=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-platform-login-cookie.txt http://127.0.0.1:8080/api/v1/platform/audit)
printf '%s' "$audit_events" | python -c 'import json,sys; events=json.load(sys.stdin); assert any(e["eventType"] == "ADMIN_INITIALIZED" and e["outcome"] == "SUCCESS" for e in events); assert any(e["eventType"] == "LOGIN" and e["outcome"] == "FAILURE" for e in events); assert any(e["eventType"] == "LOGIN" and e["outcome"] == "SUCCESS" for e in events)'
tenant_create_status=$(curl --silent --show-error --max-time 180 -b /tmp/ztx-platform-login-cookie.txt -o /tmp/ztx-platform-tenant-create.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/documents/Platform%20Tenant/actions/create -H 'content-type: application/json' -d '{"code":"ci-tenant","name":"CI Tenant"}')
test "$tenant_create_status" = "200"
tenant_id=$(python -c 'import json; d=json.load(open("/tmp/ztx-platform-tenant-create.json")); t=d["tenant"]; assert t["code"] == "ci-tenant"; assert t["status"] == "ACTIVE"; assert t["lastError"] is None; assert t["version"] >= 1; print(t["id"])')
tenant_initial_version=$(python -c 'import json; print(json.load(open("/tmp/ztx-platform-tenant-create.json"))["tenant"]["version"])')
tenant_database_name=$(python -c 'import json,re; t=json.load(open("/tmp/ztx-platform-tenant-create.json"))["tenant"]; n=t["databaseName"]; assert re.fullmatch(r"ztx_[0-9a-f]{16}", n); assert len(n) == 20; assert "ci-tenant" not in n; print(n)')
tenant_setup_token=$(python -c 'import json; d=json.load(open("/tmp/ztx-platform-tenant-create.json")); t=d["setupToken"]; assert isinstance(t,str) and len(t) >= 40; print(t)')
original_tenant_setup_token="$tenant_setup_token"
docker compose exec -T postgres psql -U ztx -d ztx_platform -v ON_ERROR_STOP=1 -c "UPDATE platform.tenant SET status='FAILED', last_error='CI retry scenario', provisioning_lease_until=NULL WHERE id='$tenant_id';"
tenant_retry_status=$(curl --silent --show-error --max-time 180 -b /tmp/ztx-platform-login-cookie.txt -o /tmp/ztx-platform-tenant-retry.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/documents/Platform%20Tenant/actions/retry -H 'content-type: application/json' -d "{\"id\":\"$tenant_id\"}")
test "$tenant_retry_status" = "200"
tenant_setup_token=$(python -c 'import json; d=json.load(open("/tmp/ztx-platform-tenant-retry.json")); assert d["tenant"]["status"] == "ACTIVE"; t=d["setupToken"]; assert isinstance(t,str) and len(t) >= 40; print(t)')
test "$tenant_setup_token" != "$original_tenant_setup_token"
expired_setup_payload=$(TENANT_TOKEN="$original_tenant_setup_token" python -c 'import json,os; print(json.dumps({"tenantCode":"ci-tenant","token":os.environ["TENANT_TOKEN"],"username":"old.tenant.admin","password":"TenantAdminCi123"}))')
expired_setup_status=$(curl --silent --show-error --max-time 30 -o /tmp/ztx-platform-expired-setup.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/setup -H 'content-type: application/json' -d "$expired_setup_payload")
test "$expired_setup_status" = "400"
tenant_setup_payload=$(TENANT_TOKEN="$tenant_setup_token" python -c 'import json,os; print(json.dumps({"tenantCode":"ci-tenant","token":os.environ["TENANT_TOKEN"],"username":"tenant.admin","password":"TenantAdminCi123"}))')
tenant_setup_status=$(curl --silent --show-error --max-time 30 -D /tmp/ztx-tenant-setup-headers.txt -c /tmp/ztx-tenant-setup-cookie.txt -o /tmp/ztx-tenant-setup.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/setup -H 'content-type: application/json' -d "$tenant_setup_payload")
test "$tenant_setup_status" = "201"
grep -Eiq "^set-cookie: ztx_tenant_session=${tenant_id}[.].*Path=/api/v1;.*HttpOnly; SameSite=Strict" /tmp/ztx-tenant-setup-headers.txt
python -c 'import json; d=json.load(open("/tmp/ztx-tenant-setup.json")); assert d["tenantCode"] == "ci-tenant"; assert d["username"] == "tenant.admin"; assert d["role"] == "TENANT_ADMIN"'
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-setup-cookie.txt http://127.0.0.1:8080/api/v1/tenant/auth/me | python -c 'import json,sys; d=json.load(sys.stdin); assert d["tenantCode"] == "ci-tenant"; assert d["username"] == "tenant.admin"'
tenant_setup_replay_status=$(curl --silent --show-error --max-time 30 -o /tmp/ztx-tenant-setup-replay.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/setup -H 'content-type: application/json' -d "$tenant_setup_payload")
test "$tenant_setup_replay_status" = "400"
tenant_bad_login_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-tenant-bad-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/login -H 'content-type: application/json' -d '{"tenantCode":"ci-tenant","username":"tenant.admin","password":"WrongTenantPassword123"}')
test "$tenant_bad_login_status" = "401"
tenant_login_status=$(curl --silent --show-error --max-time 30 -D /tmp/ztx-tenant-login-headers.txt -c /tmp/ztx-tenant-login-cookie.txt -o /tmp/ztx-tenant-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/login -H 'content-type: application/json' -d '{"tenantCode":"ci-tenant","username":"tenant.admin","password":"TenantAdminCi123"}')
test "$tenant_login_status" = "200"
grep -Eiq "^set-cookie: ztx_tenant_session=${tenant_id}[.].*Path=/api/v1;.*HttpOnly; SameSite=Strict" /tmp/ztx-tenant-login-headers.txt
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt http://127.0.0.1:8080/api/v1/tenant/auth/me | python -c 'import json,sys; d=json.load(sys.stdin); assert d["username"] == "tenant.admin"'
# 租户认证同样必须在 BodyHandler 读取阶段限流，超限请求不能创建登录尝试记录。
tenant_attempts_before=$(docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM iam.tenant_login_attempt;")
oversized_tenant_body=$(python -c 'import json; print(json.dumps({"tenantCode":"ci-tenant","username":"oversized.ci","password":"A"*20000}))')
oversized_tenant_login_status=$(curl --silent --show-error --max-time 10 --http1.1 -o /tmp/ztx-tenant-oversized-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/login -H 'content-type: application/json' -H 'Transfer-Encoding: chunked' --data-binary "$oversized_tenant_body")
test "$oversized_tenant_login_status" = "413"
grep -q 'REQUEST_BODY_TOO_LARGE' /tmp/ztx-tenant-oversized-login.json
tenant_attempts_after=$(docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM iam.tenant_login_attempt;")
test "$tenant_attempts_before" = "$tenant_attempts_after"
# 创建真实 TENANT_USER 账号，复用 CI 管理员已生成的密码哈希，避免在脚本中实现密码算法。
tenant_user_id=$(python -c 'import uuid; print(uuid.uuid4())')
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -v ON_ERROR_STOP=1 -c "INSERT INTO iam.tenant_user (id, username, password_hash, role) SELECT '$tenant_user_id', 'tenant.user', password_hash, 'TENANT_USER' FROM iam.tenant_user WHERE username='tenant.admin';"
tenant_user_login_status=$(curl --silent --show-error --max-time 30 -D /tmp/ztx-tenant-user-login-headers.txt -c /tmp/ztx-tenant-user-cookie.txt -o /tmp/ztx-tenant-user-login.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/login -H 'content-type: application/json' -d '{"tenantCode":"ci-tenant","username":"tenant.user","password":"TenantAdminCi123"}')
test "$tenant_user_login_status" = "200"
python -c 'import json; d=json.load(open("/tmp/ztx-tenant-user-login.json")); assert d["username"] == "tenant.user"; assert d["role"] == "TENANT_USER"'
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt http://127.0.0.1:8080/api/v1/tenant/auth/me | python -c 'import json,sys; d=json.load(sys.stdin); assert d["username"] == "tenant.user"; assert d["role"] == "TENANT_USER"'
unauthenticated_document_status=$(curl --silent --output /tmp/ztx-tenant-unauthorized-document.json --write-out '%{http_code}' --max-time 10 http://127.0.0.1:8080/api/v1/documents/supplier)
test "$unauthenticated_document_status" = "401"
unauthenticated_number_rules_status=$(curl --silent --output /tmp/ztx-tenant-unauthorized-number-rules.json --write-out '%{http_code}' --max-time 10 http://127.0.0.1:8080/api/v1/number-rules)
test "$unauthenticated_number_rules_status" = "401"
unauthenticated_metadata_status=$(curl --silent --output /tmp/ztx-tenant-unauthorized-metadata.json --write-out '%{http_code}' --max-time 10 http://127.0.0.1:8080/api/v1/metadata/Supplier)
test "$unauthenticated_metadata_status" = "401"
tenant_logout_status=$(curl --silent --show-error --max-time 10 -b /tmp/ztx-tenant-setup-cookie.txt -c /tmp/ztx-tenant-setup-cookie.txt -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/tenant/auth/logout)
test "$tenant_logout_status" = "204"
tenant_revoked_session_status=$(curl --silent --output /tmp/ztx-tenant-revoked-session.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-setup-cookie.txt http://127.0.0.1:8080/api/v1/tenant/auth/me)
test "$tenant_revoked_session_status" = "401"
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.tenant WHERE id='$tenant_id' AND tenant_code='ci-tenant' AND status='ACTIVE' AND database_name='$tenant_database_name';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.tenant WHERE id='$tenant_id' AND version >= 1 AND created_by IS NOT NULL AND modified_by IS NOT NULL AND created_at IS NOT NULL AND modified_at IS NOT NULL;" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.tenant_provisioning_task WHERE tenant_id='$tenant_id' AND status='SUCCEEDED' AND attempt IN (1,2);" | python -c 'import sys; assert int(sys.stdin.read()) == 2'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM platform.tenant_info WHERE id='$tenant_id' AND code='ci-tenant';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
# 企业数据库只包含自己的字典；平台生命周期字典不复制到企业库。
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.option_dictionary WHERE dictionary_code='record_status';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.option_dictionary WHERE dictionary_code='platform_tenant_status';" | python -c 'import sys; assert int(sys.stdin.read()) == 0'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT to_regclass('platform.option_dictionary') IS NULL;" | python -c 'import sys; assert sys.stdin.read().strip() == "t"'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.option_dictionary_item item JOIN md.option_dictionary dictionary ON dictionary.id=item.option_dictionary_id WHERE dictionary.dictionary_code='record_status' AND item.value IN ('Active','Disabled');" | python -c 'import sys; assert int(sys.stdin.read()) == 2'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.currency WHERE currency_code='USD';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.unit WHERE unit_code='EA';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema IN ('platform','iam','audit','pur','md','mfg') AND column_name='tenant_id';" | python -c 'import sys; assert int(sys.stdin.read()) == 0'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM iam.tenant_user WHERE username='tenant.admin' AND role='TENANT_ADMIN' AND status='ACTIVE';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT count(*) FROM iam.tenant_admin_setup_token WHERE consumed_at IS NOT NULL AND length(token_hash)=64;" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d "$tenant_database_name" -tAc "SELECT to_regclass('platform.tenant') IS NULL;" | python -c 'import sys; assert sys.stdin.read().strip() == "t"'
tenant_cookie_value=$(awk '$6 == "ztx_tenant_session" { print $7; exit }' /tmp/ztx-tenant-login-cookie.txt)
test -n "$tenant_cookie_value"
{
  echo "ZTX_TENANT_DATABASE_NAME=$tenant_database_name"
  echo "ZTX_TENANT_AUTH_COOKIE=ztx_tenant_session=$tenant_cookie_value"
  echo "ZTX_PLATFORM_TENANT_ID=$tenant_id"
  echo "ZTX_PLATFORM_TENANT_CODE=ci-tenant"
} >> "$GITHUB_ENV"
logout_status=$(curl --silent --show-error --max-time 10 -b /tmp/ztx-platform-login-cookie.txt -c /tmp/ztx-platform-login-cookie.txt -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/platform/auth/logout)
test "$logout_status" = "204"
revoked_session_status=$(curl --silent --output /tmp/ztx-platform-revoked-session.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-platform-login-cookie.txt http://127.0.0.1:8080/api/v1/platform/auth/me)
test "$revoked_session_status" = "401"
unauthenticated_audit_status=$(curl --silent --output /tmp/ztx-platform-unauthorized-audit.json --write-out '%{http_code}' --max-time 10 http://127.0.0.1:8080/api/v1/platform/audit)
test "$unauthenticated_audit_status" = "401"
second_init_status=$(curl --silent --output /tmp/ztx-platform-second-init.json --write-out '%{http_code}' --max-time 10 -X POST http://127.0.0.1:8080/api/v1/platform/auth/initialize -H 'content-type: application/json' -d '{"username":"second-admin","password":"ZtxPlatformCi456"}')
test "$second_init_status" = "409"
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM iam.platform_admin WHERE username='ci.platform';" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM iam.platform_admin_session WHERE revoked_at IS NOT NULL;" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM audit.platform_security_event WHERE event_type IN ('ADMIN_INITIALIZED','LOGIN','LOGOUT');" | python -c 'import sys; assert int(sys.stdin.read()) >= 4'
docker compose exec -T postgres psql -U ztx -d postgres -tAc "SELECT NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='ztx_erp');" | python -c 'import sys; assert sys.stdin.read().strip() == "t"'
# 仅增加 JSON Metadata 后，Runtime 必须自动建表并提供 create/get/update/list/getValue。
curl() {
  local request_url=""
  local request_method="GET"
  local previous=""
  for argument in "$@"; do
    if [[ "$previous" == "-X" ]]; then request_method="$argument"; fi
    if [[ "$argument" == http://* || "$argument" == https://* ]]; then request_url="$argument"; fi
    previous="$argument"
  done
  printf '%s %s\n' "$request_method" "$request_url" >> /tmp/ztx-curl-trace.log
  if command curl -b /tmp/ztx-tenant-login-cookie.txt "$@"; then
    return 0
  else
    local curl_status=$?
    echo "租户 API 请求失败（curl exit=$curl_status）：$request_method $request_url"
    tail -n 40 /tmp/ztx-curl-trace.log || true
    tail -n 200 /tmp/ztx-server.log || true
    return "$curl_status"
  fi
}
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT to_regclass('ci.ci_metadata_probe') IS NOT NULL;" | grep -q '^t$'
probe=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt -X POST http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe -H 'content-type: application/json' -d '{"subject":"Metadata-only document","description":"No Kotlin class or Flyway migration","public_note":"Public note"}')
probe_id=$(printf '%s' "$probe" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["subject"] == "Metadata-only document"; assert d["description"] == "No Kotlin class or Flyway migration"; assert d["version"] == 1; print(d["id"])')
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$probe_id" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["description"] == "No Kotlin class or Flyway migration"'
probe_update=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt -X PUT "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$probe_id" -H 'content-type: application/json' -d '{"version":1,"subject":"Updated metadata-only document","description":"Generic Runtime CRUD","public_note":"Updated public note"}')
printf '%s' "$probe_update" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert d["subject"] == "Updated metadata-only document"'
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt 'http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe?page=1&pageSize=10' | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 1; assert d["items"][0]["subject"] == "Updated metadata-only document"'
curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-login-cookie.txt "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$probe_id/values/subject" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["value"] == "Updated metadata-only document"'
# TENANT_USER 的真实会话必须执行 Metadata 字段裁剪和 Runtime 读写授权。
user_metadata=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt http://127.0.0.1:8080/api/v1/metadata/ci_metadata_probe)
printf '%s' "$user_metadata" | python -c 'import json,sys; m=json.load(sys.stdin)["metadata"]; f={x["name"]:x for x in m["fields"]}; assert set(f)=={"subject","public_note"}; assert f["subject"]["readOnly"] is True; assert f["public_note"]["readOnly"] is False; assert m["views"]["list"]["fields"]==["subject","public_note"]; assert m["views"]["list"]["search"]["fields"]==["subject","public_note"]'
user_document=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$probe_id")
printf '%s' "$user_document" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["subject"]=="Updated metadata-only document"; assert "description" not in d'
user_list=$(curl --fail --silent --show-error --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt 'http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe?page=1&pageSize=10')
printf '%s' "$user_list" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"]==1; assert "description" not in d["items"][0]'
user_field_status=$(curl --silent --output /tmp/ztx-user-secret-field.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$probe_id/values/description")
test "$user_field_status" = "403"
user_search_status=$(curl --silent --output /tmp/ztx-user-secret-search.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt 'http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe?page=1&pageSize=10&searchFields=description&search=secret')
test "$user_search_status" = "403"
user_denied_create_status=$(curl --silent --output /tmp/ztx-user-denied-create.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X POST http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe -H 'content-type: application/json' -d '{"subject":"Forbidden subject"}')
test "$user_denied_create_status" = "403"
user_allowed_create_status=$(curl --silent --output /tmp/ztx-user-allowed-create.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X POST http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe -H 'content-type: application/json' -d '{"public_note":"Allowed by Metadata"}')
test "$user_allowed_create_status" = "201"
printf '%s' "$(cat /tmp/ztx-user-allowed-create.json)" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["public_note"]=="Allowed by Metadata"; assert "description" not in d'
user_created_id=$(python -c 'import json; print(json.load(open("/tmp/ztx-user-allowed-create.json"))["id"])')
user_allowed_update_status=$(curl --silent --output /tmp/ztx-user-allowed-update.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X PUT "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$user_created_id" -H 'content-type: application/json' -d '{"version":1,"public_note":"Updated by TENANT_USER"}')
test "$user_allowed_update_status" = "200"
python -c 'import json; d=json.load(open("/tmp/ztx-user-allowed-update.json")); assert d["version"]==2; assert d["public_note"]=="Updated by TENANT_USER"; assert "description" not in d'
user_denied_update_status=$(curl --silent --output /tmp/ztx-user-denied-update.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X PUT "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$user_created_id" -H 'content-type: application/json' -d '{"version":2,"subject":"Forbidden update"}')
test "$user_denied_update_status" = "403"
user_denied_delete_status=$(curl --silent --output /tmp/ztx-user-denied-delete.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X DELETE "http://127.0.0.1:8080/api/v1/documents/ci_metadata_probe/$user_created_id" -H 'content-type: application/json' -d '{"version":2}')
test "$user_denied_delete_status" = "403"
user_denied_action_status=$(curl --silent --output /tmp/ztx-user-denied-action.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt -X POST "http://127.0.0.1:8080/api/v1/purchase-orders/$probe_id/summary" -H 'content-type: application/json' -d '{}')
test "$user_denied_action_status" = "403"
user_number_rules_status=$(curl --silent --output /tmp/ztx-user-number-rules.json --write-out '%{http_code}' --max-time 10 -b /tmp/ztx-tenant-user-cookie.txt http://127.0.0.1:8080/api/v1/number-rules)
test "$user_number_rules_status" = "403"
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM information_schema.columns WHERE (table_schema, table_name, column_name, data_type, is_nullable) IN (('mfg','work_order','status','text','NO'), ('mfg','work_order','subject','text','NO'), ('mfg','work_order_task','operation','text','NO'), ('mfg','work_order_task','work_center','text','YES'));" | python -c 'import sys; assert sys.stdin.read().strip() == "4"'
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/health/live
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/api/v1/metadata/purchase_order | grep -q '"valid":true'
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='pur' AND table_name='purchase_order' AND column_name='purchase_order_no') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='md' AND table_name='supplier' AND column_name='supplier_code') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='md' AND table_name='item' AND column_name='item_code') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='mfg' AND table_name='work_order' AND column_name='work_order_no') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='pur' AND table_name='purchase_order_line' AND column_name='line_no' AND data_type='integer') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='mfg' AND table_name='work_order_task' AND column_name='line_no' AND data_type='integer') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE (table_schema, table_name, column_name) IN (('pur','purchase_order','code'),('md','supplier','code'),('md','item','code'),('mfg','work_order','code'),('pur','purchase_order_line','code'),('mfg','work_order_task','code')));" | grep -q '^t$'
rules=$(curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/api/v1/number-rules)
printf '%s' "$rules" | python -c 'import json,sys; d=json.load(sys.stdin); r={x["doctype"]:x for x in d["items"]}; assert r["purchase_order"]["rule"]["mode"] == "AUTO"; assert r["purchase_order"]["rule"]["numberField"] == "purchase_order_no"; assert r["purchase_order"]["rule"]["pattern"] == "PO{YY}{SEQ:4}"; assert r["supplier"]["rule"]["mode"] == "MANUAL"; assert r["supplier"]["rule"]["allowEditAfterCreate"] is True; assert r["item"]["rule"]["mode"] == "MANUAL"; assert r["item"]["rule"]["allowEditAfterCreate"] is True'
invalid_number_rule_status=$(curl --silent --output /tmp/ztx-invalid-number-rule.json --write-out '%{http_code}' -X PUT http://127.0.0.1:8080/api/v1/number-rules/purchase_order -H 'content-type: application/json' -d '{"numberField":"purchase_order_no","mode":"AUTO","pattern":"PO{SEQ:0}","resetPeriod":"YEARLY","allowEditAfterCreate":false}')
test "$invalid_number_rule_status" = "400"
supplier_create_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-supplier-create.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/documents/supplier -H 'content-type: application/json' -d '{"supplier_code":"CI-SUP-001","supplier_name":"CI Test Supplier","status":"Active"}')
if [ "$supplier_create_status" != "201" ]; then
  echo "供应商创建失败：HTTP $supplier_create_status"
  cat /tmp/ztx-supplier-create.json
  exit 1
fi
supplier=$(cat /tmp/ztx-supplier-create.json)
supplier_id=$(printf '%s' "$supplier" | python -c 'import json,sys; print(json.load(sys.stdin)["id"])')
item=$(curl --fail --silent --show-error --max-time 10 -X POST http://127.0.0.1:8080/api/v1/documents/item -H 'content-type: application/json' -d '{"item_code":"CI-ITEM-001","item_name":"CI Test Item","item_type":"Raw Material","description":"CI master data"}')
item_id=$(printf '%s' "$item" | python -c 'import json,sys; print(json.load(sys.stdin)["id"])')
printf '%s' "$supplier" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["supplier_code"] == "CI-SUP-001"; assert d["version"] == 1'
duplicate_supplier_status=$(curl --silent --max-time 10 --output /tmp/ztx-duplicate-supplier.json --write-out '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/documents/supplier -H 'content-type: application/json' -d '{"supplier_code":"CI-SUP-001","supplier_name":"Duplicate Supplier","status":"Active"}')
test "$duplicate_supplier_status" = "409"
supplier_number_edit=$(curl --fail --silent --show-error -X PUT "http://127.0.0.1:8080/api/v1/documents/supplier/$supplier_id" -H 'content-type: application/json' -d '{"version":1,"supplier_code":"CI-SUP-CHANGED","supplier_name":"CI Test Supplier","status":"Active"}')
printf '%s' "$supplier_number_edit" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert d["supplier_code"] == "CI-SUP-CHANGED"'
printf '%s' "$item" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["item_code"] == "CI-ITEM-001"; assert d["version"] == 1'
curl --fail --silent --show-error http://127.0.0.1:8080/api/v1/documents/supplier/$supplier_id | python -c 'import json,sys; assert json.load(sys.stdin)["supplier_name"] == "CI Test Supplier"'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/documents/supplier?page=1&pageSize=10' | python -c 'import json,sys; assert json.load(sys.stdin)["total"] == 1'
supplier_update=$(curl --fail --silent --show-error -X PUT "http://127.0.0.1:8080/api/v1/documents/supplier/$supplier_id" -H 'content-type: application/json' -d '{"version":2,"supplier_code":"CI-SUP-CHANGED","supplier_name":"CI Updated Supplier","status":"Active"}')
printf '%s' "$supplier_update" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 3; assert d["supplier_code"] == "CI-SUP-CHANGED"; assert d["supplier_name"] == "CI Updated Supplier"'
curl --fail --silent --show-error "http://127.0.0.1:8080/api/v1/documents/supplier/$supplier_id/values/supplier_name" | python -c 'import json,sys; assert json.load(sys.stdin)["value"] == "CI Updated Supplier"'
supplier_conflict_status=$(curl --silent --max-time 10 --output /tmp/ztx-supplier-conflict.json --write-out '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/supplier/$supplier_id" -H 'content-type: application/json' -d '{"version":1,"supplier_code":"CI-SUP-001","supplier_name":"Stale Supplier","status":"Active"}')
test "$supplier_conflict_status" = "409"
curl --fail --silent --show-error http://127.0.0.1:8080/api/v1/documents/item/$item_id | python -c 'import json,sys; assert json.load(sys.stdin)["item_name"] == "CI Test Item"'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/documents/item?page=1&pageSize=10' | python -c 'import json,sys; assert json.load(sys.stdin)["total"] == 1'
item_number_update=$(curl --fail --silent --show-error -X PUT "http://127.0.0.1:8080/api/v1/documents/item/$item_id" -H 'content-type: application/json' -d '{"version":1,"item_code":"CI-ITEM-CHANGED","item_name":"CI Test Item","item_type":"Raw Material","description":"CI master data"}')
printf '%s' "$item_number_update" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert d["item_code"] == "CI-ITEM-CHANGED"'
item_update=$(curl --fail --silent --show-error -X PUT "http://127.0.0.1:8080/api/v1/documents/item/$item_id" -H 'content-type: application/json' -d '{"version":2,"item_code":"CI-ITEM-CHANGED","item_name":"CI Updated Item","item_type":"Raw Material","description":"CI master data"}')
printf '%s' "$item_update" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 3; assert d["item_code"] == "CI-ITEM-CHANGED"; assert d["item_name"] == "CI Updated Item"'
curl --fail --silent --show-error "http://127.0.0.1:8080/api/v1/documents/item/$item_id/values/item_name" | python -c 'import json,sys; assert json.load(sys.stdin)["value"] == "CI Updated Item"'
item_conflict_status=$(curl --silent --max-time 10 --output /tmp/ztx-item-conflict.json --write-out '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/item/$item_id" -H 'content-type: application/json' -d '{"version":1,"item_code":"CI-ITEM-001","item_name":"Stale Item","item_type":"Raw Material","description":"CI master data"}')
test "$item_conflict_status" = "409"
payload=$(printf '{"supplier":"%s","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-01","items":[{"item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":2,"unit_price":12.5},{"item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":5}]}' "$supplier_id" "$item_id" "$item_id")
created=$(curl --fail --silent --show-error --max-time 10 -X POST http://127.0.0.1:8080/api/v1/documents/purchase_order -H 'content-type: application/json' -d "$payload")
order_id=$(printf '%s' "$created" | python -c 'import json,sys; print(json.load(sys.stdin)["id"])')
printf '%s' "$created" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["status"] == "Draft"; assert d["version"] == 1; assert __import__("re").fullmatch(r"PO[0-9]{2}[0-9]{4}", d["purchase_order_no"]); assert [x["line_no"] for x in d["items"]] == [1, 2]; assert round(d["total_amount"], 2) == 30.00; assert len(d["items"]) == 2; assert d["supplier_display"] == "CI Updated Supplier"; assert d["items"][0]["item_display"] == "CI Updated Item"; assert d["items"][0]["id"]'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=10' | python -c 'import json,sys; d=json.load(sys.stdin); assert d["items"][0]["supplier_display"] == "CI Updated Supplier"'
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id" | python -c 'import json,sys; d=json.load(sys.stdin); assert len(d["items"]) == 2; assert d["items"][0]["quantity"] == 2'
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=20" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["page"] == 1; assert d["pageSize"] == 20; assert d["total"] >= 1'
# 列表搜索、筛选和排序必须在 PostgreSQL 查询中执行，且 Link 字段按关联单据显示值搜索。
filtered_orders=$(curl --fail --silent --show-error --max-time 10 'http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=20&search=CI%20Updated%20Supplier&filterField=status&filterValue=Draft&sortField=order_date&sortDirection=desc')
printf '%s' "$filtered_orders" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 1; assert d["items"][0]["supplier_display"] == "CI Updated Supplier"'
nested_filters=$(python -c 'import json,urllib.parse; f={"type":"group","logic":"or","children":[{"type":"group","logic":"and","children":[{"type":"condition","field":"status","operator":"eq","value":"Draft"},{"type":"condition","field":"total_amount","operator":"gte","value":30}]},{"type":"group","logic":"and","children":[{"type":"condition","field":"order_date","operator":"eq","value":"2026-12-01"},{"type":"condition","field":"status","operator":"eq","value":"Draft"}]}]}; print(urllib.parse.quote(json.dumps(f,separators=(",",":"))))')
nested_result=$(curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=20&filters=$nested_filters")
printf '%s' "$nested_result" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 1; assert d["items"][0]["supplier_display"] == "CI Updated Supplier"'
link_filter=$(python -c 'import json,sys,urllib.parse; f={"type":"condition","field":"supplier","operator":"eq","value":sys.argv[1]}; print(urllib.parse.quote(json.dumps(f,separators=(",",":"))))' "$supplier_id")
link_filtered=$(curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=20&filters=$link_filter")
printf '%s' "$link_filtered" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 1; assert d["items"][0]["supplier_display"] == "CI Updated Supplier"'
invalid_filter_status=$(curl --silent --output /tmp/ztx-invalid-filter.json --write-out '%{http_code}' --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=20&filters=%7B%22type%22%3A%22condition%22%2C%22field%22%3A%22unsafe_field%22%2C%22operator%22%3A%22eq%22%2C%22value%22%3A%22x%22%7D")
test "$invalid_filter_status" = "400"
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/references/Supplier?q=CI%20Updated%20Supplier' | python -c 'import json,sys; d=json.load(sys.stdin); assert len(d["items"]) == 1; assert d["items"][0]["label"] == "CI Updated Supplier"'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/references/Item?q=CI%20Updated%20Item' | python -c 'import json,sys; d=json.load(sys.stdin); assert len(d["items"]) == 1; assert d["items"][0]["label"] == "CI Updated Item"'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/references/Currency?q=USD' | python -c 'import json,sys; d=json.load(sys.stdin); assert d["items"][0]["label"] == "USD"'
curl --fail --silent --show-error 'http://127.0.0.1:8080/api/v1/references/Unit?q=EA' | python -c 'import json,sys; d=json.load(sys.stdin); assert d["items"][0]["label"] == "EA"'
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id/values/total_amount" | python -c 'import json,sys; assert round(json.load(sys.stdin)["value"], 2) == 30.00'
line_id=$(printf '%s' "$created" | python -c 'import json,sys; print(json.load(sys.stdin)["items"][0]["id"])')
second_line_id=$(printf '%s' "$created" | python -c 'import json,sys; print(json.load(sys.stdin)["items"][1]["id"])')
update_payload=$(printf '{"version":1,"supplier":"%s","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-02","items":[{"id":"%s","item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":3,"unit_price":12.5},{"item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":5}]}' "$supplier_id" "$line_id" "$item_id" "$item_id")
updated_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-purchase-order-update.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id" -H 'content-type: application/json' -d "$update_payload")
case "$updated_status" in 2*) ;; *) echo "采购订单完整目标态更新失败：HTTP $updated_status"; cat /tmp/ztx-purchase-order-update.json; exit 1 ;; esac
updated=$(cat /tmp/ztx-purchase-order-update.json)
printf '%s' "$updated" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert round(d["total_amount"], 2) == 42.50; assert len(d["items"]) == 2; assert d["items"][0]["id"] == sys.argv[1]; assert d["items"][1]["id"] not in (sys.argv[1], sys.argv[2])' "$line_id" "$second_line_id"
stale_status=$(curl --silent --max-time 10 --output /tmp/ztx-stale-update.json --write-out '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id" -H 'content-type: application/json' -d "$update_payload")
test "$stale_status" = "409"
orders_before=$(curl --fail --silent 'http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=100' | python -c 'import json,sys; print(json.load(sys.stdin)["total"])')
missing_supplier_status=$(curl --silent --max-time 10 --output /tmp/ztx-missing-supplier.json --write-out '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/documents/purchase_order -H 'content-type: application/json' -d '{"supplier":"00000000-0000-0000-0000-000000000199","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-01","items":[{"item":"'$item_id'","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":1}]}')
test "$missing_supplier_status" = "400"
missing_item_status=$(curl --silent --max-time 10 --output /tmp/ztx-missing-item.json --write-out '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/documents/purchase_order -H 'content-type: application/json' -d '{"supplier":"'$supplier_id'","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-01","items":[{"item":"00000000-0000-0000-0000-000000000199","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":1}]}')
test "$missing_item_status" = "400"
orders_after=$(curl --fail --silent 'http://127.0.0.1:8080/api/v1/documents/purchase_order?page=1&pageSize=100' | python -c 'import json,sys; print(json.load(sys.stdin)["total"])')
test "$orders_before" = "$orders_after"
work_order=$(curl --fail --silent --show-error --max-time 10 -X POST http://127.0.0.1:8080/api/v1/documents/work_order -H 'content-type: application/json' -d '{"subject":"CI Assembly Work Order","status":"Planned","planned_start_date":"2026-12-02","tasks":[{"operation":"Prepare Material","work_center":"WC-01","planned_hours":1.5},{"operation":"Assembly","work_center":"WC-02","planned_hours":2.25}]}')
work_order_id=$(printf '%s' "$work_order" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["subject"] == "CI Assembly Work Order"; assert len(d["tasks"]) == 2; assert __import__("re").fullmatch(r"WO[0-9]{2}[0-9]{4}", d["work_order_no"]); assert [x["line_no"] for x in d["tasks"]] == [1, 2]; print(d["id"])')
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/work_order/$work_order_id" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["tasks"][1]["operation"] == "Assembly"; assert float(d["tasks"][1]["planned_hours"]) == 2.25'
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/documents/work_order/$work_order_id/values/subject" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["field"] == "subject"; assert d["value"] == "CI Assembly Work Order"'
curl --fail --silent --show-error --max-time 10 'http://127.0.0.1:8080/api/v1/documents/work_order?page=1&pageSize=10' | python -c 'import json,sys; d=json.load(sys.stdin); assert d["total"] == 1'
work_order_update=$(curl --fail --silent --show-error --max-time 10 -X PUT "http://127.0.0.1:8080/api/v1/documents/work_order/$work_order_id" -H 'content-type: application/json' -d '{"version":1,"subject":"CI Updated Work Order","status":"Released","planned_start_date":"2026-12-03","tasks":[{"operation":"Assembly","work_center":"WC-03","planned_hours":3.0}]}')
printf '%s' "$work_order_update" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert d["subject"] == "CI Updated Work Order"; assert len(d["tasks"]) == 1'
stale_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-work-order-stale.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/work_order/$work_order_id" -H 'content-type: application/json' -d '{"version":1,"subject":"Stale Work Order","status":"Planned","tasks":[{"operation":"Stale Update"}]}')
test "$stale_status" = "409"
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:8080/api/v1/metadata/work_order" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["valid"] is True; assert d["metadata"]["doctype"] == "Work Order"'
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM platform.flyway_schema_history WHERE version = '7' AND success;" | grep -q ^1
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM platform.flyway_schema_history WHERE version = '12' AND success;" | grep -qx 1
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM information_schema.schemata WHERE schema_name = 'mtn';" | grep -qx 0
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM platform.document_number_rule WHERE doctype = 'Maintenance Request';" | grep -qx 0
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM platform.document_number_counter WHERE doctype = 'Maintenance Request';" | grep -qx 0
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM md.option_dictionary WHERE dictionary_code = 'maintenance_request_status';" | grep -qx 0
# 两个请求同时使用同一版本更新同一供应商，只允许一个成功。
concurrent_supplier=$(curl --fail --silent --show-error -X POST http://127.0.0.1:8080/api/v1/documents/supplier -H 'content-type: application/json' -d '{"supplier_code":"CI-CONCURRENT-001","supplier_name":"Concurrent Supplier","status":"Active"}')
concurrent_supplier_id=$(printf '%s' "$concurrent_supplier" | python -c 'import json,sys; print(json.load(sys.stdin)["id"])')
concurrent_payload_a='{"version":1,"supplier_code":"CI-CONCURRENT-001","supplier_name":"Concurrent Winner A","status":"Active"}'
concurrent_payload_b='{"version":1,"supplier_code":"CI-CONCURRENT-001","supplier_name":"Concurrent Winner B","status":"Active"}'
curl --silent --show-error --max-time 10 -o /tmp/ztx-concurrent-a.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/supplier/$concurrent_supplier_id" -H 'content-type: application/json' -d "$concurrent_payload_a" > /tmp/ztx-concurrent-a.status &
concurrent_pid_a=$!
curl --silent --show-error --max-time 10 -o /tmp/ztx-concurrent-b.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/supplier/$concurrent_supplier_id" -H 'content-type: application/json' -d "$concurrent_payload_b" > /tmp/ztx-concurrent-b.status &
concurrent_pid_b=$!
wait "$concurrent_pid_a"
wait "$concurrent_pid_b"
concurrent_status_a=$(cat /tmp/ztx-concurrent-a.status)
concurrent_status_b=$(cat /tmp/ztx-concurrent-b.status)
case "$concurrent_status_a:$concurrent_status_b" in
  200:409|409:200) ;;
  *)
    echo "并发乐观锁结果不正确：A=$concurrent_status_a B=$concurrent_status_b"
    cat /tmp/ztx-concurrent-a.json /tmp/ztx-concurrent-b.json
    exit 1
    ;;
esac
curl --fail --silent --show-error "http://127.0.0.1:8080/api/v1/documents/supplier/$concurrent_supplier_id" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert d["supplier_name"] in ("Concurrent Winner A", "Concurrent Winner B")'
# 故意让子表写入失败，确认父单据与子表在同一事务中回滚。
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -v ON_ERROR_STOP=1 -c "ALTER TABLE pur.purchase_order_line DROP CONSTRAINT IF EXISTS ci_force_child_failure;"
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -v ON_ERROR_STOP=1 -c "ALTER TABLE pur.purchase_order_line ADD CONSTRAINT ci_force_child_failure CHECK (unit_price <> 12345);"
rollback_orders_before=$(docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM pur.purchase_order;")
rollback_payload=$(printf '{"supplier":"%s","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-03","items":[{"item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":12345}]}' "$supplier_id" "$item_id")
rollback_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-child-rollback.json -w '%{http_code}' -X POST http://127.0.0.1:8080/api/v1/documents/purchase_order -H 'content-type: application/json' -d "$rollback_payload")
rollback_orders_after=$(docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -tAc "SELECT count(*) FROM pur.purchase_order;")
if [[ "$rollback_status" == 2* ]] || [ "$rollback_orders_before" != "$rollback_orders_after" ]; then
  echo "创建时子表写入失败后父单据未正确回滚：HTTP=$rollback_status before=$rollback_orders_before after=$rollback_orders_after"
  cat /tmp/ztx-child-rollback.json
  exit 1
fi
# 更新时故意让子表写入失败，父单据版本和原有明细必须保持不变。
rollback_update_payload=$(printf '{"version":2,"supplier":"%s","currency":"00000000-0000-0000-0000-000000000102","order_date":"2026-12-04","items":[{"item":"%s","unit":"00000000-0000-0000-0000-000000000104","quantity":1,"unit_price":12345}]}' "$supplier_id" "$item_id")
rollback_update_status=$(curl --silent --show-error --max-time 10 -o /tmp/ztx-child-update-rollback.json -w '%{http_code}' -X PUT "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id" -H 'content-type: application/json' -d "$rollback_update_payload")
docker compose exec -T postgres psql -U ztx  -d "$tenant_database_name" -v ON_ERROR_STOP=1 -c "ALTER TABLE pur.purchase_order_line DROP CONSTRAINT ci_force_child_failure;"
if [[ "$rollback_update_status" == 2* ]]; then
  echo "更新时子表写入失败却返回成功：HTTP=$rollback_update_status"
  cat /tmp/ztx-child-update-rollback.json
  exit 1
fi
curl --fail --silent --show-error "http://127.0.0.1:8080/api/v1/documents/purchase_order/$order_id" | python -c 'import json,sys; d=json.load(sys.stdin); assert d["version"] == 2; assert round(d["total_amount"], 2) == 42.50; assert len(d["items"]) == 2'
# Schema Synchronizer、Flyway 漂移与生产只读校验由 fastTest 中的 PostgreSQL Testcontainers 测试覆盖。
# Schema 验收独立运行，不再重复启动应用进程。
# 在真实 API 浏览器验收前重新确认服务可用，必要时重启并等待 ready。
if ! curl --silent --fail --max-time 2 http://127.0.0.1:8080/health/ready >/dev/null; then
  ./gradlew run > /tmp/ztx-server-live.log 2>&1 &
  echo $! > /tmp/ztx-server-live.pid
  for attempt in $(seq 1 60); do
    if curl --silent --fail --max-time 2 http://127.0.0.1:8080/health/ready >/dev/null; then
      break
    fi
    sleep 1
  done
fi
if ! curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8080/health/ready; then
  cat /tmp/ztx-server-live.log || cat /tmp/ztx-server.log || true
  exit 1
fi
}

verify_tenant_api_persistence() {
docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.tenant WHERE id='$ZTX_PLATFORM_TENANT_ID' AND tenant_name='CI Tenant API Updated' AND version > 1;" | python -c 'import sys; assert int(sys.stdin.read()) == 1'
}

verify_demo_dataset_seed() {
# 连续执行两次，验证 seed 幂等；登记表应始终只有 44 条父级文档记录。
./gradlew demoDataSeed -PtenantCode=ci-tenant
./gradlew demoDataSeed -PtenantCode=ci-tenant
demo_records=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM platform.demo_dataset_record WHERE dataset_key='ztx-basic-demo' AND dataset_version='v1';")
echo "演示数据登记记录数：$demo_records（预期 44）"
test "$(printf '%s' "$demo_records" | tr -d '[:space:]')" = "44"
# 验证 24 张采购订单均有两条明细，且供应商、物料关联都指向本数据集。
demo_order_count=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM pur.purchase_order po JOIN platform.demo_dataset_record r ON r.document_id=po.id WHERE r.dataset_key='ztx-basic-demo' AND r.dataset_version='v1' AND r.doctype='Purchase Order';")
demo_line_count=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM pur.purchase_order_line line JOIN pur.purchase_order po ON po.id=line.purchase_order_id JOIN platform.demo_dataset_record r ON r.document_id=po.id WHERE r.dataset_key='ztx-basic-demo' AND r.dataset_version='v1' AND r.doctype='Purchase Order';")
demo_bad_supplier_links=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM pur.purchase_order po JOIN platform.demo_dataset_record r ON r.document_id=po.id LEFT JOIN platform.demo_dataset_record supplier ON supplier.document_id=po.supplier_id AND supplier.dataset_key=r.dataset_key AND supplier.dataset_version=r.dataset_version AND supplier.doctype='Supplier' WHERE r.dataset_key='ztx-basic-demo' AND r.dataset_version='v1' AND r.doctype='Purchase Order' AND supplier.document_id IS NULL;")
demo_bad_item_links=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM pur.purchase_order_line line JOIN pur.purchase_order po ON po.id=line.purchase_order_id JOIN platform.demo_dataset_record r ON r.document_id=po.id LEFT JOIN platform.demo_dataset_record item ON item.document_id=line.item_id AND item.dataset_key=r.dataset_key AND item.dataset_version=r.dataset_version AND item.doctype='Item' WHERE r.dataset_key='ztx-basic-demo' AND r.dataset_version='v1' AND r.doctype='Purchase Order' AND item.document_id IS NULL;")
demo_bad_amounts=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM pur.purchase_order po JOIN platform.demo_dataset_record r ON r.document_id=po.id WHERE r.dataset_key='ztx-basic-demo' AND r.dataset_version='v1' AND r.doctype='Purchase Order' AND (po.total_amount <> COALESCE((SELECT sum(line.amount) FROM pur.purchase_order_line line WHERE line.purchase_order_id=po.id), 0) OR (SELECT count(*) FROM pur.purchase_order_line line WHERE line.purchase_order_id=po.id) <> 2 OR EXISTS (SELECT 1 FROM pur.purchase_order_line line WHERE line.purchase_order_id=po.id AND line.amount <> round(line.quantity * line.unit_price, 6)));")
echo "采购订单：$demo_order_count（预期 24），明细：$demo_line_count（预期 48）"
echo "错误供应商关联：$demo_bad_supplier_links，错误物料关联：$demo_bad_item_links，金额/明细异常订单：$demo_bad_amounts（均预期 0）"
test "$(printf '%s' "$demo_order_count" | tr -d '[:space:]')" = "24"
test "$(printf '%s' "$demo_line_count" | tr -d '[:space:]')" = "48"
test "$(printf '%s' "$demo_bad_supplier_links" | tr -d '[:space:]')" = "0"
test "$(printf '%s' "$demo_bad_item_links" | tr -d '[:space:]')" = "0"
test "$(printf '%s' "$demo_bad_amounts" | tr -d '[:space:]')" = "0"
# 生产 profile 必须在执行生成任务前拒绝。
if ZTX_PROFILE=prod DATABASE_PASSWORD=ztx_local_dev_only ./gradlew --no-daemon demoDataSeed > /tmp/ztx-demo-prod.log 2>&1; then
  echo "生产 profile 不应允许生成演示数据"
  exit 1
fi
if ! grep -Fq '仅允许在 ZTX_PROFILE=dev' /tmp/ztx-demo-prod.log; then
  echo '生产环境拒绝执行的日志与预期不符：'
  cat /tmp/ztx-demo-prod.log
  exit 1
fi
}

verify_demo_dataset_reset() {
# 浏览器体验结束后再重置；只删除登记的数据集，不影响 CI 基础数据。
./gradlew demoDataReset -PtenantCode=ci-tenant
remaining_demo_records=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM platform.demo_dataset_record WHERE dataset_key='ztx-basic-demo' AND dataset_version='v1';")
test "$remaining_demo_records" = "0"
remaining_ci_suppliers=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM md.supplier WHERE supplier_code='CI-SUP-CHANGED';")
remaining_ci_items=$(docker compose exec -T postgres psql -U ztx  -d "$ZTX_TENANT_DATABASE_NAME" -tAc "SELECT count(*) FROM md.item WHERE item_code='CI-ITEM-CHANGED';")
test "$remaining_ci_suppliers" = "1"
test "$remaining_ci_items" = "1"
}

verify_tenant_demo_datasets() {
# 默认命令创建登记的演示租户；再次执行必须复用租户和业务数据，不重复创建。
./gradlew demoDataSeed > /tmp/ztx-demo-tenant-seed.log
./gradlew demoDataSeed >> /tmp/ztx-demo-tenant-seed.log
demo_tenant_count=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.demo_tenant_dataset WHERE dataset_key='ztx-demo-tenants' AND dataset_version='v1';")
test "$(printf '%s' "$demo_tenant_count" | tr -d '[:space:]')" = "2"
for tenant_code in demo-east demo-west; do
  tenant_database=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT t.database_name FROM platform.tenant t JOIN platform.demo_tenant_dataset d ON d.tenant_id=t.id WHERE t.tenant_code='$tenant_code' AND d.dataset_key='ztx-demo-tenants' AND d.dataset_version='v1' AND t.status='ACTIVE';")
  test -n "$(printf '%s' "$tenant_database" | tr -d '[:space:]')"
  tenant_demo_records=$(docker compose exec -T postgres psql -U ztx -d "$tenant_database" -tAc "SELECT count(*) FROM platform.demo_dataset_record WHERE dataset_key='ztx-basic-demo' AND dataset_version='v1';")
  test "$(printf '%s' "$tenant_demo_records" | tr -d '[:space:]')" = "44"
  tenant_row_scope_columns=$(docker compose exec -T postgres psql -U ztx -d "$tenant_database" -tAc "SELECT count(*) FROM information_schema.columns WHERE table_schema IN ('platform','iam','audit','pur','md','mfg') AND column_name='tenant_id';")
  test "$(printf '%s' "$tenant_row_scope_columns" | tr -d '[:space:]')" = "0"
done
# 两个独立租户数据库可以保存相同业务编码，但一个数据库中的记录不能在另一个数据库中读取。
demo_east_database=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT database_name FROM platform.tenant WHERE tenant_code='demo-east' AND status='ACTIVE';")
demo_west_database=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT database_name FROM platform.tenant WHERE tenant_code='demo-west' AND status='ACTIVE';")
demo_east_supplier_id=$(docker compose exec -T postgres psql -U ztx -d "$demo_east_database" -tAc "SELECT id FROM md.supplier WHERE supplier_code='DEMO-SUP-001';")
demo_east_supplier_count=$(docker compose exec -T postgres psql -U ztx -d "$demo_east_database" -tAc "SELECT count(*) FROM md.supplier WHERE supplier_code='DEMO-SUP-001';")
demo_west_supplier_count=$(docker compose exec -T postgres psql -U ztx -d "$demo_west_database" -tAc "SELECT count(*) FROM md.supplier WHERE supplier_code='DEMO-SUP-001';")
demo_west_cross_database_count=$(docker compose exec -T postgres psql -U ztx -d "$demo_west_database" -tAc "SELECT count(*) FROM md.supplier WHERE id='$demo_east_supplier_id';")
test "$(printf '%s' "$demo_east_supplier_count" | tr -d '[:space:]')" = "1"
test "$(printf '%s' "$demo_west_supplier_count" | tr -d '[:space:]')" = "1"
test "$(printf '%s' "$demo_west_cross_database_count" | tr -d '[:space:]')" = "0"
# 重置只清理每个登记租户中的演示业务数据，不删除租户、数据库或租户登记。
./gradlew demoDataReset
demo_tenant_count_after_reset=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT count(*) FROM platform.demo_tenant_dataset WHERE dataset_key='ztx-demo-tenants' AND dataset_version='v1';")
test "$(printf '%s' "$demo_tenant_count_after_reset" | tr -d '[:space:]')" = "2"
for tenant_code in demo-east demo-west; do
  tenant_database=$(docker compose exec -T postgres psql -U ztx -d ztx_platform -tAc "SELECT t.database_name FROM platform.tenant t JOIN platform.demo_tenant_dataset d ON d.tenant_id=t.id WHERE t.tenant_code='$tenant_code' AND d.dataset_key='ztx-demo-tenants' AND t.status='ACTIVE';")
  tenant_demo_records=$(docker compose exec -T postgres psql -U ztx -d "$tenant_database" -tAc "SELECT count(*) FROM platform.demo_dataset_record WHERE dataset_key='ztx-basic-demo' AND dataset_version='v1';")
  test "$(printf '%s' "$tenant_demo_records" | tr -d '[:space:]')" = "0"
done
}

print_failure_diagnostics() {
echo "=== CI API request trace ==="
cat /tmp/ztx-curl-trace.log || true
echo "=== ZTX server log ==="
cat /tmp/ztx-server.log || true
docker compose logs postgres || true
}

stop_api_and_postgres() {
if [ -f /tmp/ztx-server-live.pid ]; then kill "$(cat /tmp/ztx-server-live.pid)" || true; fi
if [ -f /tmp/ztx-server.pid ]; then kill "$(cat /tmp/ztx-server.pid)" || true; fi
docker compose down -v
}

if [[ "${1:-}" == "--" ]]; then
  shift
fi

stage="${1:-}"
case "$stage" in
  start) start_api_and_initialize_tenant ;;
  tenant-persistence) verify_tenant_api_persistence ;;
  demo-seed) verify_demo_dataset_seed ;;
  demo-reset) verify_demo_dataset_reset ;;
  tenant-demo) verify_tenant_demo_datasets ;;
  diagnostics) print_failure_diagnostics ;;
  cleanup) stop_api_and_postgres ;;
  *)
    echo "用法：real-api-acceptance.sh {start|tenant-persistence|demo-seed|demo-reset|tenant-demo|diagnostics|cleanup}" >&2
    exit 2
    ;;
esac
