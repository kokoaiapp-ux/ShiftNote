import { templates } from '../product-data';
import { modeNarratives, narrativeDrafts } from './narratives';
import { narrativeDetails } from './narrative-details';
import { clinicalNarrativeStyle } from './writing-style';

export type ClinicalField={id:string;label:string;placeholder:string;required?:boolean};
export type FieldChoice={choice:'include'|'exclude'|null;value:string};
export type Variation={id:string;title:string;pattern:string};
export type AutoTemplate={id:string;modeId:string;name:string;fields:ClinicalField[];variations:Variation[];narrative:[string,string]};
// Keep the five persisted style IDs compatible. Style varies authored prose,
// not clinician-entered measurements, which retain a plain clinical label.
export const sentenceFrames=[
  '{label}: {value}',
  '{label}: {value}',
  '{label}: {value}',
  '{label}: {value}',
  '{label}: {value}',
] as const;

const extras:Record<string,ClinicalField>={
  vitals:{id:'vitals',label:'Vital Signs',placeholder:'Enter measured vital signs, including BP, pulse, temperature, respirations and SpO₂, as applicable.'},
  glucose:{id:'glucose',label:'Blood Glucose',placeholder:'Enter blood glucose result and unit. Include measurement time and relevant context, if available.'},
  medications:{id:'medications',label:'Medications Administered',placeholder:'Enter medication name, dose, route and administration time.'},
  pain:{id:'pain',label:'Pain Assessment',placeholder:'Enter the reported pain score, location, scale, time and any reassessment actually performed.'},
  notification:{id:'notification',label:'Notifications',placeholder:'Enter whom you contacted, when, information communicated and instructions actually received.'},
  wound:{id:'wound',label:'Wound Measurements',placeholder:'Enter the assessed site, length, width and depth with units, and measurement time.'},
  fluid:{id:'fluid',label:'Measured Intake and Output',placeholder:'Enter measured intake and output, units, time interval and source.'},
  weight:{id:'weight',label:'Weight',placeholder:'Enter measured weight, unit, date and relevant measurement conditions.'},
  oxygen:{id:'oxygen',label:'Oxygen Delivery',placeholder:'Enter the prescribed device, flow or oxygen concentration and measurement time.'},
  bloodGas:{id:'bloodGas',label:'Blood Gas Results',placeholder:'Enter verified blood gas results, units, collection time and oxygen support at collection.'},
  ventilator:{id:'ventilator',label:'Ventilator Settings',placeholder:'Enter verified mode, settings and assessment time.'},
  feeding:{id:'feeding',label:'Enteral Feeding Details',placeholder:'Enter verified formula, route, prescribed rate, delivered volume and observation period.'},
  mobility:{id:'mobility',label:'Mobility Measurements',placeholder:'Enter measured distance, device, assistance level and assessed activity.'},
};
// Only specific clinical measurements/details become interactive fields. Legacy
// topic labels identify catalog subjects; they are not patient input requirements.
const definitions:Record<string,[string,string,string,string[]?][]>={
  nurse:[
    ['Skilled Nursing Note','Skilled assessment findings','Skilled care, teaching and observed response',['vitals','pain']],
    ['General Progress Note','Chronological observations','Care provided and subsequent observations',['vitals']],
    ['Medication Administration','Medication administration or refusal facts','Monitoring and observed response',['medications','vitals','glucose']],
    ['Pain Assessment','Pain characteristics and reported impact','Interventions performed and timed reassessment',['pain','medications']],
    ['Change of Condition','Change from baseline and onset','Actions taken and subsequent condition',['vitals','glucose','notification']],
    ['Incident Report','Objective event sequence and witnesses','Injury assessment, assistance and follow-up',['vitals','glucose','notification']],
    ['Hospice Note','Observed symptoms and comfort needs','Comfort care, response and family support',['pain','medications']],
    ['Skin Assessment','Skin location, integrity and findings','Measurements, drainage, dressing care and response',['pain','wound']],
    ['Shift Summary','Significant shift observations','Care completed, response and handoff needs',['vitals','notification']],
    ['Admission Report','Admission source, history and findings','Initial nursing assessment and immediate care needs',['vitals','pain']],
    ['Discharge Report','Discharge condition and disposition','Care summary, instructions and handoff completed',['notification']],
  ],
  physician:[
    ['SOAP Note','Reported history and examination findings','Clinician assessment and documented plan',['vitals']],
    ['Progress Note','Interval history and objective findings','Clinician assessment and ongoing plan',['vitals']],
    ['History & Physical','Presenting history and physical examination','Clinician impression and management plan',['vitals']],
    ['Consult Note','Consult question and pertinent findings','Consultant assessment and recommendations',[]],
    ['Procedure Note','Indication, consent and procedure details','Findings, complications and follow-up instructions',['vitals','medications']],
    ['Discharge Summary','Reason for admission and clinical course','Discharge condition, medications and follow-up',[]],
    ['Patient Education','Education topics and learning needs','Counseling provided, understanding and next steps',[]],
  ],
  'nurse-practitioner':[
    ['SOAP Note','Reported history and objective findings','Advanced practice assessment and plan',['vitals']],
    ['Progress Note','Interval evaluation and reported changes','Clinical assessment and ongoing plan',['vitals']],
    ['History & Physical','Focused history and physical examination','Clinical impression and management plan',['vitals']],
    ['Medication Management','Medication review and relevant monitoring','Documented medication decisions and follow-up',[]],
    ['Procedure Note','Indication, consent and office procedure details','Outcome, complications and follow-up',['vitals','medications']],
    ['Discharge Summary','Care course and discharge condition','Reconciled instructions and follow-up arrangements',[]],
    ['Patient Education','Counseling topics and learning needs','Education provided and expressed understanding',[]],
  ],
  pharmacist:[
    ['Medication Review','Medication regimen and relevant reported concerns','Pharmacist assessment, recommendations and follow-up',[]],
    ['Medication Reconciliation','Medication sources reviewed and discrepancies','Reconciliation actions and unresolved items',[]],
    ['Drug Therapy Intervention','Identified medication therapy issue','Intervention, communication and documented outcome',['notification']],
    ['Medication Counseling','Medication topics and counseling needs','Counseling provided and demonstrated understanding',[]],
    ['Drug Interaction','Identified interaction and supporting information','Recommendations, communication and outcome',['notification']],
    ['Medication Monitoring','Documented efficacy and safety observations','Monitoring assessment and follow-up plan',[]],
    ['Controlled Substance Review','Verified review sources and relevant findings','Pharmacist actions and follow-up needs',[]],
  ],
  'respiratory-therapist':[
    ['Respiratory Assessment','Airway, breathing and oxygenation findings','Respiratory care performed and response',['vitals']],
    ['Oxygen Therapy','Prescribed oxygen device, flow and observed status','Changes performed, response and monitoring',['vitals']],
    ['Nebulizer Treatment','Respiratory findings and ordered treatment','Treatment provided and reassessment',['medications','vitals']],
    ['Ventilator Management','Verified ventilator settings and respiratory findings','Checks, changes and observed tolerance',['vitals','notification']],
    ['Tracheostomy Care','Airway, stoma and secretion findings','Tracheostomy care performed and response',['vitals']],
    ['ABG Review','Verified blood gas values, units and collection context','Reported review, communication and actions',['notification']],
    ['Pulmonary Rehabilitation','Session activities and functional performance','Tolerance, education and follow-up',['vitals']],
  ],
  'speech-therapist':[
    ['Speech Evaluation','Communication and cognitive-linguistic findings','Clinical interpretation, goals and recommendations',[]],
    ['Swallow Evaluation','Swallowing tasks and observed findings','Clinician recommendations and education provided',[]],
    ['Daily Therapy Note','Skilled speech therapy tasks and performance','Cueing, response and progress toward goals',[]],
    ['Cognitive Therapy','Cognitive-linguistic tasks and performance','Skilled strategies, cueing and functional response',[]],
    ['Communication Treatment','Functional communication tasks and baseline','Interventions, assistance and progress',[]],
    ['Discharge Summary','Speech therapy course and goal outcomes','Discharge recommendations and carryover needs',[]],
  ],
  'physical-therapist':[
    ['PT Evaluation','Baseline function and objective evaluation','Functional goals and physical therapy plan',['pain']],
    ['Daily Therapy Note','Skilled treatment and measured performance','Assistance, tolerance and goal progress',['pain']],
    ['Mobility Assessment','Transfers, mobility and assistance levels','Safety observations and functional recommendations',['pain']],
    ['Balance Assessment','Balance tasks, measures and assistance','Safety findings and follow-up recommendations',[]],
    ['Gait Training','Distance, device, terrain and assistance','Gait observations, interventions and response',['pain']],
    ['Exercise Session','Exercises, dosage and assistance provided','Observed tolerance and functional response',['pain']],
    ['Discharge Therapy Summary','Therapy course and functional goal outcomes','Discharge function, equipment and recommendations',[]],
  ],
  'occupational-therapist':[
    ['OT Evaluation','Occupational profile and evaluation findings','Participation goals and occupational therapy plan',[]],
    ['ADL Assessment','Activities assessed and assistance needed','Task performance, adaptations and recommendations',[]],
    ['Cognitive Therapy','Functional cognitive tasks and performance','Strategies, cueing and participation response',[]],
    ['Upper Extremity Therapy','Upper extremity measures and treatment','Assistance, response and functional implications',['pain']],
    ['Adaptive Equipment Training','Equipment, activity and training provided','Demonstrated use, cueing and carryover',[]],
    ['Discharge OT Summary','Functional progress and goal outcomes','Recommendations, equipment and ongoing support',[]],
  ],
  cna:[
    ['Daily Care Note','Direct observations and daily care needs','Care actually provided, assistance and response',[]],
    ['Bathing Assistance','Bathing activity and assistance level','Direct observations and care provided',[]],
    ['Feeding Assistance','Assistance provided and observed intake','Tolerance, observations and concerns reported',[]],
    ['Toileting','Toileting assistance and output observations','Hygiene care and concerns reported',[]],
    ['Mobility Assistance','Transfer or walking activity and assistance','Observed tolerance and concerns reported',[]],
    ['Behavior Observation','Objective behavior, timing and context','Support provided and observations communicated',['notification']],
    ['Intake and Output','Measured intake and output with units and times','Relevant direct observations and reporting',['fluid']],
  ],
  dietitian:[
    ['Nutrition Assessment','Intake, anthropometrics and nutrition findings','Dietitian assessment, intervention and monitoring',[]],
    ['Diet Follow-up','Intake changes and response to the nutrition plan','Nutrition interventions and follow-up monitoring',[]],
    ['Tube Feeding','Verified enteral regimen and intake delivered','Tolerance, barriers and nutrition recommendations',[]],
    ['Weight Monitoring','Measured weights, dates and relevant context','Verified trends and nutrition follow-up',[]],
    ['Nutrition Counseling','Nutrition topics and learning needs','Counseling, understanding and agreed goals',[]],
    ['Meal Intake Review','Documented meal intake and barriers','Nutrition support and monitoring recommendations',[]],
  ],
  'social-worker':[
    ['Psychosocial Assessment','Reported psychosocial needs, supports and barriers','Social work assessment and agreed next steps',[]],
    ['Family Meeting','Participants, stated concerns and discussion','Decisions, responsibilities and follow-up',[]],
    ['Discharge Planning','Disposition preferences, resources and barriers','Coordination completed and outstanding arrangements',[]],
    ['Community Resources','Identified needs and resources discussed','Referrals made, stated response and follow-up',[]],
    ['Counseling Note','Encounter focus and statements reported','Counseling interventions and stated response',[]],
    ['Care Coordination','Coordination needs and parties involved','Contacts completed, outcomes and next steps',[]],
  ],
  'home-health':[
    ['Home Visit','Skilled need and home visit findings','Services, teaching and observed response',['vitals']],
    ['Medication Compliance','Reported medication use and observed barriers','Medication education and follow-up needs',[]],
    ['Safety Assessment','Observed risks and relevant safety findings','Education, actions and follow-up',[]],
    ['Caregiver Education','Caregiver learning needs and topics','Teaching, demonstrated understanding and follow-up',[]],
    ['Home Environment Assessment','Observed environmental features and barriers','Recommendations and actions actually completed',[]],
    ['Follow-up Visit','Interval findings and continuing skilled need','Skilled care, teaching and response',['vitals']],
  ],
};

