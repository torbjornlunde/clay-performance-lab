set -eu
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4119 NEXT_PUBLIC_SUPABASE_ANON_KEY=fixture
npm run test:pwa && npm run build
set -eu
npm install --ignore-scripts --no-audit --no-fund --prefix /tmp/cplbrowser @sparticuz/chromium@131.0.1 playwright-core@1.49.1 esbuild@0.25.12 && bash scripts/qa-browser-libs.sh && LD_LIBRARY_PATH=/tmp/al2023/lib:/tmp/al2023 NODE_PATH=/tmp/cplbrowser/node_modules node scripts/qa-route.cjs && mkdir -p public-qa && echo 'Synthetic checks passed' > public-qa/index.html