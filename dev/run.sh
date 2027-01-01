# serveur neuf (base vide) puis test
P=$1; shift
node dev/server.mjs $P & S=$!
sleep 4; PORT=$P timeout 100 node "$@"; C=$?; kill $S; exit $C
