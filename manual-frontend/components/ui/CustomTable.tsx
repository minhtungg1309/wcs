"use client";

import React, { useState, useEffect } from "react";
import { Table, ConfigProvider } from "antd";
import type { TableProps } from "antd";
import { DownOutlined, RightOutlined } from "@ant-design/icons";
import { createStyles } from "antd-style";
import { OverlayScrollbars } from "overlayscrollbars";

export const useStyle = createStyles(({ css }: any) => ({
  customTable: css`
    /* Đảm bảo table luôn rộng ít nhất 100% container để không bị nhỏ từ đầu */
    .ant-table table {
      min-width: 100% !important;
    }

    /* Đè cấu hình scrollbar-color mặc định của Ant Design */
    .ant-table,
    .ant-table-container,
    .ant-table-body,
    .ant-table-content {
      scrollbar-color: unset !important;
    }

    /* Tùy chỉnh các lớp của OverlayScrollbars bên trong bảng */
    .os-scrollbar {
      padding: 0 !important;
    }

    .os-scrollbar-vertical {
      right: 0 !important;
      width: 8px !important;
    }

    .os-scrollbar-horizontal {
      bottom: 0 !important;
      height: 8px !important;
    }

    .os-scrollbar-vertical .os-scrollbar-handle {
      width: 8px !important;
    }

    .os-scrollbar-horizontal .os-scrollbar-handle {
      height: 8px !important;
    }

    .os-scrollbar-handle {
      background-color: #d9d9d9 !important;
      border-radius: 4px !important;
    }

    /* Đảm bảo Ant Design Table chiếm trọn chiều cao và đẩy pagination xuống đáy */
    &.fixed-layout-table {
      height: 100% !important;
      display: flex !important;
      flex-direction: column !important;
    }
    &.fixed-layout-table .ant-spin-nested-loading,
    &.fixed-layout-table .ant-spin-container,
    &.fixed-layout-table .ant-table {
      height: 100% !important;
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 0% !important;
      min-height: 0 !important;
    }
    &.fixed-layout-table .ant-table-container {
      flex: 1 1 auto !important;
      min-height: 0 !important;
      display: flex !important;
      flex-direction: column !important;
    }
    /* Chỉ cuộn khi nội dung vượt quá chiều cao, không hiện scrollbar giả khi ít dòng */
    &.fixed-layout-table .ant-table-body {
      overflow-y: auto !important;
    }
    /* Đẩy pagination xuống sát đáy khung */
    &.fixed-layout-table .ant-pagination {
      margin-top: auto !important;
      padding-top: 0px !important;
      margin-bottom: 0 !important;
      flex-shrink: 0 !important;
    }

    /* Fix header misalignment due to OverlayScrollbars hiding native scrollbar */
    .ant-table-header {
      overflow-y: hidden !important;
      padding-right: 0px !important;
    }
    /* Đường ngăn cách giữa các cột ở header (không áp dụng cho bảng con nested-child-table) */
    .ant-table-thead > tr > th:not(:last-child):not(.nested-child-table th)::before {
      background-color: rgba(255, 255, 255, 0.3) !important;
      display: block !important;
    }

    /* Filter trigger styling in header */
    .ant-table-thead .ant-table-filter-trigger:not(.nested-child-table .ant-table-filter-trigger) {
      color: #ffffff !important;
      border-radius: 4px;
      margin-inline-start: 4px;
    }
    .ant-table-thead .ant-table-filter-trigger:not(.nested-child-table .ant-table-filter-trigger):hover {
      background-color: rgba(255, 255, 255, 0.2) !important;
    }
    .ant-table-thead .ant-table-filter-trigger:not(.nested-child-table .ant-table-filter-trigger).active {
      background-color: rgba(255, 255, 255, 0.3) !important;
      color: #ffffff !important;
    }

    /* Màu nền khi hover vào các dòng trong body (không áp dụng cho bảng con nested-child-table) */
    .ant-table-tbody > tr:hover > td:not(.nested-child-table td),
    .ant-table-tbody > tr.ant-table-row:hover > td:not(.nested-child-table td),
    .ant-table-tbody > tr.ant-table-row-selected:hover > td:not(.nested-child-table td) {
      background-color: #fafafa !important;
    }
  `,
}));

