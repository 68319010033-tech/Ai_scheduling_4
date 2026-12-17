import JSZip from 'jszip'
import { toUtf8BomCsv, triggerBlobDownload } from './csv'
import { DATASET_ORDER, DATASET_SCHEMAS } from './schemas'

/**
 * Package all 6 cleaned CSV datasets (UTF-8 BOM) plus CLEANSING_LOG.csv into cleaned-data.zip.
 */
export async function downloadCleanedDataZip(datasets, cleansingLog = []) {
  const zip = new JSZip()

  for (const key of DATASET_ORDER) {
    const schema = DATASET_SCHEMAS[key]
    const rows = datasets[key] || []
    const csv = toUtf8BomCsv(schema.columns, rows)
    zip.file(schema.fileName, csv)
  }

  const logColumns = ['timestamp', 'source', 'table', 'row', 'field', 'before', 'after', 'reason']
  const logCsv = toUtf8BomCsv(logColumns, cleansingLog)
  zip.file('CLEANSING_LOG.csv', logCsv)

  const blob = await zip.generateAsync({ type: 'blob' })
  triggerBlobDownload(blob, 'cleaned-data.zip')
}
