// Lien pour rejoindre une réunion : retrouvé dans l'invitation, jamais la page de l'événement ; agenda Microsoft 365.
import assert from 'node:assert/strict';
const asked = [];
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, session: { get: async () => ({}) } }, runtime: { getURL: (p) => p } };
const { findJoinLink, cleanJoinLink } = await import('../../lib/joinlink.js');
const { normalizeEvent } = await import('../../lib/dashboard.js');
const { eventContext, joinUrlOf } = await import('../../lib/convcontext.js');

const teams = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d';
assert.equal(findJoinLink(`Ordre du jour : https://wiki.test/x\nRejoindre <${teams}>\nAide <https://aka.ms/JoinTeamsMeeting>`), teams);
assert.equal(findJoinLink(`https://eur01.safelinks.protection.outlook.com/?url=${encodeURIComponent(teams)}&amp;data=05`), teams);
assert.equal(findJoinLink('Visio : https://meet.google.com/abc-defg-hij.'), 'https://meet.google.com/abc-defg-hij');
assert.equal(findJoinLink('(https://corp.zoom.us/j/123?pwd=a)'), 'https://corp.zoom.us/j/123?pwd=a');
assert.equal(findJoinLink('https://teams.microsoft.com/v2/ https://zoom.us/ https://evil.test/teams.microsoft.com/l/meetup-join/x'), '');
assert.equal(findJoinLink(undefined), '');
assert.equal(cleanJoinLink('https://outlook.office365.com/owa/?itemid=AA'), '');
assert.equal(cleanJoinLink('https://visio.interne.test/salle'), 'https://visio.interne.test/salle'); // donné par l'agenda : service inconnu accepté
assert.equal(cleanJoinLink('javascript:alert(1)'), '');

const e = (x) => normalizeEvent({ id: 'a', subject: 'S', start: 0, end: 1000, ...x });
assert.equal(e({ link: 'https://outlook.office365.com/owa/?itemid=AA', joinUrl: teams }).joinUrl, teams);
assert.equal(e({ link: 'https://outlook.office365.com/owa/?itemid=AA' }).joinUrl, '');
assert.equal(e({ location: 'https://meet.google.com/abc-defg-hij' }).joinUrl, 'https://meet.google.com/abc-defg-hij');

// Bouton gardé une heure après la fin prévue ; une ancienne conversation qui avait retenu la page Outlook ne la propose plus.
const ctx = { ...eventContext(e({ joinUrl: teams })), end: 10 * 3600000 };
assert.equal(joinUrlOf(ctx, ctx.end + 59 * 60000), teams); assert.equal(joinUrlOf(ctx, ctx.end + 61 * 60000), '');
assert.equal(joinUrlOf({ ...ctx, url: 'https://outlook.office365.com/owa/?itemid=AA' }, 0), '');
console.log('lien pour rejoindre : tout est bon', true);
// Page de l'événement dans son agenda : gardée à part du lien pour rejoindre, jamais l'accueil d'un agenda ni un autre site.
const { eventPage } = await import('../../lib/joinlink.js');
const PAGE = 'https://outlook.office365.com/owa/?itemid=AA';
assert.deepEqual([PAGE, 'https://www.google.com/calendar/event?eid=x1', 'https://outlook.office.com/calendar/view/week', 'https://pirate.test/?itemid=AA', undefined].map(eventPage), [PAGE, 'https://www.google.com/calendar/event?eid=x1', '', '', '']);
assert.equal(e({ link: PAGE }).pageUrl, PAGE);
assert.ok(!('pageUrl' in e({})));
