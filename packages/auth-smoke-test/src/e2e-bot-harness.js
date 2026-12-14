import { createInternalNeonAuth } from "@neon/auth";
const neonAuth = createInternalNeonAuth(import.meta.env.VITE_NEON_AUTH_URL);
const auth = neonAuth.adapter;
const API = "https://referral-exchange-api-test.psz3ola4.workers.dev";
async function signup({email,password,name}) {
  const result = await auth.signUp.email({email,password,name});
  if (result.error) throw new Error(result.error.message || "Neon Auth sign-up failed");
  const session = await auth.getSession();
  if (session.error || !session.data?.user?.id) throw new Error("Neon Auth session was not established");
  const token = await neonAuth.getJWTToken();
  if (typeof token !== "string" || token.split(".").length !== 3) throw new Error("Neon Auth did not return a JWT");
  return {subject:session.data.user.id,token};
}
async function api(token,path) {
  const response = await fetch(new URL(path,API),{headers:{authorization:"Bearer "+token,accept:"application/json","cache-control":"no-store"}});
  let body=null; try { body=await response.json(); } catch {}
  return {status:response.status,body};
}
window.referralE2EBot = Object.freeze({signup,api});
