// Groundwork Windows' edition (see editionTypes.ts). Projects stay on this PC for now; account sign-in, cloud sync
// and the live Field visits inbox come with the desktop sign-in flow.
import type { Edition } from './editionTypes';

export const edition: Edition = {
  id: 'windows',
  useAccountGate: () => null,
  cloud: null,
  AccountChip: null,
  fieldVisits: null,
  FieldSummariesList: null,
  AiDesignDialog: null,
  AccessDialog: null,
  fieldApp: null,
};
