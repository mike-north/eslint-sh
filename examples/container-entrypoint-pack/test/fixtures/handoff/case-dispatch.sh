#!/bin/sh
case "$1" in
  web) exec ./web ;;
  *) exec "$@" ;;
esac
