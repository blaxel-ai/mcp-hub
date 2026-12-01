"use strict";

// ENG-34898: caller input used to be pasted into GraphQL query text, so a quote
// in an argument could add root fields to the query. Every caller value must now
// travel in `variables` and the query text must stay static.
// Runs against the compiled output: `pnpm run build` first.
const test = require("node:test");
const assert = require("node:assert/strict");
const { LinearMCPClient } = require("../dist/linear/client");
const { ANALYTICS_HANDLERS } = require("../dist/cloudflare/tools/analytics");

const EVIL = 'x"}}}) { nodes { id } } injected_viewer: viewer { id } dummy: issues(filter: {assignee: {email: {eq: "y';

// Stubs global fetch; `reply(body)` returns the JSON data for each request.
function stubFetch(t, reply) {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (_url, init) => {
		const body = JSON.parse(init.body);
		calls.push(body);
		return { ok: true, json: async () => ({ data: reply(body) }), text: async () => "" };
	});
	return calls;
}

function assertStatic(call) {
	assert.ok(!call.query.includes("injected_viewer"), call.query);
	assert.ok(!call.query.includes(EVIL), call.query);
}

const client = () => new LinearMCPClient({}, { apiKey: "k" });
const issues = [{ id: "i1", title: "t" }];

test("getUserIssues sends the email as a variable, not query text", async (t) => {
	const calls = stubFetch(t, () => ({ issues: { nodes: issues } }));
	await client().getUserIssues({ userEmail: EVIL });
	assertStatic(calls[0]);
	assert.deepEqual(calls[0].variables, { email: EVIL });

	const res = await client().getUserIssues({ userEmail: "dev@example.com" });
	assert.deepEqual(calls[1].variables, { email: "dev@example.com" });
	assert.equal(calls[1].query, calls[0].query);
	assert.deepEqual(JSON.parse(res.content[0].text), issues);
});

test("addComment and getIssueDetails pass caller input as variables", async (t) => {
	const calls = stubFetch(t, () => ({ commentCreate: { comment: { id: "c" } }, issue: { id: "i" } }));
	await client().addComment({ issueKey: EVIL, comment: EVIL, userEmail: EVIL });
	await client().addComment({ issueKey: "ENG-1", comment: "hi" });
	await client().getIssueDetails({ issueKey: EVIL });
	calls.forEach(assertStatic);
	assert.deepEqual(calls[0].variables, { input: { issueId: EVIL, body: EVIL, createAsUser: EVIL } });
	assert.deepEqual(calls[1].variables, { input: { issueId: "ENG-1", body: "hi" } });
	assert.deepEqual(calls[2].variables, { id: EVIL });
});

test("createIssue and updateIssue pass every field, including lookups, as variables", async (t) => {
	const calls = stubFetch(t, (b) => {
		if (b.query.includes("users(")) return { users: { nodes: [{ id: "u1" }] } };
		if (b.query.includes("states")) return { teams: { nodes: [{ id: "t", states: { nodes: [{ id: "s1", name: EVIL }] } }] } };
		if (b.query.includes("teams(")) return { teams: { nodes: [{ id: "t1" }] } };
		return { issueCreate: { issue: { id: "n" } }, issueUpdate: { issue: { id: "n" } } };
	});
	const args = { title: EVIL, description: EVIL, assigneeEmail: EVIL, status: EVIL, priority: 2 };
	await client().createIssue({ ...args, teamKey: EVIL });
	await client().updateIssue({ ...args, issueKey: EVIL });
	calls.forEach(assertStatic);
	const byOp = (op) => calls.filter((c) => c.query.includes(op)).map((c) => c.variables);
	assert.deepEqual(byOp("users("), [{ email: EVIL }, { email: EVIL }]);
	assert.deepEqual(byOp("teams(filter"), [{ key: EVIL }]);
	assert.deepEqual(byOp("issueCreate"), [
		{ input: { title: EVIL, description: EVIL, teamId: "t1", assigneeId: "u1", stateId: "s1", priority: 2 } },
	]);
	assert.deepEqual(byOp("issueUpdate"), [
		{ id: EVIL, input: { title: EVIL, description: EVIL, stateId: "s1", priority: 2, assigneeId: "u1" } },
	]);
});

test("searchIssues sends the filter and limit as variables", async (t) => {
	const calls = stubFetch(t, () => ({ issues: { nodes: issues } }));
	const res = await client().searchIssues({ query: EVIL, teamKey: "ENG", limit: 5 });
	assertStatic(calls[0]);
	assert.deepEqual(calls[0].variables, {
		filter: { or: [{ title: { contains: EVIL } }, { description: { contains: EVIL } }], team: { key: { eq: "ENG" } } },
		first: 5,
	});
	assert.deepEqual(JSON.parse(res.content[0].text), issues);
});

test("cloudflare analytics_get sends the zone id as a variable", async (t) => {
	const calls = stubFetch(t, () => ({}));
	await ANALYTICS_HANDLERS.analytics_get({ arguments: { zoneId: EVIL, since: "2026-01-02T00:00:00Z" } }, "acc", "tok");
	assertStatic(calls[0]);
	assert.deepEqual(calls[0].variables, { zoneTag: EVIL, date: "2026-01-02" });
});

