set -eu
npm install --ignore-scripts --no-audit --no-fund --prefix /tmp/cplbrowser @sparticuz/chromium@131.0.1 playwright-core@1.49.1 esbuild@0.25.12 && bash scripts/qa-browser-libs.sh && LD_LIBRARY_PATH=/tmp/al2023/lib:/tmp/al2023 NODE_PATH=/tmp/cplbrowser/node_modules node scripts/qa-recovery-layout.cjs && npm run build
