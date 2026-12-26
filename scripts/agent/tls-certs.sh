#!/usr/bin/env bash
# Certificats jetables pour les parcours visiteurs, TLS et OIDC : une autorité et un serveur
# localhost valables un jour, comme tests/support/new-oidc-test-cert.ps1, avec openssl. Rien n’est installé
# dans le système ; tout reste dans .local/tls, ignoré par Git.
# eval "$(scripts/agent/tls-certs.sh)" définit CANEVIF_OIDC_BROWSER_CERTS et NODE_EXTRA_CA_CERTS.
set -euo pipefail
cd "$(dirname "$0")/../.."
target="$PWD/.local/tls"
git check-ignore -q "$target/server.key" || { echo ".local n’est pas ignoré par Git." >&2; exit 1; }

# Un seul lancement à la fois : un autre pourrait remplacer des certificats en service.
mkdir -p "$PWD/.local"
exec 9> "$PWD/.local/tls.lock"
flock 9

# Garder ceux qui valent encore au moins deux heures, de quoi finir un passage.
if ! openssl x509 -checkend 7200 -noout -in "$target/server.pem" >/dev/null 2>&1 \
  || ! openssl verify -CAfile "$target/ca.pem" "$target/server.pem" >/dev/null 2>&1; then
  umask 077
  work=$(mktemp -d "$PWD/.local/tls.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  cat > "$work/openssl.cnf" <<'CONF'
[req]
distinguished_name = name
prompt = no
[name]
CN = Canevif Loopback Test CA
[ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign
subjectKeyIdentifier = hash
[server]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost, IP:127.0.0.1, IP:::1
CONF
  {
    openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 -config "$work/openssl.cnf" -extensions ca \
      -keyout "$work/ca.key" -out "$work/ca.pem"
    openssl req -new -newkey rsa:2048 -nodes -sha256 -subj /CN=localhost -config "$work/openssl.cnf" \
      -keyout "$work/server.key" -out "$work/server.csr"
    openssl x509 -req -sha256 -in "$work/server.csr" -CA "$work/ca.pem" -CAkey "$work/ca.key" -set_serial "0x$(openssl rand -hex 16)" \
      -days 1 -extfile "$work/openssl.cnf" -extensions server -out "$work/server.pem"
  } 2> "$work/openssl.log" || { cat "$work/openssl.log" >&2; exit 1; }
  # La clé de l’autorité ne sert plus : aucun autre certificat ne pourra être signé.
  rm -f "$work/ca.key" "$work/server.csr" "$work/openssl.cnf" "$work/openssl.log"
  rm -rf "$target"
  mv "$work" "$target"
  trap - EXIT
fi
printf 'export CANEVIF_OIDC_BROWSER_CERTS=%q\nexport NODE_EXTRA_CA_CERTS=%q\n' "$target" "$target/ca.pem"
