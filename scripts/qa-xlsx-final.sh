set -eu
export NODE_ENV=test
node scripts/qa-excel-mixed.cjs
npm run test:training-export
npm run test:december-audit
npm run test:whats-new
npm run typecheck
unset NODE_ENV
npm run build
