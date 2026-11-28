/**
 * Azure Table Storage only stores primitive properties, and each string property holds at most 64 KiB
 * (32K UTF-16 characters). These helpers store a value as JSON split across numbered string properties.
 */

/** Characters per property, kept under the 32K UTF-16 character limit. */
const ChunkLength = 30_000;

/**
 * Serializes a value to JSON split into table properties named `{name}Json0`, `{name}Json1`, …,
 * with `{name}JsonParts` holding the count.
 *
 * @param name - The logical property name.
 * @param value - The value to store. `undefined` stores nothing.
 * @returns The table properties to spread into an entity.
 */
export function toJsonProperties(name: string, value: unknown): Record<string, string | number> {
  if (value === undefined) {
    return {};
  }

  const json = JSON.stringify(value);
  const properties: Record<string, string | number> = {};
  let parts = 0;
  for (let offset = 0; offset < json.length || parts === 0; offset += ChunkLength) {
    properties[`${name}Json${parts}`] = json.slice(offset, offset + ChunkLength);
    parts++;
  }
  properties[`${name}JsonParts`] = parts;
  return properties;
}

/**
 * Reads a value written by {@link toJsonProperties}. Falls back to a plain `{name}` property,
 * either already parsed or holding a JSON string, for rows written before the split format.
 *
 * @param entity - The table entity.
 * @param name - The logical property name.
 * @returns The stored value, or `undefined` if the entity does not have it.
 */
export function fromJsonProperties<T>(entity: Record<string, unknown>, name: string): T | undefined {
  const parts = entity[`${name}JsonParts`];
  if (typeof parts === "number" && parts > 0) {
    let json = "";
    for (let i = 0; i < parts; i++) {
      const part = entity[`${name}Json${i}`];
      json += typeof part === "string" ? part : "";
    }
    return JSON.parse(json) as T;
  }

  const legacy = entity[name];
  if (typeof legacy === "string") {
    return JSON.parse(legacy) as T;
  }

  return legacy === undefined || legacy === null ? undefined : (legacy as T);
}
