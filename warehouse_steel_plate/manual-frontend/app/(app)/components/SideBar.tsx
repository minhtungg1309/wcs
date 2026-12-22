"use client";

import React, { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, ConfigProvider } from 'antd';
import DynamicIcon from '@/components/ui/DynamicIcon';
import { useRealtime } from '../realtime/RealtimeProvider';

interface MenuTreeItem {
    id: string;
    name: string;
    code?: string;
    icon?: string;
    parent_id?: string | null;
    path?: string;
    level?: number;
    order_number?: number;
    children?: MenuTreeItem[];
}

interface SideBarProps {
    collapse: boolean;
    pathname?: string;
    menuItems?: MenuTreeItem[];
    isAdmin?: boolean;
    onMenuClick?: () => void;
}

const IconRenderer = ({ iconName, style, className }: { iconName?: string; style?: React.CSSProperties; className?: string }) => {
    return <DynamicIcon iconName={iconName} style={style} className={className} />;
};

const SideBar = ({ collapse, pathname: propPathname, menuItems, isAdmin = false, onMenuClick }: SideBarProps) => {
    const currentPathname = usePathname();
    const pathname = propPathname || currentPathname;

    // ===== Chuẩn hóa menuItems tránh lỗi khi API trả về một object envelope thay vì array trực tiếp =====
    const normalizedMenuItems = useMemo<MenuTreeItem[]>(() => {
        if (!menuItems) return [];
        return Array.isArray(menuItems)
            ? menuItems
            : (menuItems as any).elements || (menuItems as any).rows || (menuItems as any).data || [];
    }, [menuItems]);

    // ===== Tìm selected key từ pathname =====
    const selectedKey = useMemo(() => {
        let activePath = '';
        const findActive = (items: MenuTreeItem[]) => {
            if (!Array.isArray(items)) return;
            for (const item of items) {
                if (item.children?.length) {
                    findActive(item.children);
                    continue;
                }
                const path = item.path?.replace(/\/$/, '');
                if (path && (pathname === path || pathname?.startsWith(`${path}/`)) && path.length > activePath.length) {
                    activePath = item.path!;
                }
            }
        };
        findActive(normalizedMenuItems);
        return activePath;
    }, [normalizedMenuItems, pathname]);

    // ===== Mở tất cả menu cha khi không collapse =====
    const defaultOpenKeys = useMemo(() => {
        if (collapse) return [];
        const collectParentKeys = (items: MenuTreeItem[]): string[] => {
            if (!Array.isArray(items)) return [];
            return items.flatMap(item => {
                if (item.children?.length) {
                    return [item.id, ...collectParentKeys(item.children)];
                }
                return [];
            });
        };
        return collectParentKeys(normalizedMenuItems);
    }, [normalizedMenuItems, collapse]);

    // ===== Skeleton loading =====
    const skeletonItems = useMemo(() =>
        Array.from({ length: 8 }).map((_, index) => ({
            key: `skeleton-${index}`,
            label: (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                    <div style={{ width: '24px', height: '24px', borderRadius: '4px', backgroundColor: '#f0f0f0' }} className="animate-pulse" />
                    <div style={{ height: '16px', width: '70%', backgroundColor: '#f0f0f0', borderRadius: '4px' }} className="animate-pulse" />
                </div>
            ),
            disabled: true,
            style: { cursor: 'default' },
        })), []);

    const { pickingBadges } = useRealtime();

    const getBadgeCount = React.useCallback((item: MenuTreeItem): number => {
        const path = (item.path || '').toLowerCase();
        const name = (item.name || '').toLowerCase();

        if (path.includes('/stock_picking/receipts') || (name.includes('phiếu') && name.includes('nhập'))) {
            return pickingBadges?.inbound || 0;
        }
        if (
            path.includes('/stock_picking/delivery') ||
            (name.includes('phiếu') && name.includes('xuất') && !name.includes('hủy'))
        ) {
            return pickingBadges?.outbound || 0;
        }
        if (path.includes('/stock_picking/transfer') || (name.includes('phiếu') && name.includes('chuyển'))) {
            return pickingBadges?.transfer || 0;
        }
        if (path.includes('/stock_picking/disposal') || (name.includes('phiếu') && name.includes('hủy'))) {
            return pickingBadges?.disposal || 0;
        }
        return 0;
    }, [pickingBadges]);

    // ===== Chuyển đổi menu-tree thành cấu trúc Ant Design =====
    const buildMenuItems = useMemo(() => {
        const convert = (items: MenuTreeItem[]): any[] => {
            if (!Array.isArray(items)) return [];
            return [...items]
                .sort((a, b) => (a.order_number ?? 0) - (b.order_number ?? 0))
                .map(item => {
                    const isActive = Boolean(item.path && item.path === selectedKey);
                    const hasChildren = Array.isArray(item.children) && item.children.length > 0;

                    if (hasChildren) {
                        // Menu cha (có children) — hiển thị dạng SubMenu
                        return {
                            key: item.id,
                            icon: (
                                <IconRenderer
                                    iconName={item.icon}
                                    style={{ color: '#076EB8', fontSize: '16px' }}
                                />
                            ),
                            label: (
                                <span
                                    className="truncate block"
                                    title={item.name}
                                    style={{ fontSize: '16px', fontWeight: 500, color: '#076EB8' }}
                                >
                                    {item.name}
                                </span>
                            ),
                            children: convert(item.children!),
                            style: { color: '#076EB8' },
                        };
                    }

                    // Menu lá (không có children) — hiển thị dạng item bình thường kèm badge thông báo
                    const badgeCount = getBadgeCount(item);

                    return {
                        key: item.path || item.id,
                        icon: (
                            <IconRenderer
                                iconName={item.icon}
                                style={{
                                    color: isActive ? '#076EB8' : '#545454',
                                    fontSize: '16px',
                                    display: 'inline-flex',
                                }}
                            />
                        ),
                        label: (
                            <Link href={item.path || '#'} className="truncate flex items-center justify-between w-full pr-1">
                                <span
                                    className="truncate"
                                    title={item.name}
                                    style={{
                                        marginLeft: '4px',
                                        fontSize: '16px',
                                        fontWeight: 'regular',
                                        fontFamily: 'roboto',
                                        color: isActive ? '#076EB8' : '#545454',
                                    }}
                                >
                                    {item.name}
                                </span>
                                {badgeCount > 0 && !collapse && (
                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[11px] font-semibold flex items-center justify-center shrink-0 ml-1.5 leading-none shadow-2xs">
                                        {badgeCount > 99 ? '99+' : badgeCount}
                                    </span>
                                )}
                            </Link>
                        ),
                        style: {
                            backgroundColor: isActive ? '#EAF6FF' : 'transparent',
                            borderLeft: isActive ? '2px solid #076EB8' : 'none',
                            color: isActive ? '#076EB8' : '#545454',
                        },
                    };
                });
        };

        if (!normalizedMenuItems || normalizedMenuItems.length === 0) return skeletonItems;
        return convert(normalizedMenuItems);
    }, [normalizedMenuItems, selectedKey, collapse, skeletonItems, getBadgeCount]);

    return (
        <ConfigProvider
            theme={{
                components: {
                    Menu: {
                        itemActiveBg: '#EAF6FF',
                        itemSelectedBg: '#EAF6FF',
                        itemSelectedColor: '#076EB8',
                        itemHoverBg: '#F5F5F5',
                        itemHoverColor: '#076EB8',
                        subMenuItemBg: '#ffffff',
                    },
                },
            }}
        >
            {/* Badge phân biệt admin / user */}
            {!collapse && (
                <div style={{
                    padding: '8px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                }}>

                </div>
            )}
            <Menu
                className={collapse ? 'collapsed' : ''}
                style={{
                    borderInlineEnd: 'none',
                    width: '100%',
                    backgroundColor: 'white',
                }}
                mode="inline"
                inlineCollapsed={collapse}
                selectedKeys={selectedKey ? [selectedKey] : []}
                defaultOpenKeys={defaultOpenKeys}
                items={buildMenuItems}
                // /Gọi hàm đóng bên ngoài truyền vào khi nhấn vào bất kỳ mục nào của Menu
                onClick={() => {
                    if (onMenuClick) onMenuClick();
                }}
            />
        </ConfigProvider>
    );
};

export default SideBar;
