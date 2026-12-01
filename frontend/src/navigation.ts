export type Feature = { label: string; path: string }
export type Category = { id: string; label: string; features: Feature[] }
export type Module = { id: string; label: string; categories: Category[] }

export const modules: Module[] = [
  { id: 'workspace', label: '工作台', categories: [{ id: 'daily', label: '我的工作', features: [{ label: '工作台首页', path: '/workspace' }] }] },
  {
    id: 'purchase',
    label: '采购管理',
    categories: [
      { id: 'purchase-daily', label: '日常作业', features: [{ label: '采购申请', path: '/purchase/applications' }, { label: '采购订单', path: '/purchase/orders' }, { label: '采购收货', path: '/purchase/receipts' }] },
      { id: 'purchase-query', label: '单据查询', features: [{ label: '采购单据查询', path: '/purchase/query' }] },
      { id: 'purchase-report', label: '报表分析', features: [{ label: '采购报表', path: '/purchase/reports' }] }
    ]
  },
  { id: 'inventory', label: '库存管理', categories: [{ id: 'inventory-daily', label: '日常作业', features: [{ label: '库存查询', path: '/inventory' }] }] },
  { id: 'production', label: '生产管理', categories: [{ id: 'production-daily', label: '日常作业', features: [{ label: '生产工单', path: '/production' }] }] }
]
