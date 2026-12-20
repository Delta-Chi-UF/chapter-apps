import React from 'react';
import Calendar from './apps/calendar/Calendar.jsx';
import MyEvents from './apps/calendar/MyEvents.jsx';
import Resources from './apps/resources/Resources.jsx';
import Rankings from './apps/dodgebeer/Rankings.jsx';
import Games from './apps/dodgebeer/Games.jsx';
import DieLeague from './apps/deltadie/League.jsx';
import DieGames from './apps/deltadie/Games.jsx';
import Rush from './apps/rush/Rush.jsx';
import RushJob, { jobLabel } from './apps/rush/Job.jsx';
import Housing from './apps/housing/Housing.jsx';
import Repairs from './apps/housing/Repairs.jsx';
import { Important, Bulletin } from './apps/announce/Announce.jsx';
import Budgets from './apps/money/Budgets.jsx';
import Refunds from './apps/money/Refunds.jsx';
import Concerns from './apps/concerns/Concerns.jsx';
import Tree from './apps/tree/Tree.jsx';
import { RideRequests, MyCar } from './apps/rides/Rides.jsx';
import LatePlate from './apps/lateplate/LatePlate.jsx';

// Every chapter app the hub contains. Adding an app = one entry here plus its folder in apps/.
// Each app gets a tile on Home, its own path (/calendar), and its own tabs next to the shared Profile and Admin tabs.
// iOS allows 5 tabs, so an app can have at most 2 of its own.
// href: a link-only app (opens another site in a new tab; no path or tabs here).
// link: an app that is its own page on this site (e.g. /pool); opening it loads that page in the same window.
// folder: puts the tile in a folder at the end of the Home icons instead of its own icon: 'games' or 'more' (FOLDERS in Home.jsx).
// last: the tile goes after every other app, right before the folders (Late Plate). The folders are always the last icons.
export const APPS = [
  {
    id: 'calendar',
    swipeTabs: false, // sideways drags page the months (Calendar.jsx)
    name: 'Calendar',
    blurb: 'Events, My events and polls',
    icon: '/icons/app-calendar.png',
    path: '/calendar',
    // Inactive and alumni brothers have no calendar.
    show: (me) => me.user.member === 'active',
    tabs: [
      { id: 'calendar', label: 'Calendar', icon: 'cal', render: () => <Calendar /> },
      // What he's expected at, his cleaning and sober shifts, and Polls (waiting on you).
      { id: 'mine', label: 'My events', icon: 'person', render: (active) => <MyEvents active={active} />, badge: (me) => me.badges.polls },
    ],
    badge: (me) => me.badges.polls,
  },
  {
    // Important (A and B; every post pushes everyone) and the Bulletin (positions plus brothers A or B add). Polls attach to posts.
    id: 'announce',
    name: 'Announcements',
    short: 'Announce', // Home tile label
    blurb: 'Important posts and the Bulletin',
    icon: '/icons/app-announce.png',
    path: '/announcements',
    show: (me) => me.user.member === 'active',
    tabs: [
      { id: 'important', label: 'Important', icon: 'megaphone', render: (active) => <Important active={active} />, badge: (me) => me.badges.important },
      { id: 'bulletin', label: 'Bulletin', icon: 'tack', render: (active) => <Bulletin active={active} />, badge: (me) => me.badges.bulletin },
    ],
    badge: (me) => (me.badges.important || 0) + (me.badges.bulletin || 0),
  },
  {
    id: 'resources',
    name: 'Resources',
    blurb: 'Exec, committees, forms and info',
    icon: '/icons/app-resources.png',
    path: '/resources',
    tabs: [
      { id: 'resources', label: 'Resources', icon: 'search', render: (active) => <Resources active={active} /> },
    ],
  },
  {
    // Rush night: brothers rate PNMs; the second tab changes with the brother's rush role (rush_roles).
    id: 'rush',
    swipeTabs: false, // the board drags names sideways
    name: 'Rush',
    blurb: 'PNMs, ratings and interview rooms',
    icon: '/icons/app-rush.png',
    path: '/rush',
    // Its own dark "scoreboard" look (rush.css), pages and sheets included.
    className: 'rx',
    // Hidden from everyone but top admins until a top admin launches it (Board › Setup).
    // Also shown to the outreach committee (phase 12), even before launch: they open to their outreach list.
    show: (me) => !!me.rush && (me.rush.launched || me.rush.role === 'top' || me.rush.real === 'top' || me.rush.outreach),
    tabs: [
      { id: 'rush', label: 'PNMs', icon: 'users', render: (active) => <Rush active={active} /> },
      { id: 'rush-job', label: (me) => jobLabel(me) || 'My job', icon: 'flag', show: (me) => !!jobLabel(me), render: (active) => <RushJob active={active} /> },
    ],
  },
  {
    // The house: Cleaning (main tab; also holds the housing team for now) and Repairs.
    // Access levels live in shared/housing.js and are checked in worker/apps/housing/housing.js.
    id: 'housing',
    name: 'Housing',
    blurb: 'Cleaning and repairs',
    icon: '/icons/app-housing.png',
    path: '/housing',
    tabs: [
      { id: 'housing', label: 'Cleaning', icon: 'broom', render: (active) => <Housing active={active} /> },
      { id: 'housing-repairs', label: 'Repairs', icon: 'wrench', render: (active) => <Repairs active={active} /> },
    ],
  },
  {
    // Money (Dec 2026, split from Requests): Budgets (hero total with a pace tick, budget cards, recent activity and the
    // Activity feed; A/B/D get the Wells Fargo feed, the D his unmatched charges) and Refunds (request one, approve or
    // deny by swiping, the D pays back). The Refunds tab keeps the id 'requests' so old notification links still land.
    // worker/apps/requests/requests.js and bank.js.
    id: 'money',
    name: 'Money',
    blurb: 'Budgets, refunds and chapter spending',
    icon: '/icons/app-money.png',
    path: '/money',
    show: (me) => me.user.member === 'active',
    tabs: [
      { id: 'money', label: 'Budgets', icon: 'poll', render: (active) => <Budgets active={active} />, badge: (me) => me.badges.bank },
      { id: 'requests', label: 'Refunds', icon: 'money', render: (active) => <Refunds active={active} />, badge: (me) => me.badges.receipts },
    ],
    badge: (me) => (me.badges.receipts || 0) + (me.badges.bank || 0),
  },
  {
    // The brotherhood concern and exec complaint forms. Only the G reads them, even ones about the G.
    // Its own tile since Dec 2026 (it was the second tab of Requests). worker/apps/requests/concerns.js.
    id: 'concerns',
    name: 'Concerns',
    blurb: 'Forms only the G reads',
    icon: '/icons/app-concerns.png',
    path: '/concerns',
    // Hidden from everyone, the G too, until an admin turns on Admin › People › Concern forms (Dec 20: the G wasn't ready).
    show: (me) => me.user.member === 'active' && !!me.settings.concerns_on,
    tabs: [
      { id: 'concerns', label: 'Concerns', icon: 'flag', render: (active) => <Concerns active={active} />, badge: (me) => me.badges.concerns },
    ],
    badge: (me) => me.badges.concerns,
  },
  {
    // Big/little families. Anyone suggests changes; A, B, C or D approve them (worker/apps/tree/tree.js).
    id: 'tree',
    name: 'Family tree',
    short: 'Family',
    blurb: 'Bigs, littles and families',
    icon: '/icons/app-tree.png',
    path: '/family',
    tabs: [
      { id: 'tree', label: 'Family tree', icon: 'users', render: (active) => <Tree active={active} />, badge: (me) => me.badges.tree },
    ],
    badge: (me) => me.badges.tree,
  },
  {
    // Erik Sandler's ranked pool ladder: one self-contained page served by the Worker at /pool (worker/apps/pool/).
    // It keeps its own look and tab bar; its back button returns to Home.
    id: 'pool',
    name: 'Pool',
    blurb: 'Ranked 1v1 pool ladder',
    icon: '/icons/app-pool.png',
    link: '/pool',
    folder: 'games',
    tabs: [],
  },
  {
    id: 'dodgebeer',
    name: 'Dodgebeer',
    blurb: 'Chapter rankings and game log',
    icon: '/icons/app-dodgebeer.png',
    path: '/dodgebeer',
    folder: 'games',
    tabs: [
      { id: 'dodge-rankings', label: 'Rankings', icon: 'trophy', render: (active) => <Rankings active={active} /> },
      { id: 'dodge-games', label: 'Games', icon: 'beer', render: (active) => <Games active={active} /> },
    ],
  },
  {
    // Moved in from deltadie.netlify.app with all of its data (scripts/import-deltadie.mjs).
    id: 'deltadie',
    name: 'Delta Die',
    blurb: 'Die league: teams, games and stats',
    icon: '/icons/app-deltadie.png',
    path: '/deltadie',
    folder: 'games',
    tabs: [
      { id: 'die-league', label: 'League', icon: 'trophy', render: (active) => <DieLeague active={active} /> },
      { id: 'die-games', label: 'Games', icon: 'cal', render: (active) => <DieGames active={active} />, badge: (me) => me.badges.deltadie },
    ],
    badge: (me) => me.badges.deltadie,
  },
  {
    // Rides home: people ask on the public form at /ride; brothers take a request and drive (worker/apps/rides/rides.js).
    id: 'rides',
    name: 'Rides',
    blurb: 'Ride requests and your car',
    icon: '/icons/app-rides.png',
    path: '/rides',
    folder: 'more',
    className: 'dk',
    show: (me) => me.user.member === 'active',
    tabs: [
      { id: 'rides', label: 'Requests', icon: 'list', render: (active) => <RideRequests active={active} />, badge: (me) => me.badges.rides },
      { id: 'rides-car', label: 'My Car', icon: 'car', render: (active) => <MyCar active={active} /> },
    ],
    badge: (me) => me.badges.rides,
  },
  {
    // Save me a plate from today's lunch or dinner (worker/apps/lateplate/lateplate.js). Last spot on Home.
    id: 'lateplate',
    name: 'Late Plate',
    blurb: 'Save me a plate from lunch or dinner',
    icon: '/icons/app-lateplate.png',
    path: '/lateplate',
    last: true,
    className: 'dk',
    show: (me) => me.user.member === 'active',
    tabs: [
      { id: 'lateplate', label: 'Late Plate', icon: 'plate', render: (active) => <LatePlate active={active} /> },
    ],
  },
];

export const appById = (id) => APPS.find((a) => a.id === id) || null;
export const appByPath = (path) => APPS.find((a) => a.path && (path === a.path || path.startsWith(a.path + '/'))) || null;
export const appForTab = (tab) => APPS.find((a) => a.tabs.some((t) => t.id === tab)) || null;
