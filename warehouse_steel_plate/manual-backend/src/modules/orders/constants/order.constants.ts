export const ORDER_TYPES = ['INBOUND', 'OUTBOUND'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const OUTBOUND_TYPES = [
  'REQUEST_OUTBOUND',
  'ORDER_OUTBOUND',
  'SALE_OUTBOUND',
] as const;
export type OutboundType = (typeof OUTBOUND_TYPES)[number];

export const ORDER_APPROVAL_STATUSES = [
  'DRAFT',
  'PENDING',
  'IN_PROGRESS',
  'APPROVED',
  'REJECTED',
] as const;
export type OrderApprovalStatus = (typeof ORDER_APPROVAL_STATUSES)[number];

export const ORDER_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const WORKFLOW_STEP_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const;

export const ORDER_COMMENT_ACTIONS = ['COMMENT', 'APPROVE', 'REJECT'] as const;
export type OrderCommentAction = (typeof ORDER_COMMENT_ACTIONS)[number];

export const EDITABLE_APPROVAL_STATUSES: ReadonlySet<string> = new Set([
  'DRAFT',
  'PENDING',
  'REJECTED',
]);

export function getOrderTypeLabel(
  type?: string | null,
  outboundType?: string | null,
): string {
  if (type === 'INBOUND') return 'Phiếu nhập kho';
  if (type === 'OUTBOUND') {
    if (outboundType === 'SALE_OUTBOUND') return 'Phiếu xuất bán';
    if (outboundType === 'ORDER_OUTBOUND') return 'Phiếu xuất theo đơn hàng';
    if (outboundType === 'REQUEST_OUTBOUND') return 'Phiếu xuất theo yêu cầu';
    return 'Phiếu xuất kho';
  }
  return 'Phiếu kho';
}
