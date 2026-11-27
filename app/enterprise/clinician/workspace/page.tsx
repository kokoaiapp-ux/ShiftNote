import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSmartSession } from '@/lib/server/smart/service';
import { ClinicianWorkspace } from '@/components/enterprise/clinician/ClinicianWorkspace';
export const dynamic='force-dynamic';
export default async function ClinicianWorkspacePage(){
  let authorized=false;
  try{const incoming=await headers();authorized=Boolean(await getSmartSession(new Request('https://www.shiftnote.care/enterprise/clinician/workspace',{headers:{cookie:incoming.get('cookie')||''}})));}catch{/* Never log session contents or provider errors. */}
  if(!authorized)redirect('/fhir/error');
  return <ClinicianWorkspace />;
}
