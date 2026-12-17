"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input, Select } from "antd";
import { useNotify } from "@/hook/notification/NotificationProvider";
import { useForm } from "react-hook-form";
import { useEffect, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalProps } from "@/types/common";
import { upsertWcsSite } from "../wcsActions";
import type { WcsSite } from "@/types/wcs";
import { useRouter } from "next/navigation";

const schema = z.object({
  name: z.string().trim().min(1, "Tên kho không được để trống"),
  site_code: z.string().trim().min(1, "Mã kho không được để trống"),
  environment: z.enum(["SIMULATION", "PRODUCTION"]),
  mode: z.enum(["SIMULATION", "AUTO", "MAINTENANCE"]),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  external_site_id: z.string().trim().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function ModalAddWarehouse({
  open,
  onClose,
  children,
}: ModalProps<WcsSite | null>) {
  const notify = useNotify();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const router = useRouter();
  const isEditing = Boolean(children?.id);

  const { control, handleSubmit, reset } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    reValidateMode: "onChange",
    defaultValues: {
      name: "",
      site_code: "",
      environment: "SIMULATION",
      mode: "SIMULATION",
      status: "ACTIVE",
      external_site_id: "",
    },
  });

  useEffect(() => {
    if (children && open) {
      reset({
        name: children.name ?? "",
        site_code: children.site_code ?? "",
        environment: children.environment ?? "SIMULATION",
        mode: children.mode ?? "SIMULATION",
        status: children.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
        external_site_id: children.external_site_id ?? "",
      });
    } else if (!open) {
      reset({
        name: "",
        site_code: "",
        environment: "SIMULATION",
        mode: "SIMULATION",
        status: "ACTIVE",
        external_site_id: "",
      });
    }
  }, [children, open, reset]);

  const handleSubmitForm = async (data: FormValues) => {
    setIsSubmitting(true);
    try {
      const response = await upsertWcsSite({
        site_code: data.site_code,
        name: data.name,
        environment: data.environment,
        mode: data.mode,
        status: data.status,
        external_site_id: data.external_site_id ? data.external_site_id : null,
      });

      if (!response.ok) {
        notify.error(response.error);
      } else {
        notify.success(
          isEditing
            ? "Cập nhật thông tin kho WCS thành công"
            : "Thêm mới kho WCS thành công",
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
      title={isEditing ? "Chỉnh sửa thông tin kho WCS" : "Thêm mới kho WCS"}
      open={open}
      onClose={onClose}
      width={860}
      zIndex={1060}
    >
      <Form
        onFinish={handleSubmit(handleSubmitForm)}
        className="flex flex-col items-center justify-center w-full max-w-full md:w-[680px]"
      >
        <FormItemController
          name="name"
          label="Tên kho"
          style={{ width: "100%", marginBottom: 16 }}
          control={control}
          required
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Input
              {...field}
              className="w-full h-[40px] rounded-md p-2"
              placeholder="Ví dụ: Kho Thép Tấm M1"
            />
          )}
        />

        <FormItemController
          name="site_code"
          label="Mã kho (site_code)"
          style={{ width: "100%", marginBottom: 16 }}
          control={control}
          required
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Input
              {...field}
              disabled={isEditing}
              className="w-full h-[40px] rounded-md p-2"
              placeholder="Ví dụ: SITE-M1"
            />
          )}
        />

        <FormItemController
          name="environment"
          label="Môi trường"
          style={{ width: "100%", marginBottom: 16 }}
          control={control}
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Select
              {...field}
              className="w-full h-[40px]"
              options={[
                { value: "SIMULATION", label: "SIMULATION (Mô phỏng)" },
                { value: "PRODUCTION", label: "PRODUCTION (Thực tế)" },
              ]}
            />
          )}
        />

        <FormItemController
          name="mode"
          label="Chế độ vận hành"
          style={{ width: "100%", marginBottom: 16 }}
          control={control}
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Select
              {...field}
              className="w-full h-[40px]"
              options={[
                { value: "SIMULATION", label: "SIMULATION" },
                { value: "AUTO", label: "AUTO" },
                { value: "MAINTENANCE", label: "MAINTENANCE" },
              ]}
            />
          )}
        />

        <FormItemController
          name="status"
          label="Trạng thái"
          style={{ width: "100%", marginBottom: 16 }}
          control={control}
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Select
              {...field}
              className="w-full h-[40px]"
              options={[
                { value: "ACTIVE", label: "ACTIVE" },
                { value: "INACTIVE", label: "INACTIVE" },
              ]}
            />
          )}
        />

        <FormItemController
          name="external_site_id"
          label="External Site ID (WMS)"
          style={{ width: "100%", marginBottom: 20 }}
          control={control}
          wrapperCol={commonWrapperCol}
          labelCol={commonLabelCol}
          render={(field) => (
            <Input
              {...field}
              className="w-full h-[40px] rounded-md p-2"
              placeholder="Tùy chọn: ID kho liên kết với WMS"
            />
          )}
        />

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
