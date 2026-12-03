import type { JsonlReadOptions, JsonlWriteOptionsWithSchema } from '../types'

export function parseSafe<T>(
  value: string,
  { ignoreInvalid = true }: JsonlReadOptions = {},
) {
  try {
    return JSON.parse(value) as T
  } catch (e) {
    if (!ignoreInvalid) throw e
    return
  }
}

export function stringifySafe(
  value: unknown,
  { ignoreInvalid = false }: JsonlWriteOptionsWithSchema = {},
) {
  try {
    return JSON.stringify(value)
      ?.replaceAll('\u2028', '\\u2028')
      .replaceAll('\u2029', '\\u2029')
  } catch (e) {
    if (!ignoreInvalid) throw e
    return
  }
}
