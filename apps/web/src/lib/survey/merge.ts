/** Last write wins per field, the same rule as save_survey in the database. */
export interface Change {
  v: unknown;
  at: string; // ISO time the field was changed on the phone
}
export interface Snapshot {
  values: Record<string, unknown>;
  stamps: Record<string, string>;
}

export function applyChanges(s: Snapshot, changes: Record<string, Change>): Snapshot {
  const values = { ...s.values };
  const stamps = { ...s.stamps };
  for (const [k, c] of Object.entries(changes)) {
    const old = stamps[k];
    if (old && Date.parse(c.at) <= Date.parse(old)) continue;
    if (c.v === null || c.v === undefined || c.v === '') delete values[k];
    else values[k] = c.v;
    stamps[k] = c.at;
  }
  return { values, stamps };
}

/** After the server answers, keep only the local changes it has not taken in yet. */
export function stillPending(
  pending: Record<string, Change>,
  server: Snapshot,
): Record<string, Change> {
  const out: Record<string, Change> = {};
  for (const [k, c] of Object.entries(pending)) {
    const s = server.stamps[k];
    if (!s || Date.parse(s) < Date.parse(c.at)) out[k] = c;
  }
  return out;
}
