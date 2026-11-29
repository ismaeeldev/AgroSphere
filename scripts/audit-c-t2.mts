import { req, login } from "./audit-c-lib.mts";
const S="aucc1", PWD="Zx!Invite-Pass-2026";
const admin=(await login(S,"admin@agrosphere.com"))!; const om=(await login(S,"auc-inv1@example.test",PWD))!;
const st=(await req(S,"GET","/api/dashboard/staff",{cookie:admin})).json;
const id=st.activeStaff.find((m:any)=>m.email==="auc-inv1@example.test").id;
let r=await req(S,"DELETE",`/api/dashboard/staff/${id}`,{cookie:admin}); console.log("admin removes OM",r.status,r.text.slice(0,100));
r=await req(S,"GET","/api/dashboard/orders?pageSize=1",{cookie:om}); console.log("old session",r.status);
const l=await login(S,"auc-inv1@example.test",PWD); console.log("re-login", l?"LOGGED IN":"refused");
if(l){r=await req(S,"GET","/api/dashboard/orders?pageSize=1",{cookie:l});console.log("fresh session orders",r.status);
 r=await req(S,"GET","/api/dashboard/staff",{cookie:l});console.log("fresh session staff",r.status);}
const pg=await req(S,"GET","/dashboard",{cookie:l??om}); console.log("dashboard page", pg.status, pg.headers.location);
// password policy
r=await req(S,"POST","/api/dashboard/account/password",{cookie:admin,body:{currentPassword:"AgroDemo2026!",newPassword:"password"}}); console.log("pw change weak 'password'",r.status,r.text.slice(0,100));
