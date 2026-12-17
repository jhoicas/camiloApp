#!/usr/bin/env bash
# Arranca el banco en GitHub Codespaces con datos FICTICIOS de demostración.
# Usuarios: admin@demo.test, formulador@demo.test, viabilizador@demo.test… — contraseña Demo-local-2026 (solo demo).
set -e
cd "$(dirname "$0")/.."
HOST=0.0.0.0 PORT=3000 node src/server.js &
SERVIDOR=$!
for i in $(seq 1 30); do curl -sf http://localhost:3000/ >/dev/null && break; sleep 1; done
if [ ! -f data/.demo-cargado ]; then
  npm run --silent cargar-demo && touch data/.demo-cargado
fi
echo ""
echo "Banco de Proyectos listo: abra la pestaña PORTS y el puerto 3000."
echo "Usuario: formulador@demo.test · contraseña: Demo-local-2026 · Registro y actualización → proyecto «Mejoramiento de la movilidad rural»"
wait $SERVIDOR
