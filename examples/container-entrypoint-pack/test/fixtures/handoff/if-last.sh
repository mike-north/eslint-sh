#!/bin/sh
if [ -n "$DEBUG" ]; then
  exec app --debug
fi
