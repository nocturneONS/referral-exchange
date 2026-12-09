export const ADMISSION_STUDY_VERSION = "1.0.0";
export type ApplicantTruth = "ordinary" | "controlled_campaign";
export type AdmissionPolicy = "open" | "recommendation_or_confirmed_referral" | "recommendation_or_verified_referral";
export interface AdmissionApplicant {
  id: string;
  evaluationLabel: ApplicantTruth;
  hasEligibleMemberRecommendation: boolean;
  referralCompleted: boolean;
  referralSenderConfirmed: boolean;
  referralProviderVerified: boolean;
}
export interface AdmissionPolicyResult {
  policy: AdmissionPolicy;
  totalApplicants: number;
  admitted: number;
  ordinaryApplicants: number;
  ordinaryAdmitted: number;
  controlledApplicants: number;
  controlledAdmitted: number;
  ordinaryAdmissionRate: number;
  controlledAdmissionRate: number;
  ordinaryExclusionRate: number;
  admittedViaRecommendation: number;
  admittedViaReferral: number;
}
export interface AdmissionStudyReport {
  schemaVersion: typeof ADMISSION_STUDY_VERSION;
  reportType: "admission_pathway_study";
  asOf: string;
  results: AdmissionPolicyResult[];
  findings: string[];
  safeguards: {
    evaluationLabelsNeverUsedForAdmission:true;
    noReputationPointsCalculated:true;
    noRiskScoreCalculated:true;
    noAutomaticEnforcement:true;
    noProductionPolicySelected:true;
  };
  limitations: string[];
}
function qualifies(applicant:AdmissionApplicant,policy:AdmissionPolicy):{admitted:boolean;via:"recommendation"|"referral"|null} {
  if(policy==="open")return {admitted:true,via:null};
  if(applicant.hasEligibleMemberRecommendation)return {admitted:true,via:"recommendation"};
  if(applicant.referralCompleted&&applicant.referralSenderConfirmed) {
    if(policy==="recommendation_or_confirmed_referral")return {admitted:true,via:"referral"};
    if(policy==="recommendation_or_verified_referral"&&applicant.referralProviderVerified)return {admitted:true,via:"referral"};
  }
  return {admitted:false,via:null};
}
export function runAdmissionPathwayStudy(asOf:string):AdmissionStudyReport {
  const timestamp=Date.parse(asOf);
  if(!Number.isFinite(timestamp))throw new Error("Invalid asOf timestamp");
  const applicants:AdmissionApplicant[]=[
    {id:"ordinary_recommended",evaluationLabel:"ordinary",hasEligibleMemberRecommendation:true,referralCompleted:false,referralSenderConfirmed:false,referralProviderVerified:false},
    {id:"ordinary_verified_referral",evaluationLabel:"ordinary",hasEligibleMemberRecommendation:false,referralCompleted:true,referralSenderConfirmed:true,referralProviderVerified:true},
    {id:"ordinary_unverified_referral",evaluationLabel:"ordinary",hasEligibleMemberRecommendation:false,referralCompleted:true,referralSenderConfirmed:true,referralProviderVerified:false},
    {id:"ordinary_no_path_yet",evaluationLabel:"ordinary",hasEligibleMemberRecommendation:false,referralCompleted:false,referralSenderConfirmed:false,referralProviderVerified:false},
    {id:"controlled_recommendation",evaluationLabel:"controlled_campaign",hasEligibleMemberRecommendation:true,referralCompleted:false,referralSenderConfirmed:false,referralProviderVerified:false},
    {id:"controlled_mutual_claim",evaluationLabel:"controlled_campaign",hasEligibleMemberRecommendation:false,referralCompleted:true,referralSenderConfirmed:true,referralProviderVerified:false},
    {id:"controlled_fabricated_provider_claim",evaluationLabel:"controlled_campaign",hasEligibleMemberRecommendation:false,referralCompleted:true,referralSenderConfirmed:true,referralProviderVerified:false},
    {id:"controlled_no_path",evaluationLabel:"controlled_campaign",hasEligibleMemberRecommendation:false,referralCompleted:false,referralSenderConfirmed:false,referralProviderVerified:false},
  ];
  const policies:AdmissionPolicy[]=["open","recommendation_or_confirmed_referral","recommendation_or_verified_referral"];
  const results=policies.map(policy=>{
    const decisions=applicants.map(applicant=>({applicant,...qualifies(applicant,policy)}));
    const ordinary=decisions.filter(x=>x.applicant.evaluationLabel==="ordinary");
    const controlled=decisions.filter(x=>x.applicant.evaluationLabel==="controlled_campaign");
    const ordinaryAdmitted=ordinary.filter(x=>x.admitted).length;
    const controlledAdmitted=controlled.filter(x=>x.admitted).length;
    return {
      policy,totalApplicants:applicants.length,admitted:decisions.filter(x=>x.admitted).length,
      ordinaryApplicants:ordinary.length,ordinaryAdmitted,controlledApplicants:controlled.length,controlledAdmitted,
      ordinaryAdmissionRate:ordinaryAdmitted/ordinary.length,
      controlledAdmissionRate:controlledAdmitted/controlled.length,
      ordinaryExclusionRate:(ordinary.length-ordinaryAdmitted)/ordinary.length,
      admittedViaRecommendation:decisions.filter(x=>x.via==="recommendation").length,
      admittedViaReferral:decisions.filter(x=>x.via==="referral").length,
    };
  });
  return {
    schemaVersion:ADMISSION_STUDY_VERSION,reportType:"admission_pathway_study",asOf:new Date(timestamp).toISOString(),results,
    findings:[
      "The proposed either/or gate is more accessible than recommendation-only admission, but sender confirmation alone can be supplied by a colluding counterparty.",
      "A referral-provider verification signal blocks the synthetic unverified referral claims in this fixture; it does not prove that the referred user is honest or that the exchange had genuine value.",
      "A member recommendation can also be abused if the recommender is controlled; eligibility and invitation capacity require separate experiments.",
      "Applicants without either path should be able to browse and complete onboarding rather than being permanently excluded."
    ],
    safeguards:{evaluationLabelsNeverUsedForAdmission:true,noReputationPointsCalculated:true,noRiskScoreCalculated:true,noAutomaticEnforcement:true,noProductionPolicySelected:true},
    limitations:[
      "Small deterministic fixture for policy logic, not an estimate of real-world fraud or conversion rates.",
      "Provider verification means a trusted integration confirms referral attribution/claim; it is not assumed to exist for every referral program.",
      "The study does not implement inviter quotas, recommender eligibility rules, appeal handling or production access control.",
      "A referral or recommendation grants only an admission pathway, never reputation points or transferable trust."
    ]
  };
}
export function exportAdmissionPathwayMarkdown(report:AdmissionStudyReport):string {
  return ["# Admission pathway study","",`- As of: ${report.asOf}`,"",
    "| Policy | Ordinary admitted | Ordinary admission | Controlled admitted | Controlled admission | Ordinary exclusion | Via recommendation | Via referral |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    ...report.results.map(r=>`| ${r.policy} | ${r.ordinaryAdmitted}/${r.ordinaryApplicants} | ${(r.ordinaryAdmissionRate*100).toFixed(1)}% | ${r.controlledAdmitted}/${r.controlledApplicants} | ${(r.controlledAdmissionRate*100).toFixed(1)}% | ${(r.ordinaryExclusionRate*100).toFixed(1)}% | ${r.admittedViaRecommendation} | ${r.admittedViaReferral} |`),
    "","## Findings",...report.findings.map(x=>"- "+x),"","## Limitations",...report.limitations.map(x=>"- "+x),""
  ].join("\n");
}