interface CustomTableProps<T> extends Omit<TableProps<T>, 'expandable'> {
  dataTable?: T[];
  keyIndex?: string;
  heightTable?: number | string;
  children?: React.ReactNode;
  expandable?: TableProps<T>['expandable'] | false;
}

export default function CustomTable<T extends object>({
  dataTable = [],
  keyIndex = 'id',
  heightTable,
  children,
  ...rest
}: CustomTableProps<T>) {
  const { styles } = useStyle();
  const [mounted, setMounted] = useState(false);
  const [autoHeight, setAutoHeight] = useState<number | undefined>(undefined);
  const tableRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Tự động tính toán chiều cao thân bảng để vừa khít vùng chứa và thanh phân trang
  useEffect(() => {
    if (!mounted) return;
    if (typeof heightTable === 'number') {
      setAutoHeight(heightTable);
      return;
    }
    if (typeof heightTable === 'string' && heightTable !== 'auto') {
      return;
    }

    const calculateHeight = () => {
      if (!tableRef.current) return;

      const tableRect = tableRef.current.getBoundingClientRect();

      // Tìm khung Card màu trắng bao ngoài (chính là khung trắng bo góc chứa toàn bộ trang)
      let cardEl: HTMLElement | null = null;
      let cur = tableRef.current.parentElement;
      while (cur && cur !== document.body) {
        if (cur.className && typeof cur.className === 'string') {
          if (cur.className.includes('rounded-[20px]') || (cur.className.includes('bg-white') && cur.className.includes('h-full'))) {
            cardEl = cur;
            break;
          }
        }
        cur = cur.parentElement;
      }

      // Đích đến phía dưới (mép dưới của khung card trắng):
      let bottomTarget: number;
      if (cardEl) {
        const cardRect = cardEl.getBoundingClientRect();
        // Đưa đích đến sát mép đáy dưới của khung card hơn (chừa khoảng 6px để pagination không cọ sát viền)
        bottomTarget = cardRect.bottom - 6;
      } else {
        // Fallback nếu không tìm thấy card: đo tới trước Footer bản quyền
        const footerEl = document.querySelector('.ant-layout-footer') || document.querySelector('footer');
        const footerTop = footerEl ? footerEl.getBoundingClientRect().top : window.innerHeight;
        bottomTarget = footerTop - 6;
      }

      // Khoảng cách thực tế từ đỉnh bảng tới sát đáy khung trắng
      const availableHeight = Math.max(150, Math.floor(bottomTarget - tableRect.top));

      // Chiều cao tiêu đề bảng
      const headerEl = tableRef.current.querySelector('.ant-table-header') as HTMLElement;
      const headerHeight = headerEl ? headerEl.offsetHeight : 44;

      // Chiều cao phân trang (pagination ~32px + khoảng đệm trên 4px)
      const paginationEl = tableRef.current.querySelector('.ant-pagination') as HTMLElement;
      const paginationHeight = paginationEl ? (paginationEl.offsetHeight || 32) + 4 : (rest.pagination === false ? 0 : 36);

      // Chiều cao phần thân bảng cuộn: hạ bảng và thanh phân trang xuống sát đáy
      const computedBodyHeight = availableHeight - headerHeight - paginationHeight;

      if (computedBodyHeight > 80) {
        setAutoHeight(computedBodyHeight);
      }

      // Ép overflow-y auto để chỉ khi nội dung vượt quá computedBodyHeight mới cuộn
      const antTableBody = tableRef.current.querySelector('.ant-table-body') as HTMLElement;
      if (antTableBody) {
        antTableBody.style.overflowY = 'auto';
      }
    };

    calculateHeight();

    const rafId = requestAnimationFrame(calculateHeight);
    const timeoutId = setTimeout(calculateHeight, 150);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        calculateHeight();
      });
      if (tableRef.current) {
        resizeObserver.observe(tableRef.current);
        if (tableRef.current.parentElement) {
          resizeObserver.observe(tableRef.current.parentElement);
        }
      }
    }

    window.addEventListener('resize', calculateHeight);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', calculateHeight);
    };
  }, [mounted, heightTable, rest.pagination, dataTable.length]);

  // Tự động căn giữa tất cả các cột cho mọi bảng dùng CustomTable
  // const centeredColumns = React.useMemo(() => {
  //   if (!rest.columns) return undefined;
  //   const setCenter = (cols: any[]): any[] => {
  //     return cols.map((col) => {
  //       const updated = {
  //         ...col,
  //         align: 'center' as const,
  //       };
  //       if (updated.children && Array.isArray(updated.children)) {
  //         updated.children = setCenter(updated.children);
  //       }
  //       return updated;
  //     });
  //   };
  //   return setCenter(rest.columns);
  // }, [rest.columns]);

  // Chặn đứng hành vi reset scrollLeft về 0 của Ant Design bằng cách ghi đè setter trên DOM
  useEffect(() => {
    if (!mounted || !tableRef.current) return;

    const header = tableRef.current.querySelector('.ant-table-header') as HTMLElement;
    if (header && !(header as any)._scrollFixed) {
      (header as any)._scrollFixed = true;
      const originalScrollLeft = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft');

      if (originalScrollLeft) {
        Object.defineProperty(header, 'scrollLeft', {
          get: () => originalScrollLeft.get?.call(header) || 0,
          set: (val) => {
            const osViewport = tableRef.current?.querySelector('.os-viewport');
            // Nếu Ant Design cố tình set về 0 (do cột thay đổi) nhưng thực tế người dùng đang cuộn (> 5px)
            if (osViewport && val === 0 && osViewport.scrollLeft > 5) {
              // Chặn lại và ép nó về đúng vị trí thực tế
              originalScrollLeft.set?.call(header, osViewport.scrollLeft);

              // Bắn event để Ant Design cập nhật lại state bị sai của nó
              const scrollEl = tableRef.current?.querySelector('.ant-table-body') || tableRef.current?.querySelector('.ant-table-content');
              if (scrollEl) scrollEl.dispatchEvent(new Event('scroll'));
            } else {
              // Các trường hợp khác cho phép set bình thường
              originalScrollLeft.set?.call(header, val);
            }
          },
          configurable: true
        });
      }
    }
  });

  useEffect(() => {
    if (!mounted || !tableRef.current) return;

    const antTableBody = tableRef.current.querySelector('.ant-table-body');
    const antTableContent = tableRef.current.querySelector('.ant-table-content');
    const scrollEl = antTableBody || antTableContent;

    if (scrollEl) {
      (scrollEl as HTMLElement).style.overflowY = 'auto';
      const osInstance = OverlayScrollbars(scrollEl as HTMLElement, {
        scrollbars: {
          theme: 'os-theme-dark os-theme-hover',
          visibility: 'auto',
          autoHide: 'leave',
          autoHideDelay: 500, // Đợi đúng 5 giây
        }
      });

      const viewport = osInstance.elements().viewport;

      // Lừa Ant Design Table để nó đọc/ghi đúng vị trí cuộn của OverlayScrollbars
      // Điều này ngăn chặn lỗi Ant Design tự reset scrollLeft của Header về 0 khi Resize/mở Modal
      const originalScrollLeft = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft');
      Object.defineProperty(scrollEl, 'scrollLeft', {
        get: () => viewport.scrollLeft,
        set: (val) => {
          viewport.scrollLeft = val;
        },
        configurable: true // Cho phép xóa hoặc ghi đè lại nếu cần
      });

      const handleScroll = () => {
        const antTableHeader = tableRef.current?.querySelector('.ant-table-header');
        if (antTableHeader) {
          antTableHeader.scrollLeft = viewport.scrollLeft;
        }
        // Bắn event scroll giả lập để Ant Design cập nhật state nội bộ của nó
        // Nếu không có dòng này, state scrollLeft của Ant Design luôn là 0
        // và khi mở Modal (gây re-render), Header sẽ bị reset về 0 (bị nhảy STT)
        scrollEl.dispatchEvent(new Event('scroll'));
      };

      viewport.addEventListener('scroll', handleScroll);

      return () => {
        viewport.removeEventListener('scroll', handleScroll);
        // Khôi phục thuộc tính scrollLeft gốc khi unmount
        if (originalScrollLeft) {
          Object.defineProperty(scrollEl, 'scrollLeft', originalScrollLeft);
        } else {
          delete (scrollEl as any).scrollLeft;
        }

        if (osInstance && osInstance.destroy) {
          osInstance.destroy();
        }
      };
    }
  }, [mounted]); // Xóa dataTable khỏi mảng phụ thuộc để không bị reset scrollbars khi dataTable thay đổi tham chiếu

  if (!mounted) return null;

  return (
    <ConfigProvider
      theme={{
        components: {
          Table: {
            headerBorderRadius: 10,
            cellPaddingBlock: 0,
            cellPaddingBlockMD: 0,
            cellPaddingBlockSM: 0,
            headerBg: '#076EB8',
            headerColor: '#ffffff',
            headerSplitColor: 'rgba(255, 255, 255, 0.3)',
            headerSortActiveBg: '#0560a0',
            headerSortHoverBg: '#0560a0',
            fixedHeaderSortActiveBg: '#0560a0',
            rowHoverBg: '#fafafa',
          },
          Checkbox: {
            colorPrimary: '#1890FF',
            colorPrimaryHover: '#1890FF',
          }
        }
      }}
    >
      <div ref={tableRef} className="w-full h-full flex flex-col min-h-0">
        {children ? (
          children
        ) : (
          <Table
            className={`fixed-layout-table ${styles.customTable}`}
            dataSource={dataTable.map((item: any, index: number) => ({
              ...item,
              key: item[keyIndex] || item.id || item.ID || item._id || index
            }))}
            locale={{ emptyText: "Không có dữ liệu" }}
            scroll={{ x: 'max-content', y: (heightTable && heightTable !== 'auto') ? heightTable : (autoHeight || 'calc(100vh - 333px)') }}
            tableLayout="fixed"
            sticky
            {...rest}
            // columns={centeredColumns || rest.columns}
            pagination={rest.pagination === false ? false : {
              pageSize: 20,
              className: '!h-[20px] md:!h-[32px] !p-0 !mt-[5px]',
              showSizeChanger: false,
              showTotal: (total, range) => `Hiển thị ${range[1] - range[0] + 1} trong tổng ${total}`,
              placement: ['bottomEnd'] as const,
              ...rest.pagination,
              // chia page , tính toán chạy ngần trong thư viện 
            }}
            expandable={rest.expandable ? {
              expandIcon: ({ expanded, onExpand, record, expandable }) => {
                if (!expandable) return <span style={{ height: 0, lineHeight: 0, verticalAlign: 'middle', visibility: 'hidden' }} />;
                return expanded ? (
                  <DownOutlined
                    className="mr-2 cursor-pointer text-[#8C8C8C] text-[12px]"
                    onClick={e => onExpand(record, e)}
                  />
                ) : (
                  <RightOutlined
                    className="mr-2 cursor-pointer text-[#8C8C8C] text-[12px]"
                    onClick={e => onExpand(record, e)}
                  />
                );
              },
              ...(typeof rest.expandable === 'object' ? rest.expandable : {})
            } : undefined}
          />
        )}
      </div>
    </ConfigProvider>
  );
}
