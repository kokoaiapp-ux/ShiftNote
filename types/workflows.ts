import type { SmartDatabase } from './smart';
type Table<R,I=Partial<R>>={Row:R;Insert:I;Update:Partial<R>;Relationships:[]};
export type UsageSummary={dailyActive:number;weeklyActive:number;monthlyActive:number;yearlyActive:number;generated:number;copilot:number;autoGenerate:number;sent:number;failed:number};
export type PersonalTemplateDefinition={id:string;organization_id:string|null;connection_id:string|null;clinician_key:string|null;demo_key:string|null;expires_at:string|null;template_id:string;purpose_id:string;created_at:string;updated_at:string};
export type UsageEvent={id:string;organization_id:string;connection_id:string;clinician_key:string;event_type:'session_active'|'copilot_used'|'auto_generate_used'|'documentation_generated'|'ehr_success'|'ehr_failure';mode_id:string|null;template_key:string|null;created_at:string};
export type WorkflowDatabase={public:Omit<SmartDatabase['public'],'Tables'|'Functions'>&{
  Tables:Omit<SmartDatabase['public']['Tables'],'smart_sessions'>&{
    smart_sessions:Table<SmartDatabase['public']['Tables']['smart_sessions']['Row']&{clinical_content_cleared_at:string|null},SmartDatabase['public']['Tables']['smart_sessions']['Insert']&{clinical_content_cleared_at?:string|null}>;
    personal_template_definitions:Table<PersonalTemplateDefinition>;
    enterprise_usage_events:Table<UsageEvent>;
    enterprise_documentation_policies:Table<{organization_id:string;required_fields:string[];updated_at:string}>;
  };
  Functions:SmartDatabase['public']['Functions']&{enterprise_usage_summary:{Args:{p_organization:string};Returns:UsageSummary}};
}};
