// A scripted OpenAI-compatible model for trying the assistants on an emulator
// without a real AI key. It plays the assistant protocol: the first round asks
// for a look-up, the second answers from the results. It logs every prompt's
// size, so you can see how small the assistant keeps them.
//
// Run: node app/scripts/mock-llm.mjs
// Then in the dev app: Settings > AI > add a custom provider with base URL
// http://10.0.2.2:8898/v1, model id "mock", any key, and select that model.
import http from 'node:http';

const between = (text, start, end) => {
  const from = text.indexOf(start);
  if (from < 0) return '';
  const rest = text.slice(from + start.length);
  const to = rest.indexOf(end);
  return to < 0 ? rest : rest.slice(0, to);
};

function plan(prompt) {
  const request = between(prompt, 'Request (between the markers):\n<<<\n', '\n>>>').trim();
  const lower = request.toLowerCase();
  const kind = prompt.includes('the Jira board assistant') ? 'jira' : prompt.includes('the Deck board assistant') ? 'deck' : 'todos';
  const looked = prompt.includes('Look-ups you already ran');
  const canLook = prompt.includes('Look-up tools');
  const words = lower.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((word) => word.length > 3 && !['tick', 'move', 'push', 'tomorrow', 'delete', 'open', 'what', 'today'].includes(word));

  if (!looked && canLook) {
    const tool =
      kind === 'jira' ? { tool: 'find_issues', args: { query: words.join(' ') || 'bug' } }
      : kind === 'deck' ? { tool: 'find_cards', args: { query: words.join(' ') || 'card' } }
      : /due|today|overdue/.test(lower) ? { tool: 'todos_due', args: { range: 'today' } }
      : { tool: 'find_todos', args: { query: words.join(' ') || 'plan' } };
    return { transcript: request, lookups: [tool], reply: '', actions: [] };
  }

  const results = between(prompt, 'Look-ups you already ran, with results:\n', '\n\nRequest');
  const ref = (results.match(kind === 'jira' ? /\b[A-Z][A-Z0-9]+-\d+\b/ : kind === 'deck' ? /\bC\d+\b/ : /\bT\d+\b/) || [])[0];
  if (!ref) return { transcript: request, reply: "I couldn't find anything that matches.", actions: [] };
  const refs = kind === 'jira' ? { keys: [ref] } : { refs: [ref] };
  if (/tick|done|finish/.test(lower)) {
    return { transcript: request, reply: `Marking ${ref} done.`, actions: [kind === 'todos' ? { type: 'set_done', refs: [ref], done: true } : kind === 'jira' ? { type: 'set_done', keys: [ref], done: true } : { type: 'move_card', refs: [ref], stack: 'Done' }] };
  }
  if (/tomorrow|push|resched/.test(lower) && kind === 'todos') {
    const d = new Date(Date.now() + 86400000);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { transcript: request, reply: `Moving ${ref} to tomorrow and adding a follow-up.`, actions: [{ type: 'update_task', ref, due: day }, { type: 'create_task', title: 'Follow up on the plan', due: day }] };
  }
  if (/delete|remove/.test(lower)) {
    return { transcript: request, reply: `Deleting ${ref}.`, actions: [kind === 'todos' ? { type: 'delete_task', refs: [ref] } : kind === 'jira' ? { type: 'delete_issue', key: ref } : { type: 'delete_card', refs: [ref] }] };
  }
  return { transcript: request, reply: `I found ${ref}. Here it is.`, actions: [{ type: 'open', ...refs }] };
}

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'mock', object: 'model' }] }));
        return;
      }
      let prompt = '';
      try {
        const payload = JSON.parse(body);
        const last = payload.messages?.at(-1)?.content;
        prompt = typeof last === 'string' ? last : Array.isArray(last) ? last.filter((part) => part.type === 'text').map((part) => part.text).join('\n') : '';
      } catch {
        // Not JSON: answer empty.
      }
      const answer = plan(prompt);
      console.log(`${new Date().toISOString().slice(11, 19)} prompt ${prompt.length} chars (~${Math.round(prompt.length / 4)} tokens) -> ${answer.lookups ? `lookups ${JSON.stringify(answer.lookups)}` : `${answer.actions.length} actions`}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: `mock-${Date.now()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: 'mock',
          choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(answer) }, finish_reason: 'stop' }],
          usage: { prompt_tokens: Math.round(prompt.length / 4), completion_tokens: 50, total_tokens: Math.round(prompt.length / 4) + 50 },
        })
      );
    });
  })
  .listen(8898, () => console.log('mock model on :8898'));
