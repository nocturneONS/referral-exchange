import { describe, expect, it } from "vitest";
import type { SyntheticAccount, SyntheticExchange } from "../packages/domain/src/types.js";
import { measureReputationMaturation } from "../packages/simulation-engine/src/reputation-maturation.js";

const DAY=86_400_000;
const base=Date.parse("2026-01-01T00:00:00.000Z");
const account=(id:string,createdAt=base)=>({
  id,kind:"newcomer",createdAt:new Date(createdAt).toISOString(),verification:"email",
  archetype:"steady",cohort:"ordinary",activityStartedAt:null,completedExchangeCount:0,uniquePartnerCount:0,
}) as SyntheticAccount;
const exchange=(id:string,a:string,b:string,day:number,status:"completed"|"disputed"="completed",outcome:"success"|"failure"="success"):SyntheticExchange=>({
  id,participantA:a,participantB:b,createdAt:new Date(base+day*DAY).toISOString(),status,outcome,
});

describe("direct-activity reputation maturation",()=>{
  it("does not grant influence from age or referral attribution alone",()=>{
    const accounts=[account("old",base-200*DAY),account("new",base)];
    const referrals=[{inviterAccountId:"old",inviteeAccountId:"new",invitedAt:new Date(base).toISOString()}];
    const report=measureReputationMaturation(accounts,[],new Date(base+DAY).toISOString(),referrals);
    expect(report.accounts.every(row=>row.stage==="none"&&row.influenceWeight===0)).toBe(true);
    expect(report.referralContext.attributedAccounts).toBe(1);
  });
  it("matures only from prior direct completed activity and requires recent activity",()=>{
    const accounts=[account("a",base-120*DAY),account("b",base-120*DAY)];
    const exchanges=[
      exchange("e1","a","b",1),exchange("e2","a","b",2),exchange("e3","a","b",3),
      exchange("e4","a","b",4),exchange("e5","a","b",5),exchange("e6","a","b",6),
      exchange("e7","a","b",7),exchange("e8","a","b",8),exchange("e9","a","b",98),exchange("e10","a","b",99),
    ];
    const active=measureReputationMaturation(accounts,exchanges,new Date(base+100*DAY).toISOString());
    expect(active.accounts.find(row=>row.accountId==="a")?.stage).toBe("mature");
    const dormant=measureReputationMaturation(accounts,exchanges,new Date(base+80*DAY).toISOString());
    expect(dormant.accounts.find(row=>row.accountId==="a")?.stage).toBe("provisional");
  });
  it("uses an exchange-start snapshot and excludes the current, failed and disputed events",()=>{
    const accounts=[account("a"),account("b")];
    const exchanges=[exchange("first","a","b",1),exchange("failed","a","b",2,"completed","failure"),exchange("disputed","a","b",3,"disputed","success"),exchange("last","a","b",4)];
    const report=measureReputationMaturation(accounts,exchanges,new Date(base+5*DAY).toISOString());
    expect(report.totals.completedExchanges).toBe(2);
    expect(report.contributions.find(row=>row.exchangeId==="first")?.influenceWeight).toBe(0);
    expect(report.contributions.find(row=>row.exchangeId==="last")?.sourceStageAtExchangeStart).toBe("provisional");
  });
  it("keeps referral attribution out of the maturity calculation",()=>{
    const accounts=[account("a"),account("b"),account("c")];
    const exchanges=[exchange("e1","a","b",1),exchange("e2","a","c",8)];
    const asOf=new Date(base+10*DAY).toISOString();
    const plain=measureReputationMaturation(accounts,exchanges,asOf);
    const referred=measureReputationMaturation(accounts,exchanges,asOf,[{inviterAccountId:"a",inviteeAccountId:"c",invitedAt:new Date(base).toISOString()}]);
    expect(referred.contributions).toEqual(plain.contributions);
    expect(referred.accounts).toEqual(plain.accounts);
  });
  it("rejects malformed referral attribution",()=>{
    const accounts=[account("a"),account("b")];
    expect(()=>measureReputationMaturation(accounts,[],new Date(base+DAY).toISOString(),[{inviterAccountId:"a",inviteeAccountId:"b",invitedAt:new Date(base-DAY).toISOString()}])).toThrow();
  });
});
