#!/bin/sh
set -eu
apt-get install -y curl
apt-get --version
sudo chown app /data
useradd -m app
jq . /etc/app.json
node server.js
