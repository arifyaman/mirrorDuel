#!/usr/bin/env bash
# Regenerates the 13-day localhost cert signed by the local mkcert CA.
# WebTransport serverCertificateHashes pinning requires the cert validity
# to be under 14 days, so this must be re-run before expiry (and the
# server restarted).
set -euo pipefail
cd "$(dirname "$0")"

CAROOT="${MKCERT_CAROOT:-$HOME/.local/share/mkcert}"
CA="$CAROOT/rootCA.pem"
CAKEY="$CAROOT/rootCA-key.pem"

if [ ! -f "$CA" ] || [ ! -f "$CAKEY" ]; then
  echo "mkcert CA not found in $CAROOT - run: mkcert -install" >&2
  exit 1
fi

openssl ecparam -name prime256v1 -genkey -noout -out localhost-key.pem
openssl req -new -key localhost-key.pem -subj "/CN=localhost" -out /tmp/mirrorduel-req.pem
openssl x509 -req -in /tmp/mirrorduel-req.pem \
  -CA "$CA" -CAkey "$CAKEY" -days 13 -sha256 \
  -extfile <(printf "subjectAltName=DNS:localhost,IP:127.0.0.1\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n") \
  -out localhost.pem
rm -f /tmp/mirrorduel-req.pem

openssl x509 -in localhost.pem -noout -subject -dates
echo "Done. Restart the server to pick up the new cert."
