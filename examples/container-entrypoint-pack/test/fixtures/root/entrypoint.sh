#!/bin/sh
apt-get -t stable install curl
apt-get -o Acquire::Retries=3 install curl
apt-get --target-release stable remove curl
apt-get -oAcquire::Retries=3 update
apt-get --version
apk --repository http://x add curl
apk -X http://x del curl
apk info
/usr/sbin/useradd bob
/usr/bin/sudo true
/usr/bin/env /usr/sbin/useradd bob
exec "$@"
