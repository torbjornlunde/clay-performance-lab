set -eu
export NODE_ENV=test
node scripts/qa-excel-mixed.cjs
npm run test:training-export
npm run test:december-audit
npm run test:whats-new
npm run typecheck
node -e 'const scripts=Object.entries(require("./package.json").scripts).filter(([k])=>/^(test|check):/.test(k)&&!["test:training-export","test:december-audit","test:whats-new"].includes(k));for(const [k,cmd] of scripts){console.log("CHECK",k);require("node:child_process").execSync(cmd,{stdio:"inherit"})};console.log("PASS",scripts.length+3)'
unset NODE_ENV
npm run build
