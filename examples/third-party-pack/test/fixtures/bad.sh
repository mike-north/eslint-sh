#!/usr/bin/env bash
# @dep curl
# @dep jq
function fetch {
  curl -fsS "$1"
}
chmod 777 /srv/data
sudo chmod o+w /srv/log
with-retry --attempts 3 curl -fsS https://example.com/ok
fetch https://example.com
