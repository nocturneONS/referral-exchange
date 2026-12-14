import { chromium } from "playwright";
import { randomUUID, createHash } from "node:crypto";

const baseURL = "http://127.0.0.1:4173/e2e-bot.html";
const apiBase = "https://referral-exchange-api-test.psz3ola4.workers.dev";
const runId = randomUUID();
const password = `E2E-${randomUUID()}-Aa9!`;
const results = [];
function record(name, ok, detail) {
  results.push({name,status:ok?"passed":"failed",detail});
  if (!ok) console.error(`${ok?"PASS":"FAIL"} ${name}: ${detail}`);
}
function ids(body,key,idField) {
  const values=body?.data?.[key];
  return new Set(Array.isArray(values)?values.map(x=>x?.[idField]).filter(x=>typeof x==="string"):[]);
}
function disjoint(a,b) { return [...a].every(x=>!b.has(x)); }

const browser=await chromium.launch({headless:true});
const bots={};
try {
  for (const role of ["owner","requester"]) {
    const context=await browser.newContext();
    const page=await context.newPage();
    const pageErrors=[];
    page.on("pageerror",error=>pageErrors.push(error.message));
    page.on("console",message=>{if(message.type()==="error") pageErrors.push(message.text());});
    await page.goto(baseURL,{waitUntil:"networkidle"});
    await page.waitForFunction(()=>Boolean(window.referralE2EBot),{timeout:15000}).catch(()=>{
      throw new Error("E2E browser harness did not initialize: "+pageErrors.join(" | "));
    });
    const email=`referral-e2e+${runId}-${role}@example.com`;
    const identity=await page.evaluate(async ({email,password,role})=>
      window.referralE2EBot.signup({email,password,name:`E2E ${role} ${email}`}),
      {email,password,role});
    if (!identity.subject || !identity.token) throw new Error(`Neon Auth did not provision ${role}`);
    const payload=JSON.parse(Buffer.from(identity.token.split(".")[1],"base64url").toString("utf8"));
    if (payload.sub!==identity.subject || !payload.iss || !payload.exp || payload.exp*1000<=Date.now())
      throw new Error(`Invalid JWT claims for ${role}`);
    const fingerprint=createHash("sha256").update(identity.subject).digest("hex").slice(0,12);
    bots[role]={context,page,token:identity.token,subject:identity.subject,fingerprint};
    record(`${role} signs up through Neon Auth and receives JWT`,true,`subject fingerprint ${fingerprint}`);
  }
  record("bots have distinct Neon subjects",bots.owner.subject!==bots.requester.subject,"two independent auth identities");
  record("bots have distinct JWTs",bots.owner.token!==bots.requester.token,"no token reuse");

  async function call(role,path) {
    return bots[role].page.evaluate(async ({token,path})=>window.referralE2EBot.api(token,path),{token:bots[role].token,path});
  }
  const checks=[
    ["owner","/v1/me/exchanges",200,"owner reads My Exchanges"],
    ["requester","/v1/me/exchanges",200,"requester reads My Exchanges"],
    ["owner","/v1/directory/me/referrals",200,"owner reads My Referrals"],
    ["requester","/v1/directory/me/referrals",200,"requester reads My Referrals"],
    ["owner","/v1/me/offers",200,"owner reads My Offers"],
    ["requester","/v1/me/offers",200,"requester reads My Offers"],
    ["owner","/v1/admin/directory/referrals",403,"ordinary owner denied admin moderation queue"],
    ["requester","/v1/admin/directory/reports",403,"ordinary requester denied admin reports"],
  ];
  const responses={};
  for (const [role,path,status,label] of checks) {
    const result=await call(role,path); responses[`${role}:${path}`]=result;
    record(label,result.status===status,`expected HTTP ${status}, received ${result.status}`);
  }
  for (const [path,key,idField] of [
    ["/v1/me/exchanges","exchanges","exchangeId"],
    ["/v1/directory/me/referrals","referrals","referralId"],
    ["/v1/me/offers","offers","offerId"],
  ]) {
    const a=ids(responses[`owner:${path}`]?.body,key,idField);
    const b=ids(responses[`requester:${path}`]?.body,key,idField);
    record(`private records isolated for ${path}`,disjoint(a,b),`owner ${a.size}, requester ${b.size}, overlap ${[...a].filter(x=>b.has(x)).length}`);
  }
  const publicSearch=await bots.owner.page.evaluate(async ({path})=>window.referralE2EBot.api("",path),{path:"/v1/directory/referrals?q="+encodeURIComponent("synthetic referral")});
  record("public directory search works without bearer token",publicSearch.status===200,`received HTTP ${publicSearch.status}`);
  const hostile=await bots.owner.page.evaluate(async ({path})=>window.referralE2EBot.api("",path),{path:"/v1/directory/referrals?q="+encodeURIComponent("' OR 1=1; --")});
  record("SQL-looking search string is accepted as ordinary query data",hostile.status===200,`received HTTP ${hostile.status}`);

  const failed=results.filter(x=>x.status==="failed").length;
  console.log(JSON.stringify({runId,environment:"Neon E2E branch + Cloudflare test Worker",mode:"real-Neon-auth-read-only-http",summary:{total:results.length,passed:results.length-failed,failed},results,cleanup:"No marketplace rows were created. Two isolated Neon Auth users were created; auth-user deletion is not exposed to this GitHub workflow and is intentionally not attempted."},null,2));
  if (failed) process.exitCode=1;
} finally {
  for (const bot of Object.values(bots)) await bot.context.close();
  await browser.close();
}
