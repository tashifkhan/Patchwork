// A tiny fake Jira for screenshots on the emulator. Any email and token work.
// Run: node app/scripts/mock-jira.mjs, then connect Jira in the dev app with site http://10.0.2.2:8899
import http from 'node:http';

const me = { accountId: 'me-1', displayName: 'Taf Demo', emailAddress: 'demo@example.com', avatarUrls: {} };
const statuses = {
  todo: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
  doing: { id: '2', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  review: { id: '3', name: 'In Review', statusCategory: { key: 'indeterminate' } },
  done: { id: '4', name: 'Done', statusCategory: { key: 'done' } },
};
const person = (id, name) => ({ accountId: id, displayName: name, avatarUrls: {} });
const priya = person('p-2', 'Priya Shah');
const issue = (n, summary, status, extra = {}) => ({
  id: String(1000 + n),
  key: `NOVA-${n}`,
  fields: {
    summary,
    status: statuses[status],
    priority: { name: extra.priority ?? 'Medium' },
    assignee: extra.assignee === undefined ? me : extra.assignee,
    issuetype: { name: extra.type ?? 'Task', subtask: false },
    labels: extra.labels ?? [],
    duedate: extra.due ?? null,
    subtasks: [],
  },
});
const issues = [
  issue(31, 'Login crashes on Android 15', 'doing', { type: 'Bug', priority: 'High', labels: ['android'] }),
  issue(32, 'Offline queue drops attachments', 'todo', { type: 'Bug' }),
  issue(33, 'Board assistant voice mode', 'review', { type: 'Story', assignee: priya }),
  issue(34, 'Widget shows stale count', 'todo', { due: '2026-12-23' }),
  issue(35, 'Dark mode chips contrast', 'doing', { assignee: priya }),
  issue(36, 'Ship 1.19 release notes', 'done'),
  issue(37, 'FAB shape picker in Appearance', 'review', { type: 'Story' }),
];

const routes = [
  [/^\/rest\/api\/3\/myself/, () => me],
  [/^\/rest\/agile\/1\.0\/board\/\d+\/configuration/, () => ({
    columnConfig: {
      columns: [
        { name: 'To Do', statuses: [{ id: '1' }] },
        { name: 'In Progress', statuses: [{ id: '2' }] },
        { name: 'In Review', statuses: [{ id: '3' }] },
        { name: 'Done', statuses: [{ id: '4' }] },
      ],
    },
  })],
  [/^\/rest\/agile\/1\.0\/board\/\d+\/(issue|backlog)/, () => ({ issues, total: issues.length, startAt: 0 })],
  [/^\/rest\/agile\/1\.0\/board\/\d+\/sprint/, () => ({ values: [], isLast: true })],
  [/^\/rest\/agile\/1\.0\/board/, () => ({
    values: [{ id: 7, name: 'Nova app', type: 'kanban', location: { projectKey: 'NOVA', projectName: 'Nova' } }],
    isLast: true,
  })],
  [/^\/rest\/api\/3\/search/, () => ({ issues })],
  [/^\/rest\/api\/3\/issue\/createmeta/, () => ({ issueTypes: [{ id: '10', name: 'Task' }, { id: '11', name: 'Bug' }, { id: '12', name: 'Story' }] })],
  [/^\/rest\/api\/3\/priority/, () => ['Highest', 'High', 'Medium', 'Low'].map((name, i) => ({ id: String(i + 1), name }))],
  [/^\/rest\/api\/3\/user/, () => [me, priya]],
  [/^\/rest\/api\/3\/project\/[^/]+\/components/, () => []],
  [/^\/rest\/api\/3\/issue\/[^/]+\/transitions/, () => ({ transitions: [] })],
  [/^\/rest\/(api\/3|agile\/1\.0)\/issue\/([^/?]+)/, (match) => issues.find((i) => i.key === decodeURIComponent(match[2])) ?? issues[0]],
];

http
  .createServer((req, res) => {
    const path = req.url ?? '/';
    const hit = routes.find(([pattern]) => pattern.test(path));
    const body = hit ? hit[1](path.match(hit[0])) : {};
    console.log(req.method, path.slice(0, 100), hit ? '' : '(fallback {})');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  })
  .listen(8899, () => console.log('mock Jira on :8899'));
