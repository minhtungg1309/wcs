"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input, Radio, Select } from "antd";
import { useNotify } from "@/hook/notification/NotificationProvider";
import { useForm, useWatch } from "react-hook-form";
import { useEffect, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalProps } from "@/types/common";
import {
  createWarehouse,
  linkWarehouseToWcs,
  listWcsIntegrationSites,
  updateWarehouse,
  WareHouseProps,
} from "../warehouseAcction";
import { useRouter } from "next/navigation";

// Định nghĩa Schema validation bằng Zod
const schema = z.object({
  name: z.string().trim().min(1, "Tên kho không được để trống"),
  code: z.string().trim().min(1, "Mã kho không được để trống"),
  warehouse_type: z.enum(["AUTOMATED", "MANUAL"]),
  map_source: z.enum(["WMS", "WCS"]),
  wcs_site_id: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function ModalAddWarehouse({
  open,
  onClose,
  children,
}: ModalProps<any>) {
  const notify = useNotify();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [wcsSites, setWcsSites] = useState<Array<{ id: string; site_code: string; name: string }>>([]);
  const [loadingSites, setLoadingSites] = useState(false);
  const router = useRouter();

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors }, // Lấy đối tượng errors ra để hiển thị trạng thái lỗi
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onChange", // 🔥 BẮT LỖI NGAY KHI USER VỪA NHẬP CHỮ (On Change)
    reValidateMode: "onChange", // Tự động xóa thông báo lỗi ngay khi user vừa sửa lại cho đúng
    defaultValues: {
      name: "",
      code: "",
      warehouse_type: "AUTOMATED",
      map_source: "WCS",
      wcs_site_id: undefined,
    },
  });

  const selectedMapSource = useWatch({ control, name: "map_source" });

  useEffect(() => {
    if (!open || selectedMapSource !== "WCS") return;
    let active = true;
    setLoadingSites(true);
    listWcsIntegrationSites()
      .then((res: any) => {
        if (!active) return;
        const list = res?.data?.sites ?? res?.sites ?? [];
        setWcsSites(Array.isArray(list) ? list : []);
      })
      .finally(() => {
        if (active) setLoadingSites(false);
      });
    return () => {
      active = false;
    };
  }, [open, selectedMapSource]);

  // Theo dõi trạng thái đóng/mở modal để đổ dữ liệu cũ vào (nếu là edit) hoặc clear form (nếu là add mới)
  useEffect(() => {
    if (children && open) {
      reset({
        name: children.name ?? "",
        code: children.code ?? "",
        warehouse_type: children.warehouse_type ?? "MANUAL",
        map_source: (children.map_source as "WMS" | "WCS") ?? "WMS",
        wcs_site_id: children.wcs_site_id ?? undefined,
      });
    } else if (!open) {
      reset({
        name: "",
        code: "",
        warehouse_type: "AUTOMATED",
        map_source: "WCS",
        wcs_site_id: undefined,
      });
    }
  }, [children, open, reset]);

  const handleSubmitForm = async (data: FormValues) => {
    setIsSubmitting(true);
    try {
      const payload: WareHouseProps = {
        name: data.name,
        code: data.code,
        warehouse_type: data.map_source === "WCS" ? "AUTOMATED" : "MANUAL",
        map_source: data.map_source,
        ...(children?.id && children?.number_tower !== undefined ? { number_tower: children.number_tower } : {}),
      };

      let response: any;
      if (children?.id) {
        response = await updateWarehouse(children.id, payload);
      } else {
        response = await createWarehouse(payload);
      }

      if (response && (response.error || response.statusCode >= 400)) {
        notify.error(response.error || response.message || "Không thể lưu thông tin kho");
      } else {
        const warehouseId = children?.id || response?.data?.id || response?.id;
        if (data.map_source === "WCS" && warehouseId) {
          const linkRes: any = await linkWarehouseToWcs(
            warehouseId,
            data.wcs_site_id || undefined,
          );
          if (linkRes?.error) {
            notify.warning(
              `Đã lưu kho nhưng chưa liên kết được WCS: ${linkRes.error}. Bạn có thể liên kết lại trong trang chi tiết kho.`,
            );
          }
        }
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

            {/* Nguồn bản đồ */}
            <FormItemController
              name="map_source"
              label="Nguồn bản đồ"
              style={{ width: "100%", marginBottom: 20 }}
              control={control}
              wrapperCol={commonWrapperCol}
              labelCol={commonLabelCol}
              render={(field) => (
                <Radio.Group
                  value={field.value}
                  onChange={(e) => {
                    const next = e.target.value as "WMS" | "WCS";
                    field.onChange(next);
                    setValue("warehouse_type", next === "WCS" ? "AUTOMATED" : "MANUAL");
                    if (next === "WMS") {
                      setValue("wcs_site_id", undefined);
                    }
                  }}
                >
                  <Radio value="WCS">Đồng bộ từ WCS (Kho tự động / Tower)</Radio>
                  <Radio value="WMS">Thiết lập thủ công trên WMS</Radio>
                </Radio.Group>
              )}
            />

            {/* Liên kết Site WCS */}
            {selectedMapSource === "WCS" && (
              <FormItemController
                name="wcs_site_id"
                label="Site trên Go WCS"
                style={{ width: "100%", marginBottom: 20 }}
                control={control}
                wrapperCol={commonWrapperCol}
                labelCol={commonLabelCol}
                render={(field) => (
                  <Select
                    allowClear
                    loading={loadingSites}
                    value={field.value || undefined}
                    onChange={(val) => field.onChange(val)}
                    placeholder="Chọn Site WCS có sẵn (hoặc để trống để tự tạo Site mới)"
                    className="w-full h-[40px]"
                    options={wcsSites.map((s) => ({
                      value: s.id,
                      label: `${s.site_code} — ${s.name}`,
                    }))}
                  />
                )}
              />
            )}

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
