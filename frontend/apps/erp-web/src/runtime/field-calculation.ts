import type { RuntimeCalculation, RuntimeField } from './metadata'

type DocumentData = Record<string, unknown>

/** 只执行 Metadata 声明的有限计算操作；不执行任意表达式或脚本。 */
export function evaluateFieldCalculation(
  calculation: RuntimeCalculation,
  document: DocumentData,
  row?: DocumentData,
  tableFields: RuntimeField[] = [],
): string {
  const precision = calculation.precision ?? 2
  if (calculation.operation === 'multiply') {
    const value = (calculation.fields ?? []).reduce((total, field) => {
      const operand = Number(row?.[field])
      return total * (Number.isFinite(operand) ? operand : 0)
    }, 1)
    return value.toFixed(precision)
  }
  if (calculation.operation === 'sum') {
    const rows = document[calculation.table ?? '']
    const value = Array.isArray(rows)
      ? rows.reduce((total, itemValue) => {
          const item = itemValue as DocumentData
          const childField = tableFields.find(field => field.name === calculation.field)
          const rawValue = childField?.calculation
            ? evaluateFieldCalculation(childField.calculation, document, item, childField.childFields ?? [])
            : item[calculation.field ?? '']
          const operand = Number(rawValue)
          return total + (Number.isFinite(operand) ? operand : 0)
        }, 0)
      : 0
    return value.toFixed(precision)
  }
  return ''
}

export function calculatedFieldValue(
  field: RuntimeField,
  document: DocumentData,
  row?: DocumentData,
  fields: RuntimeField[] = [],
): unknown {
  if (!field.calculation) return row?.[field.name] ?? document[field.name] ?? ''
  const tableFields = fields.find(candidate => candidate.name === field.calculation?.table)?.childFields ?? []
  return evaluateFieldCalculation(field.calculation, document, row, tableFields)
}
