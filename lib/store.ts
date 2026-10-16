import type { SlackAPIClient } from "deno-slack-api/types.ts";

type QueryOptions = {
  expression?: string;
  values?: Record<string, string | number | boolean>;
  names?: Record<string, string>;
};

// Datastores have no conditional writes; callers use read-check-write followed by read-back.
export async function getRecord<T>(
  client: SlackAPIClient,
  datastore: string,
  id: string,
): Promise<T | undefined> {
  const response = await client.apps.datastore.get({ datastore, id });
  if (!response.ok) {
    throw new Error(`Failed to get ${datastore}/${id}: ${response.error}`);
  }
  return response.item as T | undefined;
}

export async function putRecord<T>(
  client: SlackAPIClient,
  datastore: string,
  item: T,
): Promise<void> {
  const response = await client.apps.datastore.put({
    datastore,
    item: item as Record<string, unknown>,
  });
  if (!response.ok) {
    throw new Error(`Failed to put record in ${datastore}: ${response.error}`);
  }
}

export async function queryAll<T>(
  client: SlackAPIClient,
  datastore: string,
  { expression, values, names }: QueryOptions = {},
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;

  do {
    const response = await client.apps.datastore.query({
      datastore,
      expression,
      expression_values: values,
      expression_attributes: names,
      cursor,
    });
    if (!response.ok) {
      throw new Error(`Failed to query ${datastore}: ${response.error}`);
    }
    items.push(...(response.items as T[]));
    cursor = response.response_metadata?.next_cursor;
  } while (cursor);

  return items;
}

export const newId = (): string => crypto.randomUUID();
