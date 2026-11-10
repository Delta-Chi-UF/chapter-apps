import React from 'react';
import Calendar from './apps/calendar/Calendar.jsx';
import Polls from './apps/calendar/Polls.jsx';
import Resources from './apps/resources/Resources.jsx';

// Every chapter app the hub contains. Adding an app = one entry here plus its folder in apps/.
// Each app gets a tile on Home, its own path (/calendar), and its own tabs next to the shared Profile and Admin tabs.
// iOS allows 5 tabs, so an app can have at most 2 of its own.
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
];

export const appById = (id) => APPS.find((a) => a.id === id) || null;
export const appByPath = (path) => APPS.find((a) => path === a.path || path.startsWith(a.path + '/')) || null;
export const appForTab = (tab) => APPS.find((a) => a.tabs.some((t) => t.id === tab)) || null;
