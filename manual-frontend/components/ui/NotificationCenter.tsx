'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Badge, Popover, Spin, Modal, Button } from 'antd';
import { useRouter } from 'next/navigation';
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import "overlayscrollbars/overlayscrollbars.css";
import ModalConfirmDelete from '@/components/ui/ModalConfirmDelete';
import ModalActionButtons from '@/components/ui/ModalActionButtons';
import {
  NotificationItem,
  getNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
} from '@/app/(app)/notifications/notificationAction';
import { useRealtime } from '@/app/(app)/realtime/RealtimeProvider';

interface NotificationCenterProps {
  warehouseId?: string;
}

export default function NotificationCenter({ warehouseId }: NotificationCenterProps) {
  const router = useRouter();
  const { socket } = useRealtime();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'' | true | false>('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [markingAll, setMarkingAll] = useState(false);

  // Modal actions
  const [deleteItemId, setDeleteItemId] = useState<string | null>(null);
  const [isDeleteLoading, setIsDeleteLoading] = useState(false);
  const [isConfirmMarkAllOpen, setIsConfirmMarkAllOpen] = useState(false);
  const [confirmItem, setConfirmItem] = useState<NotificationItem | null>(null);
  const modalClosingRef = useRef(false);

  // Tải số lượng chưa đọc
  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await getUnreadNotificationCount(warehouseId);
      if (res.success) {
        setUnreadCount(res.count);
      }
    } catch (err) {
      console.error('[NotificationCenter] Error fetching unread count:', err);
    }
  }, [warehouseId]);

  // Tải danh sách thông báo theo filter
  const fetchItems = useCallback(async (currentFilter: '' | true | false) => {
    setLoading(true);
    try {
      const isReadParam = currentFilter === '' ? undefined : currentFilter;
      const res = await getNotifications({
        is_read: isReadParam,
        limit: 50,
        warehouse_id: warehouseId,
      });
      if (res.success && res.data) {
        setItems(res.data);
        if (typeof res.unread === 'number') {
          setUnreadCount(res.unread);
        }
      } else {
        setItems([]);
      }
    } catch (err) {
      console.error('[NotificationCenter] Error fetching notifications:', err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    fetchUnreadCount();
    fetchItems(filter);
  }, [fetchUnreadCount, fetchItems, filter]);

  useEffect(() => {
    if (open) {
      fetchItems(filter);
    }
  }, [open, fetchItems, filter]);

  // Realtime Socket
  useEffect(() => {
    if (!socket) return;

    const handleNewNotification = (notif: NotificationItem) => {
      setUnreadCount((prev) => prev + 1);
      setItems((prev) => {
        if (prev.some((x) => x.id === notif.id)) return prev;
        return [notif, ...prev];
      });
    };

    const handleNotificationRead = (payload: any) => {
      if (payload?.all) {
        setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
        setUnreadCount(0);
      } else if (payload?.id) {
        setItems((prev) =>
          prev.map((x) => (x.id === payload.id ? { ...x, is_read: true } : x))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    };

    socket.on('NEW_NOTIFICATION', handleNewNotification);
    socket.on('NOTIFICATION_READ', handleNotificationRead);

    return () => {
      socket.off('NEW_NOTIFICATION', handleNewNotification);
      socket.off('NOTIFICATION_READ', handleNotificationRead);
    };
  }, [socket]);

  // Format ngày giờ hiển thị
  const formatDateTime = (dateString?: string) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' +
      date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  // Phân loại và cấu hình màu sắc, icon theo trạng thái thông báo
  const getNotificationTypeConfig = (type?: string, title?: string, content?: string) => {
    const text = `${title || ''} ${content || ''}`.toLowerCase();
    const typeUpper = (type || '').toUpperCase().trim();

    // 1. SUCCESS: Màu xanh lá cây
    if (typeUpper === 'SUCCESS' || text.includes('hoàn tất') || text.includes('thành công')) {
      return {
        key: 'SUCCESS',
        borderColor: '#049140',
        dotColor: '#049140',
        icon: '/icon.svg/sucssec.svg',
      };
    }

    // 2. ERROR: Màu đỏ
    if (typeUpper === 'ERROR' || text.includes('lỗi') || text.includes('thất bại')) {
      return {
        key: 'ERROR',
        borderColor: '#F1102F',
        dotColor: '#F1102F',
        icon: '/icon.svg/warningred.svg',
      };
    }

    // 3. WARNING: Màu vàng
    if (typeUpper === 'WARNING' || text.includes('cảnh báo') || text.includes('sắp hết') || text.includes('quá hạn')) {
      return {
        key: 'WARNING',
        borderColor: '#ED9214',
        dotColor: '#ED9214',
        icon: '/icon.svg/warningyellow.svg',
      };
    }

    // 4. INFOR / INFO: Màu xanh da trời
    const isDoc = text.includes('phiếu') || text.includes('lệnh') || text.includes('tồn kho');
    return {
      key: 'INFO',
      borderColor: '#1890FF',
      dotColor: '#1890FF',
      icon: '/icon.svg/infoblue.svg',
    };
  };

  // Kiểu dáng Card theo trạng thái thông báo
  const getCardStyle = (type?: string, is_read?: boolean, title?: string, content?: string): React.CSSProperties => {
    const config = getNotificationTypeConfig(type, title, content);
    return {
      borderWidth: '0.5px 0.5px 0.5px 2px',
      borderStyle: 'solid',
      boxShadow: '0px 2px 4px 0px rgba(0, 0, 0, 0.05)',
      backgroundColor: '#ffffff',
      borderColor: config.borderColor,
    };
  };

  // Xử lý khi bấm vào 1 item thông báo
  const handleItemClick = async (item: NotificationItem) => {
    if (!item.is_read) {
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, is_read: true } : x))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      await markNotificationAsRead(item.id);
    }

    setOpen(false);

    // Chuyển hướng theo nghiệp vụ kho
    if (item.ref_type) {
      const typeUpper = item.ref_type.toUpperCase();
      if (typeUpper === 'INBOUND' || typeUpper === 'RECEIPT') {
        router.push(item.ref_id ? `/stock_picking/receipts/${item.ref_id}` : '/stock_picking/receipts');
      } else if (typeUpper === 'OUTBOUND' || typeUpper === 'DELIVERY') {
        router.push(item.ref_id ? `/stock_picking/delivery/${item.ref_id}` : '/stock_picking/delivery');
      } else if (typeUpper === 'TRANSFER') {
        router.push(item.ref_id ? `/stock_picking/transfer/${item.ref_id}` : (item.ref_code ? `/stock_picking/transfer?code=${item.ref_code}` : '/stock_picking/transfer'));
      } else if (typeUpper === 'DISPOSAL' || typeUpper === 'SCRAP') {
        router.push(item.ref_id ? `/stock_picking/disposal/${item.ref_id}` : '/stock_picking/disposal');
      } else if (typeUpper === 'JOB') {
        router.push('/jobs');
      } else if (
        typeUpper === 'INVENTORY_REPORT' ||
        typeUpper === 'INVENTORY_AGING' ||
        item.category === 'INVENTORY_AGING'
      ) {
        const queryParams = new URLSearchParams();
        if (item.warehouse_id) queryParams.set('factory_id', item.warehouse_id);
        const url = queryParams.toString()
          ? `/inventory/report?${queryParams.toString()}`
          : '/inventory/report';
        router.push(url);
      }
    } else if (item.category === 'INVENTORY_AGING') {
      const queryParams = new URLSearchParams();
      if (item.warehouse_id) queryParams.set('factory_id', item.warehouse_id);
      const url = queryParams.toString()
        ? `/inventory/report?${queryParams.toString()}`
        : '/inventory/report';
      router.push(url);
    }
  };

  // Đánh dấu tất cả là đã đọc
  const handleMarkAllAsRead = async () => {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const res = await markAllNotificationsAsRead(warehouseId);
      if (res.success) {
        setUnreadCount(0);
        if (filter === false) {
          setItems([]);
        } else {
          setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
        }
      }
    } catch (err) {
      console.error('[NotificationCenter] Error marking all as read:', err);
    } finally {
      setMarkingAll(false);
    }
  };

  // Xóa thông báo
  const handleDeleteConfirm = async () => {
    if (!deleteItemId) return;
    setIsDeleteLoading(true);
    try {
      await deleteNotification(deleteItemId);
      setItems((prev) => prev.filter((x) => x.id !== deleteItemId));
      fetchUnreadCount();
      handleCloseDeleteModal();
    } catch (err) {
      console.error('[NotificationCenter] Error deleting notification:', err);
    } finally {
      setIsDeleteLoading(false);
    }
  };

  const handleCloseDeleteModal = () => {
    modalClosingRef.current = true;
    setDeleteItemId(null);
    setOpen(true);
    setTimeout(() => {
      modalClosingRef.current = false;
    }, 300);
  };

  const handleCloseMarkAllModal = () => {
    modalClosingRef.current = true;
    setIsConfirmMarkAllOpen(false);
    setOpen(true);
    setTimeout(() => {
      modalClosingRef.current = false;
    }, 300);
  };

  const handleCloseConfirmPickup = (e?: any) => {
    e?.stopPropagation?.();
    modalClosingRef.current = true;
    setConfirmItem(null);
    setOpen(true);
    setTimeout(() => {
      modalClosingRef.current = false;
    }, 300);
  };

  const notificationContent = (
    <div className="flex flex-col">
      {/* Filter Tabs */}
      <div
        className="flex gap-4 sm:gap-[20px] border-b border-gray-100 pb-[10px] mb-3 sticky top-0 bg-white z-10 pt-1 overflow-x-auto whitespace-nowrap"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        <button
          onClick={() => setFilter('')}
          className={`text-[14px] font-medium pb-1 transition-colors cursor-pointer ${filter === '' ? 'text-[#076eb8] border-b-2 border-[#1378C0]' : 'text-[#484848] hover:text-gray-700'
            }`}
        >
          Tất cả
        </button>
        <button
          onClick={() => setFilter(false)}
          className={`text-[14px] font-medium pb-1 transition-colors cursor-pointer ${filter === false ? 'text-[#076eb8] border-b-2 border-[#1378C0]' : 'text-[#484848] hover:text-gray-700'
            }`}
        >
          Chưa đọc
        </button>
        <button
          onClick={() => setFilter(true)}
          className={`text-[14px] font-medium pb-1 transition-colors cursor-pointer ${filter === true ? 'text-[#076eb8] border-b-2 border-[#1378C0]' : 'text-[#484848] hover:text-gray-700'
            }`}
        >
          Đã đọc
        </button>
      </div>

      {/* Notification List */}
      <div className="flex-1">
        {loading ? (
          <div className="flex justify-center items-center py-12">
            <Spin />
          </div>
        ) : items.length > 0 ? (
          <div className="flex flex-col">
            {items.map((item) => {
              const title = item.title;
              const messages = item.content ? item.content.split('\n') : [];
              const typeConfig = getNotificationTypeConfig(item.type, title, item.content);
              const iconUrl = typeConfig.icon;
              const cardStyle = getCardStyle(item.type, item.is_read, title, item.content);
              const isOutbound = title.toLowerCase().includes('xuất') || (item.content || '').toLowerCase().includes('xuất');
              const canConfirmPickup = isOutbound && item.ref_code;

              return (
                <div
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className="group relative w-full mb-[10px] py-[10px] px-[12px] flex gap-[12px] rounded-lg cursor-pointer transition-all hover:shadow-md"
                  style={cardStyle}
                >
                  {/* Delete button (Top Right) */}
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteItemId(item.id);
                    }}
                    className="absolute top-2.5 right-2.5 cursor-pointer p-1 rounded transition-colors flex items-center justify-center opacity-60 hover:opacity-100 z-10"
                    title="Xoá thông báo"
                  >
                    <img
                      src="/icon.svg/back.svg"
                      alt="delete"
                      style={{ width: "12px", height: "12px" }}
                      className="transition-transform"
                    />
                  </div>

                  {/* Icon */}
                  <div className="flex-shrink-0 flex items-start pt-0.5 justify-center">
                    <img src={iconUrl} alt="icon" className="w-[20px] h-[20px] object-contain" />
                  </div>

                  {/* Content (spans full remaining width) */}
                  <div className="flex flex-col flex-1 min-w-0 pr-6 overflow-hidden">
                    <div className="flex items-center gap-2 flex-wrap min-w-0 mb-[4px]">
                      <h2 className={`font-semibold text-[15px] leading-[20px] break-words [overflow-wrap:anywhere] ${!item.is_read ? 'text-[#101828]' : 'text-gray-700'}`}>
                        {title}
                      </h2>
                      {!item.is_read && (
                        <span
                          className="w-2 h-2 rounded-full inline-block flex-shrink-0"
                          style={{ backgroundColor: typeConfig.dotColor }}
                        />
                      )}
                    </div>

                    {messages.map((msg, idx) => (
                      <p
                        key={idx}
                        className={`text-[13px] text-[#484848] leading-[19px] break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${idx !== messages.length - 1 ? 'mb-[4px]' : ''
                          }`}
                      >
                        {msg}
                      </p>
                    ))}

                    {/* Bottom Row: Badge / Confirm Pickup button on left, Date on right */}

                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex justify-center items-center py-14 text-gray-500 text-sm">
            Chưa có thông báo nào.
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <Popover
        content={
          <OverlayScrollbarsComponent
            defer
            options={{
              scrollbars: {
                autoHide: 'leave',
                autoHideDelay: 300,
              },
            }}
            style={{ maxHeight: 'calc(100vh - 150px)', height: '760px', width: '100%' }}
          >
            <div style={{ padding: '0 20px 12px 20px' }}>
              {notificationContent}
            </div>
          </OverlayScrollbarsComponent>
        }
        title={
          <div className="flex mb-[15px] justify-between items-center w-full" style={{ padding: '10px 20px', borderBottom: '1px solid #f0f0f0' }}>
            <div className="!leading-none !tracking-normal text-[16px] font-medium text-[#076eb8]" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <img src="/icon.svg/notification.svg" alt="notification" style={{ width: 20, height: 20 }} />
                <span>Thông báo</span>
              </div>
              {unreadCount > 0 && (
                <div style={{
                  height: '19px',
                  borderRadius: '30px',
                  background: '#F11635',
                  color: '#ffffff',
                  padding: '0 8px',
                  fontSize: '10px',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  opacity: 1,
                  fontWeight: 400,
                  marginTop: 1,
                }}>
                  {unreadCount} chưa đọc
                </div>
              )}
            </div>
            <div className="flex items-center gap-[12.34px]">
              <span
                className={`text-sm font-normal ${unreadCount > 0 ? 'text-[#245af3] cursor-pointer hover:underline' : 'text-gray-400 cursor-not-allowed'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (unreadCount > 0) {
                    setIsConfirmMarkAllOpen(true);
                  }
                }}
              >
                Đánh dấu đã đọc
              </span>
              <img
                src="/icon.svg/back.svg"
                alt="back"
                width={14.13}
                height={14.55}
                style={{ width: "14.13px", height: "14.55px" }}
                className="w-4 h-4 cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
              />
            </div>
          </div>
        }
        trigger="click"
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && (confirmItem || deleteItemId || isConfirmMarkAllOpen || modalClosingRef.current)) {
            return;
          }
          setOpen(nextOpen);
        }}
        placement="bottomRight"
        arrow={false}
        rootClassName="notification-center-popover"
        styles={{
          container: {
            padding: 0,
            width: '450px',
            maxWidth: 'calc(100vw - 40px)',
            boxSizing: 'border-box',
          },
        }}
      >
        <div className="relative cursor-pointer rounded-full transition-colors flex items-center justify-center">
          <Badge count={unreadCount} overflowCount={99} size="small" offset={[-2, 2]}>
            <img
              src="/icon.svg/bell.svg"
              alt="notification"
              className="w-6 h-6"
              style={{ filter: 'none' }}
            />
          </Badge>
        </div>
      </Popover>

      <ModalConfirmDelete
        open={Boolean(deleteItemId)}
        onClose={handleCloseDeleteModal}
        onConfirm={handleDeleteConfirm}
        title="Xác nhận xóa"
        content="Bạn có chắc chắn muốn xóa thông báo này không?"
        loading={isDeleteLoading}
        zIndex={1100}
      />

      <ModalConfirmDelete
        open={isConfirmMarkAllOpen}
        onClose={handleCloseMarkAllModal}
        onConfirm={async () => {
          await handleMarkAllAsRead();
          handleCloseMarkAllModal();
        }}
        title="Xác nhận"
        content="Bạn có chắc chắn muốn đánh dấu tất cả thông báo là đã đọc không?"
        loading={markingAll}
        zIndex={1100}
      />

      <Modal
        open={Boolean(confirmItem)}
        onCancel={handleCloseConfirmPickup}
        footer={null}
        closable={false}
        centered
        zIndex={1100}
        width={417}
        className="custom-confirm-modal"
        styles={{ body: { padding: 0 } }}
      >
        <div style={{
          padding: '32px 32px 24px 32px',
          minHeight: 157,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          borderRadius: '8px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start' }}>
            <img src="/icon.svg/message.svg" alt="message" style={{ width: 22, height: 22, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: '16px', fontWeight: 500, marginLeft: "16px", lineHeight: '100%', color: '#001e33', display: 'block' }}>
                Xác nhận giải phóng cổng xuất
              </span>
              <span style={{ fontSize: '14px', marginLeft: "16px", lineHeight: '20px', color: '#485259', display: 'block', marginTop: '8px' }}>
                Bạn có chắc chắn muốn xác nhận xe đã lấy hàng và giải phóng cổng xuất cho lệnh {confirmItem?.ref_code ? `"${confirmItem.ref_code}"` : ''} không?
              </span>
            </div>
          </div>
          <ModalActionButtons
            onClose={handleCloseConfirmPickup}
            onSubmit={() => {
              if (confirmItem) handleItemClick(confirmItem);
              setConfirmItem(null);
            }}
            isSubmitting={false}
            cancelText="Hủy"
            submitText="Xác nhận"
          />
        </div>
      </Modal>
    </>
  );
}
