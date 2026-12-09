import {describe,expect,it} from "vitest";
import {runLongTermSimulation,LONG_TERM_POLICIES} from "../packages/simulation-engine/src/long-term-simulation.js";

describe("long-term simulation",()=>{
 it("is deterministic and covers temporal strategies and honest archetypes",()=>{
  const config={runId:"lt-test",seeds:[42],horizonsDays:[90,180],totalUsers:120,foundingUsers:12,exchangesPerAttack:60,asOf:"2026-12-09T10:00:00.000Z"};
  const a=runLongTermSimulation(config);
  expect(a).toEqual(runLongTermSimulation(config));
  expect(a.rows.some(r=>r.scenario==="organic_single_partner")).toBe(true);
  expect(a.rows.some(r=>r.scenario==="organic_returning")).toBe(true);
  expect(a.rows.some(r=>r.timing==="window_edge_30d")).toBe(true);
  expect(a.rows.some(r=>r.timing==="window_edge_180d")).toBe(true);
  expect(a.rows.some(r=>r.horizonDays===180)).toBe(true);
  expect(a.safeguards.noAutomaticEnforcement).toBe(true);
 });
 it("tests 30, 90, 180 and 365-day rolling windows without exceeding configured caps",()=>{
  expect(LONG_TERM_POLICIES.map(x=>x.policy.windowDays)).toEqual([30,90,180,365]);
  const r=runLongTermSimulation({runId:"bounds",seeds:[5],horizonsDays:[365],totalUsers:100,foundingUsers:10,exchangesPerAttack:40,asOf:"2026-12-09T10:00:00.000Z"});
  for(const row of r.rows.filter(x=>!x.scenario.startsWith("organic_"))){
    expect(row.maxAccountWindowExposure).toBeLessThanOrEqual(3+1e-9);
    expect(row.maxSourceWindowExposure).toBeLessThanOrEqual(5+1e-9);
  }
 });
});
