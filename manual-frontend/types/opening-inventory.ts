export interface ProductionWeek {
    week: number;
    label: string;
    tens_digit: string;
    units_digit: string;
    status?: ParseStatus;
    is_valid?: boolean;
    description?: string;
}

export interface ProductionDay {
    code: string;
    dayNumber: number | null;
    name: string | null;
    status?: ParseStatus;
    is_valid?: boolean;
    description?: string;
}

export interface RegionData {
    id: string;
    code: string;
    name: string;
    description?: string;
    status?: ParseStatus;
    is_valid?: boolean;
}

export interface WorkshopData {
    code: string;
    name: string;
    warehouse_id: string;
    warehouse_code: string;
    description?: string;
    status?: ParseStatus;
    is_valid?: boolean;
}

export interface ManagerData {
    code: string;
    name: string;
    warehouse_id: string;
    warehouse_name: string;
    description?: string;
    status?: ParseStatus;
    is_valid?: boolean;
}

export interface GradeData {
    code: string;
    name: string | null;
    description?: string;
    status?: ParseStatus;
    is_valid?: boolean;
}

export interface LineData {
    code: string;
    name: string | null;
    workshop_name?: string | null;
    leader?: string | null;
    description?: string;
    status?: ParseStatus;
    is_valid?: boolean;
}

export interface PackingShiftData {
    code: string;
    name: string | null;
    shift_id?: string | null;
    time_range?: string | null;
    status?: ParseStatus;
    is_valid?: boolean;
    description?: string;
}

export interface PackingDateData {
    code: string;
    date: string | null;
    name: string | null;
    status?: ParseStatus;
    is_valid?: boolean;
    description?: string;
}

export interface PackingCodeLookupData {
    raw_code: string;
    packing_code?: string;
    is_valid?: boolean;
    workshop: WorkshopData | null;
    shift: PackingShiftData | null;
    packing_date: PackingDateData | null;
}

export interface PackingCodeLookupResponse {
    status: 'success' | 'error';
    data?: PackingCodeLookupData;
    message?: string;
    error?: string;
    statusCode?: number;
}

export interface PackingCodeLegacyLookupData {
    raw_code: string;
    packing_code?: string;
    grade_code?: string | null;
    line_code?: string | null;
    is_valid?: boolean;
    production_week: ProductionWeek;
    production_day: ProductionDay;
    region: RegionData | null;
    workshop: WorkshopData | null;
    manager: ManagerData | null;
    grade?: GradeData | null;
    production_line?: LineData | null;
}

export interface PackingCodeLegacyLookupResponse {
    status: 'success' | 'error';
    data?: PackingCodeLegacyLookupData;
    message?: string;
    error?: string;
    statusCode?: number;
}

export type ParseStatus = 'waiting' | 'valid' | 'invalid';

export interface DayOfWeekOption {
    code: string;
    dayNumber: number;
    name: string;
}

export const DAYS_OF_WEEK: DayOfWeekOption[] = [
    { code: '001', dayNumber: 2, name: 'Thứ hai' },
    { code: '002', dayNumber: 3, name: 'Thứ ba' },
    { code: '003', dayNumber: 4, name: 'Thứ tư' },
    { code: '004', dayNumber: 5, name: 'Thứ năm' },
    { code: '005', dayNumber: 6, name: 'Thứ sáu' },
    { code: '006', dayNumber: 7, name: 'Thứ bảy' },
    { code: '007', dayNumber: 8, name: 'Chủ nhật' },
];

export interface OpeningInventoryItem {
    id: string;
    code: string;
    workshop_name?: string;
    shift_code?: string;
    shift_name?: string;
    packing_date?: string;
    region_code?: string;
    region_name?: string;
    manager_name?: string;
    week_number?: string;
    day_name?: string;
    grade_code?: string | null;
    grade_name?: string | null;
    line_code?: string | null;
    line_name?: string | null;
    created_at: string;
    is_active: boolean;
}

