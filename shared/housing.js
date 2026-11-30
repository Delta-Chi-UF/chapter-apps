// Housing app access levels, shared by the Worker and the app.
//
//   h           the brother holding the H position: full access, the only one who appoints the team
//   internal_h  appointed by the H: full access
//   external_h  appointed by the H: full access
//   committee   appointed by the H: committee access
//   a           the brother holding the A position: the same access as the committee
//   brother     everyone else: the least access
//
// Only internal_h, external_h and committee are stored (housing_roles); h and a come from the chapter position.
export const APPOINTED = [
  ['internal_h', 'Internal H'],
  ['external_h', 'External H'],
  ['committee', 'Housing Committee'],
];

// One Internal H and one External H at a time; any number of committee members.
export const ONE_ONLY = ['internal_h', 'external_h'];

const NAMES = { h: 'H', a: 'A', brother: 'Brother', ...Object.fromEntries(APPOINTED) };
export const levelName = (level) => NAMES[level] || 'Brother';

// Full access = the H, the Internal H and the External H.
export const FULL = ['h', 'internal_h', 'external_h'];
export const hasFull = (level) => FULL.includes(level);
// The housing team = full access plus the committee (and the A, who gets committee access).
export const onTeam = (level) => hasFull(level) || level === 'committee' || level === 'a';
// Only the H picks the team.
export const canAppoint = (level) => level === 'h';

export const levelBlurb = (level) => ({
  h: 'You run the Housing app and pick the housing team.',
  internal_h: 'Full access, appointed by the H.',
  external_h: 'Full access, appointed by the H.',
  committee: 'You are on the housing committee.',
  a: 'As the A you have the same access as the housing committee.',
}[level] || 'You can report repairs and see house info.');

// Repairs
export const REPAIR_MAX = 120;      // characters in "What broke and where"
export const HISTORY_DAYS = 21;     // how long done and denied repairs show in History

// Cleaning
export const POSTING_HOURS = 24;    // a cleaning posting shows on the Cleaning tab this long
