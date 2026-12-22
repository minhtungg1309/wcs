// File: app/layout.tsx
import "./globals.css";
import { App, ConfigProvider } from 'antd';
import { NotificationProvider } from "@/hook/notification/NotificationProvider";

export default function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <html lang="vi" style={{ ['--font-roboto' as string]: "'Roboto', system-ui, -apple-system, sans-serif" }}>
            <head>
                <link rel="preconnect" href="https://fonts.googleapis.com" />
                <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
                <link
                    href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&display=swap"
                    rel="stylesheet"
                />
            </head>
            <body style={{ fontFamily: "var(--font-roboto), 'Roboto', sans-serif" }}>
                <ConfigProvider theme={{ token: { fontFamily: "var(--font-roboto), 'Roboto', sans-serif" } }}>
                    <App>
                        <NotificationProvider>
                            {children}
                        </NotificationProvider>
                    </App>
                </ConfigProvider>
            </body>
        </html>
    );
}