import { CUSTOM_TEMPLATE_ID, getMode, getTemplate } from './product-data';
export const FIRST_CONVERSATION_WELCOME="Hello! I'm ShiftNote, your AI Clinical Documentation Copilot. Describe your clinical facts by speaking or typing, and I'll help you create your documentation.";
const details:Record<string,string>={
  nurse:"the patient's condition and relevant clinical findings by speaking or typing",
  physician:"the clinical history, findings, assessment, and documented plan",
  'nurse-practitioner':"the patient's history, findings, interventions, and documented plan",
  pharmacist:"the medications, counseling, interventions, and patient response",
  'physical-therapist':"the patient's progress, interventions, and response to treatment",
  'occupational-therapist':"the patient's daily activities, assistance needs, interventions, and progress",
  'speech-therapist':"the communication or swallowing findings, interventions, and response",
  'respiratory-therapist':"the respiratory findings, device settings, treatments, and response",
  dietitian:"the nutrition findings, intake, interventions, and follow-up",
  cna:"the care provided, assistance needed, and your observations",
  'social-worker':"the patient's needs, supports, interventions, and care coordination",
  'home-health':"the visit findings, skilled care, teaching, and patient response",
};
export function conversationStarter(modeId:string,templateId:string) {
  if(templateId===CUSTOM_TEMPLATE_ID)return "Let's create your documentation. Describe the clinical facts by speaking or typing.";
  const template=getTemplate(templateId),mode=getMode(modeId);
  const name=template.name.toLowerCase();
  return `Let's ${name==='admission report'?'prepare':'create'} your ${name}. Describe ${details[mode.id]}.`;
}
