'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { logSocketConnectionServer } from './realtimeAction';
import { getSocketToken } from './socketTokenAction';
export interface PickingBadges {
  inbound: number;
  outbound: number;
  transfer: number;
  disposal: number;
}

interface RealtimeContextType {
  socket: Socket | null;
  isConnected: boolean;
  devices: Record<string, any>; // {deviceCode: telemetry data}
  taskLogs: any[];
  pathfindingLogs: any[];
  pickingBadges: PickingBadges;
  refetchPickingBadges: () => Promise<void>;
}

const RealtimeContext = createContext<RealtimeContextType>({
  socket: null,
  isConnected: false,
  devices: {},
  taskLogs: [],
  pathfindingLogs: [],
  pickingBadges: { inbound: 0, outbound: 0, transfer: 0, disposal: 0 },
  refetchPickingBadges: async () => { },
});

export const useRealtime = () => useContext(RealtimeContext);

// khai báo nằm ngoài Component Lifecycle để tránh việc React StrictMode render lại 
// component nhiều lần dẫn đến khởi tạo nhiều kết nối WebSocket trùng nhau
let globalSocket: Socket | null = null;

const getCookie = (name: string) => {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? decodeURIComponent(match[2]) : '';
};

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [devices] = useState<Record<string, any>>({}); // {deviceCode: data}
  const [taskLogs, setTaskLogs] = useState<any[]>([]);
  const [pathfindingLogs, setPathfindingLogs] = useState<any[]>([]);
  const [pickingBadges] = useState<PickingBadges>({
    inbound: 0,
    outbound: 0,
    transfer: 0,
    disposal: 0,
  });

  const refetchPickingBadges = React.useCallback(async () => {
    // Badge counts will be wired up when steel plate picking module is implemented
  }, []);

  const pathname = usePathname();

  useEffect(() => {
    refetchPickingBadges();
  }, [refetchPickingBadges, pathname]);

  useEffect(() => {
    let disposed = false;
    let authenticationFailed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let baseUrl = (process.env.NEXT_PUBLIC_WEBSOCKET_URL || '').trim();
    if (!baseUrl) {
      return;
    }
    if (typeof window !== 'undefined') {
      try {
        const parsed = new URL(baseUrl);
        // Nếu user truy cập qua IP LAN (ví dụ 10.14.80.55), tự động dùng hostname hiện tại thay vì 127.0.0.1
        if (
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
          window.location.hostname !== 'localhost' &&
          window.location.hostname !== '127.0.0.1'
        ) {
          baseUrl = `${parsed.protocol}//${window.location.hostname}:${parsed.port || '8888'}`;
        }
      } catch (e) {
        // giữ nguyên baseUrl
      }
    }
    const cleanBaseUrl = baseUrl.replace(/\/+$/, '');
    const realtimeUrl = `${cleanBaseUrl}/realtime`;

    // kết nối socket.io tới namespace '/realtime'
    if (!globalSocket) {
      console.log(`[Socket] Khởi tạo kết nối tới server Socket.IO: ${realtimeUrl}`);
      globalSocket = io(realtimeUrl, {
        transports: ['websocket', 'polling'],
        autoConnect: false,
        auth: (callback) => {
          getSocketToken().then(token => callback({ token })).catch(() => callback({}));
        },
      });
    }

    const socketInstance = globalSocket;
    socketInstance.auth = (callback) => {
      getSocketToken().then(token => { authenticationFailed = false; if (!disposed) callback({ token }); })
        .catch(() => { authenticationFailed = true; if (!disposed) callback({}); });
    };
    setSocket(socketInstance);
    setIsConnected(socketInstance.connected);

    // Event listeners
    const onConnect = () => {
      setIsConnected(true);
      console.log(`[Socket] Kết nối thành công tới server Socket.IO! (ID: ${socketInstance.id})`);
      logSocketConnectionServer('success', socketInstance.id || 'unknown');

      // Join picking rooms theo user và kho hiện tại
      const wid = getCookie('selectedWarehouseId');
      const uid = getCookie('accountId');
      const uname = getCookie('username');
      if (wid || uid || uname) {
        socketInstance.emit('JOIN_PICKING_ROOM', { warehouseId: wid, userId: uid, username: uname });
        socketInstance.emit('JOIN_USER_ROOM', { userId: uid, username: uname });
      }
      refetchPickingBadges();
    };

    const onConnectError = (error: any) => {
      setIsConnected(false);
      const errMsg = error?.message || String(error);
      console.error(`[Socket] Kết nối thất bại (${realtimeUrl}):`, error);
      logSocketConnectionServer('failure', `${errMsg} (${realtimeUrl})`);
    };

    const onDisconnect = (reason: any) => {
      if (reason === 'io server disconnect' && !disposed && !authenticationFailed) reconnectTimer = setTimeout(() => { if (!disposed) socketInstance.connect(); }, 1000);
      setIsConnected(false);
      console.log('[Socket] Đã ngắt kết nối Socket.IO. Lý do:', reason);
      logSocketConnectionServer('disconnect', String(reason));
    };

    const onLocationChanged = (data: any) => {
      try {
        console.log('[Socket] Nhận sự kiện LOCATION_CHANGED thành công:', data);
      } catch (err) {
        console.error('[Socket] Lỗi xử lý sự kiện LOCATION_CHANGED thất bại:', err);
      }
    };

    const onTaskStatusChanged = (data: any) => {
      try {
        console.log('[Socket] Nhận sự kiện TASK_STATUS_CHANGED:', data);
        setTaskLogs(prev => [data, ...prev].slice(0, 100));
      } catch (err) {
        console.error('[Socket] Lỗi xử lý sự kiện TASK_STATUS_CHANGED thất bại:', err);
      }
    };

    const onNewTaskLog = (data: any) => {
      try {
        console.log('[Socket] Nhận sự kiện NEW_TASK_LOG:', data);
        setTaskLogs(prev => [data, ...prev].slice(0, 100));
      } catch (err) {
        console.error('[Socket] Lỗi xử lý sự kiện NEW_TASK_LOG thất bại:', err);
      }
    };

    const onPathfindingLog = (data: any) => {
      try {
        console.log('[Socket] Nhận sự kiện PATHFINDING_LOG:', data);
        setPathfindingLogs(prev => [data, ...prev].slice(0, 100));
      } catch (err) {
        console.error('[Socket] Lỗi xử lý sự kiện PATHFINDING_LOG thất bại:', err);
      }
    };

    const onPickingBadgeUpdate = (data: any) => {
      console.log('[Socket] Nhận sự kiện PICKING_BADGE_UPDATE:', data);
      refetchPickingBadges();
    };

    const onWarehouseChanged = (e: any) => {
      const newWid = e?.detail?.warehouseId || getCookie('selectedWarehouseId');
      const uid = getCookie('accountId');
      const uname = getCookie('username');
      if (newWid) {
        socketInstance.emit('JOIN_PICKING_ROOM', { warehouseId: newWid, userId: uid, username: uname });
      }
      refetchPickingBadges();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('warehouse_changed', onWarehouseChanged);
    }

    socketInstance.on('connect', onConnect);
    socketInstance.on('connect_error', onConnectError);
    socketInstance.on('disconnect', onDisconnect);
    socketInstance.on('LOCATION_CHANGED', onLocationChanged);
    socketInstance.on('TASK_STATUS_CHANGED', onTaskStatusChanged);
    socketInstance.on('NEW_TASK_LOG', onNewTaskLog);
    socketInstance.on('PATHFINDING_LOG', onPathfindingLog);
    socketInstance.on('PICKING_BADGE_UPDATE', onPickingBadgeUpdate);

    if (!socketInstance.connected) {
      socketInstance.connect();
    }

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socketInstance.disconnect();
      if (globalSocket === socketInstance) globalSocket = null;
      console.log('[Socket] Gỡ bỏ listener Socket.IO...');
      if (typeof window !== 'undefined') {
        window.removeEventListener('warehouse_changed', onWarehouseChanged);
      }
      socketInstance.off('connect', onConnect);
      socketInstance.off('connect_error', onConnectError);
      socketInstance.off('disconnect', onDisconnect);
      socketInstance.off('LOCATION_CHANGED', onLocationChanged);
      socketInstance.off('TASK_STATUS_CHANGED', onTaskStatusChanged);
      socketInstance.off('NEW_TASK_LOG', onNewTaskLog);
      socketInstance.off('PATHFINDING_LOG', onPathfindingLog);
      socketInstance.off('PICKING_BADGE_UPDATE', onPickingBadgeUpdate);
    };
  }, [refetchPickingBadges]);

  const contextValue = React.useMemo(
    () => ({ socket, isConnected, devices, taskLogs, pathfindingLogs, pickingBadges, refetchPickingBadges }),
    [socket, isConnected, devices, taskLogs, pathfindingLogs, pickingBadges, refetchPickingBadges]
  );

  return (
    <RealtimeContext.Provider value={contextValue}>
      {children}
    </RealtimeContext.Provider>
  );
};

