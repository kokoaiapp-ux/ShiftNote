import 'server-only';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { ehrMessages } from '@/lib/enterprise/ehr-submission';
import type { EhrWriteAdapter } from './submission';
// Official API catalog lists DocumentReference.Create (Clinical Notes) (R4), API 1046.
// Its detailed specification and this registration's write permissions are not verified.
// No guessed payload, scope, note type, endpoint, or live HTTP transport is installed.
export const epicWriteAdapter:EhrWriteAdapter={ready:false,requiredScopes:[],noteType:'',
  async verifyDestination(){throw new EnterpriseError(ehrMessages.disabled,503);},
  async submit(){throw new EnterpriseError(ehrMessages.disabled,503);},
};
