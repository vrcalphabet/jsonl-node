import * as fs from 'node:fs'
import lineReader from 'reverse-line-reader'
import { SCHEMA_INTERVAL } from '../constraints'
import type { InternalJsonlSchema } from '../main'
import { equals } from '../utils/array'
import { parseSafe } from './json'
import type { Schema } from './jsonl'

type LatestSchemaResult =
  | {
      type: 'found'
      distance: number
      schema: Schema[]
    }
  | {
      type: 'not-found' | 'limit-reached'
    }

export function getLatestSchema(filePath: string) {
  return new Promise<LatestSchemaResult>((resolve, reject) => {
    try {
      const stat = fs.statSync(filePath)
      if (!stat.isFile()) {
        reject(new Error(`Path is not a file: ${filePath}`))
        return
      }
    } catch {
      resolve({ type: 'not-found' })
      return
    }

    let distance = 0
    lineReader
      .eachLine(filePath, (line, last) => {
        const schema = extractSchema(parseSafe(line))
        if (schema) {
          resolve({ type: 'found', distance, schema })
          return false
        }

        if (last) {
          resolve({ type: 'not-found' })
          return false
        }

        if (++distance >= SCHEMA_INTERVAL) {
          resolve({ type: 'limit-reached' })
          return false
        }
      })
      .then(() => {
        resolve({ type: 'not-found' })
      })
  })
}

export function extractSchema(data: unknown) {
  if (typeof data !== 'object' || !data) return
  if ('$jsonl-schema' in data) {
    const schema = (data as InternalJsonlSchema)['$jsonl-schema']
    return schemaKeyToSchema(schema)
  }
}

export function equalsSchema(left: Schema[], right: Schema[]) {
  return equals(
    left.map((v) => v.value),
    right.map((v) => v.value),
  )
}

export function jsonlSchema(schema: Schema[]) {
  return { '$jsonl-schema': schemaToSchemaKey(schema) } satisfies InternalJsonlSchema
}

export function schemaKeyToSchema(schema: string[]) {
  return schema.map<Schema>((s) => {
    const i = s.indexOf('=')
    if (i < 0) return { key: s, default: undefined, value: s }

    const key = s.slice(0, i)
    let def
    try {
      def = JSON.stringify(JSON.parse(s.slice(i + 1)))
    } catch {
      console.warn(
        `[jsonl-node] 規定値の設定に失敗しました。 ${key}="${s.slice(i + 1)}" とするつもりでしたか？`,
      )
    }
    return { key, default: def, value: s }
  })
}

export function schemaToSchemaKey(schema: Schema[]) {
  return schema.map((s) => s.key + (s.default !== undefined ? `=${s.default}` : ''))
}
