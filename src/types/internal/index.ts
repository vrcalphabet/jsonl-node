import type { FileInput, JsonlWriteOptions } from '..'
import type { Schema } from '../../lib/jsonl'

export type SingleTypeOrNever<U, Copy = U> = U extends unknown
  ? [Copy] extends [U]
    ? U
    : never
  : never

export type InferFile<T> = T extends FileInput<infer T> ? T : any

export type NormalizedJsonWriteOptionsWithSchema = Required<JsonlWriteOptions & {
  schema?: Schema[] | undefined
}>
