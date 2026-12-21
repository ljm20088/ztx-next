import { expect, test } from '@playwright/test'

test('DataGrid 在桌面与 Pad 同时横纵滚动时保持表头、冻结列和选择热区对齐', async ({ page }, testInfo) => {
  // Given：模拟包含多列、多行的真实采购订单列表，强制同时出现横向和纵向溢出。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ id: 'grid-user-1', username: 'grid.admin', tenantId: 'tenant-1', tenantCode: 'demo', role: 'TENANT_ADMIN' }),
  }))
  const metadata = {
  "doctype": "Purchase Order",
  "label": "采购订单滚动验收",
  "version": 1,
  "fields": [
    {
      "name": "purchase_order_no",
      "label": "采购订单号",
      "type": "Text",
      "unique": true
    },
    {
      "name": "supplier",
      "label": "供应商",
      "type": "Link",
      "target": "Supplier"
    },
    {
      "name": "buyer",
      "label": "采购员",
      "type": "Text"
    },
    {
      "name": "status",
      "label": "状态",
      "type": "Select",
      "options": [
        "Draft",
        "Submitted"
      ]
    },
    {
      "name": "order_date",
      "label": "采购日期",
      "type": "Date"
    },
    {
      "name": "delivery_date",
      "label": "交货日期",
      "type": "Date"
    },
    {
      "name": "total_amount",
      "label": "订单金额",
      "type": "Money"
    },
    {
      "name": "quantity",
      "label": "采购数量",
      "type": "Quantity"
    },
    {
      "name": "warehouse",
      "label": "收货仓库",
      "type": "Text"
    }
  ],
  "views": {
    "list": {
      "fields": [
        "purchase_order_no",
        "supplier",
        "buyer",
        "status",
        "order_date",
        "delivery_date",
        "total_amount",
        "quantity",
        "warehouse"
      ],
      "filters": [
        "status"
      ],
      "sort": [
        "purchase_order_no"
      ]
    }
  }
}
  const rows = [
  {
    "id": "po-1",
    "purchase_order_no": "PO-2026-0001",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 12500,
    "quantity": 20,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-2",
    "purchase_order_no": "PO-2026-0002",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 12600,
    "quantity": 21,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-3",
    "purchase_order_no": "PO-2026-0003",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 12700,
    "quantity": 22,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-4",
    "purchase_order_no": "PO-2026-0004",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 12800,
    "quantity": 23,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-5",
    "purchase_order_no": "PO-2026-0005",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 12900,
    "quantity": 24,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-6",
    "purchase_order_no": "PO-2026-0006",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13000,
    "quantity": 25,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-7",
    "purchase_order_no": "PO-2026-0007",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13100,
    "quantity": 26,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-8",
    "purchase_order_no": "PO-2026-0008",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13200,
    "quantity": 27,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-9",
    "purchase_order_no": "PO-2026-0009",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13300,
    "quantity": 28,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-10",
    "purchase_order_no": "PO-2026-0010",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13400,
    "quantity": 29,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-11",
    "purchase_order_no": "PO-2026-0011",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13500,
    "quantity": 30,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-12",
    "purchase_order_no": "PO-2026-0012",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13600,
    "quantity": 31,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-13",
    "purchase_order_no": "PO-2026-0013",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13700,
    "quantity": 32,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-14",
    "purchase_order_no": "PO-2026-0014",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13800,
    "quantity": 33,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-15",
    "purchase_order_no": "PO-2026-0015",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 13900,
    "quantity": 34,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-16",
    "purchase_order_no": "PO-2026-0016",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14000,
    "quantity": 35,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-17",
    "purchase_order_no": "PO-2026-0017",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14100,
    "quantity": 36,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-18",
    "purchase_order_no": "PO-2026-0018",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14200,
    "quantity": 37,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-19",
    "purchase_order_no": "PO-2026-0019",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14300,
    "quantity": 38,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-20",
    "purchase_order_no": "PO-2026-0020",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14400,
    "quantity": 39,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-21",
    "purchase_order_no": "PO-2026-0021",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14500,
    "quantity": 40,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-22",
    "purchase_order_no": "PO-2026-0022",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14600,
    "quantity": 41,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-23",
    "purchase_order_no": "PO-2026-0023",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14700,
    "quantity": 42,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-24",
    "purchase_order_no": "PO-2026-0024",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14800,
    "quantity": 43,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-25",
    "purchase_order_no": "PO-2026-0025",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 14900,
    "quantity": 44,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-26",
    "purchase_order_no": "PO-2026-0026",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15000,
    "quantity": 45,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-27",
    "purchase_order_no": "PO-2026-0027",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15100,
    "quantity": 46,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-28",
    "purchase_order_no": "PO-2026-0028",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15200,
    "quantity": 47,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-29",
    "purchase_order_no": "PO-2026-0029",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15300,
    "quantity": 48,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-30",
    "purchase_order_no": "PO-2026-0030",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15400,
    "quantity": 49,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-31",
    "purchase_order_no": "PO-2026-0031",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15500,
    "quantity": 50,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-32",
    "purchase_order_no": "PO-2026-0032",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15600,
    "quantity": 51,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-33",
    "purchase_order_no": "PO-2026-0033",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15700,
    "quantity": 52,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-34",
    "purchase_order_no": "PO-2026-0034",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15800,
    "quantity": 53,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-35",
    "purchase_order_no": "PO-2026-0035",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 15900,
    "quantity": 54,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-36",
    "purchase_order_no": "PO-2026-0036",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16000,
    "quantity": 55,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-37",
    "purchase_order_no": "PO-2026-0037",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16100,
    "quantity": 56,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-38",
    "purchase_order_no": "PO-2026-0038",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16200,
    "quantity": 57,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-39",
    "purchase_order_no": "PO-2026-0039",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16300,
    "quantity": 58,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-40",
    "purchase_order_no": "PO-2026-0040",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16400,
    "quantity": 59,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-41",
    "purchase_order_no": "PO-2026-0041",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16500,
    "quantity": 60,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-42",
    "purchase_order_no": "PO-2026-0042",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16600,
    "quantity": 61,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-43",
    "purchase_order_no": "PO-2026-0043",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16700,
    "quantity": 62,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-44",
    "purchase_order_no": "PO-2026-0044",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16800,
    "quantity": 63,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-45",
    "purchase_order_no": "PO-2026-0045",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 16900,
    "quantity": 64,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-46",
    "purchase_order_no": "PO-2026-0046",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17000,
    "quantity": 65,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-47",
    "purchase_order_no": "PO-2026-0047",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17100,
    "quantity": 66,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-48",
    "purchase_order_no": "PO-2026-0048",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17200,
    "quantity": 67,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-49",
    "purchase_order_no": "PO-2026-0049",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17300,
    "quantity": 68,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-50",
    "purchase_order_no": "PO-2026-0050",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17400,
    "quantity": 69,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-51",
    "purchase_order_no": "PO-2026-0051",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17500,
    "quantity": 70,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-52",
    "purchase_order_no": "PO-2026-0052",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17600,
    "quantity": 71,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-53",
    "purchase_order_no": "PO-2026-0053",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17700,
    "quantity": 72,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-54",
    "purchase_order_no": "PO-2026-0054",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17800,
    "quantity": 73,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-55",
    "purchase_order_no": "PO-2026-0055",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 17900,
    "quantity": 74,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-56",
    "purchase_order_no": "PO-2026-0056",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 18000,
    "quantity": 75,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-57",
    "purchase_order_no": "PO-2026-0057",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 18100,
    "quantity": 76,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-58",
    "purchase_order_no": "PO-2026-0058",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 18200,
    "quantity": 77,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-59",
    "purchase_order_no": "PO-2026-0059",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Submitted",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 18300,
    "quantity": 78,
    "warehouse": "华东一号仓库"
  },
  {
    "id": "po-60",
    "purchase_order_no": "PO-2026-0060",
    "supplier": "supplier-1",
    "supplier_display": "华东工业供应商有限公司",
    "buyer": "采购员甲",
    "status": "Draft",
    "order_date": "2026-12-01",
    "delivery_date": "2026-12-10",
    "total_amount": 18400,
    "quantity": 79,
    "warehouse": "华东一号仓库"
  }
]
  await page.route('**/api/v1/metadata/purchase_order', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, metadata, version: 1 }),
  }))
  await page.route('**/api/v1/documents/purchase_order*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ items: rows, total: rows.length, page: 1, pageSize: 100 }),
  }))

  await page.goto('/developer/lists/purchase_order')
  const region = page.getByTestId('data-grid-scroll-region')
  await expect(region).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(60)

  // When：将真实列表滚动区约束到窄视口，制造水平与垂直滚动条同时存在的情况。
  await region.evaluate(element => {
    Object.assign(element.style, {
      width: '640px',
      maxWidth: '100%',
      height: '260px',
      minHeight: '260px',
      flex: 'none',
    })
  })
  await expect.poll(() => region.evaluate(element =>
    element.scrollWidth > element.clientWidth + 1 && element.scrollHeight > element.clientHeight + 1,
  )).toBe(true)

  // When：同时滚动到右侧和底部，检查冻结标题与行号 / 选择列是否仍然对齐。
  await region.evaluate(element => {
    element.scrollLeft = element.scrollWidth
    element.scrollTop = element.scrollHeight
  })
  await expect.poll(() => region.evaluate(element => element.scrollLeft > 0 && element.scrollTop > 0)).toBe(true)

  const geometry = await region.evaluate(element => {
    const numberHeader = element.querySelector('thead th[aria-label="行号"]')!
    const selectionHeader = element.querySelector('thead th:nth-child(2)')!
    const lastRow = element.querySelector('tbody tr:last-child')!
    const numberCell = lastRow.querySelector('td:nth-child(1)')!
    const selectionCell = lastRow.querySelector('td:nth-child(2)')!
    const checkboxLabel = selectionCell.querySelector('label.ztx-checkbox')!
    const checkboxHeaderLabel = selectionHeader.querySelector('label.ztx-checkbox')!
    const rect = (node: Element) => {
      const bounds = node.getBoundingClientRect()
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    }
    return {
      viewport: rect(element),
      clientLeft: element.clientLeft,
      clientTop: element.clientTop,
      scrollTop: element.scrollTop,
      scrollLeft: element.scrollLeft,
      scrollHeight: element.scrollHeight,
      scrollWidth: element.scrollWidth,
      scrollbarGutter: getComputedStyle(element).scrollbarGutter,
      numberHeader: rect(numberHeader),
      selectionHeader: rect(selectionHeader),
      numberCell: rect(numberCell),
      selectionCell: rect(selectionCell),
      checkboxLabel: rect(checkboxLabel),
      checkboxHeaderLabel: rect(checkboxHeaderLabel),
      coarse: matchMedia('(pointer: coarse)').matches,
    }
  })

  // Then：固定表头仍贴合滚动视口顶部，两个结构列在表头和数据区位置、宽度完全一致。
  const expectedWidth = geometry.coarse ? 40 : 32
  const scrollportLeft = geometry.viewport.x + geometry.clientLeft
  expect(geometry.numberHeader.x).toBeCloseTo(scrollportLeft, 0)
  expect(geometry.numberCell.x).toBeCloseTo(geometry.numberHeader.x, 0)
  expect(geometry.selectionHeader.x).toBeCloseTo(geometry.numberHeader.x + expectedWidth, 0)
  expect(geometry.selectionCell.x).toBeCloseTo(geometry.selectionHeader.x, 0)
  expect(geometry.numberHeader.width).toBeCloseTo(expectedWidth, 0)
  expect(geometry.numberCell.width).toBeCloseTo(expectedWidth, 0)
  expect(geometry.selectionHeader.width).toBeCloseTo(expectedWidth, 0)
  expect(geometry.selectionCell.width).toBeCloseTo(expectedWidth, 0)
  expect(Math.abs(geometry.numberHeader.y - (geometry.viewport.y + geometry.clientTop))).toBeLessThan(3)
  expect(geometry.scrollbarGutter).toContain('stable')

  // Then：Pad 模式下整个复选框单元格可点击，而不是只有中间 16px 的小方框。
  const expectedTouchTarget = geometry.coarse ? 40 : 32
  expect(geometry.checkboxLabel.width).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxLabel.height).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxHeaderLabel.width).toBeGreaterThanOrEqual(expectedTouchTarget - 1)
  expect(geometry.checkboxHeaderLabel.height).toBeGreaterThanOrEqual(expectedTouchTarget - 1)

  // And：保存横纵滚动后的真实浏览器证据，供检查表头和冻结列视觉表现。
  await page.screenshot({
    path: `artifacts/frontend-visual-captures/grid-sticky-${testInfo.project.name}.png`,
    fullPage: false,
  })
})
