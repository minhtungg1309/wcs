"use client";

import React, { useState } from 'react';
import { Form, Input } from 'antd';
import { useRouter } from 'next/navigation';
import { updateAccountPassword } from '../../system/accounts/accountAction';
import ModalThemeProvider from '@/components/ui/ModalThemeProvider';
import ModalActionButtons from '@/components/ui/ModalActionButtons';
import { useToast } from '@/components/ui/Toast';

interface ResetPasswordProps {
    userId: string;
    onCancel?: () => void;
}

export default function ResetPassword({ userId, onCancel }: ResetPasswordProps) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [form] = Form.useForm();
    const { showSuccess, showError } = useToast();

    const handleUpdatePassword = async (values: any) => {
        if (!userId) return;
        if (values.new_password === values.old_password) {
            showError('Mật khẩu mới không được giống mật khẩu cũ!');
            return;
        }
        const asciiRegex = /^[\x21-\x7E]+$/;
        if (!asciiRegex.test(values.new_password)) {
            showError('Mật khẩu không được chứa dấu hoặc khoảng trắng!');
            return;
        }
        if (values.new_password !== values.confirm_new_password) {
            showError('Mật khẩu mới và Xác nhận mật khẩu không trùng khớp!');
            return;
        }
        setLoading(true);
        try {
            const res = await updateAccountPassword(userId, {
                old_password: values.old_password,
                new_password: values.new_password,
                confirm_new_password: values.confirm_new_password,
            });
            if (res.success) {
                showSuccess('Thay đổi mật khẩu thành công!');
                form.resetFields();
                router.replace('/login?reason=password_changed');
                router.refresh();
            } else {
                showError(res.error || 'Thay đổi mật khẩu thất bại');
            }
        } catch (err: any) {
            showError(err.message || 'Đã xảy ra lỗi khi thay đổi mật khẩu');
        } finally {
            setLoading(false);
        }
    };

    return (
        <ModalThemeProvider>
            <Form
                form={form}
                layout="horizontal"
                labelAlign="left"
                colon={false}
                requiredMark={false}// xóa dấu màu đỏ
                onFinish={handleUpdatePassword}
                className="w-full max-w-[750px]"
            >
                <Form.Item
                    name="old_password"
                    label={<span className="text-[14px] text-[#484848] font-roboto">Mật khẩu cũ</span>}
                    rules={[{ required: true, message: 'Vui lòng nhập mật khẩu cũ!' }]}
                    labelCol={{ flex: 'none', style: { minWidth: 160, display: 'flex', alignItems: 'center' } }}
                    wrapperCol={{ flex: 'none' }}
                >
                    <Input.Password
                        placeholder="Nhập mật khẩu cũ"
                        className="rounded-md border-[#C0C0C0] h-[40px] !w-full lg:!w-[520px] text-[#484848]"
                    />
                </Form.Item>

                <Form.Item
                    name="new_password"
                    label={<span className="text-[14px] text-[#484848] font-roboto">Mật khẩu mới</span>}
                    rules={[
                        { required: true, message: 'Vui lòng nhập mật khẩu mới!' },
                        { min: 12, message: 'Độ dài mật khẩu tối thiểu: 6 ký tự!' },
                        {
                            pattern: /^[\x21-\x7E]+$/,
                            message: 'Mật khẩu không được chứa dấu hoặc khoảng trắng!'
                        },
                        ({ getFieldValue }) => ({
                            validator(_, value) {
                                if (!value || getFieldValue('old_password') !== value) {
                                    return Promise.resolve();//chấp nhận và chuyển qua bước tiếp theo
                                }
                                return Promise.reject(new Error('Mật khẩu mới không được giống mật khẩu cũ!'));
                            },
                        }),
                    ]}
                    labelCol={{ flex: 'none', style: { minWidth: 160, display: 'flex', alignItems: 'center' } }}
                    wrapperCol={{ flex: 'none' }}
                >
                    <Input.Password
                        placeholder="Nhập mật khẩu mới"
                        className="rounded-md border-[#C0C0C0] h-[40px] !w-full lg:!w-[520px] text-[#484848]"
                    />
                </Form.Item>

                <Form.Item
                    name="confirm_new_password"
                    label={<span className="text-[14px] text-[#484848] font-roboto">Xác nhận mật khẩu mới</span>}
                    rules={[
                        { required: true, message: 'Vui lòng xác nhận mật khẩu mới!' },
                        ({ getFieldValue }) => ({
                            validator(_, value) {
                                if (!value || getFieldValue('new_password') === value) {
                                    return Promise.resolve();
                                }
                                return Promise.reject(new Error('Mật khẩu mới và Xác nhận mật khẩu không trùng khớp!'));
                            },
                        }),
                    ]}
                    labelCol={{ flex: 'none', style: { minWidth: 160, display: 'flex', alignItems: 'center' } }}
                    wrapperCol={{ flex: 'none' }}
                >
                    <Input.Password
                        placeholder="Xác nhận mật khẩu mới"
                        className="rounded-md border-[#C0C0C0] h-[40px] !w-full lg:!w-[520px] text-[#484848]"
                    />
                </Form.Item>

                <ModalActionButtons
                    onClose={onCancel || (() => router.push('/home'))}
                    isSubmitting={loading}
                    cancelText="Quay lại"
                    submitText="Cập nhật"
                    justify="end"
                    submitWidth={86}
                    cancelWidth={86}
                    className="!mt-8 mr-[69px]"
                />
            </Form>
        </ModalThemeProvider>
    );
}
