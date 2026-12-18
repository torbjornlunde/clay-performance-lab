set -eu
export NODE_ENV=test
npm run test:score-sheet-reconnect
npm run typecheck
node -e 'const scripts=Object.entries(require("./package.json").scripts).filter(([k])=>/^(test|check):/.test(k)&&k!=="test:score-sheet-reconnect");for(const [k,cmd] of scripts){console.log("CHECK",k);require("node:child_process").execSync(cmd,{stdio:"inherit"})};console.log("PASS",scripts.length+1)'
unset NODE_ENV
npm run build
