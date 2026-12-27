/** Copy `fields` without the keys whose value is `undefined`, so an absent optional stays absent. */
export const omitUndefined = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;
