"use client";

import React from "react";
import { ConfigProvider, Input } from "antd";
import type { InputProps } from "antd";
import { SearchOutlined } from "@ant-design/icons";

export interface SeachComponentProps extends InputProps {
    onValueChange?: (value: string) => void;
}

export default function SeachComponent({
    placeholder = "Nhập vào tìm kiếm",
    className = "",
    style,
    onChange,
    onValueChange,
    allowClear = true,
    ...rest
}: SeachComponentProps) {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        onChange?.(e);
        onValueChange?.(e.target.value);
    };

    return (
        <ConfigProvider
            theme={{
                components: {
                    Input: {
                        colorBorder: "#DADBDD",
                        // hoverBorderColor: "#076EB8",
                        // activeBorderColor: "#076EB8",
                        activeShadow: "none",
                        borderRadius: 8,
                    },
                },
            }}
        >
            <Input
                placeholder={placeholder}
                prefix={
                    <SearchOutlined
                        style={{
                            color: "#545454",
                            fontSize: "18.34px",
                            opacity: 0.6,
                        }}
                    />
                }
                allowClear={allowClear}
                onChange={handleChange}
                className={`rounded-[8px] placeholder:text-[#545454] placeholder:text-[16px] !w-[200px] lg:!w-[300px] !h-[40px] ${className}`.trim()}
                style={{
                    height: "40px",
                    fontSize: "16px",
                    ...style,
                }}
                {...rest}
            />
        </ConfigProvider>
    );
}
