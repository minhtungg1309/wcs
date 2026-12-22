import React from "react";
import { Button } from "antd";

export interface ModalActionButtonsProps {
    onClose?: () => void;
    onCancel?: () => void;
    onSubmit?: () => void;
    isSubmitting?: boolean;
    cancelText?: string;
    submitText?: string;
    disabledSubmit?: boolean;
    disabledCancel?: boolean;
    className?: string;
    style?: React.CSSProperties;
    justify?: "center" | "end" | "start" | "between";
    submitWidth?: number | string;
    cancelWidth?: number | string;
    hideSubmit?: boolean;
    extraButtons?: React.ReactNode;
    children?: React.ReactNode;
}

export default function ModalActionButtons({
    onClose,
    onCancel,
    onSubmit,
    isSubmitting = false,
    cancelText = "Quay lại",
    submitText = "Lưu",
    disabledSubmit = false,
    disabledCancel = false,
    className = "",
    style,
    justify = "center",
    submitWidth,
    cancelWidth,
    hideSubmit = false,
    extraButtons,
    children,
}: ModalActionButtonsProps) {
    const handleClose = () => {
        if (onClose) onClose();
        else if (onCancel) onCancel();
    };

    const justifyClass =
        justify === "end"
            ? "justify-end"
            : justify === "start"
                ? "justify-start"
                : justify === "between"
                    ? "justify-between"
                    : "justify-center";

    const isSubmitDisabled = isSubmitting || disabledSubmit;

    return (
        <div
            className={`flex flex-row items-center gap-[20px] ${justifyClass} ${className}`}
            style={{
                marginTop: 24,
                ...style,
            }}
        >
            {(onClose || onCancel) && (
                <Button
                    onClick={handleClose}
                    disabled={isSubmitting || disabledCancel}
                    className="focus:outline-none focus-visible:outline-none hover:!text-[#595959] hover:!border-[#595959]"
                    style={{
                        backgroundColor: "white",
                        color: "#A1A1A1",
                        border: "1px solid #A1A1A1",
                        padding: "5px 15px",
                        height: 30,
                        borderRadius: 20,
                        minWidth: cancelWidth ?? 65,
                        display: "flex",
                        justifyContent: "center",
                        alignItems: "center",
                        outline: "none",
                        boxShadow: "none",
                    }}
                >
                    {cancelText}
                </Button>
            )}
            {!hideSubmit && (
                <Button
                    htmlType={onSubmit ? "button" : "submit"}
                    onClick={onSubmit}
                    loading={isSubmitting}
                    disabled={isSubmitDisabled}
                    className={`focus:outline-none focus-visible:outline-none ${!isSubmitDisabled ? "hover:!bg-[#0560a0] hover:!border-[#0560a0]" : ""
                        }`}
                    style={{
                        backgroundColor: isSubmitDisabled ? "#f5f5f5" : "#076EB8",
                        color: isSubmitDisabled ? "rgba(0, 0, 0, 0.25)" : "white",
                        border: isSubmitDisabled ? "1px solid #d9d9d9" : "1px solid #076EB8",
                        padding: "5px 15px",
                        height: 30,
                        borderRadius: 20,
                        minWidth: submitWidth ?? 70,
                        display: "flex",
                        justifyContent: "center",
                        alignItems: "center",
                        outline: "none",
                        boxShadow: "none",
                    }}
                >
                    {submitText}
                </Button>
            )}
            {extraButtons}
            {children}
        </div>
    );
}

