const {spawnSync}=require("node:child_process");
const tests=Object.entries(require("../package.json").scripts).filter(([k])=>/^(test|check):/.test(k));
let n=0,fail=[];
for(const [k,v] of tests){
 const res=spawnSync(v,{shell:true,encoding:'utf8',env:{...process.env,NODE_ENV:'test'}});
 if(res.status!==0){console.error("FAILED",k,(res.stderr||res.stdout||"").slice(0,650));fail.push(k);}
 else n++;
 if(n%10===0)console.log("Checked",n,k);
}
console.log("QA result",n,tests.length,JSON.stringify(fail));
if(fail.length)process.exit(1);
