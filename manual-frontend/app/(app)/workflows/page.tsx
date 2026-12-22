'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  App,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowRightOutlined,
  BranchesOutlined,
  DeleteOutlined,
  EditOutlined,
  MinusCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type {
  WcsSite,
  WcsStepActionType,
  WcsUpsertWorkflowInput,
  WcsWorkflowWithSteps,
} from '@/types/wcs';
import {
  deleteWcsWorkflow,
  listWcsSites,
  listWcsWorkflows,
  seedWcsDefaultWorkflows,
  upsertWcsWorkflow,
} from '@/app/(app)/(warehouse)/warehouse/wcsActions';

const { Title, Text } = Typography;

const ACTION_OPTIONS: { label: string; value: WcsStepActionType; color: string }[] = [
  { label: 'LOCK_RESOURCE (Khóa thiết bị/vùng)', value: 'LOCK_RESOURCE', color: 'purple' },
  { label: 'WAIT_SIGNAL (Chờ tín hiệu / cảm biến)', value: 'WAIT_SIGNAL', color: 'gold' },
  { label: 'STATION_IO (Kiểm tra/điều khiển I/O trạm)', value: 'STATION_IO', color: 'orange' },
  { label: 'MOVE (Di chuyển không tải)', value: 'MOVE', color: 'cyan' },
  { label: 'PICK (Di chuyển & gắp hàng)', value: 'PICK', color: 'blue' },
  { label: 'PLACE (Di chuyển & đặt hàng)', value: 'PLACE', color: 'green' },
  { label: 'RELEASE_RESOURCE (Mở khóa tài nguyên)', value: 'RELEASE_RESOURCE', color: 'default' },
];

const ACTION_COLOR_MAP = Object.fromEntries(ACTION_OPTIONS.map((o) => [o.value, o.color]));

const DEVICE_CLASS_OPTIONS = [
  { label: 'AUTO (Tự chọn theo vị trí)', value: 'AUTO' },
  { label: 'LIFTER (Tháp nâng)', value: 'LIFTER' },
  { label: 'CARRIER (Xe AMR/AGV)', value: 'CARRIER' },
  { label: 'CONVEYOR (Băng tải)', value: 'CONVEYOR' },
  { label: 'STATION_IO (Trạm I/O)', value: 'STATION_IO' },
];

const OP_TYPE_OPTIONS = [
  { label: 'ANY (Mọi loại lệnh)', value: 'ANY' },
  { label: 'INBOUND (Nhập kho)', value: 'INBOUND' },
  { label: 'OUTBOUND (Xuất kho)', value: 'OUTBOUND' },
  { label: 'TRANSFER (Điều chuyển)', value: 'TRANSFER' },
  { label: 'RELOCATE (Đảo khay)', value: 'RELOCATE' },
  { label: 'RETURN (Trả khay)', value: 'RETURN' },
];

