import type { RuntimeCalculation, RuntimeField } from './metadata'

type DocumentData = Record<string, unknown>

interface DecimalValue {
  coefficient: bigint
  scale: number
}

const DECIMAL_PATTERN = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/
const MAX_DECIMAL_SCALE = 100

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent)
}

function parseDecimal(value: unknown): DecimalValue | undefined {
  if (value === null || value === undefined || value === '') return undefined
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return undefined
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined
  const match = DECIMAL_PATTERN.exec(String(value).trim())
  if (!match) return undefined

  const fraction = match[3] ?? ''
  const exponent = Number(match[4] ?? 0)
  let scale = fraction.length - exponent
  if (!Number.isSafeInteger(exponent) || Math.abs(scale) > MAX_DECIMAL_SCALE) return undefined
  let coefficient = BigInt((match[2] + fraction).replace(/^0+(?=\d)/, ''))
  if (match[1] === '-') coefficient = -coefficient
  if (scale < 0) {
    coefficient *= powerOfTen(-scale)
    scale = 0
  }
  return { coefficient, scale }
}

function addDecimals(left: DecimalValue, right: DecimalValue): DecimalValue {
  const scale = Math.max(left.scale, right.scale)
  return {
    coefficient: left.coefficient * powerOfTen(scale - left.scale) +
      right.coefficient * powerOfTen(scale - right.scale),
    scale,
  }
}

function multiplyDecimals(left: DecimalValue, right: DecimalValue): DecimalValue {
  return { coefficient: left.coefficient * right.coefficient, scale: left.scale + right.scale }
}

function formatDecimal(
  value: DecimalValue,
  precision: number,
  roundingMode: NonNullable<RuntimeCalculation['roundingMode']> = 'HALF_UP',
): string {
  const scale = Math.max(0, Math.min(MAX_DECIMAL_SCALE, Math.trunc(precision)))
  let coefficient = value.coefficient
  if (value.scale > scale) {
    const divisor = powerOfTen(value.scale - scale)
    const quotient = coefficient / divisor
    const remainder = coefficient % divisor
    const absoluteRemainder = remainder < 0n ? -remainder : remainder
    const absoluteQuotient = quotient < 0n ? -quotient : quotient
    const doubledRemainder = absoluteRemainder * 2n
    const increment = absoluteRemainder === 0n ? false : (() => {
      switch (roundingMode) {
        case 'HALF_UP': return doubledRemainder >= divisor
        case 'HALF_EVEN': return doubledRemainder > divisor ||
          (doubledRemainder === divisor && absoluteQuotient % 2n !== 0n)
        case 'DOWN': return false
        case 'UP': return true
        case 'CEILING': return coefficient > 0n
        case 'FLOOR': return coefficient < 0n
      }
    })()
    coefficient = increment ? quotient + (coefficient < 0n ? -1n : 1n) : quotient
  } else if (value.scale < scale) {
    coefficient *= powerOfTen(scale - value.scale)
  }

  const negative = coefficient < 0n
  const digits = (negative ? -coefficient : coefficient).toString().padStart(scale + 1, '0')
  const integer = scale === 0 ? digits : digits.slice(0, -scale)
  const fraction = scale === 0 ? '' : '.' + digits.slice(-scale)
  return (negative ? '-' : '') + integer + fraction
}

const ZERO: DecimalValue = { coefficient: 0n, scale: 0 }

function defaultNumericPrecision(field?: RuntimeField): number | undefined {
  if (!field) return undefined
  if (field.precision !== undefined) return field.precision
  switch (field.type) {
    case 'money': return 2
    case 'quantity':
    case 'decimal': return 6
    default: return undefined
  }
}

function normalizedCalculationInput(value: unknown, field?: RuntimeField): DecimalValue {
  const parsed = parseDecimal(value) ?? ZERO
  const precision = defaultNumericPrecision(field)
  if (precision === undefined) return parsed
  return parseDecimal(formatDecimal(parsed, precision)) ?? ZERO
}

/** 只执行 Metadata 声明的有限计算操作；不执行任意表达式或脚本。 */
export function evaluateFieldCalculation(
  calculation: RuntimeCalculation,
  document: DocumentData,
  row?: DocumentData,
  tableFields: RuntimeField[] = [],
  calculationFields: RuntimeField[] = [],
): string {
  const precision = calculation.precision ?? 2
  if (calculation.operation === 'multiply') {
    const value = (calculation.fields ?? []).reduce((total, fieldName) => {
      const sourceField = calculationFields.find(field => field.name === fieldName)
      return multiplyDecimals(total, normalizedCalculationInput(row?.[fieldName], sourceField))
    }, { coefficient: 1n, scale: 0 })
    return formatDecimal(value, precision, calculation.roundingMode ?? 'HALF_UP')
  }
  if (calculation.operation === 'sum') {
    const rows = document[calculation.table ?? '']
    const value = Array.isArray(rows)
      ? rows.reduce<DecimalValue>((total, itemValue) => {
          const item = itemValue as DocumentData
          const childField = tableFields.find(field => field.name === calculation.field)
          const rawValue = childField?.calculation
            ? evaluateFieldCalculation(childField.calculation, document, item, tableFields, tableFields)
            : item[calculation.field ?? '']
          return addDecimals(total, parseDecimal(rawValue) ?? ZERO)
        }, ZERO)
      : ZERO
    return formatDecimal(value, precision, calculation.roundingMode ?? 'HALF_UP')
  }
  return ''
}

export function calculatedFieldValue(
  field: RuntimeField,
  document: DocumentData,
  row?: DocumentData,
  fields: RuntimeField[] = [],
  calculationFields: RuntimeField[] = fields,
): unknown {
  if (!field.calculation) return row?.[field.name] ?? document[field.name] ?? ''
  const tableFields = fields.find(candidate => candidate.name === field.calculation?.table)?.childFields ?? []
  const sourceFields = field.calculation.operation === 'multiply' ? calculationFields : tableFields
  return evaluateFieldCalculation(field.calculation, document, row, tableFields, sourceFields)
}
