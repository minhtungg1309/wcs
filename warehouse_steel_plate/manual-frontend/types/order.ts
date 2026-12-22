export type OrderType = 'INBOUND' | 'OUTBOUND';
export type OutboundType = 'REQUEST_OUTBOUND' | 'ORDER_OUTBOUND' | 'SALE_OUTBOUND';
export type OrderApprovalStatus = 'DRAFT' | 'PENDING' | 'IN_PROGRESS' | 'APPROVED' | 'REJECTED';
export type OrderExecutionStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface OrderAccountSummary {
  id: string;
  code: string;
  username: string;
  name?: string | null;
  email?: string | null;
  avatar?: string | null;
}

export interface OrderWarehouseSummary {
  id: string;
  code: string;
  name: string;
}

export interface OrderItemSpecSummary {
  id: string;
  thickness_mm: number | string;
  weight_per_sheet_kg: number | string;
  material?: {
    id: string;
    code: string;
    name: string;
    width_mm?: number | string;
    length_mm?: number | string;
    material_grade?: {
      id: string;
      code: string;
      name?: string | null;
    };
  };
}

export interface OrderItem {
  id: string;
  order_id: string;
  material_specification_id: string;
  tray_id?: string | null;
  quantity_sheets: number;
  executed_sheets: number;
  weight_kg?: number | string | null;
  heat_number?: string | null;
  bundle_code?: string | null;
  production_order_code?: string | null;
  note?: string | null;
  material_specification?: OrderItemSpecSummary;
  tray?: {
    id: string;
    tray_code: string;
    total_sheets: number;
    status: string;
  } | null;
}

export interface OrderWorkflowStep {
  id: string;
  order_id: string;
  step_order: number;
  account_id: string;
  status: number; // 0: PENDING, 1: APPROVED, 2: REJECTED
  approved_at?: string | null;
  comment?: string | null;
  description?: string | null;
  account?: OrderAccountSummary;
}

export interface OrderComment {
  id: string;
  order_id: string;
  account_id: string;
  action: 'COMMENT' | 'APPROVE' | 'REJECT';
  content: string;
  created_at: string;
  account?: OrderAccountSummary;
}

export interface OrderAttachment {
  id: string;
  order_id: string;
  file_name: string;
  file_path: string;
  mime_type?: string | null;
  file_size?: number | null;
  order_number?: number | null;
}

export interface OrderJobSummary {
  id: string;
  code: string;
  job_type: string;
  status: string;
  tray_id?: string | null;
  created_at: string;
  finished_at?: string | null;
}

export interface OrderRecord {
  id: string;
  code: string;
  warehouse_id: string;
  type: OrderType;
  outbound_type?: OutboundType | null;
  approval_status: OrderApprovalStatus;
  status: OrderExecutionStatus;
  description?: string | null;
  execute_by?: string[] | null;
  created_at: string;
  updated_at: string;
  created_by: string;
  warehouse?: OrderWarehouseSummary;
  creator?: OrderAccountSummary;
  items?: OrderItem[];
  workflow_steps?: OrderWorkflowStep[];
  attachments?: OrderAttachment[];
  jobs?: OrderJobSummary[];
}

export interface PaginatedOrdersResult {
  items: OrderRecord[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface OrderTimelineResponse {
  order_id: string;
  code: string;
  type: OrderType;
  approval_status: OrderApprovalStatus;
  status: OrderExecutionStatus;
  created_at: string;
  workflow_steps: OrderWorkflowStep[];
  comments: OrderComment[];
  rejection_history: OrderComment[];
}

export interface WorkflowStepSettingItem {
  id: string;
  warehouse_id?: string | null;
  order_type?: OrderType | null;
  step_order: number;
  account_id: string;
  description?: string | null;
  account?: OrderAccountSummary;
}

export interface QueryOrdersParams {
  page?: number;
  limit?: number;
  warehouse_id?: string;
  type?: OrderType;
  outbound_type?: OutboundType;
  approval_status?: OrderApprovalStatus;
  status?: OrderExecutionStatus;
  search?: string;
  start_date?: string;
  end_date?: string;
}

export interface CreateOrderPayload {
  warehouse_id: string;
  code?: string;
  type: OrderType;
  outbound_type?: OutboundType;
  description?: string;
  execute_by?: string[];
  items: Array<{
    material_specification_id: string;
    tray_id?: string;
    quantity_sheets: number;
    weight_kg?: number;
    heat_number?: string;
    bundle_code?: string;
    production_order_code?: string;
    note?: string;
  }>;
  workflow_steps?: Array<{
    account_id: string;
    step_order?: number;
    description?: string;
  }>;
  attachments?: Array<{
    file_name: string;
    file_path: string;
    mime_type?: string;
    file_size?: number;
  }>;
  is_approval?: boolean;
}

export interface UpdateOrderPayload {
  outbound_type?: OutboundType;
  description?: string;
  execute_by?: string[];
  items?: CreateOrderPayload['items'];
  workflow_steps?: CreateOrderPayload['workflow_steps'];
  attachments?: CreateOrderPayload['attachments'];
  is_approval?: boolean;
}
