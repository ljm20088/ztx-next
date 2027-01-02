-- 统一采购订单状态字典显示名称，并将旧“已提交”稳定值迁移为“打开”。
-- 用户可读名称由字典维护；业务记录仍保存稳定英文值。
UPDATE pur.purchase_order
SET status = 'Open',
    version = version + 1,
    modified_at = now()
WHERE status = 'Submitted';

-- 将所有租户的采购订单状态字典中的 Submitted 替换为 Open。
-- 若管理员已新增 Open 项，则删除旧 Submitted 项，避免同一字典出现重复状态。
UPDATE md.option_dictionary_item AS item
SET value = 'Open'
FROM md.option_dictionary AS dictionary
WHERE item.option_dictionary_id = dictionary.id
  AND item.tenant_id = dictionary.tenant_id
  AND dictionary.dictionary_code = 'purchase_order_status'
  AND item.value = 'Submitted'
  AND NOT EXISTS (
      SELECT 1
      FROM md.option_dictionary_item AS existing
      WHERE existing.tenant_id = item.tenant_id
        AND existing.option_dictionary_id = item.option_dictionary_id
        AND existing.value = 'Open'
  );

DELETE FROM md.option_dictionary_item AS item
USING md.option_dictionary AS dictionary
WHERE item.option_dictionary_id = dictionary.id
  AND item.tenant_id = dictionary.tenant_id
  AND dictionary.dictionary_code = 'purchase_order_status'
  AND item.value = 'Submitted';

UPDATE md.option_dictionary_item AS item
SET label = CASE item.value
    WHEN 'Draft' THEN '未审核'
    WHEN 'Open' THEN '打开'
    WHEN 'Closed' THEN '关闭'
    WHEN 'Cancelled' THEN '取消'
    ELSE item.label
END
FROM md.option_dictionary AS dictionary
WHERE item.option_dictionary_id = dictionary.id
  AND item.tenant_id = dictionary.tenant_id
  AND dictionary.dictionary_code = 'purchase_order_status'
  AND item.value IN ('Draft', 'Open', 'Closed', 'Cancelled');

UPDATE md.option_dictionary
SET version = version + 1,
    modified_at = now()
WHERE dictionary_code = 'purchase_order_status';
