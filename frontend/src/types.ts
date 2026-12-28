export type Status = 'pending' | 'assigned' | 'in_progress' | 'waiting_for_approval' | 'completed' | 'failed'

export interface Department {
  id: number; code: string; name: string; description: string; icon: string; accent: string;
  status: string; head_employee_id: number | null;
  employees_total?: number; employees_active?: number; tasks_total?: number;
  tasks_completed?: number; tasks_in_progress?: number; tasks_failed?: number; performance?: number;
  employees?: Employee[]; recent_tasks?: Task[]; activity?: Activity[]; reports?: Task[]; task_stats?: any
}

export interface Employee {
  id: number; employee_id: string; name: string; designation: string; department_id: number;
  is_coo: number; job_description: string; system_prompt: string;
  provider_id: string | null; model: string | null; temperature: number;
  skills: string[]; tools: string[]; action_permissions: string[];
  status: 'active' | 'paused' | 'removed'; is_demo: number;
  configured: boolean; department_name?: { name: string; code: string } | null;
  performance?: { tasks: number; successes: number; avg_ms: number; tokens: number };
  current_task?: { id: number; title: string; status: Status; priority: string; deadline: string | null } | null;
  task_history?: any[]; conversations?: any[]; performance_history?: any[]; usage?: any[]
}

export interface ProjectFile { path: string; bytes: number }
export interface TaskProject { name: string; file_count: number; files: ProjectFile[] }
export interface ProjectSummary { name: string; path: string; task_id?: number | null; title: string; updated_at?: string | null; file_count: number; files: ProjectFile[] }

export interface Task {
  id: number; title: string; description: string; instructions: string;
  department_id: number | null; assigned_employee_id: number | null;
  priority: string; status: Status; progress: number; sensitivity: string;
  approval_required: number; action_type: string | null;
  depends_on: number[]; deadline: string | null; max_retries: number;
  retry_count: number; attempt: number; parent_workflow_id: number | null;
  workflow_step: number | null; result_text: string | null; error_text: string | null;
  created_at: string; updated_at: string; completed_at: string | null;
  employee_name?: string | null; employee_code?: string | null;
  department_name?: string | null; department_code?: string | null;
  attachments?: string[]; action_payload?: any; logs?: any[]; messages?: any[]; approvals?: any[];
  project?: TaskProject | null
}

export interface Approval {
  id: number; task_id: number | null; workflow_id: number | null;
  requested_by_employee_id: number | null; requested_by_name?: string;
  action_type: string; action_summary: string; details: any;
  sensitivity: string; status: 'pending' | 'approved' | 'rejected' | 'modification_requested';
  decision_note: string; decided_by: string | null; created_at: string; decided_at: string | null;
  execution_result: string; task_title?: string | null
}

export interface Workflow {
  id: number; title: string; ceo_instruction: string; status: string;
  plan: any[]; tasks: any[]; final_report: string | null; error_text: string | null;
  created_at: string; updated_at: string; messages?: any[]
}

export interface Activity { id: number; event_type: string; title: string; severity: string; actor: string; created_at: string }

export interface Overview {
  company: { name: string; emergency_pause: boolean; demo_mode: boolean; configured_providers: string[]; ai_ready: boolean }
  employees: { total: number; active: number; paused: number; configured_models: number }
  tasks: { total: number; pending: number; in_progress: number; waiting_for_approval: number; completed: number; failed: number; completion_rate: number }
  approvals: { pending: number; items: Approval[] }
  finance: { revenue: number; expenses: number; net: number; entry_count: number; demo_entries: number }
  usage: { tokens: number; cost: number; calls: number }
  departments: Department[]; activity: Activity[]; announcements: any[]; updated_at: string; week_activity: any[]
}