// Twenty organizations of template-specific suggested clinical statements.
// They are never treated as verified observations by the rendering layer.
const structures:[string,string][]=[
  ['Findings and care narrative','{a:0} {b:1} {extra:0}'],
  ['Clinical findings with supporting measurements','{a:1} {extra:0}\n\n{b:2}'],
  ['Care and response first','{b:0}\n\n{a:2} {extra:1}'],
  ['Focused review','{a:2}\n{b:3}\n{extra:2}'],
  ['Measurements alongside findings','{extra:1} {a:3}\n\n{b:4}'],
  ['Integrated care narrative','{a:4} {b:0} {extra:3}'],
  ['Care followed by clinical context','{b:1} {extra:2}\n\n{a:0}'],
  ['Findings and care in separate paragraphs','{a:1}\n\n{b:3} {extra:4}'],
  ['Detailed clinical record','{a:2} {extra:3} {b:4}'],
  ['Care-centered review','{b:2}\n{a:3}\n{extra:0}'],
  ['Supporting details before care','{a:4} {extra:4}\n\n{b:1}'],
  ['Concise clinical sequence','{a:0} {extra:1} {b:2}'],
  ['Care with contextual findings','{b:3} {a:1} {extra:2}'],
  ['Focused clinical paragraphs','{a:2}\n\n{b:0}\n\n{extra:3}'],
  ['Measurements and care review','{extra:4} {b:4}\n\n{a:3}'],
  ['Findings-focused narrative','{a:4} {b:2}\n{extra:0}'],
  ['Care and findings overview','{b:4} {extra:1} {a:0}'],
  ['Clinical context with follow-through','{a:1} {b:0}\n\n{extra:2}'],
  ['Separate observations and care','{a:3}\n\n{b:1}\n{extra:3}'],
  ['Integrated detail review','{extra:4} {a:4} {b:3}'],
];
export const autoTemplates:AutoTemplate[]=templates.map(template=>{
  const modeId=template.modeIds[0],entry=definitions[modeId]?.find(row=>row[0]===template.name);
  if(!entry)throw new Error(`Missing Auto Generate configuration: ${template.id}`);
  const [,,,optional=[]]=entry;
  const base=modeNarratives[modeId]?.[template.name]??narrativeDrafts[template.name];
  const detail=narrativeDetails[template.name];
  if(!base||!detail)throw new Error(`Missing narrative draft: ${template.id}`);
  const narrative:[string,string]=[`${base[0]} ${detail[0]}`,`${base[1]} ${detail[1]}`];
  const specific:Record<string,string[]>={
    'Nutrition Assessment':['weight'],'Diet Follow-up':['weight'],'Weight Monitoring':['weight'],
    'Tube Feeding':['feeding','weight','fluid'],'Feeding Assistance':['fluid'],
    'Oxygen Therapy':['oxygen'],'Respiratory Assessment':['oxygen'],
    'ABG Review':['bloodGas','oxygen'],'Ventilator Management':['ventilator','oxygen'],
    'Gait Training':['mobility'],'Mobility Assessment':['mobility'],'Mobility Assistance':['mobility'],
  };
  const fieldIds=[...new Set([...optional,...(specific[template.name]||[])])];
  return {id:template.id,modeId,name:template.name,narrative,fields:fieldIds.map(id=>extras[id]),variations:structures.map(([title,pattern],i)=>({id:`${template.id}-v${i+1}`,title,pattern}))};
});
export function autoTemplate(id:string){return autoTemplates.find(template=>template.id===id);}
export function renderVariation(template:AutoTemplate,index:number,fields:Record<string,FieldChoice>,draft=true){
  const sentence=(id:string,style?:number)=>{
    if(id==='facts'||id==='care'){
      const narrative=template.narrative[id==='facts'?0:1];
      return clinicalNarrativeStyle(narrative,style??0,template.modeId);
    }
    const field=template.fields.find(field=>field.id===id),value=fields[id];if(!field||value?.choice==='exclude')return '';
    if(value?.choice!=='include')return '';
    if(!value.value.trim())return draft?`[${field.label}]`:'';
    const clean=value.value.trim();const content=style===undefined?`${field.label}: ${clean}`:sentenceFrames[style].replace('{label}',field.label.toLowerCase()).replace('{value}',clean);
    return `${content.charAt(0).toUpperCase()+content.slice(1)}${/[.!?]$/.test(clean)?'':'.'}`;
  };
  return template.variations[index%20].pattern.replace(/\{(a|b|extra)(?::([0-4]))?\}/g,(_,slot:string,style?:string)=>slot==='extra'?template.fields.filter(f=>!['facts','care'].includes(f.id)).map(f=>sentence(f.id,style===undefined?undefined:Number(style))).filter(Boolean).join(' '):sentence(slot==='a'?'facts':'care',style===undefined?undefined:Number(style))).replace(/ +/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
export function clinicalFieldErrors(template:AutoTemplate,fields:Record<string,FieldChoice>,required:string[]=[]){
  const errors=template.fields.filter(field=>{
    const value=fields[field.id];return ((field.required||required.includes(field.id))&&value?.choice!=='include')||(value?.choice==='include'&&!value.value.trim());
  }).map(field=>`Complete ${field.label}.`);
  for(const id of required)if(!template.fields.some(field=>field.id===id))errors.push('This template does not support an organization-required field. Contact your administrator.');
  return errors;
}
export const hasUnresolvedFields=(text:string)=>/\[[^\]]*\]|\{[^}]*\}|\b(?:TBD|TODO|INSERT HERE)\b|_{2,}/i.test(text);
