#!/bin/sh
set -eu
PORT=8080 exec gosu app "$@"
