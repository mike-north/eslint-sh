#!/bin/sh
doas setcap cap_net_bind_service=+ep /usr/bin/app
systemctl -H host start app
systemctl status app
chown app /data
exec app
