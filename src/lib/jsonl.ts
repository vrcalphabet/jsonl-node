import path from 'node:path'
import { SCHEMA_INTERVAL, SCHEMA_MARK } from '../constraints'
import type { InternalJsonlSchema, Jsonl } from '../main'
import type { JsonlReadOptions, JsonlWriteOptionsWithSchema } from '../types'
import type { NormalizedJsonWriteOptionsWithSchema } from '../types/internal'
import { toFlatMapArray } from '../utils/array'
import { isPlainObject } from '../utils/object'
import { parseSafe, stringifySafe } from './json'
import {
  equalsSchema,
  extractSchema,
  getLatestSchema,
  jsonlSchema,
  schemaKeyToSchema,
} from './schema'

export type Schema = { key: string; default: string | undefined; value: string }

export type SchemaState = {
  current: Schema[] | undefined
}

export function parseJsonlLine<T>(
  line: string,
  schema: SchemaState,
  options: JsonlReadOptions,
) {
  if (!line.trim()) return
  if (options.ignoreSchema && line.at(0) === SCHEMA_MARK) return

  if (schema.current && line.at(0) === SCHEMA_MARK) {
    // ~["agents.md"],1,,,,1
    // などはそのままだとJSON解析できないので、独自にパーサを作成する
    //#region parse
    const cells: string[] = []
    let cell = ''
    let depth = 0
    let isInStr = false

    for (let i = 1; i < line.length; i++) {
      const c = line[i]

      if (isInStr) {
        if (c == '\\') {
          cell += c + line[++i]
          continue
        }
        if (c == '"') isInStr = false
      } else {
        if (c == '"') isInStr = true
        if (c == '[' || c == '{') depth++
        if (c == ']' || c == '}') depth--
        if (c == ',' && depth === 0) {
          cells.push(cell)
          cell = ''
          continue
        }
      }

      cell += c
    }
    cells.push(cell)
    //#endregion

    const entries = []
    for (const [i, s] of schema.current.entries()) {
      const cell = cells[i]
      if (!cell && s.default === undefined) continue
      
      const value = parseSafe(!cell ? s.default! : cell, options)
      if (value === undefined) return
      entries.push([s.key, value])
    }

    return Object.fromEntries(entries) as T
  } else {
    // 行をJSONでパース。無効な場合は行をスキップする（ignoreがtrueの場合）
    const parsed = parseSafe<T | InternalJsonlSchema>(line, options)
    if (parsed === undefined) return
    
    // 行からスキーマを取得する
    const parsedSchema = extractSchema(parsed)
    if (!options.ignoreSchema) {
      if (parsedSchema) {
        schema.current = parsedSchema
        return
      }
    } else if (parsedSchema) {
      return
    }

    return parsed as T
  }
}

export async function createPayload(
  filePath: string,
  data: unknown[],
  options: JsonlWriteOptionsWithSchema,
  schemas: (typeof Jsonl)['schemas'],
) {
  const realPath = path.resolve(filePath)
  const writeData: unknown[] = []

  const _opts = {
    ignoreInvalid: options.ignoreInvalid ?? false,
    ignoreSchema: options.ignoreSchema ?? false,
    mode: options.mode ?? 'a',
    schema: options.schema ? schemaKeyToSchema(options.schema) : undefined,
  } satisfies NormalizedJsonWriteOptionsWithSchema

  let state = _opts.ignoreSchema ? undefined : schemas.get(realPath)

  if (!_opts.ignoreSchema) {
    if (!schemas.has(realPath)) {
      // またキャッシュされていない場合は、ファイルを逆向きに探索してスキーマを取得する
      const latestSchema = await getLatestSchema(realPath)

      if (latestSchema.type === 'found') {
        // スキーマが見つかった場合は、キャッシュに保存する
        state = latestSchema
      } else if (latestSchema.type === 'limit-reached') {
        // 探索上限に達した場合は、直前までスキーマが存在していた可能性があるため解除を明示する
        if (!_opts.schema) {
          writeData.push(jsonlSchema([]))
        }
        state = undefined
      } else {
        state = undefined
      }
    }

    if (state) {
      if (equalsSchema(state.schema, _opts.schema ?? [])) {
        // スキーマとキャッシュが同じなら何もしない
        if (state.distance >= SCHEMA_INTERVAL) {
          // 但し、探索の範囲外になるときは同じスキーマで上書きする
          writeData.push(jsonlSchema(state.schema))
          state.distance = 0
        }
      } else {
        // スキーマとキャッシュが違うなら、スキーマを上書きする
        // options.schemaが指定されていないなら、スキーマが解除されたと判定
        writeData.push(jsonlSchema(_opts.schema ?? []))
        state = _opts.schema ? { distance: 0, schema: _opts.schema } : undefined
      }
    } else if (_opts.schema) {
      // limit-reached || not-foundの場合で、options.schemaが指定されているときはスキーマを定義する
      writeData.push(jsonlSchema(_opts.schema))
      state = {
        distance: 0,
        schema: _opts.schema,
      }
    }

    schemas.set(realPath, state)
  }

  writeData.push(...data)
  if (state) state.distance += writeData.length

  const payload = writeData
    .flatMap((item) => {
      // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions
      if (isPlainObject(item) && state?.schema.length) {
        if ('$jsonl-schema' in item) return [stringifySafe(item, options)]

        const cells: string[] = []
        for (const s of state.schema) {
          if (item[s.key] === undefined) {
            cells.push('')
            continue
          }
          const cell = stringifySafe(item[s.key], options)
          if (cell === undefined) return []
          cells.push(cell === s.default ? '' : cell)
        }
        while (cells.length > 0 && !cells.at(-1)) cells.pop()

        return toFlatMapArray(`~${cells.join(',')}`)
      }
      return toFlatMapArray(stringifySafe(item, options))
    })
    .join('\n')
  return payload ? payload + '\n' : ''
}
