import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
const out='.access-identity-test-build';
try {
 execFileSync('npx',['tsc','lib/access.ts','--ignoreConfig','--module','NodeNext','--moduleResolution','NodeNext','--target','ES2022','--outDir',out,'--skipLibCheck'],{stdio:'inherit'});
 const {isProtectedOwnerProfile,canManageBetaAccess,OWNER_EMAILS}=await import(`../${out}/access.js`);
 for(const email of OWNER_EMAILS){
  for(const access_status of ['pending','approved','revoked']) for(const system_role of ['user','admin','owner']){
   const p={email,access_status,system_role};
   assert.equal(isProtectedOwnerProfile(p),access_status==='approved'&&system_role==='owner');
   assert.equal(canManageBetaAccess(p),access_status==='approved'&&system_role!=='user');
  }
 }
 assert.equal(isProtectedOwnerProfile({email:'someone@example.invalid',access_status:'approved',system_role:'owner'}),false);
 const page=readFileSync('app/beta/admin/page.tsx','utf8');
 assert.doesNotMatch(page,/isProtectedOwnerEmail\((user|item\.user)\.email\)/,'approval cannot infer a target role from email');
 assert.match(page,/const nextRole = isProtectedOwnerProfile\(user\) \? "owner" : role \?\? user.system_role/);
 assert.match(page,/Preapproval grants user access only/);
 console.log('Access identity tests passed');
} finally {rmSync(out,{recursive:true,force:true});}
