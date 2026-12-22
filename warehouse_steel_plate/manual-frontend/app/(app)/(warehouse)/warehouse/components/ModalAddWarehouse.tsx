"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, InputNumber, Input } from "antd";
import { useNotify } from "@/hook/notification/NotificationProvider";
import { useForm } from "react-hook-form";
import { useEffect, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalProps } from "@/types/common";
import {
  createWarehouse,
  updateWarehouse,
  WareHouseProps,
} from "../warehouseAcction";
import { useRouter } from "next/navigation";

// Định nghĩa Schema validation bằng Zod
const schema = z.object({
  name: z.string().trim().min(1, "Tên kho không được để trống"),
  code: z.string().trim().min(1, "Mã kho không được để trống"),
  warehouse_type: z.enum(["AUTOMATED", "MANUAL"]),
});

type FormValues = z.infer<typeof schema>;

export default function ModalAddWarehouse({
  open,
  onClose,
  children,
}: ModalProps<any>) {
  const notify = useNotify();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const router = useRouter();

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors }, // Lấy đối tượng errors ra để hiển thị trạng thái lỗi
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onChange", // 🔥 BẮT LỖI NGAY KHI USER VỪA NHẬP CHỮ (On Change)
    reValidateMode: "onChange", // Tự động xóa thông báo lỗi ngay khi user vừa sửa lại cho đúng
    defaultValues: {
      name: "",
      code: "",
      warehouse_type: "MANUAL",
    },
  });

  // Theo dõi trạng thái đóng/mở modal để đổ dữ liệu cũ vào (nếu là edit) hoặc clear form (nếu là add mới)
  useEffect(() => {
    if (children && open) {
      reset({
        name: children.name ?? "",
        code: children.code ?? "",
        warehouse_type: children.warehouse_type ?? "MANUAL",
      });
    } else if (!open) {
      reset({
        name: "",
        code: "",
        warehouse_type: "MANUAL",
      });
    }
  }, [children, open, reset]);

  const handleSubmitForm = async (data: FormValues) => {
    setIsSubmitting(true);
    try {
      const payload: WareHouseProps = {
        name: data.name,
        code: data.code,
        warehouse_type: "MANUAL",
        ...(children?.id && children?.number_tower !== undefined ? { number_tower: children.number_tower } : {}),
      };

      let response: any;
      if (children?.id) {
        response = await updateWarehouse(children.id, payload);
        console.log("update warehouse", response);
      } else {
        response = await createWarehouse(payload);
      }

      if (response && response.error) {
        notify.error(response.error);
      } else {
        notify.success(
          children?.id
            ? "Cập nhật thông tin kho thành công"
            : "Thêm mới kho thành công",
        );
        router.refresh();
        reset();
        onClose();
      }
    } catch (error: any) {
      console.error("Submit error:", error);
      notify.error("Đã xảy ra lỗi không xác định");
    } finally {
      setIsSubmitting(false);
    }
  };

  const commonLabelCol = {
    md: { flex: "200px" },
    xs: { span: 24 },
    style: {
      height: 40,
      fontSize: 14,
      fontWeight: 400,
      textAlign: "left" as const,
      display: "flex",
      alignItems: "center",
      color: "#404040",
    },
  };

  const commonWrapperCol = {
    md: { flex: "auto" },
    xs: { span: 24 },
    style: { paddingLeft: 0, maxWidth: "100%" },
  };

  return (
    <BaseModal
      title={children?.id ? "Chỉnh sửa thông tin kho" : "Thêm mới kho"}
      open={open}
      onClose={onClose}
      width={1000}
      zIndex={1060}
    >
      <Form
        onFinish={handleSubmit(handleSubmitForm)}
        className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
      >
            {/* Tên kho */}
            <FormItemController
              name="name"
              label="Tên kho"
              style={{ width: "100%", marginBottom: 20 }}
              control={control}
              required
              wrapperCol={commonWrapperCol}
              labelCol={commonLabelCol}
              render={(field) => (
                <Input
                  {...field}
                  className="w-full h-[40px] rounded-md p-2"
                  placeholder="Nhập tên kho"
                />
              )}
            />

            {/* Mã kho */}
            <FormItemController
              name="code"
              label="Mã kho"
              style={{ width: "100%", marginBottom: 20 }}
              control={control}
              required
              wrapperCol={commonWrapperCol}
              labelCol={commonLabelCol}
              render={(field) => (
                <Input
                  {...field}
                  className="w-full h-[40px] rounded-md p-2"
                  placeholder="Nhập mã kho"
                />
              )}
            />

            {/* Nút điều hướng Footer */}
            <ModalActionButtons
              onClose={onClose}
              isSubmitting={isSubmitting}
              cancelText="Quay lại"
              submitText="Lưu"
            />
          </Form>
    </BaseModal>
  );
}
