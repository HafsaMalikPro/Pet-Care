#!/bin/sh
# Restore drill: restores a backup into a throwaway database and checks it is complete and usable.
# Usage: ADMIN_URL=postgresql://.../postgres SOURCE_URL=postgresql://.../petcare ./restore-drill.sh backup.dump
set -eu
dump="$1"
drill="petcare_restore_drill_$(date +%s)"
psql "$ADMIN_URL" -qc "CREATE DATABASE $drill"
trap 'psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $drill" >/dev/null' EXIT
target="$(echo "$ADMIN_URL" | sed -E "s#/[^/?]+(\?|$)#/$drill\1#")"
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$target" "$dump"
fail=0
for t in users pets medical_records consultations prescriptions vaccinations appointments invoices audit_logs _prisma_migrations; do
  a=$(psql "$SOURCE_URL" -tAc "select count(*) from \"$t\"")
  b=$(psql "$target" -tAc "select count(*) from \"$t\"")
  printf '%-20s source=%-8s restored=%-8s %s\n' "$t" "$a" "$b" "$([ "$b" -ge "$a" ] && echo ok || echo MISMATCH)"
  [ "$b" -ge "$a" ] || fail=1
done
psql "$target" -tAc "select count(*) from pg_policies where policyname='tenant_isolation'" | grep -qx 9 || { echo "RLS policies missing"; fail=1; }
psql "$target" -tAc "select count(*) from pg_trigger where tgname='audit_logs_immutable'" | grep -qx 1 || { echo "audit trigger missing"; fail=1; }
[ $fail -eq 0 ] && echo "RESTORE DRILL PASSED" || { echo "RESTORE DRILL FAILED"; exit 1; }
