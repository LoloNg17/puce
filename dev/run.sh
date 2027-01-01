# serveur neuf (base vide) puis test
P=$1; shift
[ -n "$NOSTAMP" ] || node dev/stamp.mjs
node dev/server.mjs $P & S=$!
for i in $(seq 60); do curl -s -o /dev/null "http://localhost:$P/" && break; sleep .5; done; PORT=$P timeout 100 node "$@"; C=$?; kill $S; exit $C
