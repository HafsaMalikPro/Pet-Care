#!/bin/zsh
# Samples API CPU/RSS, PostgreSQL connections and Redis memory every 2 s into $1 until killed.
out=$1; echo "t,api_cpu,api_rss_mb,pg_conns,redis_mb" > $out
while true; do
  pid=$(lsof -tiTCP:4100 -sTCP:LISTEN | head -1)
  read cpu rss <<< "$(ps -o %cpu=,rss= -p $pid 2>/dev/null)"
  pg=$(psql -d postgres -Atc "select count(*) from pg_stat_activity where datname='petcare_load'" 2>/dev/null)
  rm=$(redis-cli info memory | awk -F: '/^used_memory:/{printf "%.1f", $2/1048576}')
  echo "$(date +%s),$cpu,$((rss/1024)),$pg,$rm" >> $out
  sleep 2
done
