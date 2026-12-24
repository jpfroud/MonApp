#!/bin/bash
# start|crash|stop
B=/usr/lib/postgresql/16/bin; N=${2:-1}; D=/var/tmp/maquette44/data$N; P=$((5543+N))
case $1 in
 init) $B/initdb -D $D -A trust -U canevif >/dev/null; printf "port=$P\nlisten_addresses='127.0.0.1'\nunix_socket_directories='/var/tmp/maquette44'\nmax_connections=200\nshared_buffers=512MB\n" >> $D/postgresql.conf;;
 start) $B/pg_ctl -D $D -l /var/tmp/maquette44/log$N -w start >/dev/null;;
 crash) $B/pg_ctl -D $D -m immediate stop >/dev/null;;
 stop) $B/pg_ctl -D $D -m fast stop >/dev/null;;
esac
