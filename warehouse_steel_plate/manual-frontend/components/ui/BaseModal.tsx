"use client";

import React from 'react';
import { Modal, ModalProps } from 'antd';
import ModalThemeProvider from './ModalThemeProvider';
import { useIsMobile } from '@/hook/useIsMobile';

export interface BaseModalProps extends Omit<ModalProps, 'onCancel'> {
    title: React.ReactNode;
    open: boolean;
    onClose: () => void;
    children: React.ReactNode;
    width?: number | string;
    className?: string;
    bodyClassName?: string;
}

export default function BaseModal({
    title,
    open,
    onClose,
    children,
    width = 1000,
    className = "",
    bodyClassName = "",
    styles,
    zIndex = 1005,
    destroyOnHidden = true,
    ...rest
}: BaseModalProps) {
    const isMobile = useIsMobile();

    return (
        <ModalThemeProvider>
            <Modal
                title={
                    <div className="flex items-center justify-between leading-none">
                        <span className="text-[18px] font-medium text-[#484848]">
                            {title}
                        </span>
                        <img
                            src="/icon.svg/back.svg"
                            alt="close"
                            width={18}
                            height={18}
                            style={{ width: "18px", height: "18px" }}
                            className="cursor-pointer hover:opacity-70 transition-opacity select-none"
                            onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                            }}
                        />
                    </div>
                }
                closeIcon={null}
                open={open}
                width={width}
                centered
                zIndex={zIndex}
                className={`responsive-modal ${className}`}
                styles={{
                    mask: {
                        backdropFilter: "blur(0px)"
                    },
                    container: {
                        padding: !isMobile ? "15px 20px 30px 20px" : "10px",
                    },
                    ...styles
                }}
                footer={null}
                onCancel={onClose}
                destroyOnHidden={destroyOnHidden}
                {...rest}
            >
                <div className={`flex flex-col w-full min-w-0 max-w-full ${bodyClassName || "items-center"}`}>
                    <div className="h-[0.5px] bg-[#C0C0C0] w-full mb-[20px] md:mb-[20px] mt-[15px]"></div>
                    {children}
                </div>
            </Modal>
        </ModalThemeProvider>
    );
}
