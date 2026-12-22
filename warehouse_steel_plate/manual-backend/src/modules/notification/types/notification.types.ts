export interface CreateNotificationParams {
  user_id?: string;
  user_ids?: string[];
  warehouse_id?: string;
  title: string;
  content: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  category?: string;
  ref_type?: string;
  ref_id?: string;
  ref_code?: string;
}
