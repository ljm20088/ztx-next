import { documentClient, type DictionaryDocumentClient, type DocumentClient, type DocumentRecord, type OneTimeCredential } from '../document-client'

/** 通用 Metadata 列表所需的数据访问能力；具体页面可以接入其他受权限保护的数据源。 */
export type ListActionResult = {
  message?: string
  oneTimeCredential?: OneTimeCredential
}

export type ListDataSource = Pick<DocumentClient, 'getMetadata' | 'list' | 'searchReferences'> & {
  scopeKey?: string
  dictionaryClient?: DictionaryDocumentClient
  runAction?: (
    doctype: string,
    action: string,
    record: DocumentRecord,
  ) => Promise<ListActionResult | void>
}

/** 默认仍使用现有 Document Runtime API，不改变普通 DocType 列表行为。 */
export const documentListDataSource: ListDataSource = documentClient
