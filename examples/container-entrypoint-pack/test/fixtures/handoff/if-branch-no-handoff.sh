#!/bin/sh
if [ -n "$A" ]; then
  exec app
else
  app --fallback
fi
