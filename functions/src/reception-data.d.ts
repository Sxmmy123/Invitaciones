export interface ResolvedReception {
  enabled: boolean;
  samePlace: boolean;
  venue: string;
  address: string;
}
/** Resolves live general location references without mutating stored values. */
export function resolveReception(details: unknown): ResolvedReception;
