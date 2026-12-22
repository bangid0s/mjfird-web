const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checked before an id from an address reaches the database, which rejects anything else with an error. */
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
