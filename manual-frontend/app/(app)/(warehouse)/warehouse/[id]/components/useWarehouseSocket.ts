import { useEffect } from 'react';

export const useWarehouseSocket = ({
  socket,
  warehouseId,
  setAllLocations,
}: {
  socket: any;
  warehouseId: string;
  setAllLocations: React.Dispatch<React.SetStateAction<any[]>>;
  setAllDevices?: React.Dispatch<React.SetStateAction<any[]>>;
}) => {
  // Lắng nghe sự kiện cập nhật trạng thái vị trí ô kệ thời gian thực từ Socket.IO
  useEffect(() => {
    if (!socket || !warehouseId) return;

    const unwrapSocketPayload = (rawItem: any) => {
      if (!rawItem) return rawItem;
      try {
        if (rawItem.payload) {
          return typeof rawItem.payload === 'string' ? JSON.parse(rawItem.payload) : rawItem.payload;
        }
        if (rawItem.after) {
          return typeof rawItem.after === 'string' ? JSON.parse(rawItem.after) : rawItem.after;
        }
        if (rawItem.data) {
          return typeof rawItem.data === 'string' ? JSON.parse(rawItem.data) : rawItem.data;
        }
      } catch (e) {
        return rawItem;
      }
      return rawItem;
    };

    const getWarehouseId = (item: any) =>
      item?.warehouse_id ||
      item?.warehouseId ||
      item?.warehouse?.id ||
      item?.metadata?.warehouse_id ||
      item?.metadata?.warehouseId;

    const isCurrentWarehouseEvent = (rawItem: any) => {
      const item = unwrapSocketPayload(rawItem);
      const eventWarehouseId = getWarehouseId(item);
      return !eventWarehouseId || eventWarehouseId.toString() === warehouseId.toString();
    };

    const handleLocationChanged = (data: any) => {
      if (!data) return;

      const normalizeLocation = (rawItem: any) => {
        if (!rawItem) return null;

        const actual = unwrapSocketPayload(rawItem);

        const id = actual.id || actual.locationId || actual.location_id;
        const node_id = actual.node_id || actual.nodeId;
        const qrcode = actual.qrcode || actual.qrCode || actual.qr_code;
        const rawOccupied = actual.is_occupied !== undefined ? actual.is_occupied : actual.isOccupied;

        let is_occupied = false;
        if (typeof rawOccupied === 'boolean') {
          is_occupied = rawOccupied;
        } else if (typeof rawOccupied === 'number') {
          is_occupied = rawOccupied > 0;
        } else if (typeof rawOccupied === 'string') {
          const val = rawOccupied.trim().toLowerCase();
          is_occupied = val !== '0' && val !== 'false' && val !== '' && val !== 'null' && val !== 'undefined';
        }

        return {
          ...actual,
          id,
          node_id,
          qrcode,
          is_occupied
        };
      };

      const updateLocationItem = (next: any[], rawItem: any) => {
        if (!isCurrentWarehouseEvent(rawItem)) return;

        const item = normalizeLocation(rawItem);
        if (!item) return;

        const idx = next.findIndex(l =>
          (item.id && l.id?.toString() === item.id?.toString()) ||
          (item.qrcode && l.qrcode?.trim().toUpperCase() === item.qrcode?.trim().toUpperCase()) ||
          (item.node_id && l.node_id?.toString() === item.node_id?.toString())
        );
        if (idx !== -1) {
          next[idx] = { ...next[idx], ...item };
        } else {
          next.push(item);
        }
      };

      setAllLocations(prev => {
        const next = [...prev];
        if (Array.isArray(data)) {
          data.forEach(item => updateLocationItem(next, item));
        } else {
          updateLocationItem(next, data);
        }
        return next;
      });
    };

    socket.on('LOCATION_CHANGED', handleLocationChanged);
    socket.on('LOCATION_OCCUPANCY_CHANGED', handleLocationChanged);
    socket.on('location.status.updated', handleLocationChanged);

    return () => {
      socket.off('LOCATION_CHANGED', handleLocationChanged);
      socket.off('LOCATION_OCCUPANCY_CHANGED', handleLocationChanged);
      socket.off('location.status.updated', handleLocationChanged);
    };
  }, [socket, warehouseId, setAllLocations]);
};
