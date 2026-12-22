import React from 'react';
import { Modal } from 'antd';
import ModalThemeProvider from '@/components/ui/ModalThemeProvider';
import ModalActionButtons from '@/components/ui/ModalActionButtons';

export interface ModalConfirmDeleteProps {
    open: boolean;
    onClose?: () => void;
    onCancel?: () => void;
    onConfirm: () => void | Promise<void>;
    title?: string;
    content?: React.ReactNode;
    loading?: boolean;
    okText?: string;
    cancelText?: string;
    icon?: React.ReactNode;
    width?: number;
    zIndex?: number;
}

export default function ModalConfirmDelete({
    open,
    onClose,
    onCancel,
    onConfirm,
    title = "Thông báo",
    content = "Bạn có chắc chắn muốn xóa mục này không?",
    loading = false,
    okText = "Xác nhận",
    cancelText = "Hủy",
    icon,
    width = 417,
    zIndex,
}: ModalConfirmDeleteProps) {
    const handleClose = () => {
        if (onClose) onClose();
        else if (onCancel) onCancel();
    };

    return (
        <Modal
            open={open}
            onCancel={handleClose}
            footer={null}
            closable={false}
            centered
            width={width}
            zIndex={zIndex}
            wrapClassName="custom-confirm-modal"
            rootClassName="custom-confirm-modal"
            className="custom-confirm-modal"
            styles={{
                body: { padding: 0 }
            }}
        >
            <ModalThemeProvider>
                <div style={{
                    padding: '32px 32px 24px 32px',
                    minHeight: 157,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    borderRadius: '8px',
                }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                        {icon || <img src="/icon.svg/message.svg" alt="message" style={{ width: 22, height: 22, flexShrink: 0 }} />}
                        <div style={{ flex: 1 }}>
                            <span style={{ fontSize: '16px', fontWeight: 400, marginLeft: "16px", lineHeight: '100%', color: '#001e33', display: 'block' }}>
                                {title}
                            </span>
                            <span style={{ fontSize: '14px', marginLeft: "16px", lineHeight: '20px', color: '#485259', display: 'block', marginTop: '4px' }}>
                                {content}
                            </span>
                        </div>
                    </div>

                    <ModalActionButtons
                        onClose={handleClose}
                        onSubmit={onConfirm}
                        isSubmitting={loading}
                        cancelText={cancelText}
                        submitText={okText}
                        justify="end"
                        className="!mt-6"
                    />
                </div>
            </ModalThemeProvider>
        </Modal>
    );
}
