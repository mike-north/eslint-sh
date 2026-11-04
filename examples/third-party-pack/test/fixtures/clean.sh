#!/usr/bin/env bash
# @dep with-retry
# @dep curl
# @dep chmod
fetch() {
  with-retry --attempts 3 curl -fsS "$1"
}
chmod 755 /srv/data
fetch https://example.com
