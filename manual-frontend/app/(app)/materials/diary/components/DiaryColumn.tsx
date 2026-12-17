import type { ColumnsType } from 'antd/es/table';
import type { DiaryItem } from '../diaryAction';

const renderTransactionType = (type?: string) => {
    if (!type) return '-';
    const t = type.trim().toUpperCase();

    if (t === 'INBOUND' || t.includes('NHẬP')) {
        return (
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F8EB] text-[#28A745] border border-[#B7EB8F]/60 min-w-[90px]">
                Nhập kho
            </span>
        );
    }
    if (t === 'OUTBOUND' || t.includes('XUẤT')) {
        return (
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F4FF] text-[#076EB8] border border-[#B3D8FF]/60 min-w-[90px]">
                Xuất kho
            </span>
        );
    }
    if (t === 'ADJUST' || t === 'ADJUSTMENT' || t.includes('ĐIỀU CHỈNH')) {
        return (
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F0F5FF] text-[#722ED1] border border-[#ADC6FF]/60 min-w-[90px]">
                Điều chỉnh
            </span>
        );
    }
    if (t === 'TRANSFER' || t.includes('CHUYỂN')) {
        return (
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#FFF7E6] text-[#D46B08] border border-[#FFD591]/60 min-w-[90px]">
                Chuyển vị trí
            </span>
        );
    }
    if (t === 'CUT_CONSUME') {
        return (
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#FFF0E6] text-[#FF7A00] border border-[#FFBB96]/60 min-w-[90px]">
                Cắt tiêu hao
            </span>
        );
    }

    return (
        <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F5F5F5] text-[#545454] border border-[#D9D9D9] min-w-[90px]">
            {type}
        </span>
    );
};

const renderCreatedAt = (val?: string | null) => {
    if (!val) return '-';
    try {
        const date = new Date(val);
        if (Number.isNaN(date.getTime())) return val;
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        return `${hours}:${minutes}:${seconds} ${day}/${month}/${year}`;
    } catch {
        return val;
    }
};

export const getDiaryColumns = (): ColumnsType<DiaryItem> => [
    {
        title: 'STT',
        dataIndex: 'stt',
        key: 'stt',
        width: 60,
        align: 'center',
        render: (_text, record, index) => record?.stt ?? index + 1,
    },
    {
        title: 'Mã vật tư',
        dataIndex: 'material_code',
        key: 'material_code',
        width: 150,
        align: 'center',
        className: 'truncate',
        render: (val: string) => val || '-',
    },
    {
        title: 'Quy cách',
        dataIndex: 'specification',
        key: 'specification',
        width: 160,
        align: 'center',
        render: (val: string) => val || '-',
    },
    {
        title: 'Tên vật tư',
        dataIndex: 'material_name',
        key: 'material_name',
        className: 'truncate',
        width: 320,
        render: (val: string) => val || '-',
    },
    {
        title: 'Số lượng',
        dataIndex: 'quantity',
        key: 'quantity',
        align: 'center',
        width: 100,
        render: (val: number) => (
            <span className="text-[#28A745] font-medium">{val ?? 0}</span>
        ),
    },
    {
        title: 'Kệ lưu vật tư',
        dataIndex: 'rack_name',
        key: 'rack_name',
        className: 'truncate',
        width: 130,
        align: 'center',
        render: (val: string) => val || '-',
    },
    {
        title: 'Vị trí',
        dataIndex: 'location',
        key: 'location',
        width: 100,
        align: 'center',
        render: (val: string) => val || '-',
    },
    {
        title: 'Thời gian',
        dataIndex: 'created_at',
        key: 'created_at',
        width: 160,
        align: 'center',
        render: (val: string | null) => renderCreatedAt(val),
    },
    {
        title: 'Loại biến động',
        dataIndex: 'transaction_type',
        key: 'transaction_type',
        width: 135,
        align: 'center',
        render: (val: string) => renderTransactionType(val),
    },
];
