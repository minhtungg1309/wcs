"use client";

import Link from 'next/link';
import React from 'react';
import { Layout, Button, Avatar, Tag } from 'antd';

const { Header } = Layout;

interface HeaderComponentProps {
    collapsed: boolean;
    setCollapsed: (value: boolean) => void;
    username: string;
}

export default function HeaderComponent({ collapsed, setCollapsed, username }: HeaderComponentProps) {
    return (
        <Header
            style={{
                padding: 0,
                background: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                height: '64px',
                zIndex: 10,
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.1)',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', height: '100%', flex: 1, minWidth: 0 }}>
                <Button
                    type="text"
                    className="mobile-toggle-btn"
                    icon={
                        <img
                            src="/icon.svg/Toggle.svg"
                            alt="toggle"
                            style={{ width: 22, height: 22 }}
                        />
                    }
                    onClick={() => setCollapsed(!collapsed)}
                    style={{
                        fontSize: '16px',
                        width: 56,
                        height: 64,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                />

                <Link
                    href="/warehouse"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        textDecoration: 'none',
                    }}
                >
                    <img
                        src="/logothaco.png"
                        alt="THACO Logo"
                        style={{ maxHeight: 34, objectFit: 'contain' }}
                    />
                    <Tag color="blue" style={{ margin: 0, fontWeight: 600 }}>
                        WCS
                    </Tag>
                </Link>
            </div>

            <div
                className="mobile-header-padding"
                style={{ display: 'flex', alignItems: 'center', paddingRight: '24px', gap: '10px', flexShrink: 0 }}
            >
                <Avatar style={{ flexShrink: 0, width: '32px', height: '32px', backgroundColor: '#0F6EB8', color: '#fff', fontWeight: 500 }}>
                    {username?.charAt(0)?.toUpperCase() || 'W'}
                </Avatar>
                <span
                    className="mobile-user-name"
                    style={{ fontWeight: 400, fontSize: '15px', color: '#545454', whiteSpace: 'nowrap' }}
                >
                    {username}
                </span>
            </div>
        </Header>
    );
}
