#!/bin/sh
case "$1" in
  web) exec ./web ;;
  *) echo "usage"; app ;;
esac
