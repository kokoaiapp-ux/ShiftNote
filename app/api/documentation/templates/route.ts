import { templateService } from '@/lib/server/reusable-templates';
import { body as readBody, failure, json, limit } from '@/lib/server/enterprise-auth';
export const runtime='nodejs';
export const maxDuration=60;
export async function GET(request:Request){try{return json(await(await templateService(request,'professional')).list());}catch(error){return failure(error);}}
export async function POST(request:Request){
  try{const body=await readBody(request);const service=await templateService(request,'professional');await limit(request,'professional-generic-templates',20);
    return json(body.action==='initialize'?await service.initialize(body.id):await service.create(body));
  }catch(error){return failure(error);}
}
