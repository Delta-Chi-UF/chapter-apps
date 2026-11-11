import React from 'react';
import Calendar from './apps/calendar/Calendar.jsx';
import Polls from './apps/calendar/Polls.jsx';
import Resources from './apps/resources/Resources.jsx';
import Rankings from './apps/dodgebeer/Rankings.jsx';
import Games from './apps/dodgebeer/Games.jsx';

// Every chapter app the hub contains. Adding an app = one entry here plus its folder in apps/.
// Each app gets a tile on Home, its own path (/calendar), and its own tabs next to the shared Profile and Admin tabs.
// iOS allows 5 tabs, so an app can have at most 2 of its own.
// href: a link-only app (opens another site in a new tab; no path or tabs here).
// more: true puts the tile in the "More" section on Home, below the main apps (for fun or rarely used apps).
export const APPS = [
  {
    id: 'calendar',
    name: 'Calendar',
    blurb: 'Events, polls and availability',
    icon: '/icons/app-calendar.png',
    path: '/calendar',
    tabs: [
      { id: 'calendar', label: 'Calendar', icon: 'cal', render: () => <Calendar /> },
      { id: 'polls', label: 'Polls', icon: 'poll', render: (active) => <Polls active={active} />, badge: (me) => me.badges.polls },
    ],
    badge: (me) => me.badges.polls,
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
    id: 'dodgebeer',
    name: 'Dodgebeer',
    blurb: 'Chapter rankings and game log',
    icon: '/icons/app-dodgebeer.png',
    path: '/dodgebeer',
    more: true,
    tabs: [
      { id: 'dodge-rankings', label: 'Rankings', icon: 'trophy', render: (active) => <Rankings active={active} /> },
      { id: 'dodge-games', label: 'Games', icon: 'beer', render: (active) => <Games active={active} /> },
    ],
  },
  {
    // Not rebuilt yet: its data (teams, games, stats, approvals, its own logins) lives in its own Supabase project.
    // The tile opens the existing site. Rebuild it here only with a full data move.
    id: 'deltadie',
    name: 'Delta Die',
    blurb: 'Die league: teams, games and stats',
    icon: '/icons/app-deltadie.png',
    href: 'https://deltadie.netlify.app/',
    more: true,
    tabs: [],
  },
];

export const appById = (id) => APPS.find((a) => a.id === id) || null;
export const appByPath = (path) => APPS.find((a) => a.path && (path === a.path || path.startsWith(a.path + '/'))) || null;
export const appForTab = (tab) => APPS.find((a) => a.tabs.some((t) => t.id === tab)) || null;
