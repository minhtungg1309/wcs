import { useState, useEffect } from "react";

export function useIsMobile(breakpoint: number = 1024) {
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth < breakpoint) {
                setIsMobile(true);
            } else {
                setIsMobile(false);
            }
        };

        // Gọi ngay lần đầu để xác định kích thước ban đầu
        handleResize();

        window.addEventListener('resize', handleResize);
        
        // Cleanup event listener khi component unmount
        return () => window.removeEventListener('resize', handleResize);
    }, [breakpoint]);

    return isMobile;
}

export const commonLabelCol = {
    md: { flex: '200px' },
    xs: { span: 24 },
    style: {
        height: 40,
        fontSize: 14,
        fontWeight: 400,
        textAlign: "left" as const,
        display: "flex",
        alignItems: "center",
        color: "#404040",
    }
};

export const commonWrapperCol = {
    md: { flex: 'auto' },
    xs: { span: 24 },
    style: { paddingLeft: 0, maxWidth: '100%' }
};