export default function WorkflowsPage() {
  const { message } = App.useApp();

  const [sites, setSites] = useState<WcsSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [workflows, setWorkflows] = useState<WcsWorkflowWithSteps[]>([]);
  const [loadingSites, setLoadingSites] = useState(true);
  const [loadingWfs, setLoadingWfs] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [form] = Form.useForm();

  const loadSites = useCallback(async () => {
    setLoadingSites(true);
    const res = await listWcsSites();
    if (res.ok) {
      setSites(res.data);
      if (res.data.length > 0 && !selectedSiteId) {
        setSelectedSiteId(res.data[0].id);
      }
    } else {
      message.error(res.error);
    }
    setLoadingSites(false);
  }, [message, selectedSiteId]);

  const loadWorkflows = useCallback(
    async (siteId: string) => {
      if (!siteId) return;
      setLoadingWfs(true);
      const res = await listWcsWorkflows(siteId);
      if (res.ok) {
        setWorkflows(res.data);
      } else {
        message.error(res.error);
      }
      setLoadingWfs(false);
    },
    [message],
  );

  useEffect(() => {
    loadSites();
  }, [loadSites]);

  useEffect(() => {
    if (selectedSiteId) {
      loadWorkflows(selectedSiteId);
    }
  }, [selectedSiteId, loadWorkflows]);

  const handleSeedDefaults = async () => {
    if (!selectedSiteId) return;
    setSeeding(true);
    const res = await seedWcsDefaultWorkflows(selectedSiteId);
    setSeeding(false);
    if (!res.ok) {
      message.error(res.error);
      return;
    }
    message.success(`Đã khởi tạo ${res.data.length} kịch bản Workflow mẫu!`);
    loadWorkflows(selectedSiteId);
  };

  const openCreateModal = () => {
    setEditingCode(null);
    form.setFieldsValue({
      code: '',
      version: 'v1',
      name: '',
      description: '',
      operation_type: 'ANY',
      is_active: true,
      steps: [
        {
          step_code: 'LOCK_DEVICE',
          name: 'Khóa thiết bị',
          action_type: 'LOCK_RESOURCE',
          device_class: 'AUTO',
          target_source: 'FROM',
          timeout_ms: 60000,
          retry_max: 1,
          on_fail: 'FAIL',
        },
        {
          step_code: 'PICK_LOAD',
          name: 'Gắp hàng tại nguồn',
          action_type: 'PICK',
          device_class: 'AUTO',
          target_source: 'FROM',
          timeout_ms: 30000,
          retry_max: 1,
          on_fail: 'RETRY',
        },
        {
          step_code: 'PLACE_LOAD',
          name: 'Đặt hàng tại đích',
          action_type: 'PLACE',
          device_class: 'AUTO',
          target_source: 'TO',
          timeout_ms: 30000,
          retry_max: 1,
          on_fail: 'RETRY',
        },
        {
          step_code: 'RELEASE_DEVICE',
          name: 'Mở khóa thiết bị',
          action_type: 'RELEASE_RESOURCE',
          device_class: 'AUTO',
          target_source: 'TO',
          timeout_ms: 5000,
          retry_max: 0,
          on_fail: 'SKIP',
        },
      ],
    });
    setModalOpen(true);
  };

  const openEditModal = (row: WcsWorkflowWithSteps) => {
    const wf = row.workflow;
    setEditingCode(wf.code);
    form.setFieldsValue({
      code: wf.code,
      version: wf.version,
      name: wf.name,
      description: wf.description,
      operation_type: wf.operation_type,
      is_active: wf.is_active,
      steps: row.steps.map((s) => ({
        step_code: s.step_code,
        name: s.name,
        action_type: s.action_type,
        device_class: s.device_class,
        target_source: s.target_source,
        timeout_ms: s.timeout_ms,
        retry_max: s.retry_max,
        on_fail: s.on_fail,
      })),
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!selectedSiteId) return;
    try {
      const vals = await form.validateFields();
      if (!Array.isArray(vals.steps) || vals.steps.length === 0) {
        message.warning('Cần ít nhất 1 bước trong kịch bản Workflow.');
        return;
      }
      const payload: WcsUpsertWorkflowInput = {
        code: String(vals.code).trim(),
        version: vals.version || 'v1',
        name: String(vals.name).trim(),
        description: vals.description || '',
        operation_type: vals.operation_type || 'ANY',
        is_active: vals.is_active ?? true,
        steps: vals.steps.map((s: any, idx: number) => ({
          step_no: idx + 1,
          step_code: String(s.step_code).trim(),
          name: String(s.name).trim(),
          action_type: s.action_type,
          device_class: s.device_class || 'AUTO',
          target_source: s.target_source || 'FROM',
          timeout_ms: Number(s.timeout_ms) || 30000,
          retry_max: Number(s.retry_max) || 0,
          on_fail: s.on_fail || 'FAIL',
        })),
      };

      setSaving(true);
      const res = await upsertWcsWorkflow(selectedSiteId, payload);
      setSaving(false);
      if (!res.ok) {
        message.error(res.error);
        return;
      }
      message.success(`Đã lưu kịch bản ${payload.code} (${payload.steps.length} bước)`);
      setModalOpen(false);
      loadWorkflows(selectedSiteId);
    } catch {
      // validation error
    }
  };

  const handleDelete = async (wfId: string, code: string) => {
    if (!selectedSiteId) return;
    const res = await deleteWcsWorkflow(selectedSiteId, wfId);
    if (!res.ok) {
      message.error(res.error);
      return;
    }
    message.success(`Đã xóa kịch bản ${code}`);
    loadWorkflows(selectedSiteId);
  };

  const columns: ColumnsType<WcsWorkflowWithSteps> = [
    {
      title: 'Kịch bản (Code / Tên)',
      key: 'code',
      width: 260,
      render: (_, row) => (
        <div>
          <div className="font-semibold text-slate-800 flex items-center gap-1.5">
            <BranchesOutlined className="text-blue-600" />
            <span className="font-mono">{row.workflow.code}</span>
            <Tag className="!m-0 text-[10px]">{row.workflow.version}</Tag>
            {!row.workflow.is_active && <Tag color="default">Tắt</Tag>}
          </div>
          <div className="text-xs text-slate-600 mt-0.5">{row.workflow.name}</div>
          {row.workflow.description && (
            <div className="text-[11px] text-slate-400 mt-0.5">{row.workflow.description}</div>
          )}
        </div>
      ),
    },
    {
      title: 'Loại lệnh',
      key: 'op',
      width: 110,
      render: (_, row) => <Tag color="geekblue">{row.workflow.operation_type}</Tag>,
    },
    {
      title: 'Chuỗi bước thực thi (Workflow Steps)',
      key: 'steps',
      render: (_, row) => (
        <div className="flex flex-wrap items-center gap-1">
          {row.steps.map((s, idx) => (
            <React.Fragment key={s.id || idx}>
              <Tooltip
                title={`${s.step_no}. ${s.name} · ${s.device_class} · target=${s.target_source} · timeout=${s.timeout_ms}ms · retry=${s.retry_max} · on_fail=${s.on_fail}`}
              >
                <Tag color={ACTION_COLOR_MAP[s.action_type] || 'default'} className="!m-0 text-[11px]">
                  {s.step_no}. {s.action_type}
                </Tag>
              </Tooltip>
              {idx < row.steps.length - 1 && (
                <ArrowRightOutlined className="text-[10px] text-slate-400" />
              )}
            </React.Fragment>
          ))}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 100,
      render: (_, row) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEditModal(row)} />
          <Popconfirm
            title={`Xóa kịch bản ${row.workflow.code}?`}
            onConfirm={() => handleDelete(row.workflow.id, row.workflow.code)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={4} className="!mb-0">
            Kịch bản Thực thi (Workflow &amp; Workflow Steps)
          </Title>
          <Text type="secondary">
            Định nghĩa chuỗi bước tuần tự (Khóa thiết bị, Chờ cảm biến, I/O trạm, Gắp, Đặt, Retry &amp; Timeout) cho từng loại thiết bị và dây chuyền kho.
          </Text>
        </div>

        <Space wrap>
          <Select
            style={{ width: 250 }}
            loading={loadingSites}
            value={selectedSiteId || undefined}
            onChange={setSelectedSiteId}
            placeholder="Chọn kho (Site)"
            options={sites.map((s) => ({
              label: `${s.name} (${s.site_code})`,
              value: s.id,
            }))}
          />
          <Button
            icon={<ReloadOutlined />}
            loading={loadingWfs}
            onClick={() => selectedSiteId && loadWorkflows(selectedSiteId)}
          >
            Làm mới
          </Button>
          <Button
            icon={<ThunderboltOutlined />}
            loading={seeding}
            disabled={!selectedSiteId}
            onClick={handleSeedDefaults}
          >
            Khởi tạo 3 kịch bản mẫu
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!selectedSiteId}
            onClick={openCreateModal}
          >
            Tạo Workflow mới
          </Button>
        </Space>
      </div>

      <Card size="small" title={`Danh sách Workflow (${workflows.length})`}>
        {!selectedSiteId ? (
          <Empty description="Chưa có kho WCS nào." />
        ) : (
          <Table<WcsWorkflowWithSteps>
            rowKey={(r) => r.workflow.id}
            columns={columns}
            dataSource={workflows}
            loading={loadingWfs}
            pagination={{ pageSize: 10 }}
            locale={{
              emptyText: (
                <Empty description="Chưa có kịch bản nào. Nhấn 'Khởi tạo 3 kịch bản mẫu' để tạo sẵn quy trình Tháp & AMR." />
              ),
            }}
          />
        )}
      </Card>

      <Modal
        open={modalOpen}
        title={editingCode ? `Chỉnh sửa Workflow: ${editingCode}` : 'Tạo kịch bản Workflow mới'}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        okText="Lưu Workflow"
        cancelText="Hủy"
        width={900}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" size="small">
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item
                name="code"
                label="Mã Workflow (code)"
                rules={[{ required: true, message: 'Nhập mã workflow' }]}
              >
                <Input placeholder="VD: tower_safety_v1" disabled={!!editingCode} />
              </Form.Item>
            </Col>
            <Col span={4}>
              <Form.Item name="version" label="Version">
                <Input placeholder="v1" disabled={!!editingCode} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="name"
                label="Tên kịch bản"
                rules={[{ required: true, message: 'Nhập tên kịch bản' }]}
              >
                <Input placeholder="VD: Tháp thép tấm có kiểm tra cửa" />
              </Form.Item>
            </Col>
            <Col span={4}>
              <Form.Item name="operation_type" label="Loại lệnh">
                <Select options={OP_TYPE_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12} align="middle">
            <Col span={20}>
              <Form.Item name="description" label="Mô tả">
                <Input placeholder="Mô tả ngắn gọn mục đích kịch bản..." />
              </Form.Item>
            </Col>
            <Col span={4}>
              <Form.Item name="is_active" label="Kích hoạt" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>

          <Divider className="!my-2">Danh sách bước thực thi (theo thứ tự từ trên xuống)</Divider>

          <Form.List name="steps">
            {(fields, { add, remove }) => (
              <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-1">
                {fields.map(({ key, name, ...restField }, idx) => (
                  <Card
                    key={key}
                    size="small"
                    className="bg-slate-50/70"
                    title={<span className="text-xs font-semibold">Bước #{idx + 1}</span>}
                    extra={
                      fields.length > 1 && (
                        <Button
                          type="text"
                          danger
                          size="small"
                          icon={<MinusCircleOutlined />}
                          onClick={() => remove(name)}
                        >
                          Xóa
                        </Button>
                      )
                    }
                  >
                    <Row gutter={8}>
                      <Col span={6}>
                        <Form.Item
                          {...restField}
                          name={[name, 'step_code']}
                          label="Mã bước"
                          rules={[{ required: true }]}
                        >
                          <Input placeholder="VD: CHECK_DOOR" />
                        </Form.Item>
                      </Col>
                      <Col span={10}>
                        <Form.Item
                          {...restField}
                          name={[name, 'name']}
                          label="Tên bước"
                          rules={[{ required: true }]}
                        >
                          <Input placeholder="VD: Kiểm tra cảm biến cửa an toàn" />
                        </Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item
                          {...restField}
                          name={[name, 'action_type']}
                          label="Hành động (Action)"
                          rules={[{ required: true }]}
                        >
                          <Select options={ACTION_OPTIONS} />
                        </Form.Item>
                      </Col>
                    </Row>
                    <Row gutter={8}>
                      <Col span={6}>
                        <Form.Item {...restField} name={[name, 'device_class']} label="Thiết bị">
                          <Select options={DEVICE_CLASS_OPTIONS} />
                        </Form.Item>
                      </Col>
                      <Col span={5}>
                        <Form.Item {...restField} name={[name, 'target_source']} label="Đích">
                          <Select
                            options={[
                              { label: 'FROM (Nguồn)', value: 'FROM' },
                              { label: 'TO (Đích)', value: 'TO' },
                              { label: 'CUSTOM', value: 'CUSTOM' },
                            ]}
                          />
                        </Form.Item>
                      </Col>
                      <Col span={5}>
                        <Form.Item {...restField} name={[name, 'timeout_ms']} label="Timeout (ms)">
                          <InputNumber className="w-full" min={1000} step={1000} />
                        </Form.Item>
                      </Col>
                      <Col span={4}>
                        <Form.Item {...restField} name={[name, 'retry_max']} label="Retry tối đa">
                          <InputNumber className="w-full" min={0} max={5} />
                        </Form.Item>
                      </Col>
                      <Col span={4}>
                        <Form.Item {...restField} name={[name, 'on_fail']} label="Khi lỗi">
                          <Select
                            options={[
                              { label: 'FAIL (Dừng)', value: 'FAIL' },
                              { label: 'RETRY (Thử lại)', value: 'RETRY' },
                              { label: 'SKIP (Bỏ qua)', value: 'SKIP' },
                            ]}
                          />
                        </Form.Item>
                      </Col>
                    </Row>
                  </Card>
                ))}

                <Button
                  type="dashed"
                  block
                  icon={<PlusOutlined />}
                  onClick={() =>
                    add({
                      step_code: `STEP_${fields.length + 1}`,
                      name: 'Bước mới',
                      action_type: 'WAIT_SIGNAL',
                      device_class: 'AUTO',
                      target_source: 'FROM',
                      timeout_ms: 15000,
                      retry_max: 0,
                      on_fail: 'FAIL',
                    })
                  }
                >
                  Thêm bước mới
                </Button>
              </div>
            )}
          </Form.List>
        </Form>
      </Modal>
    </div>
  );
}
