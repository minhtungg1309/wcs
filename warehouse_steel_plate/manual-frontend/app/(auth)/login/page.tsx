import LoginForm from "./components/LoginForm";
import Image from "next/image";

/**
 * Known reasons for landing on the login page. Only these fixed messages are
 * ever shown: the query value itself is never rendered.
 */
const LOGIN_NOTICES: Record<string, string> = {
    password_changed: "Đổi mật khẩu thành công, vui lòng đăng nhập lại.",
};

interface LoginPageProps {
    searchParams: Promise<{ reason?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
    const { reason } = await searchParams;
    const notice = typeof reason === "string" ? LOGIN_NOTICES[reason] : undefined;

    return (
        <div className="flex flex-row min-h-screen w-full bg-gray-100">
            <div className="hidden lg:block w-1/2 bg-white">
                <div className="flex h-full w-full justify-center items-center rounded-tr-[120px] bg-[#0F6EB8]">
                    <Image
                        src="/logothaco_white.png"
                        alt="Logo"
                        width={500}
                        height={0}
                        sizes="100vw"
                        className="w-[500px] h-auto"
                    />
                </div>
            </div>
            <LoginForm notice={notice} />
        </div>
    );
}
