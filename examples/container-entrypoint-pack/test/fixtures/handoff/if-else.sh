#!/bin/sh
if [ -n "$A" ]; then
  exec app --a
elif [ -n "$B" ]; then
  exec app --b
else
  exec app
fi
