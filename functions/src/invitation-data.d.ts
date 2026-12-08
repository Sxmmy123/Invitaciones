export interface MissingInvitationField {
  field: string;
  label: string;
}
export function missingInvitationFields(
  details: unknown,
): MissingInvitationField[];
