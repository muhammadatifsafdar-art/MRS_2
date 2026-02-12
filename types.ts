
export type RequisitionStatus = 
  | 'DRAFT' 
  | 'ENGINEER_APPROVAL_PENDING' 
  | 'PURCHASE_DEPT_REVIEW' 
  | 'STORE_CHECK' 
  | 'PROCUREMENT_ASSIGNED' 
  | 'MARKET_SOURCING' 
  | 'COLLECTION_PENDING' 
  | 'COMPLETED' 
  | 'REJECTED';

export type ItemStatus = 
  | 'PENDING' 
  | 'APPROVED' 
  | 'DISAPPROVED' 
  | 'IN_STORE' 
  | 'NOT_IN_STORE' 
  | 'LOCAL_PURCHASE' 
  | 'UNAVAILABLE';

export interface RequisitionItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  status: ItemStatus;
}

export interface Requisition {
  id: string;
  title: string;
  requestor: string;
  engineer: string;
  timestamp: string;
  status: RequisitionStatus;
  items: RequisitionItem[];
  purchaserName?: string;
  collectionTime?: string;
  aiAuditSummary?: string;
}

export enum UserRole {
  SUPERVISOR = 'Supervisor',
  LEAD_ENGINEER = 'Lead Engineer',
  PURCHASE_DEPT = 'Purchase Dept',
  STORE_INCHARGE = 'Store In-Charge',
  PURCHASER = 'Purchaser'
}

export interface User {
  name: string;
  email: string;
  role: UserRole;
  isVerified: boolean;
  verificationCode?: string;
  securityQuestion?: string;
  securityAnswer?: string;
}

export interface Metric {
  name: string;
  value: number;
}

export interface TechComponent {
  name: string;
  category: string;
  description: string;
  icon?: string;
  pros: string[];
  cons: string[];
}
