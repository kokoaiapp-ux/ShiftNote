import { getSmartSession } from '@/lib/server/smart/service';
import { redirect } from '@/lib/server/smart/core';
export const runtime='nodejs';
export async function GET(request:Request) {
  try {
    if(!await getSmartSession(request))return redirect('/fhir/error');
    // Keep the same SMART gate and clean redirect; never serialize EHR session contents.
    return redirect('/enterprise/clinician/workspace');
  }catch{return redirect('/fhir/error');}
}
