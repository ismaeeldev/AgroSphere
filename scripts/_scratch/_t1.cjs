const { chromium, devices } = require("playwright");
const { withBrowserLock } = require("../dev/browserlock.cjs");
const fs=require("fs");
const B="http://localhost:3300";
const P=["/","/features","/pricing","/about","/contact","/get-started","/faq","/changelog","/security","/status","/privacy","/terms","/dpa","/demo","/integrations","/nope"];
const axe=fs.readFileSync(require.resolve("axe-core/axe.min.js"),"utf8");
(async()=>{await withBrowserLock(async()=>{
 const br=await chromium.launch();
 for(const [w,h,touch] of [[+process.argv[2],900,process.argv[2]<500]]){
  const ctx=await br.newContext(touch?{...devices["iPhone 13"],viewport:{width:w,height:h}}:{viewport:{width:w,height:h}});
  const pg=await ctx.newPage();
  for(const p of P){
   try{await pg.goto(B+p,{waitUntil:"load",timeout:60000});await pg.waitForTimeout(700);
   const ov=await pg.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   let v=[];
   if(w!==320){await pg.evaluate(axe);v=await pg.evaluate(async()=>(await axe.run()).violations.map(x=>x.id+"("+x.nodes.length+"):"+x.nodes.slice(0,2).map(n=>n.target.join(" ")).join("|")));}
   console.log(w,p,"overflow",ov,JSON.stringify(v));}catch(e){console.log(w,p,"ERR",e.message.slice(0,80))}
  }
  await ctx.close();
 }
 await br.close();
})})();
