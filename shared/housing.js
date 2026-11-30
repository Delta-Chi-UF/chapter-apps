// Housing app access levels, shared by the Worker and the app.
//
//   h           the brother holding the H position: full access, appoints the team
//   a           the brother holding the A position: full access, can also appoint (backup for the H)
//   internal_h  appointed by the H: full access
//   external_h  appointed by the H: full access
//   committee   appointed by the H: some access (decided feature by feature)
//   brother     everyone else: the least access
//
// Only these three are stored (housing_roles); h and a come from the brother's chapter position.
export const APPOINTED = [
  ['internal_h', 'Internal H'],
  ['external_h', 'External H'],
  ['committee', 'Housing Committee'],
];

// One Internal H and one External H at a time; any number of committee members.
export const ONE_ONLY = ['internal_h', 'external_h'];

const NAMES = { h: 'H', a: 'A', brother: 'Brother', ...Object.fromEntries(APPOINTED) };
export const levelName = (level) => NAMES[level] || 'Brother';

// Full access = the H, the A, the Internal H and the External H.
export const FULL = ['h', 'a', 'internal_h', 'external_h'];
export const hasFull = (level) => FULL.includes(level);
// The H team = full access plus the committee.
export const onTeam = (level) => hasFull(level) || level === 'committee';
// Only the H appoints; the A can too, as a backup when there's no H.
export const canAppoint = (level) => level === 'h' || level === 'a';

export const levelBlurb = (level) => ({
  h: 'You run the Housing app and pick the housing team.',
  a: 'As the A you have full access and can pick the housing team.',
  internal_h: 'Full access, appointed by the H.',
  external_h: 'Full access, appointed by the H.',
  committee: 'You are on the housing committee.',
}[level] || 'You can see house info. The housing team handles the rest.');
