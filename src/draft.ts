import { emptyInvitation, type Invitation } from "./model";

export type DraftStep = 0 | 1 | 2 | 3;
export interface InvitationDraft {
  data: Invitation;
  step: DraftStep;
}
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const textFields = [
  "customerName",
  "phone",
  "graduate",
  "father",
  "mother",
  "school",
  "eventDate",
  "eventTime",
  "venue",
  "address",
  "receptionVenue",
  "receptionAddress",
  "city",
  "notes",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A draft is intentionally allowed to be incomplete or invalid for submission.
// Only restore the expected types so fields and sponsor rows remain safe to render.
function normalizeData(value: Record<string, unknown>): Invitation {
  const data: Invitation = { ...emptyInvitation, sponsors: [] };
  for (const field of textFields) {
    if (typeof value[field] === "string") data[field] = value[field];
  }
  if (typeof value.reception === "boolean") data.reception = value.reception;
  for (const field of ["quantity", "year"] as const) {
    if (typeof value[field] === "number" && Number.isFinite(value[field])) {
      data[field] = value[field];
    }
  }
  if (Array.isArray(value.sponsors)) {
    data.sponsors = value.sponsors
      .filter(isRecord)
      .slice(0, 7)
      .map((sponsor) => ({
        type: typeof sponsor.type === "string" ? sponsor.type : "",
        name: typeof sponsor.name === "string" ? sponsor.name : "",
      }));
  }
  return data;
}

function normalizeStep(value: unknown): DraftStep {
  return typeof value === "number" && Number.isFinite(value)
    ? (Math.max(0, Math.min(3, Math.floor(value))) as DraftStep)
    : 0;
}

function browserStorage(): DraftStorage | undefined {
  // Access itself can throw when browser storage is blocked.
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function draftKey(uid: string): string | null {
  return uid.trim() ? `invita-draft-${uid}` : null;
}

export function loadDraft(
  uid: string,
  storage: DraftStorage | undefined = browserStorage(),
): InvitationDraft | null {
  const key = draftKey(uid);
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    if (!isRecord(saved)) return null;
    if ("version" in saved) {
      if (saved.version !== 1 || !isRecord(saved.data)) return null;
      return {
        data: normalizeData(saved.data),
        step: normalizeStep(saved.step),
      };
    }
    // Before authentication was required, the same per-UID key held Invitation directly.
    if (!Object.keys(emptyInvitation).some((field) => field in saved))
      return null;
    return { data: normalizeData(saved), step: 0 };
  } catch {
    return null;
  }
}

export function saveDraft(
  uid: string,
  data: Invitation,
  step: number,
  storage: DraftStorage | undefined = browserStorage(),
): boolean {
  const key = draftKey(uid);
  if (!key || !storage) return false;
  try {
    // Write synchronously on every change so closing the page cannot cancel a timer.
    storage.setItem(
      key,
      JSON.stringify({ version: 1, data, step: normalizeStep(step) }),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(
  uid: string,
  storage: DraftStorage | undefined = browserStorage(),
): boolean {
  const key = draftKey(uid);
  if (!key || !storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
