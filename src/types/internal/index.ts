import type { FileInput } from '..'

export type SingleTypeOrNever<U, Copy = U> = U extends unknown
  ? [Copy] extends [U]
    ? U
    : never
  : never

export type InferFile<T> = T extends FileInput<infer T> ? T : any
