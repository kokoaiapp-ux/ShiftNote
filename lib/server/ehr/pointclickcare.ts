import 'server-only';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { ehrMessages } from '@/lib/enterprise/ehr-submission';
import type { EhrWriteAdapter } from './submission';
// Developer access and official vendor-specific clinical write requirements are pending.
export const pointClickCareWriteAdapter:EhrWriteAdapter={ready:false,requiredScopes:[],noteType:'',
  async verifyDestination(){throw new EnterpriseError(ehrMessages.disabled,503);},
  async submit(){throw new EnterpriseError(ehrMessages.disabled,503);},
};
